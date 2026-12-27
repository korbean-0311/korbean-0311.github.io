/**
 * cv-blocks.mjs — the CV's lists, written from data/*.json in the exact LaTeX
 * of the owner's Overleaf template (\resumeItem lines, blue award notes, …).
 *
 * The CV source itself is private (outside this repository); between
 * `% <data:KEY>` and `% </data:KEY>` comment lines it holds what this module
 * returns, and scripts/build-cv.mjs keeps those blocks in step. The template's
 * structure, the hand-written sections and the commented-out drafts are never
 * touched.
 *
 * Decided with the site owner, 2026-12-19: publications (journals,
 * international and domestic conferences), awards (five groups),
 * scholarships, reviewer activities, patents, teaching and coursework come from the site
 * data; author roles are kept in the data but shown only in the CV (prize
 * amounts are on the site too since 2026-12-27); "Republic of Korea"; corresponding (*) and co-first (=) marks as on
 * the site.
 */

import crypto from 'node:crypto';
import { RESEARCH_KEYWORDS } from './site-map.mjs';

const SUB = '₀₁₂₃₄₅₆₇₈₉';

// Plain text -> LaTeX, in the template's own conventions (ranges with "-").
export function tex(s) {
  return String(s ?? '')
    .replace(/\u200B/g, '')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\^{}')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/×/g, '$\\times$')
    .replace(new RegExp(`[${SUB}]+`, 'g'), m => `$_{${[...m].map(c => SUB.indexOf(c)).join('')}}$`);
}

// The owner's name in bold and underlined, with any (=) inside; others plain.
function authors(s) {
  return tex(s).replace(/Y\.-S\. Lee(\(=\))?/g, (m, eq) => `\\textbf{\\uline{Y.-S. Lee${eq || ''}}}`);
}

const blueNote = label => `\\textbf{\\textcolor{blue}{\\textit{(${tex(label)})}}}`;
const MONTH = /^(.*?),\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s.*)$/;

function journalItem(p) {
  const details = /^Early Access\b/i.test(p.details || '')
    ? `\\textit{Early Access}${p.details.replace(/^Early Access/i, '') ? tex(p.details.replace(/^Early Access/i, '')) : ''}`
    : tex(p.details || '');
  return `      \\resumeItem{[${p.number}] ${authors(p.authors)}, \`\`${tex(p.title)},'' {\\it{${tex(p.venue)}}}, ${details}.}`;
}

function confItem(p) {
  const m = String(p.details || '').match(MONTH);
  const place = m ? `, ${tex(m[1])}` : '';
  const when = m ? m[2] : (p.details || '');
  const accepted = (p.notes || []).some(n => /^accepted$/i.test(n.label));
  const notes = (p.notes || []).filter(n => !/^accepted$/i.test(n.label)).map(n => ' ' + blueNote(n.label)).join('');
  return `      \\resumeItem{[${p.number}] ${authors(p.authors)}, \`\`${tex(p.title)},'' {\\it{${tex(p.venue)}${place}}}, ${tex(when)}${accepted ? ', accepted' : ''}.${notes}}`;
}

function domesticItem(p) {
  const notes = (p.notes || []).map(n => ' ' + blueNote(n.label)).join('');
  return `      \\resumeItem{[${p.number}] ${authors(p.authors)}, \`\`${tex(p.title)},'' \\textit{${tex(p.venue)}}, ${tex(p.details)}.${notes}}`;
}

// "IEEE … (WPTCE 2026)" -> "IEEE WPTCE 2026"; "… (ISAP 2024)" -> "ISAP 2024";
// "2026 KIEES Winter Conference" -> "KIEES Winter Conference 2026".
function shortVenue(v) {
  const s = String(v || '').replace(/\u200B/g, '').trim();
  const m = s.match(/\(([^()]+)\)\s*$/);
  if (m) return /^IEEE\b/.test(s) ? `IEEE ${m[1]}` : m[1];
  const y = s.match(/^(\d{4})\s+(.*)$/);
  return y ? `${y[2]} ${y[1]}` : s;
}
const role = it => ((it.tags || []).includes('1st Author') ? '\\uline{(First author)}' : `(${tex(it.role || 'Co-author')})`);

const AWARD_GROUPS = {
  'Conference Awards (International)': ['awards-intl', it =>
    `    \\resumeItem{\\textit{${tex(shortVenue(it.venue))}}, \\textbf{\\textcolor{black}{\\textit{${tex(it.title)}}}} \\textbf{\\textcolor{blue}{\\textit{(${tex([it.highlight, it.amount].filter(Boolean).join(', '))}),}}} ${role(it)}, ${tex(it.date)}.}`],
  'Conference Awards (Domestic)': ['awards-domestic', it =>
    `    \\resumeItem{\\textit{${tex(shortVenue(it.venue))}}, \\textbf{\\textcolor{black}{\\textit{${tex(it.title)}}}} \\textbf{\\textcolor{blue}{\\textit{(${tex([it.highlight, it.amount].filter(Boolean).join(', '))}),}}} ${role(it)}, ${tex(it.date)}.}`],
  'Conference Grants & Travel': ['awards-grants', it =>
    `    \\resumeItem{\\textit{${tex(shortVenue(it.venue))}}, \\textbf{\\textcolor{black}{\\textit{${tex(it.title)}${it.amount ? ` (${tex(it.amount)})` : ''},}}} ${tex(it.date)}.}`],
  'Student Paper Competitions': ['awards-competitions', it =>
    `    \\resumeItem{\\textit{${tex(it.venue)}}, \\textbf{\\textcolor{black}{\\textit{${tex(it.title)},}}} ${role(it)}, ${tex(it.date)}.}`],
  'Invited Papers': ['awards-invited', it =>
    `    \\resumeItem{\\textit{${tex(it.venue)}}, \\textbf{\\textcolor{black}{\\textit{${tex(it.title)},}}} ${tex(it.date)}.}`],
  'Scholarships & Fellowships': ['scholarships', it =>
    `    \\resumeItem{\\textbf{\\textit{${tex(it.title)},}} ${tex(it.venue)} (${tex(it.date)})}`],
};

function patentItem(p) {
  const inv = tex(p.inventors || '').replace(/Y\.-S\. Lee/g, '\\textbf{Y.-S. Lee}');
  return [
    `\\resumeItem{[${p.number}] (${tex(p.country || 'Korea')} Patent) ${tex(p.title)}`,
    '\\begin{itemize}',
    `\\item{Inventors: ${inv}}`,
    p.patent_no ? `\\item{Patent No.: ${tex(p.patent_no)}}` : null,
    p.granted_date ? `\\item{Granted date: ${tex(p.granted_date)}}` : null,
    // the template keeps the KIPRIS link commented out; so does this
    p.link ? `% \\item{\\href{${p.link}}{doi link}}` : null,
    '\\end{itemize}',
    '}',
  ].filter(Boolean).join('\n');
}

/** data = { publications, awards, others } -> { key: latex } */
export function cvBlocks(data) {
  const pubs = data.publications;
  const out = {
    journals: (pubs.international_journals?.published || []).map(journalItem).join('\n\n'),
    'intl-conferences': (pubs.international_conferences || []).map(confItem).join('\n\n'),
    'domestic-conferences': (pubs.domestic_conferences || []).map(domesticItem).join('\n\n'),
    reviewer: (data.others.reviewer || []).map(r => {
      const years = String(r.year || '').split(/,\s*/).filter(Boolean).sort().reverse().join(', ');
      return `    \\resumeItem{\\textit{${tex(r.full)} (${tex(r.name.replace(/^IEEE\s+/, ''))})}: ${tex(years)}.}`;
    }).join('\n'),
    // Wrapped in a label-less list: the template's bare \resumeItem here was a
    // "Lonely \item" error that Overleaf only got past in nonstop mode.
    patents: ['\\resumeHeadingListStart{}', ...(pubs.patents || []).map(patentItem), '\\resumeHeadingListEnd{}'].join('\n'),
    // About me: the same research interests as the home page and the AI docs.
    'research-interests': `     - Research interests: \\textit{${tex(RESEARCH_KEYWORDS.slice(0, -1).join(', '))}, and ${tex(RESEARCH_KEYWORDS[RESEARCH_KEYWORDS.length - 1])}.}`,
    // Inside the template's three columns: undergraduate courses first, then
    // graduate ones marked " *" (the template's legend says so).
    coursework: ['Undergraduate', 'Graduate'].flatMap(school =>
      ((data.others.coursework || []).find(g => g.school === school)?.courses || []).map(c =>
        `    \\item ${tex(c.name)}${c.note ? ` (${tex(c.note)})` : ''}${school === 'Graduate' ? ' *' : ''}`)).join('\n'),
    teaching: (data.others.ta || []).map(t =>
      `    \\resumeItem{${tex(t.term)}, \\textit{${tex(t.course)},} ${tex(t.institution || 'Seoul National Univ.')} (${tex(t.code)})}`).join('\n'),
  };
  for (const g of data.awards.awards || []) {
    const spec = AWARD_GROUPS[g.category];
    if (!spec) throw new Error(`cv-blocks: no CV place for award category "${g.category}"`);
    out[spec[0]] = (g.items || []).map(spec[1]).join('\n');
  }
  return out;
}

// One fingerprint of everything the CV takes from the data: build-cv.mjs
// records it next to the PDF, and check-ai-sync.mjs compares it with the data.
export const cvHash = blocks => crypto.createHash('sha1').update(JSON.stringify(blocks)).digest('hex').slice(0, 12);
