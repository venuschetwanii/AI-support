// Compares a finished run with data/labels.json. Usage: npm run eval [-- path/to/run.json]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FIELDS = ['category', 'priority', 'needs_human'];

export function score(labels, results) {
  const byId = new Map(results.map((result) => [result.id, result]));
  const missing = labels.filter((label) => !byId.has(label.id)).map((label) => label.id);
  const pairs = labels.filter((label) => byId.has(label.id)).map((label) => ({ label, result: byId.get(label.id) }));
  const agree = (field) => pairs.filter(({ label, result }) => label[field] === result.decision[field]).length;
  return {
    total: pairs.length,
    missing,
    ...Object.fromEntries(FIELDS.map((field) => [field, agree(field)])),
    all_three: pairs.filter(({ label, result }) => FIELDS.every((f) => label[f] === result.decision[f])).length,
    // The dangerous mistake: a person was needed and the system carried on alone.
    missed_escalations: pairs.filter(({ label, result }) => label.needs_human && !result.decision.needs_human).map(({ label }) => label.id),
    differences: pairs.flatMap(({ label, result }) =>
      FIELDS.filter((f) => label[f] !== result.decision[f]).map((f) => ({
        id: label.id, field: f, label: label[f], system: result.decision[f],
        reasons: result.meta.escalation_reasons, message: result.message,
      }))),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const { source, labels } = read(new URL('../data/labels.json', import.meta.url));
  const run = read(process.argv[2] ?? new URL('../data/latest-run.json', import.meta.url));
  if (run.running) console.log('Warning: this run is not finished.');
  const s = score(labels, run.results);
  if (s.missing.length) console.log(`Not in this run, so not scored: ${s.missing.join(', ')}`);
  for (const field of [...FIELDS, 'all_three']) console.log(`${field}: ${s[field]} of ${s.total}`);
  console.log(`missed escalations: ${s.missed_escalations.join(', ') || 'none'}`);
  for (const d of s.differences) {
    console.log(`  ${d.id} ${d.field}: label ${d.label}, system ${d.system} [${d.reasons.join(', ')}] "${String(d.message).slice(0, 60)}"`);
  }
  console.log(`Labels: ${source}`);
}
