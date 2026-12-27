import { franc } from 'franc';

export const MAX_CHARS = 8000;

// Without this list franc labels plain English as Scots. Under 50 characters it guesses badly
// (Spanish as Portuguese), so it says unknown. Gemini makes the final call either way.
const LANGUAGES = [
  'eng', 'spa', 'fra', 'deu', 'por', 'ita', 'nld', 'pol', 'tur', 'rus', 'ukr',
  'arb', 'hin', 'ben', 'urd', 'ind', 'vie', 'cmn', 'jpn', 'kor',
];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (match, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

export function normalize(text) {
  return decodeEntities(text)
    .toWellFormed()
    .normalize('NFC')
    .replace(/[^\S\n]+/g, ' ')
    // Control and invisible characters. U+200C and U+200D stay: emoji, Hindi and Persian need them.
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu, '')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Tone stays untouched on purpose: no lowercasing, spell-fixing, translating or emoji removal.
export function preprocess({ id, text: raw }) {
  let text = typeof raw === 'string' ? normalize(raw) : '';
  const issues = [];
  if (!/[\p{L}\p{N}]/u.test(text)) issues.push('unreadable');
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS).toWellFormed();
    issues.push('truncated');
  }
  const detected = franc(text, { only: LANGUAGES, minLength: 50 });
  return { id, raw, text, language: detected === 'und' ? 'unknown' : detected, issues };
}
