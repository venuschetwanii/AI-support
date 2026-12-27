import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MAX_MESSAGES, parseMessages } from './parseMessages.js';

const parse = (value) => parseMessages(JSON.stringify(value));

test('accepts objects and plain strings', () => {
  assert.deepEqual(parse([{ id: 7, text: 'Hi' }, 'Hello']), [
    { id: '7', text: 'Hi' },
    { id: 'msg-1', text: 'Hello' },
  ]);
});

test('accepts "message" as the field name', () => {
  assert.deepEqual(parse([{ id: 1, message: 'Hi' }]), [{ id: '1', text: 'Hi' }]);
});

test('keeps bad items as null text instead of dropping them', () => {
  const result = parse([null, 42, {}, { text: '  ' }, 'ok']);
  assert.deepEqual(result.map((m) => m.text), [null, null, null, null, 'ok']);
});

test('ids are always unique, and generated ids never take a given one', () => {
  const ids = parse(['a', { id: 'msg-1', text: 'b' }, { id: 'msg-1', text: 'c' }]).map((m) => m.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(ids[1], 'msg-1');
});

test('rejects input that cannot be run', () => {
  assert.throws(() => parseMessages('[{"text": "oops"'), /not valid JSON/);
  assert.throws(() => parse({ text: 'hi' }), /Expected a JSON list/);
  assert.throws(() => parse([]), /empty/);
  assert.throws(() => parse([{ id: 1, body: 'hi' }, { id: 2 }]), /No message text found/);
  assert.throws(() => parse(Array(MAX_MESSAGES + 1).fill('x')), /Too many/);
});

test('the bundled example is valid', () => {
  const example = parseMessages(readFileSync(new URL('../../data/example.json', import.meta.url), 'utf8'));
  assert.equal(example.length, 5);
  assert.ok(example.every((m) => m.text));
});
