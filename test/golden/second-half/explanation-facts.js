'use strict';

// test/golden/second-half/explanation-facts.js — the structured data behind
// the Engine 6 explanation string, projected from the ONE fact owner
// (packages/recommendation-core/src/explanation/build-facts.js) so the golden
// pins the data without parsing prose.
//
// The projection is shared by the guarded capture script and the golden test,
// so the committed expected files and the assertion cannot drift apart.

const {
  componentsByRole,
  dominantContribution,
  biosRequirements,
  unknownRoles,
} = require('../../../packages/recommendation-core/src/explanation/build-facts');

/**
 * Project the structured facts embedded in the explanation string for one
 * scenario.
 *
 * @param {object} args
 * @param {Array} args.builds        the first-half builds, index-aligned with contributions
 * @param {Array} args.contributions item-1 contribution lists, aligned with builds
 * @param {Array} args.explained     the explainSelection() result
 * @param {object} args.budget       { amount, currency } passed to explainSelection
 * @returns {object} { budget, entries } pinned as `explanation_facts`
 */
function projectExplanationFacts({ builds, contributions, explained, budget }) {
  return {
    budget: { amount: budget.amount, currency: budget.currency },
    entries: explained.map((entry, index) => {
      const buildIndex = builds.indexOf(entry.build);
      if (buildIndex === -1) {
        throw new Error('explained[' + index + '].build is not among the supplied builds');
      }
      const byRole = componentsByRole(entry.build, 'explained[' + index + '].build');
      const dominant = dominantContribution(contributions[buildIndex]);
      return {
        persisted_rank: entry.persisted_rank,
        build_currency: entry.build.currency,
        dominant: dominant === null ? null : { role: dominant.role, type: dominant.type },
        unknown_roles: unknownRoles(byRole),
        bios_requirements: biosRequirements(byRole),
      };
    }),
  };
}

module.exports = { projectExplanationFacts };
