/**
 * highlights.mjs — the four key figures in the 2x2 grid on the home page,
 * computed from data/*.json at build time so they can never drift from the
 * lists they summarise. Shared by build-prerender.mjs (the grid),
 * build-llms.mjs and check-ai-sync.mjs.
 *
 * Counting rules (decided with the site owner, 2026-12-26):
 *   1. Published journal papers with the owner as first author ("(=)" counts).
 *   2. Best Paper Awards at conferences, for first-author papers only.
 *   3. First-author conference papers, international plus domestic.
 *   4. Prize money and travel grants with a recorded `amount`, in USD, rounded
 *      down to $100 ("+"). Scholarships carry no amount and are not in it.
 *      Amounts in another currency need an `amount_usd` next to them,
 *      converted once at the ECB rate of the award month, so the total does
 *      not move with the exchange rate.
 */
const OWNER = 'Y.-S. Lee';

function isFirstAuthor(p) {
  const owner = p.highlight_author || OWNER;
  const list = String(p.authors || '').split(/,\s*(?:and\s+)?|\s+and\s+/).map(s => s.trim());
  const i = list.findIndex(a => a.replace(/\(=\)|\*/g, '').trim() === owner);
  return i === 0 || (i > 0 && /\(=\)/.test(list[i]));
}

function toUSD(it) {
  if (typeof it.amount_usd === 'number') return it.amount_usd;
  const m = String(it.amount || '').match(/^\$([\d,]+(?:\.\d+)?)\s*USD$/);
  if (m) return Number(m[1].replace(/,/g, ''));
  throw new Error(`highlights: "${it.title}" (${it.venue}) has amount "${it.amount}" but no amount_usd in data/awards.json`);
}

/** `extra` continues the note where there is room for it (hidden on phones).
 *  @returns {{value: string, label: string, note: string, extra: string, href: string}[]} */
export function computeHighlights(pubs, awardsData) {
  const groups = awardsData?.awards || [];
  const journals = (pubs?.international_journals?.published || []).filter(isFirstAuthor);
  const best = groups.filter(g => /^Conference Awards/.test(g.category)).flatMap(g => g.items || [])
    .filter(it => /^Best (Student )?Paper Award/.test(it.title) && (it.tags || []).includes('1st Author'));
  const intl = (pubs?.international_conferences || []).filter(isFirstAuthor);
  const dom = (pubs?.domestic_conferences || []).filter(isFirstAuthor);
  const total = groups.flatMap(g => g.items || []).filter(it => it.amount).reduce((sum, it) => sum + toUSD(it), 0);

  return [
    { value: String(journals.length), label: 'Journal Papers', note: '1st author', extra: '',
      href: 'academics.html?tab=international_journals#publications' },
    { value: String(best.length), label: 'Best Paper Awards', note: '1st author', extra: '',
      href: 'academics.html#awards' },
    { value: String(intl.length + dom.length), label: 'Conference Papers', note: '1st author', extra: ` · ${intl.length} int’l, ${dom.length} domestic`,
      href: 'academics.html?tab=international_conferences#publications' },
    { value: `$${(Math.floor(total / 100) / 10).toFixed(1)}K+`, label: 'Prizes & Grants', note: 'total in USD', extra: '',
      href: 'academics.html#awards' },
  ];
}
