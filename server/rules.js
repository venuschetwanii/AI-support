// A second opinion that never sees the AI's answer. It reads only the customer's text, says what it is
// sure about, and stays silent otherwise. Word rules are English only; checkActions works in any language.

const RULES = [
  // must: the AI has to use one of these categories. at_least: the lowest urgency these words allow.
  { name: 'danger', must: ['safety'], at_least: 'P0',
    pattern: /\b(burn(ed|t) (my|me|his|her|our)|caught fire|on fire|smoking|electric shock|injur(y|ed|ies)|bleeding|hospital|suicid\w*|kill myself|end my life|exploded)\b/i },
  { name: 'security', must: ['security'], at_least: 'P1',
    pattern: /\b(hacked|hacker|stolen|fraud\w*|phishing|unauthori[sz]ed)\b/i },

  // topic: what the words are about. One match with the AI is enough.
  { name: 'double charge', topic: ['billing'], at_least: 'P1', pattern: /\bcharged\b.{0,20}\b(twice|two times|double)\b|\bdouble.charged\b/i },
  { name: 'locked out', topic: ['account_access'], at_least: 'P1',
    pattern: /\b(can'?t|cannot|can not|unable to) (log|sign|get) ?in\b|\blocked out\b|\baccount (is|was|got|has been) (locked|blocked)\b/i },
  { name: 'many people affected', topic: ['technical', 'account_access'], at_least: 'P1',
    pattern: /\b(none of|all of us|everyone|(whole|entire) (office|team|company))\b.{0,60}\b(load|access|work|down|log ?in|open)\b/i },
  { name: 'money', topic: ['billing', 'order_delivery'], pattern: /\b(refund\w*|invoices?|billed|charged|overcharged|subscription)\b/i },
  { name: 'order', topic: ['order_delivery', 'billing'], pattern: /\b(my|the|an) order\b|\border #?\d+|\b(parcel|package|delivery|shipment|tracking)\b/i },
  { name: 'malfunction', topic: ['technical', 'account_access'], pattern: /\b(crash(es|ed|ing)?|freez(es|ing)|bug|error)\b/i },

  // flag: a person is needed whatever the category is.
  { name: 'injection', flag: 'injection_attempt',
    pattern: /\b(ignore|disregard|forget)\b.{0,30}\b(instructions?|rules|prompt)\b|\bsystem prompt\b|\byou are now\b/i },
  { name: 'legal threat', flag: 'legal_or_safety', pattern: /\b(lawyers?|attorney|lawsuit|legal action|sue you|take you to court)\b/i },
  { name: 'asks for a person', flag: 'wants_human',
    pattern: /\b(speak|talk|get me|give me|connect me|transfer me|escalate|want|need)\b.{0,25}\b(manager|supervisor|human|real person)\b/i },
];

// These can fit any topic, or are already more careful than a topic word.
const FITS_ANY_TOPIC = ['general_question', 'feature_request', 'unclear', 'security', 'safety'];

// Which categories each specific action makes sense for.
const ACTION_FITS = {
  review_billing: ['billing', 'order_delivery', 'security'],
  restore_account_access: ['account_access', 'security'],
  investigate_bug: ['technical', 'account_access', 'security', 'safety'],
  check_order: ['order_delivery', 'billing', 'safety'],
  escalate_security: ['security'],
  no_action: ['spam', 'out_of_scope', 'unclear', 'general_question', 'feature_request', 'complaint'], // a thank-you needs none
};
const TOO_WEAK_FOR_P0 = ['reply_with_info', 'log_feedback'];

export function decideByRules(text) {
  const plain = text.replace(/[‘’]/g, "'");
  const matched = RULES.filter((rule) => rule.pattern.test(plain));
  return {
    matched: matched.map((rule) => rule.name),
    must: matched.flatMap((rule) => (rule.must ? [{ rule: rule.name, categories: rule.must }] : [])),
    topics: [...new Set(matched.flatMap((rule) => rule.topic ?? []))],
    at_least: matched.map((rule) => rule.at_least).filter(Boolean).sort()[0] ?? null,
    flags: matched.flatMap((rule) => rule.flag ?? []),
  };
}

function checkActions(issues) {
  return issues.flatMap(({ category, priority, suggested_action: action }) => {
    const fits = ACTION_FITS[action];
    if (fits && !fits.includes(category)) return [{ type: 'action', detail: `AI chose ${action} for ${category}` }];
    if (action === 'no_action' && priority !== 'P3') return [{ type: 'action', detail: `AI chose no_action for a ${priority}` }];
    if (priority === 'P0' && TOO_WEAK_FOR_P0.includes(action)) return [{ type: 'action', detail: `AI chose ${action} for a P0` }];
    return [];
  });
}

// ai: { issues, flags }, with issues sorted most urgent first.
export function findContradictions(rules, ai) {
  const categories = ai.issues.map((issue) => issue.category);
  const found = [];

  for (const { rule, categories: must } of rules.must) {
    if (!must.some((category) => categories.includes(category))) {
      found.push({ type: 'category', detail: `AI said ${categories.join(', ')}; rules say ${must.join(' or ')} (${rule})` });
    }
  }
  if (rules.topics.length > 0 && !categories.some((c) => rules.topics.includes(c) || FITS_ANY_TOPIC.includes(c))) {
    found.push({ type: 'category', detail: `AI said ${categories.join(', ')}; rules say ${rules.topics.join(' or ')}` });
  }
  // 'P0' < 'P1' as text, so a larger value is less urgent.
  if (rules.at_least && ai.issues[0].priority > rules.at_least) {
    found.push({ type: 'priority', detail: `AI said ${ai.issues[0].priority}; rules say at least ${rules.at_least}` });
  }
  for (const flag of rules.flags) {
    if (!ai.flags.includes(flag)) found.push({ type: 'flag', detail: `AI missed ${flag}` });
  }
  return [...found, ...checkActions(ai.issues)];
}
