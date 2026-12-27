import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from './app.js';

const output = JSON.stringify({
  language: 'eng', summary: 'Needs help.', flags: [], confidence: 0.9,
  issues: [{ evidence: 'help', category: 'technical', priority: 'P2', summary: 'Needs help.', suggested_action: 'investigate_bug' }],
});

async function start(t, callModel, runFile, sampleFile) {
  if (!runFile) {
    const dir = mkdtempSync(join(tmpdir(), 'triage-'));
    t.after(() => rmSync(dir, { recursive: true }));
    runFile = join(dir, 'run.json');
  }
  const server = createApp({ callModel, runFile, sampleFile, rpm: 60_000, retryMs: 1 }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const results = async () => (await fetch(`${url}/results`)).json();
  return {
    runFile,
    results,
    post: (body) =>
      fetch(`${url}/runs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
    async finished() {
      for (let i = 0; i < 200; i += 1) {
        const { run } = await results();
        if (!run.running) return run;
        await sleep(10);
      }
      assert.fail('run did not finish');
    },
  };
}

test('one failing message does not affect the others, and results survive a restart', async (t) => {
  const callModel = async ({ text }) => {
    if (text.includes('boom')) throw new Error('network down');
    return { output, tokens: 5 };
  };
  const api = await start(t, callModel);
  assert.equal((await api.post('["help", "boom", null]')).status, 202);
  const run = await api.finished();
  assert.equal(run.results.length, 3);
  assert.equal(run.results.filter((r) => r.decision.needs_human).length, 2);

  const restarted = await start(t, null, api.runFile);
  assert.deepEqual(await restarted.results(), { ready: false, is_sample: false, run });
});

test('shows the sample until the first run, and never changes the sample file', async (t) => {
  const first = await start(t, async () => ({ output, tokens: 5 }));
  await first.post('["help"]');
  const sample = await first.finished();
  const before = readFileSync(first.runFile, 'utf8');

  const clone = await start(t, async () => ({ output, tokens: 5 }), null, first.runFile);
  assert.deepEqual(await clone.results(), { ready: true, is_sample: true, run: sample });
  await clone.post('["help", "help"]');
  assert.equal((await clone.finished()).total, 2);
  assert.equal((await clone.results()).is_sample, false);
  assert.equal(readFileSync(first.runFile, 'utf8'), before);
});

test('waits as long as Google asks, then retries', async (t) => {
  const times = [];
  const api = await start(t, async () => {
    times.push(Date.now());
    if (times.length === 1) throw Object.assign(new Error('Rate limit: 5 per minute. Please retry in 0.1s'), { status: 429 });
    return { output, tokens: 5 };
  });
  await api.post('["help"]');
  const run = await api.finished();
  assert.equal(run.results[0].decision.needs_human, false);
  assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= 550, `waited ${times[1] - times[0]}ms`);
});

test('stops calling Gemini once the daily quota is gone', async (t) => {
  let calls = 0;
  const api = await start(t, async () => {
    calls += 1;
    throw Object.assign(new Error('Quota exceeded: requests per day'), { status: 429 });
  });
  await api.post(JSON.stringify(Array(20).fill('help')));
  const run = await api.finished();
  assert.equal(calls, 1);
  assert.equal(run.results.length, 20);
  assert.ok(run.results.every((r) => r.decision.needs_human));
  assert.match(run.error, /quota/);
});

test('rejects bad input, a second run, and a missing key', async (t) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const api = await start(t, async () => {
    await gate;
    return { output, tokens: 5 };
  });
  assert.equal((await api.post('[{')).status, 400);
  assert.equal((await api.post('[]')).status, 400);
  assert.equal((await api.post('["help"]')).status, 202);
  assert.equal((await api.post('["help"]')).status, 409);
  release();
  await api.finished();
  assert.equal((await (await start(t, null)).post('["help"]')).status, 503);
});
