import assert from 'node:assert/strict';
import { test } from 'node:test';
import { score } from './eval.js';

test('counts agreement, missed escalations and unscored labels', () => {
  const label = (id, needs_human) => ({ id, category: 'billing', priority: 'P1', needs_human });
  const result = (id, category) => ({
    id, message: 'x', decision: { category, priority: 'P1', needs_human: false }, meta: { escalation_reasons: [] },
  });
  const s = score([label('a', false), label('b', true), label('c', false)], [result('b', 'technical'), result('a', 'billing')]);
  assert.equal(s.total, 2);
  assert.deepEqual([s.category, s.priority, s.needs_human, s.all_three], [1, 2, 1, 1]);
  assert.deepEqual(s.missed_escalations, ['b']);
  assert.deepEqual(s.missing, ['c']);
});
