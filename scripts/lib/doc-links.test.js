'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  extractLinks,
  resolveLink,
  checkLinks,
  checkOwnership,
} = require('./doc-links');

function tempRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'morocco-doc-links-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return root;
}

describe('extractLinks', () => {
  it('finds inline links and ignores code spans and fenced blocks', () => {
    const text = [
      '[one](docs/a.md) and ![img](img.png)',
      '`[inline](ignored.md)` and ``[also](ignored2.md)``',
      '```markdown',
      '[fenced](ignored3.md)',
      '```',
      '[two](<docs/with space.md> "title")',
    ].join('\n');
    assert.deepEqual(extractLinks(text).map((l) => l.target), [
      'docs/a.md',
      'img.png',
      'docs/with space.md',
    ]);
    assert.equal(extractLinks(text)[0].line, 1);
    assert.equal(extractLinks(text)[2].line, 6);
  });
});

describe('resolveLink', () => {
  it('resolves relative and root-relative targets and skips external/fragment links', () => {
    const root = tempRepo({ 'docs/a.md': 'x', 'docs/sub/b.md': 'x' });
    assert.equal(resolveLink(root, 'docs/a.md', 'sub/b.md').ok, true);
    assert.equal(resolveLink(root, 'docs/sub/b.md', '../a.md').ok, true);
    assert.equal(resolveLink(root, 'docs/a.md', '/docs/sub/b.md').ok, true);
    assert.equal(resolveLink(root, 'docs/a.md', 'https://example.com'), null);
    assert.equal(resolveLink(root, 'docs/a.md', '#section'), null);
    assert.equal(resolveLink(root, 'docs/a.md', 'missing.md').ok, false);
  });
});

describe('checkLinks', () => {
  it('reports a seeded broken link and honors historical excludes', () => {
    const root = tempRepo({
      'README.md': '[ok](docs/a.md) [broken](docs/nope.md)\n',
      'docs/a.md': '# A\n',
      'docs/archive/old.md': '[old](missing.md)\n',
      'DEVELOPMENT_NOTES.md': '[old](missing.md)\n',
      'test/golden/g.md': '[fixture](missing.md)\n',
    });
    const result = checkLinks(root);
    assert.deepEqual(result.broken.map((b) => [b.file, b.target]), [['README.md', 'docs/nope.md']]);
  });
});

describe('checkOwnership', () => {
  it('flags a missing owner entry and accepts a complete map', () => {
    const root = tempRepo({
      'README.md': '# R\n',
      'docs/a.md': '# A\n',
      'docs/ownership.json': JSON.stringify({
        owners: { 'cross-layer': {} },
        documents: [
          { path: 'README.md', owner: 'cross-layer' },
          { path: 'docs/a.md', owner: 'cross-layer' },
        ],
      }),
    });
    assert.deepEqual(checkOwnership(root).problems, []);

    fs.writeFileSync(path.join(root, 'docs', 'unlisted.md'), '# U\n', 'utf8');
    const problems = checkOwnership(root).problems;
    assert.ok(problems.some((p) => p.includes('docs/unlisted.md: missing')));
  });

  it('flags an unknown owner and a missing generated banner', () => {
    const root = tempRepo({
      'docs/generated.md': '# Generated\n',
      'docs/ownership.json': JSON.stringify({
        owners: { x: {} },
        documents: [
          { path: 'docs/generated.md', owner: 'nope', generated: true },
        ],
      }),
    });
    const problems = checkOwnership(root).problems;
    assert.ok(problems.some((p) => p.includes('unknown owner')));
    assert.ok(problems.some((p) => p.includes('GENERATED FILE banner')));
  });
});
