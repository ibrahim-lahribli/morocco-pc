'use strict';

/**
 * Offline link + ownership check for active documentation.
 *
 * Usage: node scripts/check-doc-links.js
 * Exit codes: 0 = OK; 1 = broken links or ownership problems; 2 = usage error.
 */

const path = require('path');
const { checkLinks, checkOwnership } = require('./lib/doc-links');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
if (args.length > 0) {
  console.error('usage: node scripts/check-doc-links.js');
  process.exit(2);
}

let failures = 0;
function pass(name, detail) {
  console.log('PASS ' + name + (detail ? ' -- ' + detail : ''));
}
function fail(name, detail) {
  failures += 1;
  console.log('FAIL ' + name + (detail ? ' -- ' + detail : ''));
}

const links = checkLinks(ROOT);
if (links.broken.length === 0) {
  pass('doc-links', links.files + ' active files, ' + links.links + ' links resolved');
} else {
  for (const item of links.broken) {
    fail('doc-links', item.file + ':' + item.line + ' -> ' + item.target + ' (' + item.resolved + ')');
  }
}

const ownership = checkOwnership(ROOT);
if (ownership.problems.length === 0) {
  pass('doc-ownership', ownership.documents + ' docs listed, ' + ownership.checked + ' active docs covered');
} else {
  for (const problem of ownership.problems) fail('doc-ownership', problem);
}

console.log('check-doc-links: ' + (failures === 0 ? 'OK' : failures + ' FAILURE(S)'));
process.exit(failures === 0 ? 0 : 1);
