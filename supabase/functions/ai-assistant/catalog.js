// Shared by the Edge Function and the on-device fallback. A category like
// "Phones and Accessories" is useful for retrieval but cannot identify a phone.
const handset = /^(?:smart)?ph[oe]nes?$/i;
const accessories = /\b(?:accessor(?:y|ies)|earbuds?|earphones?|headphones?|airpods?|cases?|covers?|protectors?|chargers?|cables?|stands?|mounts?|holders?|tripods?|straps?|adapters?|batter(?:y|ies)|power banks?|selfie sticks?)\b/i;
export function catalogIntent(tokens) {
  const phones = tokens.some(t => handset.test(t)) && !accessories.test(tokens.join(" "));
  const terms = phones ? tokens.filter(t => !handset.test(t) && t !== "mobile") : tokens;
  return { phones, terms, lookup: phones && !terms.length ? ["phone"] : terms };
}

export function matchingProducts(rows, intent) {
  const candidates = rows.map(row => {
    const title = String(row.title || "").toLowerCase();
    const tags = Array.isArray(row.tags) ? row.tags.join(" ").toLowerCase() : "";
    const identity = title + " " + tags;
    const coverage = intent.terms.filter(t => identity.includes(t)).length;
    return { row, title, identity, coverage };
  });
  if (intent.phones) {
    return candidates.filter(({row,title,identity,coverage}) =>
      coverage === intent.terms.length && !accessories.test(title) &&
      (/\b(?:smartphones?|mobile phones?|cell phones?|handsets?|iphones?|android phones?)\b/i.test(identity) ||
       (/phone/i.test(row.category || "") && !accessories.test(identity)))
    ).map(x => x.row);
  }
  // Prefer complete title/tag matches over category-only or partial matches.
  const complete = candidates.filter(x => x.coverage === intent.terms.length);
  return complete.length ? complete.map(x => x.row) : rows;
}

// A direct handset lookup must refresh cards even when the chat already
// contains a previous search. Leave budgets and compound requests to the model.
export function handsetLookup(message) {
  const match = message.trim().match(/^(?:please\s+)?(?:find|search(?: for)?|show(?: me)?|list)\s+(?:me\s+)?(?:some\s+)?([a-z0-9-]+)\s+(?:smart)?ph[oe]nes?[.!?]*$/i);
  if (!match || /^(?:my|all|the|any|best|cheap|new|latest|used|top|more|available|mobile|other|these|those|similar|budget|affordable|popular|good|expensive|cheapest|android|smart|your)$/i.test(match[1])) return null;
  return match[1] + " phones";
}
