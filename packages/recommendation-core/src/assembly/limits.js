'use strict';

/**
 * Change 1 v2 - full-build search safety cap.
 *
 * The streaming full search walks every assembled build instead of stopping at
 * `candidate_caps.max_builds_per_query`. This hard cap bounds the work: the
 * assembler throws SEARCH_LIMIT_EXCEEDED before emitting build 150,001 and
 * never returns a partial list.
 */
const MAX_BUILDS_SEARCHED = 150000;
const SEARCH_MAX_FIELD = 'search_max_builds';

module.exports = { MAX_BUILDS_SEARCHED, SEARCH_MAX_FIELD };
