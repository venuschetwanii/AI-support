import express from 'express';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseMessages } from '../client/src/parseMessages.js';
import { preprocess } from './preprocess.js';
import { failed, triage } from './triage.js';

const MAX_ATTEMPTS = 3;

// Errors that every later call would hit too, so the run stops calling Gemini.
function stopReason(error) {
  const detail = `${error.message} ${error.body ?? ''}`;
  if (error.status === 429 && /per ?day|daily/i.test(detail)) return 'Gemini daily quota is used up.';
  if ([401, 403].includes(error.status) || /api[_ ]key/i.test(detail)) return 'Gemini rejected the API key.';
  if (error.status === 404) return 'Gemini does not know this model. Check GEMINI_MODEL in .env.';
  return null;
}

// callModel is null when there is no API key.
export function createApp({ callModel, runFile, sampleFile, rpm, retryMs = 5000 }) {
  let run = null;
  if (existsSync(runFile)) {
    try {
      run = JSON.parse(readFileSync(runFile, 'utf8'));
      if (run.running) Object.assign(run, { running: false, error: 'The last run was interrupted by a restart.' });
    } catch (error) {
      console.error(`Ignoring unreadable ${runFile}: ${error.message}`);
      run = null;
    }
  }

  // Write then rename, so a crash cannot leave a half-written file.
  // A failed save must not stop the run: results stay in memory and the next save retries.
  function save() {
    try {
      writeFileSync(`${runFile}.tmp`, JSON.stringify(run, null, 2));
      renameSync(`${runFile}.tmp`, runFile);
      return true;
    } catch (error) {
      console.error(`Could not save results: ${error.message}`);
      return false;
    }
  }

  let nextCall = 0;

  // Every attempt, retries included, waits for its turn under the per-minute limit.
  async function callInTurn(message) {
    for (let attempt = 1; ; attempt += 1) {
      await sleep(Math.max(0, nextCall - Date.now()));
      nextCall = Date.now() + 60_000 / rpm;
      try {
        return await callModel(message);
      } catch (error) {
        console.error(`Gemini failed for message ${message.id}, attempt ${attempt}: ${error.body || error.message}`);
        const canRetry = !error.status || [408, 429].includes(error.status) || error.status >= 500;
        if (attempt === MAX_ATTEMPTS || !canRetry || stopReason(error)) throw error;
        const asked = /retry in ([\d.]+)s/i.exec(error.body || error.message);
        const wait = asked ? Math.min(Number(asked[1]) * 1000 + 500, 60_000) : retryMs * attempt;
        nextCall = Math.max(nextCall, Date.now() + wait);
      }
    }
  }

  // shortcut: one message at a time, run several at once if a higher rate limit makes this the slow part.
  async function analyzeAll(messages) {
    for (const item of messages) {
      const message = preprocess(item);
      let result;
      if (run.error && !message.issues.includes('unreadable')) {
        result = failed(message, 'ai_unavailable');
      } else {
        try {
          result = await triage(message, callInTurn);
        } catch (error) {
          run.error ??= stopReason(error);
          result = failed(message, 'ai_unavailable');
        }
      }
      run.results.push(result);
      save();
    }
  }

  // Until the first run on this computer, show the sample that ships with the repo.
  let isSample = false;
  if (!run && sampleFile && existsSync(sampleFile)) {
    run = JSON.parse(readFileSync(sampleFile, 'utf8'));
    isSample = true;
  }

  const app = express();
  app.disable('x-powered-by');

  app.get('/api/results', (req, res) => {
    res.json({ ready: Boolean(callModel), is_sample: isSample, run });
  });

  // The body is the same JSON the user pasted, checked by the same parser as the screen.
  app.post('/api/runs', express.text({ type: 'application/json', limit: '6mb' }), (req, res) => {
    if (!callModel) return res.status(503).json({ error: 'Add GEMINI_API_KEY to .env and restart.' });
    if (run?.running) return res.status(409).json({ error: 'A run is already in progress.' });
    let messages;
    try {
      messages = parseMessages(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    isSample = false;
    run = { running: true, error: null, started_at: new Date().toISOString(), total: messages.length, results: [] };
    save();
    analyzeAll(messages)
      .catch((error) => {
        console.error(error);
        run.error = 'The run stopped unexpectedly.';
      })
      .finally(() => {
        run.running = false;
        if (!save()) run.error ??= 'Results could not be saved and will be lost on restart.';
      });
    res.status(202).json({ ready: true, is_sample: false, run });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error(error.message);
    const status = error.status ?? 500;
    res.status(status).json({ error: status === 413 ? 'The input is too large.' : 'The request failed.' });
  });
  return app;
}
