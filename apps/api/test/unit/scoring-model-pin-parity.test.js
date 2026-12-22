'use strict';

/**
 * apps/api/test/unit/scoring-model-pin-parity.test.js - the API and the harness
 * must parse `name@version` the SAME way (Decision 62), and their deliberate
 * differences must stay exactly as documented (R-45 Option C).
 *
 * WHY THIS EXISTS
 * The pin grammar lives TWICE: `apps/api/src/scoring-model-pin.js` for the served
 * process and `scripts/lib/model-pin.js` for the comparison harnesses (Decision
 * 39). Decision 62 rejected requiring `scripts/` FROM THE API on purpose - the
 * harness surface must not ride into a deploy - so the duplication is a decision,
 * not an oversight. What that decision leaves unguarded is DRIFT: two copies of a
 * parser that quietly stop agreeing, so `--model=launch-v2@2.4.0` measures one
 * model while a deployment pinned to the same string serves another, or refuses a
 * value the harness accepts.
 *
 * This file is the guard: ONE table of inputs, both parsers, agreement on both the
 * accept/refuse decision and the parsed halves. Requiring `scripts/lib/model-pin`
 * (and the other owners below) from a TEST is allowed - Decision 62's rejection
 * is about `apps/api/src/**`, the code that gets deployed, not about test code.
 *
 * R-45 Option C widened the guard from grammar alone to the contracts around it:
 *   - the full 30-input probe table (valid, invalid, whitespace, case variants,
 *     very long, non-string, NBSP, zero-width space, compound-invalid);
 *   - each owner's return shape and EXACT error messages, including the source
 *     label (`SCORING_MODEL_PIN` vs `scoring-model pin`) and the ONE deliberate
 *     validation-order difference (`'launch v2@1@0'`: API blames whitespace,
 *     scripts blame the second `@`);
 *   - each consumer's unset/default/precedence rule: API = newest ACTIVE row,
 *     general harness = `seed-minimal-v1@1.0.0`, OG-01 = exactly ONE ACTIVE row;
 *   - API and scripts pinned-model SQL byte equality, plus the API fallback's
 *     exact predicate and ordering;
 *   - the runtime loader (Decision 11): by-ID only, no `name@version` parsing.
 *
 * The table is deliberately adversarial: a plausible-looking wrong value is worse
 * than an obviously wrong one, because the plausible one is what an operator
 * pastes into a deploy.
 */

const test = require('node:test');
const assert = require('node:assert');

const apiPin = require('../../src/scoring-model-pin');
const repository = require('../../src/repository');
const harnessPin = require('../../../../scripts/lib/model-pin');
const og01Catalog = require('../../../../scripts/lib/og01-catalog');
const runtimeLoader = require('../../../../packages/recommendation-runtime/src/scoring/load-scoring-model');

const API_SOURCE_LABEL = 'SCORING_MODEL_PIN';
const SCRIPTS_SOURCE_LABEL = 'scoring-model pin';

/**
 * The exact 30 inputs recorded in the R-45 decision memo (Section 2.2). Both
 * parsers must agree on accept/refuse and on the parsed halves for every one.
 */
const PROBE_INPUTS = [
  'launch-v2@2.4.0',
  'seed-minimal-v1@1.0.0',
  'v1@0.0.0-rc.1',
  'a@b',
  '  launch-v2@2.4.0  ',
  'launch-v2',
  '@2.4.0',
  'launch-v2@',
  'launch-v2@1@0',
  'launch v2@2.4.0',
  'launch-v2 @2.4.0',
  '',
  '   ',
  undefined,
  null,
  123,
  false,
  true,
  {},
  [],
  'LAUNCH-V2@2.4.0',
  'Launch-V2@2.4.0',
  '\u00a0launch-v2@2.4.0\u00a0',
  'launch-v2@2.4.0\u200b',
  'launch\tv2@2.4.0',
  'launch-v2@2.4.0\t',
  'x'.repeat(2500) + '@' + 'y'.repeat(2500),
  '@',
  'launch-v2@@2.4.0',
  'launch v2@1@0',
];

function inputLabel(value) {
  if (typeof value === 'string' && value.length > 80) return '<string of length ' + value.length + '>';
  if (value === undefined) return 'undefined';
  return JSON.stringify(value);
}

function failure(context, expected, actual) {
  return context + '\n  expected: ' + JSON.stringify(expected) + '\n  actual:   ' + JSON.stringify(actual);
}

function outcome(parse, input) {
  try {
    return { accepted: true, value: parse(input) };
  } catch (error) {
    return { accepted: false, message: error.message };
  }
}

function parseBoth(input) {
  return {
    api: outcome((value) => apiPin.parseModelPin(value), input),
    scripts: outcome((value) => harnessPin.parseModelPin(value), input),
  };
}

/** Fake pg-compatible client: records (sql, params) and returns fixed rows. */
function makeDb(rows) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows };
    },
  };
}

/**
 * Fake pg-compatible client for the OG-01 catalog that routes each statement by
 * the table it reads. `makeDb` cannot model the success path, which needs one
 * scoring_model row followed by the products and offers queries.
 */
function makeCatalogDb({ models = [], products = [], offers = [] } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM scoring_model')) return { rows: models };
      if (sql.includes('FROM store_offer')) return { rows: offers };
      if (sql.includes('FROM product p')) return { rows: products };
      throw new Error('unexpected OG-01 catalog statement: ' + sql);
    },
  };
}

/**
 * Run `fn` with process.env.SCORING_MODEL_PIN set to `value` (removed when
 * `value` is undefined), restoring the exact prior state in a finally block so
 * a failing assertion can never leak a pin into another test.
 */
async function withScoringModelPin(value, fn) {
  const env = process.env;
  const key = harnessPin.MODEL_PIN_ENV;
  const had = Object.prototype.hasOwnProperty.call(env, key);
  const previous = env[key];
  try {
    if (value === undefined) delete env[key];
    else env[key] = value;
    return await fn();
  } finally {
    if (had) env[key] = previous;
    else delete env[key];
  }
}

test('both parsers accept and refuse the same 30 probe inputs and agree on the halves', () => {
  assert.equal(PROBE_INPUTS.length, 30, 'the probe table must keep the 30 inputs of the R-45 memo');
  let apiAccepted = 0;
  let scriptsAccepted = 0;

  for (const input of PROBE_INPUTS) {
    const { api, scripts } = parseBoth(input);
    if (api.accepted) apiAccepted += 1;
    if (scripts.accepted) scriptsAccepted += 1;

    assert.equal(
      api.accepted,
      scripts.accepted,
      failure(
        'accept/refuse decision disagrees for input ' + inputLabel(input)
          + ' (owner A: API parseModelPin, owner B: scripts parseModelPin)',
        api.accepted ? 'accept' : 'refuse (' + api.message + ')',
        scripts.accepted ? 'accept' : 'refuse (' + scripts.message + ')'
      )
    );
    if (!api.accepted) continue;

    assert.equal(
      api.value.name,
      scripts.value.name,
      failure('parsed name disagrees for input ' + inputLabel(input) + ' (owner A: API, owner B: scripts)', api.value.name, scripts.value.name)
    );
    assert.equal(
      api.value.version,
      scripts.value.version,
      failure('parsed version disagrees for input ' + inputLabel(input) + ' (owner A: API, owner B: scripts)', api.value.version, scripts.value.version)
    );
    assert.equal(
      api.value.text,
      api.value.name + '@' + api.value.version,
      failure('canonical text disagrees with the parsed halves for input ' + inputLabel(input) + ' (owner: API)', api.value.name + '@' + api.value.version, api.value.text)
    );
  }

  assert.equal(apiAccepted, 11, failure('API accepted-input count over the 30-input probe table (owner: API)', 11, apiAccepted));
  assert.equal(scriptsAccepted, 11, failure('scripts accepted-input count over the 30-input probe table (owner: scripts)', 11, scriptsAccepted));
});

test('accepted values keep their owner-specific return shapes', () => {
  for (const input of PROBE_INPUTS) {
    const { api, scripts } = parseBoth(input);
    if (!api.accepted) continue;

    assert.deepEqual(
      Object.keys(api.value),
      ['name', 'version', 'text'],
      failure('API parseModelPin return keys for input ' + inputLabel(input) + ' (owner: API)', ['name', 'version', 'text'], Object.keys(api.value))
    );
    assert.equal(
      Object.isFrozen(api.value),
      true,
      failure('API parseModelPin must return a frozen object for input ' + inputLabel(input) + ' (owner: API)', true, Object.isFrozen(api.value))
    );

    assert.deepEqual(
      Object.keys(scripts.value),
      ['name', 'version'],
      failure('scripts parseModelPin return keys for input ' + inputLabel(input) + ' (owner: scripts)', ['name', 'version'], Object.keys(scripts.value))
    );
    assert.equal(
      Object.isFrozen(scripts.value),
      false,
      failure('scripts parseModelPin must return a mutable object (no `text`) for input ' + inputLabel(input) + ' (owner: scripts)', false, Object.isFrozen(scripts.value))
    );
    assert.equal(
      'text' in scripts.value,
      false,
      failure('scripts parseModelPin must not add a `text` key for input ' + inputLabel(input) + ' (owner: scripts)', false, 'text' in scripts.value)
    );
  }
});

test('refused inputs keep exact owner-specific error messages, including the source label and the one validation-order difference', () => {
  // Every refused input of the 30-input probe table, with the exact message each
  // owner emits. The source label differs on purpose (Decision 62: the API reads
  // SCORING_MODEL_PIN, the harness reads a generic pin) so each owner's label is
  // pinned; input 30 is the ONLY case where the reason text differs too, because
  // the API checks whitespace before the second `@` and scripts checks the
  // second `@` before whitespace.
  const REFUSED = [
    {
      input: 'launch-v2',
      api: API_SOURCE_LABEL + ' "launch-v2" is malformed: expected exactly "name@version"',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch-v2" is malformed: expected exactly "name@version"',
    },
    {
      input: '@2.4.0',
      api: API_SOURCE_LABEL + ' "@2.4.0" is malformed: expected exactly "name@version"',
      scripts: SCRIPTS_SOURCE_LABEL + ' "@2.4.0" is malformed: expected exactly "name@version"',
    },
    {
      input: 'launch-v2@',
      api: API_SOURCE_LABEL + ' "launch-v2@" is malformed: expected exactly "name@version"',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch-v2@" is malformed: expected exactly "name@version"',
    },
    {
      input: 'launch-v2@1@0',
      api: API_SOURCE_LABEL + ' "launch-v2@1@0" is malformed: a second "@" makes the identity ambiguous',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch-v2@1@0" is malformed: a second "@" makes the identity ambiguous',
    },
    {
      input: 'launch v2@2.4.0',
      api: API_SOURCE_LABEL + ' "launch v2@2.4.0" is malformed: whitespace is not allowed',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch v2@2.4.0" is malformed: whitespace is not allowed',
    },
    {
      input: 'launch-v2 @2.4.0',
      api: API_SOURCE_LABEL + ' "launch-v2 @2.4.0" is malformed: whitespace is not allowed',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch-v2 @2.4.0" is malformed: whitespace is not allowed',
    },
    {
      input: '',
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: "")',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: "")',
    },
    {
      input: '   ',
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: "   ")',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: "   ")',
    },
    {
      input: undefined,
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: undefined)',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: undefined)',
    },
    {
      input: null,
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: null)',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: null)',
    },
    {
      input: 123,
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: 123)',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: 123)',
    },
    {
      input: false,
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: false)',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: false)',
    },
    {
      input: true,
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: true)',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: true)',
    },
    {
      input: {},
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: {})',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: {})',
    },
    {
      input: [],
      api: API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: [])',
      scripts: SCRIPTS_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: [])',
    },
    {
      input: 'launch\tv2@2.4.0',
      api: API_SOURCE_LABEL + ' "launch\tv2@2.4.0" is malformed: whitespace is not allowed',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch\tv2@2.4.0" is malformed: whitespace is not allowed',
    },
    {
      input: '@',
      api: API_SOURCE_LABEL + ' "@" is malformed: expected exactly "name@version"',
      scripts: SCRIPTS_SOURCE_LABEL + ' "@" is malformed: expected exactly "name@version"',
    },
    {
      input: 'launch-v2@@2.4.0',
      api: API_SOURCE_LABEL + ' "launch-v2@@2.4.0" is malformed: a second "@" makes the identity ambiguous',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch-v2@@2.4.0" is malformed: a second "@" makes the identity ambiguous',
    },
    {
      // The ONE deliberate validation-order difference: API checks whitespace
      // before the second `@`; scripts checks the second `@` before whitespace.
      input: 'launch v2@1@0',
      api: API_SOURCE_LABEL + ' "launch v2@1@0" is malformed: whitespace is not allowed',
      scripts: SCRIPTS_SOURCE_LABEL + ' "launch v2@1@0" is malformed: a second "@" makes the identity ambiguous',
    },
  ];

  assert.equal(REFUSED.length, 19, 'the probe table has 19 refused inputs (30 inputs, 11 accepted)');

  for (const entry of REFUSED) {
    const { api, scripts } = parseBoth(entry.input);
    assert.equal(
      api.accepted,
      false,
      failure('input ' + inputLabel(entry.input) + ' must be refused by the API (owner: API)', 'refuse', 'accept')
    );
    assert.equal(
      scripts.accepted,
      false,
      failure('input ' + inputLabel(entry.input) + ' must be refused by scripts (owner: scripts)', 'refuse', 'accept')
    );
    assert.equal(
      api.message,
      entry.api,
      failure('API error message changed for input ' + inputLabel(entry.input) + ' (owner: API)', entry.api, api.message)
    );
    assert.equal(
      scripts.message,
      entry.scripts,
      failure('scripts error message changed for input ' + inputLabel(entry.input) + ' (owner: scripts)', entry.scripts, scripts.message)
    );
  }

  // A custom source label is still honoured by both parsers (no hard-coded label).
  assert.equal(
    outcome((value) => apiPin.parseModelPin(value, 'custom-api-source'), 'bad').message,
    'custom-api-source "bad" is malformed: expected exactly "name@version"',
    failure('API parseModelPin custom source label (owner: API)', 'custom-api-source "bad" is malformed: expected exactly "name@version"', outcome((value) => apiPin.parseModelPin(value, 'custom-api-source'), 'bad').message)
  );
  assert.equal(
    outcome((value) => harnessPin.parseModelPin(value, 'custom-scripts-source'), 'bad').message,
    'custom-scripts-source "bad" is malformed: expected exactly "name@version"',
    failure('scripts parseModelPin custom source label (owner: scripts)', 'custom-scripts-source "bad" is malformed: expected exactly "name@version"', outcome((value) => harnessPin.parseModelPin(value, 'custom-scripts-source'), 'bad').message)
  );
});

test('environment reading and default precedence differ by consumer as documented', () => {
  // API: unset/blank -> null (which means newest ACTIVE row at the repository);
  // malformed and non-string values throw while the app is built.
  assert.equal(apiPin.readModelPin({}), null, failure('API readModelPin({}) (owner: API)', null, apiPin.readModelPin({})));
  assert.equal(apiPin.readModelPin({ [API_SOURCE_LABEL]: '' }), null, failure('API readModelPin(blank) (owner: API)', null, apiPin.readModelPin({ [API_SOURCE_LABEL]: '' })));
  assert.equal(apiPin.readModelPin({ [API_SOURCE_LABEL]: '   ' }), null, failure('API readModelPin(spaces) (owner: API)', null, apiPin.readModelPin({ [API_SOURCE_LABEL]: '   ' })));
  assert.equal(apiPin.readModelPin(null), null, failure('API readModelPin(null env) (owner: API)', null, apiPin.readModelPin(null)));
  assert.equal(apiPin.readModelPin({ [API_SOURCE_LABEL]: ' launch-v2@2.4.0 ' }), 'launch-v2@2.4.0', failure('API readModelPin(valid) (owner: API)', 'launch-v2@2.4.0', apiPin.readModelPin({ [API_SOURCE_LABEL]: ' launch-v2@2.4.0 ' })));

  assert.throws(
    () => apiPin.readModelPin({ [API_SOURCE_LABEL]: 'launch-v2' }),
    (error) => {
      assert.equal(error.message, API_SOURCE_LABEL + ' "launch-v2" is malformed: expected exactly "name@version"', failure('API readModelPin(malformed) message (owner: API)', API_SOURCE_LABEL + ' "launch-v2" is malformed: expected exactly "name@version"', error.message));
      return true;
    }
  );
  assert.throws(
    () => apiPin.readModelPin({ [API_SOURCE_LABEL]: 123 }),
    (error) => {
      assert.equal(error.message, API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: 123)', failure('API readModelPin(non-string) message (owner: API)', API_SOURCE_LABEL + ' must be a non-empty "name@version" string (received: 123)', error.message));
      return true;
    }
  );

  assert.equal(apiPin.normalizeModelPin('  launch-v2@2.4.0  '), 'launch-v2@2.4.0', failure('API normalizeModelPin trims (owner: API)', 'launch-v2@2.4.0', apiPin.normalizeModelPin('  launch-v2@2.4.0  ')));
  assert.equal(apiPin.describeSelection(null), 'newest active row (no SCORING_MODEL_PIN set)', failure('API describeSelection(null) (owner: API)', 'newest active row (no SCORING_MODEL_PIN set)', apiPin.describeSelection(null)));
  assert.equal(apiPin.describeSelection('launch-v2@2.4.0'), 'launch-v2@2.4.0', failure('API describeSelection(pin) (owner: API)', 'launch-v2@2.4.0', apiPin.describeSelection('launch-v2@2.4.0')));

  // Scripts general harness: unset -> null from modelPinFromEnv, then the
  // legacy default pin from modelPinValue; precedence flag > env > default.
  assert.equal(harnessPin.modelPinFromEnv({}), null, failure('scripts modelPinFromEnv({}) (owner: scripts)', null, harnessPin.modelPinFromEnv({})));
  assert.equal(harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: '' }), null, failure('scripts modelPinFromEnv(blank) (owner: scripts)', null, harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: '' })));
  assert.equal(harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: '   ' }), null, failure('scripts modelPinFromEnv(spaces) (owner: scripts)', null, harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: '   ' })));
  assert.equal(harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: ' launch-v2@2.4.0 ' }), 'launch-v2@2.4.0', failure('scripts modelPinFromEnv(valid) (owner: scripts)', 'launch-v2@2.4.0', harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: ' launch-v2@2.4.0 ' })));
  assert.equal(harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: 'launch-v2' }), 'launch-v2', failure('scripts modelPinFromEnv keeps a malformed value raw (owner: scripts)', 'launch-v2', harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: 'launch-v2' })));
  assert.equal(harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: 123 }), null, failure('scripts modelPinFromEnv treats a non-string as unset (owner: scripts)', null, harnessPin.modelPinFromEnv({ [API_SOURCE_LABEL]: 123 })));
  assert.equal(harnessPin.modelPinFromEnv(null), null, failure('scripts modelPinFromEnv(null env) (owner: scripts)', null, harnessPin.modelPinFromEnv(null)));

  assert.equal(harnessPin.DEFAULT_MODEL_PIN, 'seed-minimal-v1@1.0.0', failure('scripts DEFAULT_MODEL_PIN (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.DEFAULT_MODEL_PIN));
  assert.equal(harnessPin.modelPinValue(null, {}), 'seed-minimal-v1@1.0.0', failure('scripts modelPinValue(null, {}) uses the default pin (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.modelPinValue(null, {})));
  assert.equal(harnessPin.modelPinValue(null, null), 'seed-minimal-v1@1.0.0', failure('scripts modelPinValue(null, null) uses the default pin (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.modelPinValue(null, null)));
  assert.equal(harnessPin.modelPinValue(null, { [API_SOURCE_LABEL]: '   ' }), 'seed-minimal-v1@1.0.0', failure('scripts modelPinValue(blank env) falls through to the default pin (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.modelPinValue(null, { [API_SOURCE_LABEL]: '   ' })));
  assert.equal(harnessPin.modelPinValue(null, { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' }), 'launch-v2@2.4.0', failure('scripts modelPinValue(env) (owner: scripts)', 'launch-v2@2.4.0', harnessPin.modelPinValue(null, { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' })));
  assert.equal(harnessPin.modelPinValue('  ', { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' }), 'launch-v2@2.4.0', failure('scripts modelPinValue(blank flag) falls through to env (owner: scripts)', 'launch-v2@2.4.0', harnessPin.modelPinValue('  ', { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' })));
  assert.equal(harnessPin.modelPinValue('seed-minimal-v1@1.0.0', { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' }), 'seed-minimal-v1@1.0.0', failure('scripts modelPinValue(flag beats env) (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.modelPinValue('seed-minimal-v1@1.0.0', { [API_SOURCE_LABEL]: 'launch-v2@2.4.0' })));

  assert.equal(harnessPin.readModelPinFlag([]), null, failure('scripts readModelPinFlag([]) (owner: scripts)', null, harnessPin.readModelPinFlag([])));
  assert.equal(harnessPin.readModelPinFlag(['--model=launch-v2@2.4.0']), 'launch-v2@2.4.0', failure('scripts readModelPinFlag(--model=) (owner: scripts)', 'launch-v2@2.4.0', harnessPin.readModelPinFlag(['--model=launch-v2@2.4.0'])));
  assert.equal(harnessPin.readModelPinFlag(['--filter=S03', '--model=launch-v2@2.4.0']), 'launch-v2@2.4.0', failure('scripts readModelPinFlag ignores unrelated args (owner: scripts)', 'launch-v2@2.4.0', harnessPin.readModelPinFlag(['--filter=S03', '--model=launch-v2@2.4.0'])));
  assert.throws(
    () => harnessPin.readModelPinFlag(['--model=a@1', '--model=b@2']),
    (error) => {
      assert.equal(error.message, '--model= was given more than once', failure('scripts readModelPinFlag repeated flag message (owner: scripts)', '--model= was given more than once', error.message));
      return true;
    }
  );
  assert.throws(
    () => harnessPin.readModelPinFlag('not-an-array'),
    (error) => {
      assert.equal(error.message, 'readModelPinFlag requires an argv array', failure('scripts readModelPinFlag non-array message (owner: scripts)', 'readModelPinFlag requires an argv array', error.message));
      return true;
    }
  );

  // The documented DIVERGENCE: with no pin the API has no model yet (newest
  // ACTIVE is chosen at the repository), while the harness picks its default.
  assert.equal(apiPin.readModelPin({}), null, failure('API unset pin is null before repository selection (owner: API)', null, apiPin.readModelPin({})));
  assert.equal(harnessPin.modelPinValue(null, {}), 'seed-minimal-v1@1.0.0', failure('harness unset pin falls back to the default pin (owner: scripts)', 'seed-minimal-v1@1.0.0', harnessPin.modelPinValue(null, {})));
  assert.notEqual(
    apiPin.readModelPin({}),
    harnessPin.modelPinValue(null, {}),
    failure('the unset-pin divergence between API and scripts must stay visible (owner: API + scripts)', 'API null vs scripts seed-minimal-v1@1.0.0', 'equal')
  );
});

test('unset pin policies stay distinct (API newest-ACTIVE, scripts default pin, OG-01 exactly-one-ACTIVE) and OG-01 pin precedence is explicit > env', async () => {
  // API with no pin: repository queries the newest ACTIVE row.
  const apiUnsetDb = makeDb([{ id: 'newest-active', configuration: {} }]);
  const apiUnsetRow = await repository.selectActiveScoringModel(apiUnsetDb, null);
  assert.equal(apiUnsetDb.calls.length, 1, failure('API unset selection issues one statement (owner: API repository)', 1, apiUnsetDb.calls.length));
  assert.equal(apiUnsetDb.calls[0].sql, repository.SELECT_ACTIVE_SCORING_MODEL_SQL, failure('API unset selection must use the newest-ACTIVE SQL (owner: API repository)', repository.SELECT_ACTIVE_SCORING_MODEL_SQL, apiUnsetDb.calls[0].sql));
  assert.equal(apiUnsetDb.calls[0].params, undefined, failure('API unset selection takes no parameters (owner: API repository)', undefined, apiUnsetDb.calls[0].params));
  assert.equal(apiUnsetRow.id, 'newest-active', failure('API unset selection returns the queried row (owner: API repository)', 'newest-active', apiUnsetRow.id));

  // API with a pin: repository uses the pinned SQL with [name, version].
  const apiPinnedDb = makeDb([{ id: 'pinned-row', configuration: {} }]);
  const apiPinnedRow = await repository.selectActiveScoringModel(apiPinnedDb, 'launch-v2@2.4.0');
  assert.equal(apiPinnedDb.calls.length, 1, failure('API pinned selection issues one statement on a hit (owner: API repository)', 1, apiPinnedDb.calls.length));
  assert.equal(apiPinnedDb.calls[0].sql, repository.SELECT_PINNED_SCORING_MODEL_SQL, failure('API pinned selection must use the pinned SQL (owner: API repository)', repository.SELECT_PINNED_SCORING_MODEL_SQL, apiPinnedDb.calls[0].sql));
  assert.deepEqual(apiPinnedDb.calls[0].params, ['launch-v2', '2.4.0'], failure('API pinned selection parameters (owner: API repository)', ['launch-v2', '2.4.0'], apiPinnedDb.calls[0].params));
  assert.equal(apiPinnedRow.id, 'pinned-row', failure('API pinned selection returns the queried row (owner: API repository)', 'pinned-row', apiPinnedRow.id));

  // API pinned miss: refuses and never falls back to the newest ACTIVE row.
  const apiMissDb = makeDb([]);
  await assert.rejects(
    () => repository.selectActiveScoringModel(apiMissDb, 'launch-v2@9.9.9'),
    (error) => {
      assert.equal(error.code, 'SCORING_MODEL_UNAVAILABLE', failure('API pinned miss error code (owner: API repository)', 'SCORING_MODEL_UNAVAILABLE', error.code));
      assert.equal(
        error.message,
        'scoring model pin launch-v2@9.9.9 matched no ACTIVE row; the API serves the pinned model or nothing, never the newest active row instead',
        failure('API pinned miss error message (owner: API repository)', 'scoring model pin launch-v2@9.9.9 matched no ACTIVE row; the API serves the pinned model or nothing, never the newest active row instead', error.message)
      );
      return true;
    }
  );
  assert.equal(apiMissDb.calls.length, 1, failure('API pinned miss issues one statement and never falls back (owner: API repository)', 1, apiMissDb.calls.length));
  assert.equal(apiMissDb.calls[0].sql, repository.SELECT_PINNED_SCORING_MODEL_SQL, failure('API pinned miss must stay on the pinned SQL (owner: API repository)', repository.SELECT_PINNED_SCORING_MODEL_SQL, apiMissDb.calls[0].sql));

  // OG-01 unpinned: requires EXACTLY ONE active model and refuses anything else.
  // The unpinned branch is only meaningful with SCORING_MODEL_PIN absent, so the
  // test clears it (and restores the prior value in a finally block) instead of
  // trusting the ambient environment.
  await withScoringModelPin(undefined, async () => {
    const og01TwoDb = makeCatalogDb({
      models: [
        { id: 'a', name: 'launch-v2', version: '2.4.0', role_weights: {} },
        { id: 'b', name: 'launch-v2', version: '2.5.0', role_weights: {} },
      ],
    });
    await assert.rejects(
      () => og01Catalog.loadOg01Catalog(og01TwoDb),
      (error) => {
        assert.equal(
          error.message,
          'expected exactly ONE active scoring_model row, found 2 (coverage cannot be derived unambiguously; set SCORING_MODEL_PIN=<name@version> to choose one)',
          failure('OG-01 unpinned with two active models (owner: scripts/lib/og01-catalog.js)', 'expected exactly ONE active scoring_model row, found 2 (coverage cannot be derived unambiguously; set SCORING_MODEL_PIN=<name@version> to choose one)', error.message)
        );
        return true;
      }
    );
    assert.equal(og01TwoDb.calls.length, 1, failure('OG-01 unpinned refusal issues one statement (owner: scripts/lib/og01-catalog.js)', 1, og01TwoDb.calls.length));
    assert.ok(og01TwoDb.calls[0].sql.includes("configuration->'role_weights'"), failure('OG-01 unpinned selection uses the role_weights projection (owner: scripts/lib/og01-catalog.js)', "configuration->'role_weights'", og01TwoDb.calls[0].sql));
    assert.ok(!og01TwoDb.calls[0].sql.includes('name = $1'), failure('OG-01 unpinned selection must not filter by name (owner: scripts/lib/og01-catalog.js)', 'no name = $1', og01TwoDb.calls[0].sql));
    assert.equal(og01TwoDb.calls[0].params, undefined, failure('OG-01 unpinned selection takes no parameters (owner: scripts/lib/og01-catalog.js)', undefined, og01TwoDb.calls[0].params));

    const og01ZeroDb = makeCatalogDb({ models: [] });
    await assert.rejects(
      () => og01Catalog.loadOg01Catalog(og01ZeroDb),
      (error) => {
        assert.equal(
          error.message,
          'expected exactly ONE active scoring_model row, found 0 (coverage cannot be derived unambiguously; set SCORING_MODEL_PIN=<name@version> to choose one)',
          failure('OG-01 unpinned with zero active models (owner: scripts/lib/og01-catalog.js)', 'expected exactly ONE active scoring_model row, found 0 (coverage cannot be derived unambiguously; set SCORING_MODEL_PIN=<name@version> to choose one)', error.message)
        );
        return true;
      }
    );
    assert.equal(og01ZeroDb.calls.length, 1, failure('OG-01 unpinned zero-row refusal issues one statement (owner: scripts/lib/og01-catalog.js)', 1, og01ZeroDb.calls.length));

    // Exactly one ACTIVE row: accepted, and the selected model is what the
    // catalog reports (the success case the zero/two-row refusals must not hide).
    const selected = {
      id: 'only-active',
      name: 'launch-v2',
      version: '2.4.0',
      role_weights: { CPU: { performance: 1 } },
    };
    const og01OneDb = makeCatalogDb({ models: [selected] });
    const catalog = await og01Catalog.loadOg01Catalog(og01OneDb);
    assert.deepEqual(
      catalog.model,
      { id: 'only-active', name: 'launch-v2', version: '2.4.0' },
      failure('OG-01 unpinned with exactly one active model returns the selected model (owner: scripts/lib/og01-catalog.js)', { id: 'only-active', name: 'launch-v2', version: '2.4.0' }, catalog.model)
    );
    assert.equal(og01OneDb.calls.length, 3, failure('OG-01 success reads the model then products and offers (owner: scripts/lib/og01-catalog.js)', 3, og01OneDb.calls.length));
    assert.equal(og01OneDb.calls[0].params, undefined, failure('OG-01 unpinned success takes no model parameters (owner: scripts/lib/og01-catalog.js)', undefined, og01OneDb.calls[0].params));
  });

  // OG-01 environment precedence: with no explicit pin, SCORING_MODEL_PIN selects
  // the model by name@version; an explicit options.pin overrides a conflicting
  // environment value. Both use the pinned role_weights projection.
  await withScoringModelPin('env-model@9.9.9', async () => {
    const envDb = makeCatalogDb({
      models: [
        { id: 'env-row', name: 'env-model', version: '9.9.9', role_weights: { CPU: { performance: 1 } } },
      ],
    });
    const envCatalog = await og01Catalog.loadOg01Catalog(envDb);
    assert.ok(envDb.calls[0].sql.includes('WHERE is_active = true AND name = $1 AND version = $2'), failure('OG-01 environment pin uses the pinned SQL (owner: scripts/lib/og01-catalog.js)', 'WHERE is_active = true AND name = $1 AND version = $2', envDb.calls[0].sql));
    assert.deepEqual(envDb.calls[0].params, ['env-model', '9.9.9'], failure('OG-01 environment pin parameters (owner: scripts/lib/og01-catalog.js)', ['env-model', '9.9.9'], envDb.calls[0].params));
    assert.deepEqual(envCatalog.model, { id: 'env-row', name: 'env-model', version: '9.9.9' }, failure('OG-01 environment pin selects the pinned model (owner: scripts/lib/og01-catalog.js)', { id: 'env-row', name: 'env-model', version: '9.9.9' }, envCatalog.model));

    // A different explicit pin wins over the environment value.
    const overrideDb = makeCatalogDb({
      models: [
        { id: 'explicit-row', name: 'launch-v2', version: '2.4.0', role_weights: { CPU: { performance: 1 } } },
      ],
    });
    const overrideCatalog = await og01Catalog.loadOg01Catalog(overrideDb, { pin: 'launch-v2@2.4.0' });
    assert.deepEqual(overrideDb.calls[0].params, ['launch-v2', '2.4.0'], failure('OG-01 explicit pin overrides the environment pin (owner: scripts/lib/og01-catalog.js)', ['launch-v2', '2.4.0'], overrideDb.calls[0].params));
    assert.deepEqual(overrideCatalog.model, { id: 'explicit-row', name: 'launch-v2', version: '2.4.0' }, failure('OG-01 explicit pin selects the explicit model (owner: scripts/lib/og01-catalog.js)', { id: 'explicit-row', name: 'launch-v2', version: '2.4.0' }, overrideCatalog.model));
  });

  // OG-01 pinned: uses the pinned role_weights SQL with [name, version].
  const og01PinnedDb = makeDb([]);
  await assert.rejects(
    () => og01Catalog.loadOg01Catalog(og01PinnedDb, { pin: 'launch-v2@2.4.0' }),
    (error) => {
      assert.equal(
        error.message,
        'scoring-model pin launch-v2@2.4.0 matched 0 active row(s); coverage cannot be derived unambiguously',
        failure('OG-01 pinned with zero matches (owner: scripts/lib/og01-catalog.js)', 'scoring-model pin launch-v2@2.4.0 matched 0 active row(s); coverage cannot be derived unambiguously', error.message)
      );
      return true;
    }
  );
  assert.equal(og01PinnedDb.calls.length, 1, failure('OG-01 pinned refusal issues one statement (owner: scripts/lib/og01-catalog.js)', 1, og01PinnedDb.calls.length));
  assert.deepEqual(og01PinnedDb.calls[0].params, ['launch-v2', '2.4.0'], failure('OG-01 pinned parameters (owner: scripts/lib/og01-catalog.js)', ['launch-v2', '2.4.0'], og01PinnedDb.calls[0].params));
  assert.ok(og01PinnedDb.calls[0].sql.includes('WHERE is_active = true AND name = $1 AND version = $2'), failure('OG-01 pinned SQL predicate (owner: scripts/lib/og01-catalog.js)', 'WHERE is_active = true AND name = $1 AND version = $2', og01PinnedDb.calls[0].sql));
});

test('API and scripts pinned-model SQL are byte-equal and the API fallback keeps its predicate and ordering', () => {
  const EXPECTED_PINNED_SQL = 'SELECT id, name, version, configuration FROM scoring_model WHERE name = $1 AND version = $2 AND is_active = true ORDER BY id ASC';

  assert.equal(
    repository.SELECT_PINNED_SCORING_MODEL_SQL,
    harnessPin.PIN_SQL,
    failure('API pinned SQL vs scripts PIN_SQL (owner A: API repository, owner B: scripts lib/model-pin.js)', harnessPin.PIN_SQL, repository.SELECT_PINNED_SCORING_MODEL_SQL)
  );
  assert.equal(
    repository.SELECT_PINNED_SCORING_MODEL_SQL,
    EXPECTED_PINNED_SQL,
    failure('API pinned SQL exact text (owner: API repository)', EXPECTED_PINNED_SQL, repository.SELECT_PINNED_SCORING_MODEL_SQL)
  );
  assert.ok(
    !repository.SELECT_PINNED_SCORING_MODEL_SQL.includes('LIMIT'),
    failure('pinned SQL must have no LIMIT so an ambiguous identity is detected (owner: API repository + scripts)', 'no LIMIT', repository.SELECT_PINNED_SCORING_MODEL_SQL)
  );

  // The API fallback (no pin) uses the newest ACTIVE row. The exact predicate
  // asserted here is: WHERE is_active = true ORDER BY created_at DESC, id ASC LIMIT 1.
  const EXPECTED_ACTIVE_SQL = 'SELECT id, configuration FROM scoring_model WHERE is_active = true ORDER BY created_at DESC, id ASC LIMIT 1';
  assert.equal(
    repository.SELECT_ACTIVE_SCORING_MODEL_SQL,
    EXPECTED_ACTIVE_SQL,
    failure('API fallback (newest ACTIVE) SQL exact text (owner: API repository)', EXPECTED_ACTIVE_SQL, repository.SELECT_ACTIVE_SCORING_MODEL_SQL)
  );
  assert.ok(
    repository.SELECT_ACTIVE_SCORING_MODEL_SQL.includes('WHERE is_active = true'),
    failure('API fallback SQL must keep its predicate WHERE is_active = true (owner: API repository)', 'WHERE is_active = true', repository.SELECT_ACTIVE_SCORING_MODEL_SQL)
  );
  assert.ok(
    repository.SELECT_ACTIVE_SCORING_MODEL_SQL.includes('ORDER BY created_at DESC, id ASC'),
    failure('API fallback SQL must keep its ordering ORDER BY created_at DESC, id ASC (owner: API repository)', 'ORDER BY created_at DESC, id ASC', repository.SELECT_ACTIVE_SCORING_MODEL_SQL)
  );
  assert.ok(
    repository.SELECT_ACTIVE_SCORING_MODEL_SQL.endsWith('LIMIT 1'),
    failure('API fallback SQL must keep LIMIT 1 (owner: API repository)', 'endsWith LIMIT 1', repository.SELECT_ACTIVE_SCORING_MODEL_SQL)
  );
});

test('the runtime loader selects by id only and never parses name@version', async () => {
  const EXPECTED_RUNTIME_SQL = 'SELECT id, name, version, description, configuration, is_active, created_at, updated_at FROM scoring_model WHERE id = $1';
  const sql = runtimeLoader.SELECT_SCORING_MODEL_SQL;

  assert.equal(
    sql,
    EXPECTED_RUNTIME_SQL,
    failure('runtime loader SQL exact text (owner: runtime Decision 11 loader)', EXPECTED_RUNTIME_SQL, sql)
  );
  assert.ok(
    sql.endsWith('WHERE id = $1'),
    failure('runtime loader must select by WHERE id = $1 (owner: runtime Decision 11 loader)', 'endsWith WHERE id = $1', sql)
  );
  for (const forbidden of ['name = $', 'version = $', 'ORDER BY', 'LIMIT', 'is_active = true', 'is_active IS TRUE']) {
    assert.ok(
      !sql.includes(forbidden),
      failure('runtime loader SQL must not contain ' + JSON.stringify(forbidden) + ' (owner: runtime Decision 11 loader)', 'no ' + forbidden, sql)
    );
  }
  assert.deepEqual(
    Object.keys(runtimeLoader).sort(),
    ['SELECT_SCORING_MODEL_SQL', 'loadScoringModel'],
    failure('runtime loader export surface (owner: runtime Decision 11 loader)', ['SELECT_SCORING_MODEL_SQL', 'loadScoringModel'], Object.keys(runtimeLoader).sort())
  );
  assert.equal(
    typeof runtimeLoader.parseModelPin,
    'undefined',
    failure('runtime loader must not export a pin parser (owner: runtime Decision 11 loader)', 'undefined', typeof runtimeLoader.parseModelPin)
  );
  for (const forbiddenExport of ['parseModelPin', 'normalizeModelPin', 'modelPinFromEnv', 'modelPinValue', 'resolvePinnedModel', 'DEFAULT_MODEL_PIN']) {
    assert.equal(
      runtimeLoader[forbiddenExport],
      undefined,
      failure('runtime loader must not expose ' + forbiddenExport + ' (owner: runtime Decision 11 loader)', undefined, runtimeLoader[forbiddenExport])
    );
  }

  // A pin-shaped string is NOT parsed: it is passed whole as the $1 id. With no
  // matching row the loader refuses; it never splits on '@' or selects by
  // name/version.
  const pinShapedId = 'launch-v2@2.4.0';
  const db = makeDb([]);
  await assert.rejects(
    () => runtimeLoader.loadScoringModel(pinShapedId, db),
    (error) => {
      assert.equal(error.code, 'SCORING_MODEL_UNAVAILABLE', failure('runtime loader no-row error code (owner: runtime Decision 11 loader)', 'SCORING_MODEL_UNAVAILABLE', error.code));
      assert.equal(error.field, pinShapedId, failure('runtime loader carries the whole pin-shaped string as field, unparsed (owner: runtime Decision 11 loader)', pinShapedId, error.field));
      return true;
    }
  );
  assert.equal(db.calls.length, 1, failure('runtime loader issues exactly one query (owner: runtime Decision 11 loader)', 1, db.calls.length));
  assert.equal(db.calls[0].sql, EXPECTED_RUNTIME_SQL, failure('runtime loader query SQL (owner: runtime Decision 11 loader)', EXPECTED_RUNTIME_SQL, db.calls[0].sql));
  assert.deepEqual(db.calls[0].params, [pinShapedId], failure('runtime loader passes the whole pin-shaped string as $1 without splitting (owner: runtime Decision 11 loader)', [pinShapedId], db.calls[0].params));
});
