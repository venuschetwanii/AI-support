export const MAX_MESSAGES = 200;

// Turns pasted or uploaded JSON into [{ id, text }]. Throws an Error with a user-facing message.
// An unreadable item keeps its place with text: null, so it can go to a human instead of vanishing.
export function parseMessages(json) {
  let items;
  try {
    items = JSON.parse(json);
  } catch (error) {
    throw new Error(`This is not valid JSON. ${error.message}`);
  }
  if (!Array.isArray(items)) {
    throw new Error('Expected a JSON list, like [{ "id": "1", "text": "..." }] or ["...", "..."].');
  }
  if (items.length === 0) throw new Error('The list is empty. Add at least one message.');
  if (items.length > MAX_MESSAGES) {
    throw new Error(`Too many messages: ${items.length}. The limit is ${MAX_MESSAGES} per run.`);
  }

  const givenIds = items.map((item) =>
    ['string', 'number'].includes(typeof item?.id) ? String(item.id).trim() : '',
  );
  const reserved = new Set(givenIds);
  const used = new Set();
  let next = 1;

  const messages = items.map((item, index) => {
    let id = givenIds[index];
    if (!id || used.has(id)) {
      while (reserved.has(`msg-${next}`)) next += 1;
      id = `msg-${next}`;
      next += 1;
    }
    used.add(id);
    const text = typeof item === 'string' ? item : (item?.text ?? item?.message);
    return { id, text: typeof text === 'string' && text.trim() ? text : null };
  });
  if (messages.every((m) => m.text === null)) {
    throw new Error('No message text found. Each item needs a "text" field, like { "id": "1", "text": "..." }.');
  }
  return messages;
}
