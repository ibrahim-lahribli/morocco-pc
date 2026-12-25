# Recipe: add a scoring-model version

Scoring policy lives in a **versioned `scoring_model` row**, never in code constants.

1. Read Decision 3 (`scoring_model.configuration` contract) and Decision 13 (score formula).
2. The active lineage is `launch-v2` through `launch-v2@2.5.0` (the repo pin in `render.yaml`; `launch-v2@2.4.0` carries the committed golden gate record), while `seed-minimal-v1@1.0.0` is INACTIVE — do not mutate any existing row; INSERT a new version row
   (new `version`, same or evolved `configuration` JSON: caps, weights, penalties).
3. Configuration keys in use: `top_k_per_role`, `max_builds_per_query`,
   `unknown_compat_penalty`, `neutral_baseline`, `no_evidence_penalty`, role weights,
   and (Decision 59) the OPTIONAL `candidate_caps.top_k_by_role`, a closed map of
   canonical component role -> positive integer that overrides `top_k_per_role`
   for the roles it names; every other role keeps the uniform K.
4. Record the why in the decision log FIRST (a config change that changes outcomes is a
   decision, not a tweak) — see Decision 24 for the format of a re-evaluation entry.
5. Beware the interacting caps: Decision 25 shows `max_builds_per_query` starves the O4
   diversity objective; a cap change is not automatically an improvement.
6. Insert via a seed (see [`database/recipes/add-a-seed.md`](../../../../database/recipes/add-a-seed.md)); update `CONTEXT.md`'s "Active model" status in
   the same session.

Verify:

```bash
node scripts/run-seeds.js --dry-run
node scripts/run-seeds.js --test-db --confirm-test-db   # TEST branch; shared needs --restore-point=<id>
node scripts/measure-orchestrator.js    # behavior change measured, not assumed (TEST branch)
npm run test:core
npm run test:unit
```
