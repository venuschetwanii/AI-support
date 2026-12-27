import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideByRules, findContradictions } from './rules.js';

const ai = (category, priority, suggested_action = 'human_review', flags = []) => ({
  issues: [{ category, priority, suggested_action }],
  flags,
});
const types = (text, decision) => findContradictions(decideByRules(text), decision).map((c) => c.type);

test('agreement is not a contradiction', () => {
  assert.deepEqual(types('I was charged twice', ai('billing', 'P1', 'review_billing')), []);
  assert.deepEqual(types('My account was hacked', ai('security', 'P0', 'escalate_security')), []);
});

test('rules stay silent when they know nothing', () => {
  assert.deepEqual(types('Please add dark mode', ai('feature_request', 'P3', 'log_feedback')), []);
  assert.deepEqual(types('Mein Konto wurde gesperrt', ai('account_access', 'P1', 'restore_account_access')), []);
});

test('danger filed as an order is both a category and a priority conflict', () => {
  assert.deepEqual(types('The charger burned my hand', ai('order_delivery', 'P2', 'check_order')), ['category', 'priority']);
});

test('a real customer cannot be thrown away as spam', () => {
  assert.deepEqual(types('Where is my refund', ai('spam', 'P3', 'no_action')), ['category']);
});

test('a question about a topic is fine', () => {
  assert.deepEqual(types('How long does delivery take?', ai('general_question', 'P3', 'reply_with_info')), []);
});

test('one matching issue is enough for a topic', () => {
  const decision = { issues: [ai('technical', 'P1').issues[0], ai('billing', 'P2').issues[0]], flags: [] };
  assert.deepEqual(types('The app crashes and I need a refund', decision), []);
});

test('missed flags and curly quotes are caught', () => {
  assert.deepEqual(types('Get me a manager', ai('complaint', 'P2')), ['flag']);
  assert.deepEqual(types('I can’t log in', ai('account_access', 'P3')), ['priority']);
});

test('a thank-you needs no action, a real problem does', () => {
  assert.deepEqual(types('Thanks for the quick delivery!', ai('general_question', 'P3', 'no_action')), []);
  assert.deepEqual(types('Hola', ai('complaint', 'P2', 'no_action')), ['action']);
});

test('an action that does not fit the decision is caught in any language', () => {
  assert.deepEqual(types('Hola', ai('billing', 'P2', 'no_action')), ['action']);
  assert.deepEqual(types('Hola', ai('technical', 'P0', 'reply_with_info')), ['action']);
});
