import { ACTIONS, CATEGORIES, FLAGS, PRIORITIES } from './gemini.js';
import { decideByRules, findContradictions } from './rules.js';

export const MIN_CONFIDENCE = 0.7;
// Ignoring a real customer is worse than reading one spam message, so ignoring needs more certainty.
export const MIN_CONFIDENCE_TO_IGNORE = 0.9;

const oneOf = (list, value) => list.includes(value);

const isText = (value) => typeof value === 'string' && value.trim() !== '';

const validIssue = (issue) =>
  oneOf(CATEGORIES, issue?.category) &&
  oneOf(PRIORITIES, issue.priority) &&
  oneOf(ACTIONS, issue.suggested_action) &&
  isText(issue.summary) &&
  typeof issue.evidence === 'string';

function parseOutput(output) {
  const o = JSON.parse(output);
  const valid =
    Array.isArray(o?.issues) && o.issues.length > 0 && o.issues.every(validIssue) &&
    isText(o.summary) &&
    typeof o.confidence === 'number' && o.confidence >= 0 && o.confidence <= 1 &&
    Array.isArray(o.flags) && o.flags.every((flag) => oneOf(FLAGS, flag));
  if (!valid) throw new Error('Model output does not match the schema');
  return o;
}

const simplify = (text) =>
  text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const numbers = (text) => text.replace(/(\d)[,.](?=\d)/g, '$1').match(/\d+/g) ?? [];
const addresses = (text) =>
  (text.toLowerCase().match(/[^\s@<>()]+@[^\s@<>()]+|https?:\/\/\S+/g) ?? []).map((a) => a.replace(/[.,;:!?]+$/, ''));

function inventsDetails(summary, message) {
  const known = new Set(numbers(message));
  const source = message.toLowerCase();
  return numbers(summary).some((n) => !known.has(n)) || addresses(summary).some((a) => !source.includes(a));
}

// The safe answer whenever there is no model decision to trust.
export function humanFallback(message, reason, { priority, summary, latency = 0 }) {
  return {
    id: message.id,
    message: message.raw,
    decision: {
      category: 'unclear',
      priority,
      summary,
      suggested_action: 'human_review',
      needs_human: true,
      confidence: 0,
    },
    issues: [],
    rules: null,
    contradictions: [],
    meta: { language: message.language, escalation_reasons: [reason], tokens: null, latency_ms: latency },
  };
}

export const unreadable = (message) =>
  humanFallback(message, 'unreadable', { priority: 'P2', summary: 'The message has no readable text.' });

// P1 because an unread message could be urgent.
export const failed = (message, reason, latency) =>
  humanFallback(message, reason, { priority: 'P1', summary: 'Could not be analyzed automatically.', latency });

// message comes from preprocess(). Errors from callModel are left to the caller.
export async function triage(message, callModel) {
  if (message.issues.includes('unreadable')) return unreadable(message);

  const { output, tokens, latency } = await callModel(message);

  let o;
  try {
    o = parseOutput(output);
  } catch {
    const result = failed(message, 'invalid_model_output', latency);
    result.meta.tokens = tokens;
    return result;
  }

  // The code, not the model, picks the main issue: the most urgent one.
  const issues = o.issues.toSorted((a, b) => a.priority.localeCompare(b.priority));
  const main = issues[0];
  const some = (check) => issues.some(check);
  const source = simplify(message.text);

  // Second opinion: the rules read the message on their own, then both decisions are compared.
  // The AI's decision is kept as it is. A person settles the disagreement.
  const rules = decideByRules(message.text);
  const contradictions = findContradictions(rules, { issues, flags: o.flags });

  const reasons = new Set([...message.issues, ...o.flags, ...rules.flags]);
  for (const { type } of contradictions) reasons.add(`${type}_contradiction`);
  if (issues.length > 1) reasons.add('multi_issue');
  if (o.confidence < MIN_CONFIDENCE) reasons.add('low_confidence');
  if (o.confidence < MIN_CONFIDENCE_TO_IGNORE && some((i) => i.category === 'spam' || i.suggested_action === 'no_action')) {
    reasons.add('not_sure_enough_to_ignore');
  }
  if (main.priority === 'P0') reasons.add('critical_priority');
  if (some((i) => i.category === 'unclear')) reasons.add('unclear_request');
  if (some((i) => i.suggested_action === 'human_review')) reasons.add('model_asked_for_human');
  if (some((i) => !i.evidence.trim() || !source.includes(simplify(i.evidence)))) reasons.add('evidence_not_in_message');
  if ([o, ...issues].some(({ summary }) => inventsDetails(summary, message.text))) reasons.add('possible_invented_detail');

  return {
    id: message.id,
    message: message.raw,
    decision: {
      category: main.category,
      priority: main.priority,
      summary: o.summary.trim(),
      suggested_action: main.suggested_action,
      needs_human: reasons.size > 0,
      confidence: o.confidence,
    },
    issues: issues.map(({ category, priority, summary, suggested_action, evidence }) => ({
      category,
      priority,
      summary: summary.trim(),
      suggested_action,
      evidence,
    })),
    rules,
    contradictions,
    meta: {
      language: /^[a-z]{3}$/.test(o.language) ? o.language : message.language,
      escalation_reasons: [...reasons],
      tokens,
      latency_ms: latency,
    },
  };
}
