# Recipe: deploy the API to a free host

**Current status (2026-12-25):** no free host is a launch target. The Render Free demo origin
`https://morocco-pc.onrender.com` was suspended on 2026-11-06 and its deletion is pending (R-05); do
not redeploy it. The Koyeb free tier was removed; do not follow old Koyeb steps. API hosting is
**Render recommended, owner decision pending** (B6), declared by `render.yaml`. The launch path is
[`first-eu-launch.md`](first-eu-launch.md); production is [`deploy-eu-colocation.md`](deploy-eu-colocation.md).

Read `deploy-eu-colocation.md` §1 before setting any database variable. On these hosts `DATABASE_URL`
is the real target: set `API_ALLOW_SHARED=1` and do not set `TEST_DATABASE_URL`. The readiness gate
accepts `--platform=northflank` and `--platform=render` only (the Koyeb mode was removed 2026-10-29).

The full survey, host setup steps and dated measurements are archived at
[`docs/archive/recipes/deploy-free-host.md`](../archive/recipes/deploy-free-host.md).

## 1. What the repository already provides

| Need | Where it is | Host setting |
|---|---|---|
| Image build from the repo root | `apps/api/Dockerfile` (context = repository root) | Builder: Dockerfile, path `apps/api/Dockerfile`, context `/` |
| Port | `EXPOSE 3000`; the server reads `PORT` (`Number(source.PORT) \|\| 3000`) | Port `3000`, HTTP |
| Bind address | `HOST=0.0.0.0` is already the default | Set as an env var anyway |
| Health check | `GET /v1/health` (`apps/api/src/routes/health.js`) | HTTP health check, path `/v1/health`, port `3000` |

No application code changes are needed for either host. The image carries no connection string:
`apps/api/src/db.js` refuses to start unless the target is provably the isolated TEST branch or
`API_ALLOW_SHARED=1` is set explicitly.

## 2. The free options that still exist (checked 2026-10-28)

| Host | Free plan | Always on? | Card | Verdict |
|---|---|---|---|---|
| **Northflank** Developer Sandbox | 2 services, 2 jobs, 1 add-on; up to $20/mo of resources on Northflank Cloud | **Yes, no sleeping** | **Yes, hour zero.** The pricing page says "No card needed", but creating a service answers `409 Please complete your account by adding a default payment method` until one is on file (measured 2026-10-28) | **Superseded (2026-12-25): no free host is a launch target.** The only free option that kept the always-on requirement |
| **Render** Free | 1 free web service, 750 instance-hours per workspace per month, no persistent disk | **No** — spins down after 15 minutes idle, ~1 minute cold start | **Yes** — a card is required even for a Free instance (measured 2026-10-28: the Add Card modal appears before `Deploy web service`, for a **$1 temporary authorization**, not a charge) | A demo origin. **Every latency number taken here is invalid** |

- Fly has no free tier: its always-on settings describe a paid host. Render is recommended with owner
  decision pending (B6); `render.yaml` declares it.
- Both free tiers are documented by their owners as not for production use. This is a trial or demo
  origin, never the launch path (`first-eu-launch.md`).
- **No free host is both card-free and always-on.** Northflank is card-required, always-on, with
  about $12/month exposure at `nf-compute-50` inside the $20/month Sandbox allowance; Render is
  card-required, sleeps after 15 idle minutes, and bills overage once a card is on file instead of
  suspending. Other hosts checked in 2026-10-28 (Oracle Cloud, Google Cloud Run, Azure Container Apps,
  Back4App, Koyeb, Hugging Face Spaces, SnapDeploy, Railway, Fly.io, Heroku/Vercel/Netlify) are in
  the archived survey; none is both card-free and always-on.

## 3. Option A — Northflank Developer Sandbox (superseded — historical option)

**Superseded (2026-12-25):** no free host is a launch target; do not deploy a free host for launch.
See the status note at the top of this file.

Use the existing `Default` project (a Sandbox team may hold exactly one free project). Deploy in
`europe-west` or `us-central` (not Frankfurt; the region list was measured on 2026-10-28). Create a
service from the GitHub repository with Dockerfile path `apps/api/Dockerfile`, build context `/`, port
`3000` and HTTP health check `/v1/health`. Use plan `nf-compute-50` (0.5 vCPU / 1 GB) — the smallest
plan that fits the Sandbox allowance. Set `DATABASE_URL`, `API_ALLOW_SHARED=1`, `PORT=3000`,
`HOST=0.0.0.0`, `LOG_LEVEL=info`, `LOG_PRETTY=0` and `ENGINE_VERSION` (short git sha; unset defaults to
`dev`, which every persisted pass records). Do not set `TEST_DATABASE_URL`.

**Card and cost warning:** a card is required even on Sandbox. Entering it charges nothing; billing
is threshold-driven ($50 minimum threshold), the Sandbox allowance is up to $20/month, and one
always-on `nf-compute-50` service is about $12/month. Keep exactly one service, no volumes or add-ons,
and delete it after the verification.

## 4. Option B — Render Free (fallback)

Use this when you prefer not to carry Northflank's ~$12/month exposure and accept the spin-down; it
is unusable for latency measurement. **Both options require a card.** Render asks for one before
deploying even on Free ($1 temporary authorization hold). Once a card is on file, Render bills
overage instead of suspending: outbound bandwidth beyond the Hobby allowance of 5 GB/month is
$0.15/GB, and build minutes beyond the allowance are $5 per additional 1,000. A sleeping service
takes about a minute to wake; the filesystem is ephemeral and there is no SSH, so diagnosis is
HTTP-only.

Create a **Web Service** from the repository with Docker, root directory the repository root,
Dockerfile path `apps/api/Dockerfile`, build context `.`, instance **Free** and the region matching
the database (measured 2026-10-28: Ohio for `DATABASE_URL`; Frankfurt only for a Frankfurt branch).
Do **not** set `PORT`; Render injects it. Health check path is `/v1/health`; use the same environment
variables as Option A minus `PORT`. The free tier answers `/robots.txt` with "disallow all" while
asleep and may suspend a service that makes an uncommonly high volume of outbound traffic (database
access counts).

## 5. Verify the deployed origin

Both hosts assign the public hostname, so pass it explicitly:

```bash
node scripts/check-origin-readiness.js --platform=northflank --origin=https://<your-service-host>
node scripts/check-origin-readiness.js --platform=render      --origin=https://<your-service-host>
```

Expected: `PREFLIGHT OK - origin: <url>` and exit 0. This checks that `GET /v1/health?probe=preflight`
answers 2xx with `status: "ok"` and `db: "ok"`. A 200 with `db: "down"` fails. Health-only modes allow
a **60 s** cold start for a scale-to-zero host; a timeout means "not awake yet". Also confirm
`GET /v1/docs/json` returns the OpenAPI document (`apps/api/src/routes/docs.js`).

### 5.1 Measured on the first real deployment (2026-10-28, archived record)

The Render Free demo origin `https://morocco-pc.onrender.com` answered `PREFLIGHT OK`. Its health
response carried `engine_version: "dev"` because `ENGINE_VERSION` was unset; its latency floor was
about 270 ms per request; and `check-deployed-role.js` answered FAIL (`neondb_owner`, OG-54 item 1).
The origin was suspended on 2026-11-06 and is dead. Full measurements are in the archived record.

## 6. Not covered

- `TRUST_PROXY` for either proxy chain is not pinned. Confirm the forwarded-header behaviour on the
  live origin before relying on per-IP limits; the original pin procedure is Fly-specific
  (`deploy-eu-colocation.md` §8.4) and does not transfer to Render (Decision 64).
- `check-deployed-role.js` and the role/smoke scripts read `pg_stat_activity` and are not part of
  this recipe.
- The latency measurement chain belongs on a paid, always-on host; on Render Free and Northflank
  Sandbox it measures the wrong shape.
- Neither host is a launch target. `first-eu-launch.md` stays the owner sequence, and
  `deploy-eu-colocation.md` stays the production runbook.
