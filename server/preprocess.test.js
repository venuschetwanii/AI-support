import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CHARS, preprocess } from './preprocess.js';

const run = (text) => preprocess({ id: '1', text });

test('cleans encoding noise but keeps tone', () => {
  assert.equal(run('I&#39;m   LOCKED\u200b out!!! 🙄\u202e').text, "I'm LOCKED out!!! 🙄");
  assert.equal(run('a\t\tb\r\n\r\n\r\n\r\nc').text, 'a b\n\nc');
});

test('keeps joined emoji and Hindi intact', () => {
  assert.equal(run('ok 👨‍👩‍👧').text, 'ok 👨‍👩‍👧');
  assert.equal(run('मेरा भुगतान क्‍या हुआ').text, 'मेरा भुगतान क्‍या हुआ');
});

test('marks input with nothing to read', () => {
  for (const text of [null, '', '???', '😀😀', '\u200b']) assert.deepEqual(run(text).issues, ['unreadable']);
});

test('cuts and marks very long text', () => {
  const result = run('a'.repeat(MAX_CHARS + 1));
  assert.equal(result.text.length, MAX_CHARS);
  assert.deepEqual(result.issues, ['truncated']);
});

test('tags language, or says unknown when too short', () => {
  assert.equal(run('No puedo entrar en mi cuenta desde ayer. El enlace para cambiar la contraseña no llega.').language, 'spa');
  assert.equal(run("This is the THIRD time I've been charged twice for the same month.").language, 'eng');
  for (const text of ['pls help', 'No puedo entrar en mi cuenta desde ayer.']) assert.equal(run(text).language, 'unknown');
});
