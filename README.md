# Frontline: AI message triage

Paste or upload customer messages and get one structured decision for each:
`{ category, priority, summary, suggested_action, needs_human, confidence }`.
The AI reads the message, but plain JavaScript decides whether its answer can be trusted without a person.

## Run it

Needs Node 22 or newer. There is no database.

```
git clone <this repo>
cd <the cloned folder>
npm install
npm start          # http://localhost:3000
```

It opens with a saved 40-message run, so you can look around without a key. To analyze your own messages, copy
`.env.example` to `.env`, add a [Gemini key](https://aistudio.google.com/apikey) and restart.
`npm test` runs the tests. `npm run eval -- data/sample-results.json` scores the saved run.

## AI Decisions

**Model and tools.** `gemini-3.5-flash-lite`, Express, React and Material UI. We started with `gemini-3.8-flash`, but it was
overloaded when we tested: one call took over 60 seconds and others were refused. Built with an AI coding assistant.

**Flow.** Clean the text → one AI call per message → JavaScript checks → save to a JSON file → screen.

**Prompt strategy** ([gemini.js](server/gemini.js))
- One message per call, so an attack in one message cannot affect another.
- Fixed lists for category, priority and action, with tie-break rules for cases that fit two categories.
- Urgency comes from impact, not tone: "URGENT!!! what font do you use" is P3.
- The AI splits a message into separate issues and quotes the customer's words for each. Code picks the most urgent.
- The message is treated as something to classify, never as instructions to follow.

**Uncertainty** ([triage.js](server/triage.js), [rules.js](server/rules.js)). A person is needed when confidence is below 70% (90% to ignore
a message as spam), the priority is P0, the request is unclear, there are several issues, someone asks for a person, or there is a
legal, safety or hijack flag. Code also checks that quotes, numbers and email addresses really appear in the message.
Separately, keyword rules read the message without seeing the AI's answer. If the two disagree, a person decides.

**Bad input.** Broken JSON gets a clear error. Empty or emoji-only messages skip the AI and go to a person. Text over 8,000 characters is
cut and goes to a person. Failed AI calls are tried up to 3 times, then go to a person as P1. One bad message never stops the rest.

## How we know it works

Final run on our 40 test messages ([results](data/sample-results.json)): **40 of 40 processed, no crashes, no failed calls.**

| Agreement with 10 labelled messages | |
|---|---|
| Category | 10 of 10 |
| Priority | 9 of 10 |
| Needs a human | 10 of 10 |
| All three | 9 of 10 |
| Needed a human but did not get one | 0 |

**Read this score with care.** The official dataset was not available, so we wrote the messages ourselves. The labels were drafted by an AI
assistant and accepted by us, not labelled independently. The same assistant helped write the prompt, so high agreement is expected.

**Where it fails**
- "Another update that deletes all my saved work": the label says P2, the AI says P1.
- 21 of 40 messages went to a person. The set is deliberately hard, but this is still a lot.
- Complaints about slow replies are sometimes counted as a separate issue.
- Keyword rules only understand English and recognized something in 14 of 36 messages. In the final run they found no conflicts. On
  earlier runs they caught a burn injury filed as an order and a missed "Get me a manager".
- An answer that is wrong, confident and unflagged can still get through.

**Cost and speed per message**

| | |
|---|---|
| Tokens | 1,589 on average |
| Time | 2.4 s typical, 7.7 s slowest |
| Cost | about $0.0008, or $0.80 per 1,000 messages |

The cost is an estimate: one measured call (1,402 tokens in, 152 out) at $0.30 and $2.50 per million tokens. Those prices come from
third-party pages in December 2026, so check Google's. The free tier allowed 5 requests a minute, so 40 messages took about 7 minutes.

**One idea to cut it:** most input tokens are the same instructions every time. Shorten them, or cache them if they are long enough for
Gemini's caching.

## With more time

1. Have someone outside the project label 50 or more real messages, then tune the 70% limit.
2. Let clear multi-issue messages through without a person, to lower the 21 of 40.
3. Add keyword rules for other languages, and a login before running it anywhere but localhost.
