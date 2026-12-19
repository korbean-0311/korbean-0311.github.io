#!/usr/bin/env node
/**
 * build-cv.mjs — keeps the owner's CV (the Overleaf LaTeX template) in step
 * with the site, and publishes the PDF the CV page shows.
 *
 * The CV source is private: ../cv/rezume.tex, next to this repository and
 * never committed here (it is the owner's own document, with unpublished
 * drafts commented out; the phone number was dropped on 2026-12-19). Since
 * 2026-12-19 it is the only master (Overleaf is retired), and ../cv is its
 * own git repository, backed up to the private GitHub repo yslee_cv. Between `% <data:KEY>` and `% </data:KEY>`
 * comment lines it holds lists that scripts/lib/cv-blocks.mjs writes from
 * data/*.json; everything else in it is the owner's and is left alone.
 *
 * Steps:
 *   1. rewrite the marked blocks;
 *   2. if the CV changed — a data block, or the template since the last
 *      build — set the header's "Updated: YYYY.MM.DD" to today: the date
 *      follows the CV's content, not the build;
 *   3. compile with pdflatex (TeX Live on this PC; the source's timestamps
 *      are pinned to the Updated date, so an unchanged CV gives the same PDF);
 *   4. copy the PDF to assets/Young-Seok_Lee_CV.pdf and record the data
 *      fingerprint in assets/cv.json (check-ai-sync.mjs warns when the data
 *      has moved on since — e.g. after the weekly paper sync, which runs on
 *      GitHub where the private source is not).
 *   5. back the source up: commit any change in ../cv and push it to
 *      yslee_cv (a failed push only warns; the next build retries).
 *
 * Run:  node scripts/build-cv.mjs   (after build-prerender / build-llms)
 * Without ../cv/rezume.tex (as in CI) it says so and exits 0.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cvBlocks, cvHash } from './lib/cv-blocks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CV_DIR = path.resolve(ROOT, '..', 'cv');
const SRC = path.join(CV_DIR, 'rezume.tex');
const BUILD = path.join(CV_DIR, 'build');
const PDF_OUT = path.join(ROOT, 'assets', 'Young-Seok_Lee_CV.pdf');
const META_OUT = path.join(ROOT, 'assets', 'cv.json');

if (!fs.existsSync(SRC)) {
  console.log(`build-cv: ${SRC} not found (the CV source stays on the owner's PC) — skipped.`);
  process.exit(0);
}

const readJSON = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const blocks = cvBlocks({ publications: readJSON('publications.json'), awards: readJSON('awards.json'), others: readJSON('others.json') });

// 1) the marked blocks
const before = fs.readFileSync(SRC, 'utf8');
const eol = before.includes('\r\n') ? '\r\n' : '\n';
let src = before.replace(/\r\n/g, '\n');
const seen = new Set();
src = src.replace(/^% <data:([a-z-]+)>\n[\s\S]*?^% <\/data:\1>$/gm, (m, key) => {
  if (!(key in blocks)) throw new Error(`build-cv: rezume.tex has a block "${key}" that cv-blocks.mjs does not write`);
  seen.add(key);
  return `% <data:${key}>\n${blocks[key]}\n% </data:${key}>`;
});
const missing = Object.keys(blocks).filter(k => !seen.has(k));
if (missing.length) throw new Error(`build-cv: no % <data:…> markers in rezume.tex for: ${missing.join(', ')}`);

// 2) the Updated date follows the content
const dateRe = /Updated: (\d{4})\.(\d{2})\.(\d{2})/;
if (!dateRe.test(src)) throw new Error('build-cv: no "Updated: YYYY.MM.DD" in the header');
// Any change counts: a rewritten data block, or an edit to the template
// itself (by the owner or by hand) since the last build, which cv.json
// remembers as a fingerprint of the source without its date.
const strip = s => s.replace(/\r\n/g, '\n').replace(dateRe, 'Updated: _');
const sourceHash = crypto.createHash('sha1').update(strip(src)).digest('hex').slice(0, 12);
const lastMeta = fs.existsSync(META_OUT) ? JSON.parse(fs.readFileSync(META_OUT, 'utf8')) : {};
const contentChanged = strip(src) !== strip(before) || (lastMeta.sourceHash && lastMeta.sourceHash !== sourceHash);
if (contentChanged) {
  const d = new Date();
  const today = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  src = src.replace(dateRe, `Updated: ${today}`);
}
const after = eol === '\r\n' ? src.replace(/\n/g, '\r\n') : src;
if (after !== before) fs.writeFileSync(SRC, after, 'utf8');
const [, y, mo, da] = src.match(dateRe);
const updated = `${y}.${mo}.${da}`;
console.log(contentChanged ? `rezume.tex: changed — Updated: ${updated}` : `rezume.tex: unchanged (Updated: ${updated})`);

// 3) compile, timestamps pinned to the Updated date
fs.mkdirSync(BUILD, { recursive: true });
const epoch = String(Math.floor(Date.UTC(+y, +mo - 1, +da) / 1000));
try {
  execFileSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', `-output-directory=${BUILD}`, SRC], {
    cwd: CV_DIR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SOURCE_DATE_EPOCH: epoch, FORCE_SOURCE_DATE: '1' },
  });
} catch (e) {
  const log = fs.existsSync(path.join(BUILD, 'rezume.log')) ? fs.readFileSync(path.join(BUILD, 'rezume.log'), 'utf8') : String(e.stdout || '');
  const errs = log.split('\n').filter(l => l.startsWith('!')).slice(0, 5).join('\n');
  throw new Error(`build-cv: pdflatex failed\n${errs || log.slice(-800)}`);
}

// 4) publish
const pdf = fs.readFileSync(path.join(BUILD, 'rezume.pdf'));
const old = fs.existsSync(PDF_OUT) ? fs.readFileSync(PDF_OUT) : null;
if (!old || !old.equals(pdf)) fs.writeFileSync(PDF_OUT, pdf);
const meta = JSON.stringify({ updated, dataHash: cvHash(blocks), sourceHash, pdf: 'assets/Young-Seok_Lee_CV.pdf' }, null, 2) + '\n';
if (!fs.existsSync(META_OUT) || fs.readFileSync(META_OUT, 'utf8') !== meta) fs.writeFileSync(META_OUT, meta);
console.log(`CV PDF: ${path.relative(ROOT, PDF_OUT)} (${(pdf.length / 1024).toFixed(0)} KB${old && old.equals(pdf) ? ', unchanged' : ''})`);

// 5) back up the private source (../cv is its own repo → private GitHub repo yslee_cv)
const git = (...args) => execFileSync('git', ['-C', CV_DIR, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
if (fs.existsSync(path.join(CV_DIR, '.git'))) {
  try {
    if (git('status', '--porcelain')) {
      git('add', '-A');
      git('commit', '-q', '-m', `CV: Updated ${updated}`);
      console.log(`CV source: committed (${git('rev-parse', '--short', 'HEAD')})`);
    }
    if (git('rev-list', '--count', '@{u}..HEAD') !== '0') {
      git('push', '-q');
      console.log('CV source: pushed to the private backup');
    } else {
      console.log('CV source: backup up to date');
    }
  } catch (e) {
    console.warn(`⚠ CV source backup failed (will retry next build): ${String(e.stderr || e.message).trim().split('\n')[0]}`);
  }
} else {
  console.warn('⚠ ../cv is not a git repository — the CV source is not backed up');
}
