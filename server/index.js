import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createGemini } from './gemini.js';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const { GEMINI_API_KEY, GEMINI_MODEL, GEMINI_RPM, PORT } = process.env;

const rpm = Number(GEMINI_RPM || 5);
if (!(rpm > 0)) throw new Error('GEMINI_RPM must be a number above 0.');

const app = createApp({
  callModel: GEMINI_API_KEY
    ? createGemini({ apiKey: GEMINI_API_KEY, model: GEMINI_MODEL || 'gemini-3.5-flash-lite' })
    : null,
  runFile: path('../data/latest-run.json'),
  sampleFile: path('../data/sample-results.json'),
  rpm,
});
app.use(express.static(path('../client/dist')));

// Localhost only: there is no login, and every run spends your Gemini quota.
const port = Number(PORT || 3000);
app.listen(port, '127.0.0.1', (error) => {
  if (error) throw error;
  console.log(`Open http://localhost:${port}`);
  if (!GEMINI_API_KEY) console.log('No GEMINI_API_KEY in .env, so Analyze is disabled.');
});
