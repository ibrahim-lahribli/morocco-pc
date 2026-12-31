'use strict';

// scripts/lib/result-shape.js - pure helpers for the two orchestrator result
// shapes (R-53).
//
// Legacy snapshots/full-run results carry `builds` (the assembled build list).
// A scoring model with `configuration.full_search === true` instead returns a
// selected-only shape: a snapshot carries `search` (with `emitted_builds`),
// `selection`, `explained` and NO `builds`; a full-run result carries `search`,
// `selected`, `archetypes` and NO `builds`/`ranked`/`top_n`.
//
// Scripts that only need a COUNT read it from either shape through these
// helpers. Scripts that need EVERY build (to rank, compare or inspect every
// pre-existing signature) call `requireAllSnapshotBuilds` or
// `assertNotFullSearchModel` and refuse a full-search model explicitly instead
// of weakening their check on the selected subset.

/** True when a snapshot (or full-run result) came from the full-search path. */
function isFullSearchSnapshot(snapshot) {
  return Boolean(snapshot && snapshot.search && snapshot.search.mode === 'full');
}

/** True when a full-run result came from the full-search path. */
function isFullSearchResult(result) {
  return isFullSearchSnapshot(result);
}

/**
 * Number of assembled builds in a snapshot: legacy `builds.length` or the
 * full-search `search.emitted_builds` counter.
 *
 * @throws {Error} when the snapshot carries neither shape - never guesses 0.
 */
function snapshotBuildCount(snapshot) {
  if (snapshot && Array.isArray(snapshot.builds)) return snapshot.builds.length;
  if (isFullSearchSnapshot(snapshot)
    && snapshot.search !== null
    && typeof snapshot.search.emitted_builds === 'number'
    && Number.isFinite(snapshot.search.emitted_builds)) {
    return snapshot.search.emitted_builds;
  }
  throw new Error('result-shape: snapshot carries neither legacy `builds` nor full-search `search.emitted_builds`');
}

/**
 * Number of assembled builds in a full-run result: legacy `builds.length` or the
 * full-search `search.emitted_builds` counter.
 *
 * @throws {Error} when the result carries neither shape - never guesses 0.
 */
function resultBuildCount(result) {
  if (result && Array.isArray(result.builds)) return result.builds.length;
  if (isFullSearchResult(result)
    && result.search !== null
    && typeof result.search.emitted_builds === 'number'
    && Number.isFinite(result.search.emitted_builds)) {
    return result.search.emitted_builds;
  }
  throw new Error('result-shape: full-run result carries neither legacy `builds` nor full-search `search.emitted_builds`');
}

/**
 * Return the snapshot's complete build list, or refuse a full-search snapshot
 * explicitly. This is for scripts that truly need every build (ranking the full
 * set, comparing every pre-existing signature, enumerating structure): a
 * full-search snapshot only keeps the selected archetypes plus counters, so
 * returning them instead would silently weaken the check.
 *
 * @param {object} snapshot the orchestrator snapshot
 * @param {string} label the caller's name, used in the refusal message
 * @returns {Array} the legacy builds array
 */
function requireAllSnapshotBuilds(snapshot, label) {
  if (snapshot && Array.isArray(snapshot.builds)) return snapshot.builds;
  if (isFullSearchSnapshot(snapshot)) {
    throw new Error(label + ' refuses a full_search scoring model: this check needs EVERY build,'
      + ' but a full-search snapshot carries only `selection`/`explained` and search counters'
      + ' (no `builds` array)');
  }
  throw new Error(label + ': snapshot carries no `builds` array');
}

/**
 * Refuse a scoring model whose configuration enables full_search.
 *
 * @param {object} model the pinned scoring model row
 * @param {string} label the caller's name, used in the refusal message
 * @param {string} reason why this script needs the complete build list
 */
function assertNotFullSearchModel(model, label, reason) {
  const configuration = model && model.configuration;
  if (configuration && configuration.full_search === true) {
    const identity = model.name && model.version ? ' (' + model.name + ' ' + model.version + ')' : '';
    throw new Error(label + ' refuses a full_search scoring model' + identity + ': ' + reason);
  }
}

module.exports = {
  isFullSearchSnapshot,
  isFullSearchResult,
  snapshotBuildCount,
  resultBuildCount,
  requireAllSnapshotBuilds,
  assertNotFullSearchModel,
};
