#!/usr/bin/env node
/**
 * check-ai-sync.mjs — fails (exit 1) if the AI-facing files no longer say
 * what the pages say.
 *
 * Every file it looks at is generated — llms-full.txt, llms.txt, the Site
 * guide <nav> / <noscript> notes and the hidden <h1> on the pages, the
 * Academics dropdown list in js/main.js, the Person structured data of the
 * home page and sitemap.xml — so what this guards is the
 * generators themselves: a markup change that a parser no longer reads
 * correctly would otherwise go unnoticed. It re-derives each fact with its
 * own patterns rather than importing the generators' code.
 *
 * Run after both builds:
 *   node scripts/build-prerender.mjs && node scripts/build-llms.mjs && node scripts/check-ai-sync.mjs
 * CI runs it last (.github/workflows/build-llms.yml); a mismatch turns the run
 * red and GitHub emails the repository owner.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computePubStats } from './lib/pub-stats.mjs';
import { computeHighlights } from './lib/highlights.mjs';
import { cvBlocks, cvHash } from './lib/cv-blocks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const json = f => JSON.parse(read(path.join('data', f)));

const home = read('index.html'), acad = read('academics.html'), contact = read('contact.html'), cvPage = read('cv.html');
const full = read('llms-full.txt'), llms = read('llms.txt'), mainJS = read('js/main.js');

const text = html => String(html)
  .replace(/<svg[\s\S]*?<\/svg>/g, '')
  .replace(/<br\s*\/?>/g, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ').trim();

const problems = [];
let checks = 0;
function expect(ok, where, what) {
  checks++;
  if (!ok) problems.push(`${where}: ${what}`);
}

// ---- 1. Home: About me, profile card ---------------------------------------
const about = (home.match(/<section class="about"[^>]*>([\s\S]*?)<\/section>/) || [])[1] || '';
expect(about, 'index.html', 'About-me section not found');
const aboutHeading = text((about.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
expect(full.includes(`## ${aboutHeading}\n`), 'llms-full.txt', `missing heading "## ${aboutHeading}"`);
for (const m of about.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
  const p = text(m[1]);
  expect(full.includes(p), 'llms-full.txt', `About-me paragraph differs from the page: "${p.slice(0, 70)}…"`);
}
for (const m of about.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
  expect(full.includes(`- ${text(m[1])}`), 'llms-full.txt', `research topic missing: "${text(m[1])}"`);
}
const links = (home.match(/<ul class="profile__links">([\s\S]*?)<\/ul>/) || [])[1] || '';
for (const m of links.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
  expect(full.includes(`- ${text(m[2])}: ${text(m[1])}`), 'llms-full.txt', `profile link missing: ${text(m[2])}`);
}

// ---- 2. Contact page ----------------------------------------------------------
for (const m of contact.matchAll(/<span class="contact-info__label">([^<]+)<\/span>\s*<span class="contact-info__value">([\s\S]*?)<\/span>\s*<\/div>/g)) {
  const label = m[1].trim();
  if (label === 'Email') continue;                 // deliberately left out of llms-full
  const href = (m[2].match(/<a href="([^"]+)"/) || [])[1];
  const needle = label === 'Location' ? text(m[2]) : text(href || m[2]);
  expect(full.includes(needle), 'llms-full.txt', `contact "${label}" differs from contact.html`);
}

// ---- 3. JSON-driven content is all there ------------------------------------
const pubs = json('publications.json');
const papers = [
  ...(pubs.international_journals?.under_review || []),
  ...(pubs.international_journals?.published || []),
  ...(pubs.international_conferences || []),
  ...(pubs.domestic_conferences || []),
];
for (const p of papers) {
  expect(full.includes(p.title), 'llms-full.txt', `paper missing: "${p.title.slice(0, 60)}"`);
  if (p.details) expect(full.includes(p.details), 'llms-full.txt', `details differ for "${p.title.slice(0, 40)}": ${p.details}`);
  if (p.doi) expect(full.includes(p.doi.replace(/^https?:\/\/doi\.org\//, '')), 'llms-full.txt', `DOI missing for "${p.title.slice(0, 40)}"`);
}
for (const p of pubs.patents || []) expect(full.includes(p.title), 'llms-full.txt', `patent missing: "${p.title.slice(0, 60)}"`);
for (const h of computeHighlights(pubs, json('awards.json'))) {
  expect(full.includes(`- ${h.label}: ${h.value} (`), 'llms-full.txt', `highlight differs: ${h.label} ${h.value}`);
  expect(home.includes(`<span class="highlight__value">${h.value}</span>`), 'index.html', `highlight differs: ${h.label} ${h.value}`);
}
for (const it of json('awards.json').awards.flatMap(g => g.items || []).filter(it => it.amount)) {
  expect(full.includes(it.amount), 'llms-full.txt', `prize amount missing: ${it.amount} (${it.title})`);
  expect(acad.includes(it.amount), 'academics.html', `prize amount missing: ${it.amount} (${it.title})`);
}
for (const n of json('news.json').news || []) expect(full.includes(n.date), 'llms-full.txt', `news item missing: ${n.date}`);
if (fs.existsSync(path.join(ROOT, 'data', 'press.json'))) {
  for (const p of json('press.json').press || []) expect(full.includes(p.title), 'llms-full.txt', `press item missing: "${p.title.slice(0, 50)}"`);
}
for (const t of JSON.stringify(json('awards.json')).matchAll(/"title":"((?:[^"\\]|\\.)*)"/g)) {
  const title = JSON.parse(`"${t[1]}"`);
  expect(full.includes(title), 'llms-full.txt', `award missing: "${title}"`);
}
for (const e of json('education.json')) expect(full.includes(e.school), 'llms-full.txt', `education missing: ${e.school}`);

const lineage = fs.existsSync(path.join(ROOT, 'data', 'genealogy.json')) ? json('genealogy.json') : { nodes: [] };
for (const n of lineage.nodes || []) {
  if (!n.link) continue;
  const href = n.link.replace(/&/g, '&amp;');
  expect(acad.includes(`<a class="gen-link" href="${href}"`), 'academics.html', `genealogy card for ${n.name} is not linked`);
  expect(full.includes(`- ${n.name}: ${n.link}`), 'llms-full.txt', `genealogy profile link missing for ${n.name}`);
}

const stats = computePubStats(pubs);
if (stats.rows.length) {
  const shown = acad.match(/<tfoot>[\s\S]*?<td>(\d+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td>/);
  expect(shown && +shown[3] === stats.total.total, 'academics.html', 'journal summary table total differs from the data');
  expect(full.includes(`- Total: ${stats.total.total} paper`), 'llms-full.txt', 'journal summary total differs from the data');
}

// ---- 4. Section names everywhere they are written -----------------------------
const sections = [...acad.matchAll(/<section class="section[^"]*" id="([a-z-]+)"[^>]*>\s*<div class="section-heading"><h2[^>]*>([\s\S]*?)<\/h2>/g)]
  .map(m => ({ id: m[1], label: text(m[2]) }));
expect(sections.length > 0, 'academics.html', 'no sections found');
const htmlLabel = s => s.replace(/&/g, '&amp;');
for (const s of sections) {
  expect(full.includes(`## ${s.label}`), 'llms-full.txt', `no "## ${s.label}" heading`);
  expect(llms.includes(`[${s.label}](`) && llms.includes(`#${s.id})`), 'llms.txt', `section "${s.label}" (#${s.id}) not listed under that name`);
  for (const [file, html] of [['index.html', home], ['academics.html', acad], ['cv.html', cvPage], ['contact.html', contact]]) {
    const guide = (html.match(/<nav aria-label="Site navigation \(text-only fallback\)">([\s\S]*?)<\/nav>/) || [])[1] || '';
    expect(guide.includes(`#${s.id}">${htmlLabel(s.label)}</a>`), `${file} (Site guide)`, `section "${s.label}" not listed under that name`);
  }
}
// The other places that list the sections, in the same order and wording.
const expected = sections.map(s => `${s.id}=${s.label}`).join('|');
const navRows = [...((mainJS.match(/const NAV_SECTIONS = \[([\s\S]*?)\];/) || [])[1] || '').matchAll(/\['([a-z-]+)', '([^']*)'\]/g)]
  .map(m => `${m[1]}=${text(m[2])}`).join('|');
expect(navRows === expected, 'js/main.js', `NAV_SECTIONS differs from the section headings: ${navRows}`);
const sideIndex = [...((acad.match(/<nav class="side-index"[\s\S]*?<\/nav>/) || [''])[0]).matchAll(/data-section-link="([a-z-]+)">([^<]*)</g)]
  .map(m => `${m[1]}=${text(m[2])}`).join('|');
expect(sideIndex === expected, 'academics.html', `"On this page" index differs from the section headings: ${sideIndex}`);
const hiddenH1 = text((acad.match(/<h1 class="visually-hidden">([\s\S]*?)<\/h1>/) || [])[1] || '');
expect(hiddenH1.endsWith(sections.map(s => s.label).join(', ')), 'academics.html', `hidden <h1> lists other sections: "${hiddenH1}"`);
for (const [file, html] of [['index.html', home], ['academics.html', acad]]) {
  const ns = text((html.match(/<noscript>([\s\S]*?)<\/noscript>/) || [])[1] || '');
  expect(ns.includes(sections.map(s => s.label).join(', ')), `${file} (<noscript>)`, 'does not list the current sections');
}

for (const m of acad.matchAll(/<h3[^>]*\bid="(reviewer|ta)-heading"[^>]*>([^<]+)<\/h3>/g)) {
  expect(full.includes(`### ${text(m[2])}\n`), 'llms-full.txt', `no "### ${text(m[2])}" heading`);
}
for (const m of home.matchAll(/<h2 id="(news|press)-heading">([^<]+)<\/h2>/g)) {
  expect(full.includes(`## ${text(m[2])}`), 'llms-full.txt', `no "## ${text(m[2])}" heading`);
}

// ---- 5. Person structured data on the home page ---------------------------------
const person = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .map(m => { try { return JSON.parse(m[1]); } catch { return null; } })
  .find(j => j && j['@type'] === 'Person');
expect(person, 'index.html', 'no Person JSON-LD');
if (person) {
  const cardName = text((home.match(/<p class="profile__name">([\s\S]*?)<\/p>/) || [])[1] || '');
  expect(person.name === cardName, 'index.html (Person)', `name "${person.name}" differs from the profile card ("${cardName}")`);
  const firstRole = text(((home.match(/<p class="profile__role">([\s\S]*?)<\/p>/) || [])[1] || '').split(/<br\s*\/?>/)[0]);
  expect(String(person.jobTitle).startsWith(firstRole), 'index.html (Person)', `jobTitle "${person.jobTitle}" does not start with the card's "${firstRole}"`);
  const cardLinks = [...links.matchAll(/<a href="([^"]+)"/g)].map(m => text(m[1]));
  expect(JSON.stringify(person.sameAs) === JSON.stringify(cardLinks), 'index.html (Person)', 'sameAs differs from the profile card links');
  const keywords = ((full.match(/\*\*Research keywords:\*\* ([^\n]*)/) || [])[1] || '').trim();
  expect((person.knowsAbout || []).join(', ') === keywords, 'index.html (Person)', 'knowsAbout differs from the research keywords in llms-full.txt');
  const schools = json('education.json').filter(e => e.degree).map(e => e.school.replace(/\s*\([^)]*\)\s*$/, ''));
  for (const a of person.alumniOf || []) expect(schools.includes(a.name), 'index.html (Person)', `alumniOf "${a.name}" is not a school in education.json`);
}

// ---- 6. sitemap.xml: every URL with a last-modified date ------------------------
const sitemap = read('sitemap.xml');
const todayUTC = new Date().toISOString().slice(0, 10);
for (const u of ['', 'academics.html', 'cv.html', 'contact.html', 'llms.txt', 'llms-full.txt']) {
  const m = sitemap.match(new RegExp(`<loc>https://korbean-0311\\.github\\.io/${u.replace(/\./g, '\\.')}</loc><lastmod>(\\d{4}-\\d{2}-\\d{2})</lastmod>`));
  expect(m, 'sitemap.xml', `no <lastmod> for /${u}`);
  if (m) expect(m[1] <= todayUTC, 'sitemap.xml', `lastmod ${m[1]} for /${u} is in the future`);
}

// ---- 7. Each page names its one address (canonical) ---------------------------------
for (const [file, html, url] of [['index.html', home, 'https://korbean-0311.github.io/'], ['academics.html', acad, 'https://korbean-0311.github.io/academics.html'], ['cv.html', cvPage, 'https://korbean-0311.github.io/cv.html'], ['contact.html', contact, 'https://korbean-0311.github.io/contact.html']]) {
  expect(html.includes(`<link rel="canonical" href="${url}" />`), file, `no canonical link to ${url}`);
  expect(sitemap.includes(`<loc>${url}</loc>`), 'sitemap.xml', `canonical ${url} is not in the sitemap`);
}

// ---- 8. The CV page and its PDF ------------------------------------------------------
// The PDF is compiled on the owner's PC (scripts/build-cv.mjs; the CV source is
// private), so CI cannot rebuild it. A PDF older than the data — e.g. after the
// weekly paper sync — is reported as a warning, not a failure.
const warnings = [];
if (fs.existsSync(path.join(ROOT, 'assets', 'cv.json'))) {
  const cvMeta = JSON.parse(read('assets/cv.json'));
  expect(fs.existsSync(path.join(ROOT, cvMeta.pdf)), 'assets/cv.json', `${cvMeta.pdf} is missing`);
  expect(cvPage.includes(`<time datetime="${cvMeta.updated.replace(/\./g, '-')}">${cvMeta.updated}</time>`), 'cv.html', `does not show the CV date ${cvMeta.updated}`);
  expect(llms.includes(`updated ${cvMeta.updated}`), 'llms.txt', 'does not give the CV date');
  const now = cvHash(cvBlocks({ publications: json('publications.json'), awards: json('awards.json'), others: json('others.json') }));
  if (now !== cvMeta.dataHash) warnings.push(`The CV PDF (updated ${cvMeta.updated}) is older than the data: run node scripts/build-cv.mjs on the PC that has the CV source.`);
}
for (const w of warnings) console.warn('  ! ' + w);

// ---- report --------------------------------------------------------------------
if (problems.length) {
  console.error(`AI docs out of sync with the pages — ${problems.length} of ${checks} checks failed:\n`);
  for (const p of problems) console.error('  ✗ ' + p);
  console.error('\nAll of these files are generated. Rebuild first (build-prerender, then build-llms); a failure that survives a rebuild means a generator no longer reads the page markup correctly.');
  process.exit(1);
}
console.log(`AI docs in sync with the pages (${checks} checks).`);
