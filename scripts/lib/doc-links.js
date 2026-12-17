'use strict';

/**
 * Documentation link and ownership checks (offline, no dependencies).
 *
 * Links: every Markdown link in an active document must resolve to an existing
 * path (relative to the file's directory, or root-relative when it starts with
 * `/`). Fenced code blocks, inline code spans, external URLs and fragment-only
 * links are skipped. Historical documents keep their old-path citations and are
 * deliberately excluded from link checking.
 *
 * Ownership: every active Markdown document outside the archive, test fixtures
 * and the frontend tree must be listed in `docs/ownership.json` with a known
 * owner; generated documents must carry the GENERATED FILE banner.
 */

const fs = require('node:fs');
const path = require('node:path');

const HISTORICAL_FILES = new Set([
  'docs/RECOMMENDATION_ENGINE_DECISIONS.md',
  'DEVELOPMENT_NOTES.md',
  'docs/OPEN_GAPS.md',
  'docs/briefs/engine.md',
  'docs/ENGINE_HYPOTHESIS_REVIEW_2026-10-24.md',
]);

const LINK_CHECK_EXCLUDES = [
  'docs/archive/',
  'test/golden/',
  'apps/web/',
];

const OWNERSHIP_EXCLUDES = [
  'docs/archive/',
  'test/golden/',
  'apps/web/',
];

const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'coverage']);

function listMarkdownFiles(root) {
  const found = [];
  (function walk(dir, prefix) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      const rel = prefix ? prefix + '/' + entry.name : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, rel);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) found.push(rel);
    }
  })(root, '');
  return found.sort();
}

function isHistorical(rel) {
  return HISTORICAL_FILES.has(rel) ||
    rel.startsWith('docs/archive/');
}

function isLinkCheckExcluded(rel) {
  return isHistorical(rel) ||
    LINK_CHECK_EXCLUDES.some((prefix) => rel.startsWith(prefix));
}

function isOwnershipExcluded(rel) {
  return OWNERSHIP_EXCLUDES.some((prefix) => rel.startsWith(prefix));
}

function stripInlineCodeLine(line) {
  let out = '';
  let i = 0;
  let fenceLen = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let j = i;
      while (j < line.length && line[j] === '`') j += 1;
      const len = j - i;
      if (fenceLen === 0) {
        fenceLen = len;
      } else if (fenceLen === len) {
        fenceLen = 0;
      }
      out += ' '.repeat(len);
      i = j;
      if (fenceLen === 0) continue;
    }
    if (fenceLen === 0) out += line[i];
    i += 1;
  }
  return out;
}

function extractLinks(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const links = [];
  let fenceChar = null;
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const ch = fence[1][0];
      if (fenceChar === null) {
        fenceChar = ch;
        fenceLen = fence[1].length;
      } else if (fenceChar === ch && fence[1].length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    if (fenceChar !== null) continue;
    const cleaned = stripInlineCodeLine(line);
    const re = /!?\[[^\]]*\]\(([^)\n]+)\)/g;
    let m;
    while ((m = re.exec(cleaned)) !== null) {
      let target = m[1].trim();
      if (target.startsWith('<')) {
        const end = target.indexOf('>');
        if (end !== -1) target = target.slice(1, end).trim();
      } else {
        target = target.split(/\s+/)[0];
      }
      links.push({ line: i + 1, target });
    }
  }
  return links;
}

function isExternalTarget(target) {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) || target.startsWith('//');
}

function resolveLink(root, fileRel, target) {
  if (!target || target.startsWith('#') || isExternalTarget(target)) return null;
  if (/[<>{}]/.test(target) || target.includes('${')) return null;
  let clean = target.split('#')[0].split('?')[0];
  if (!clean) return null;
  try {
    clean = decodeURIComponent(clean);
  } catch (_err) {
    return { ok: false, rel: clean, abs: null };
  }
  let resolvedRel;
  if (clean.startsWith('/')) {
    resolvedRel = path.posix.normalize(clean.replace(/^\/+/, ''));
  } else {
    resolvedRel = path.posix.normalize(path.posix.join(path.posix.dirname(fileRel), clean));
  }
  if (resolvedRel === '..' || resolvedRel.startsWith('../')) {
    return { ok: false, rel: resolvedRel, abs: null };
  }
  const abs = path.join(root, ...resolvedRel.split('/'));
  return { ok: fs.existsSync(abs), rel: resolvedRel, abs };
}

function checkLinks(root, options) {
  const opts = options || {};
  const files = (opts.files || listMarkdownFiles(root))
    .filter((rel) => !isLinkCheckExcluded(rel));
  const broken = [];
  let checked = 0;
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
    for (const link of extractLinks(text)) {
      const resolved = resolveLink(root, rel, link.target);
      if (!resolved) continue;
      checked += 1;
      if (!resolved.ok) {
        broken.push({ file: rel, line: link.line, target: link.target, resolved: resolved.rel });
      }
    }
  }
  return { files: files.length, links: checked, broken };
}

function loadOwnership(root) {
  const file = path.join(root, 'docs', 'ownership.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function checkOwnership(root) {
  const problems = [];
  let data;
  try {
    data = loadOwnership(root);
  } catch (err) {
    return { problems: ['cannot read docs/ownership.json: ' + err.message], documents: 0 };
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.documents) ||
      !data.owners || typeof data.owners !== 'object') {
    return { problems: ['docs/ownership.json must define owners and a documents array'], documents: 0 };
  }
  const seen = new Set();
  for (const entry of data.documents) {
    if (!entry || typeof entry.path !== 'string' || typeof entry.owner !== 'string') {
      problems.push('invalid ownership entry: ' + JSON.stringify(entry));
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(data.owners, entry.owner)) {
      problems.push(entry.path + ': unknown owner "' + entry.owner + '"');
    }
    if (seen.has(entry.path)) {
      problems.push(entry.path + ': listed more than once');
      continue;
    }
    seen.add(entry.path);
    const abs = path.join(root, ...entry.path.split('/'));
    if (!fs.existsSync(abs)) {
      problems.push(entry.path + ': listed in docs/ownership.json but missing on disk');
      continue;
    }
    if (entry.generated === true) {
      const text = fs.readFileSync(abs, 'utf8');
      if (!text.includes('GENERATED FILE')) {
        problems.push(entry.path + ': flagged generated but lacks the GENERATED FILE banner');
      }
    }
  }
  const active = listMarkdownFiles(root).filter((rel) => !isOwnershipExcluded(rel));
  for (const rel of active) {
    if (!seen.has(rel)) {
      problems.push(rel + ': missing from docs/ownership.json');
    }
  }
  return { problems, documents: data.documents.length, checked: active.length };
}

module.exports = {
  HISTORICAL_FILES,
  LINK_CHECK_EXCLUDES,
  OWNERSHIP_EXCLUDES,
  listMarkdownFiles,
  isHistorical,
  isLinkCheckExcluded,
  isOwnershipExcluded,
  extractLinks,
  resolveLink,
  checkLinks,
  loadOwnership,
  checkOwnership,
};
