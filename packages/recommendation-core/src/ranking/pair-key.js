'use strict';

const { CandidateSelectionError, ERROR_CODES } = require('../candidates/errors');

/**
 * Change 1 v2 - shared (CPU, GPU) pair key for the full-search collector.
 *
 * Identity: (CPU product_id, GPU product_variant_id-or-''), with GPU omission
 * (iGPU path) as the literal 'OMITTED'. This must stay the same string as
 * select-archetypes.js pairKey / select-diverse.js pairKey (those legacy
 * modules are deliberately left unchanged).
 */
function pairKey(build) {
  let cpu;
  let gpu;
  for (const component of build.components) {
    if (component.component_role === 'CPU') cpu = component;
    else if (component.component_role === 'GPU') gpu = component;
  }
  if (cpu === undefined) {
    throw new CandidateSelectionError(
      ERROR_CODES.MISSING_REQUIRED_FIELD,
      'build',
      'build has no CPU component - contract violation (Decision 10 required_roles)'
    );
  }
  const gpuPairValue = gpu === undefined ? 'OMITTED' : (gpu.product_variant_id ?? '');
  return `${cpu.product_id}|${gpuPairValue}`;
}

module.exports = { pairKey };
