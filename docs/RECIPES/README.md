# docs/RECIPES — deployment, release and documentation governance

This directory holds the recipes that cross project boundaries. Layer-specific procedures live with
their owner:

| Recipe | Purpose |
|---|---|
| [`deploy-eu-colocation.md`](deploy-eu-colocation.md) | co-locate in the EU: Neon Frankfurt plus a deployed API (P1 Sprint 1 Steps 4–9) |
| [`deploy-free-host.md`](deploy-free-host.md) | deploy the API to a free host (current options and warnings; full survey archived) |
| [`first-eu-launch.md`](first-eu-launch.md) | the owner checklist for the first EU launch, in runnable order |
| [`release-in-two-stages.md`](release-in-two-stages.md) | release the code first, then the scoring model |
| [`step-5-database-acceptance.md`](../archive/acceptance/step-5-database-acceptance.md) (archived) | the Step 5 §19.3 database acceptance on an isolated, seeded branch: Part I now, Part II gated on the `EXPECTED` reconciliation, preconditions, the measured catalogue counts, suite order, and the corrected per-file residue map |
| [`add-an-agent-visible-status-claim.md`](add-an-agent-visible-status-claim.md) | how to add or change a status claim an agent reads |

Elsewhere:

| Area | Recipes |
|---|---|
| Engine | [`../../packages/recommendation-core/docs/recipes/`](../../packages/recommendation-core/docs/recipes/) |
| Database (migrations, seeds, role) | [`../../database/recipes/`](../../database/recipes/) |
| Offer ingestion | [`../../apps/offer-ingestion/docs/recipes/`](../../apps/offer-ingestion/docs/recipes/) |

Deployment recipes describe operator actions. They do not authorize a deployment, a database write or
a credential use: those need the owner's explicit go-ahead and, for a real database write, a recorded
restore point.
