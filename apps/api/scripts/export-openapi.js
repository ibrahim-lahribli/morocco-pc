#!/usr/bin/env node
'use strict';

/**
 * apps/api/scripts/export-openapi.js - write the standalone OpenAPI document to
 * docs/openapi.json.
 *
 *   node apps/api/scripts/export-openapi.js [--out=<path>]
 *
 * The document is built from the Fastify app's served swagger output plus the
 * documentation enrichment in ./lib/openapi-docs.js. The committed file is
 * checked for freshness by apps/api/test/unit/openapi-docs.test.js.
 */

const fs = require('node:fs');
const path = require('node:path');

const {
  buildOpenApiDocument,
  serializeDocument,
} = require('./lib/openapi-docs');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'docs', 'openapi.json');

function parseArgs(argv) {
  const options = { out: DEFAULT_OUT, errors: [] };
  for (const arg of argv) {
    if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value === '') options.errors.push('--out= needs a path');
      else options.out = path.resolve(value);
    } else {
      options.errors.push('unknown argument ' + JSON.stringify(arg));
    }
  }
  return options;
}

async function main(argv) {
  const options = parseArgs(argv || []);
  if (options.errors.length > 0) {
    process.stderr.write('export-openapi: ' + options.errors.join('\n  ') + '\n');
    process.stderr.write('usage: node apps/api/scripts/export-openapi.js [--out=<path>]\n');
    return 2;
  }

  const document = await buildOpenApiDocument();
  const text = serializeDocument(document);
  fs.mkdirSync(path.dirname(options.out), { recursive: true });
  fs.writeFileSync(options.out, text, 'utf8');

  const relative = path.relative(REPO_ROOT, options.out) || options.out;
  process.stdout.write(
    'wrote ' + relative + ' (' + Buffer.byteLength(text, 'utf8') + ' bytes, '
    + Object.keys(document.paths).length + ' paths)\n'
  );
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => {
      process.stderr.write('export-openapi: ' + (error && error.stack ? error.stack : String(error)) + '\n');
      process.exitCode = 1;
    }
  );
}

module.exports = { main, parseArgs };
