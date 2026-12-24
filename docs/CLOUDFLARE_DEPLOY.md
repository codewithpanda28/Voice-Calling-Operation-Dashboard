# Cloudflare Workers deploy (vc-dashboard)

Live URL: **https://vc-dashboard.codewithpanda28.workers.dev**

Target: `https://vc-dashboard.codewithpanda28.workers.dev`

- Runs fully on Cloudflare Workers Free (PC off still works, always-on HTTPS, permanent URL).
- Hyperdrive config `vc-dashboard-db` (id `4f786dca5187432cb77a71021f8e4596`) has query caching **disabled** (`--caching-disabled`) so template/saved-script writes are immediately visible on next read (important for `dashboard_template_overrides`).
- Storage tables in Railway Postgres: `dashboard_saved_scripts` (13 migrated records), `dashboard_template_overrides`. Built-in templates are bundled at deploy via `npm run build:worker`.

## Prerequisites

- Wrangler logged in to the Cloudflare account that owns the Worker and Hyperdrive config.
- Hyperdrive config already created (binding `HYPERDRIVE`, id in `wrangler.toml`).
  To create one on a fresh account:

```bash
npx wrangler hyperdrive create vc-dashboard-db \
  --connection-string="postgres://USER:PASSWORD@HOST:PORT/DATABASE"
# copy the returned id into wrangler.toml [[hyperdrive]] id
```

- Railway Postgres must be reachable from Cloudflare Hyperdrive.

## Secrets / vars

Set secrets (values are never committed):

```bash
npx wrangler secret put TEMPLATE_PASSCODE
npx wrangler secret put CALLING_USER_ID
npx wrangler secret put CALLING_SHOP
npx wrangler secret put CALLING_APP_URL
npx wrangler secret put CALLING_DATABASE_URL      # optional; local fallback only, Worker uses HYPERDRIVE
npx wrangler secret put VOICE_CALLING_API_BASE   # optional; defaults to https://api.aicalling.shop/api/v1
```

`CALLING_DATABASE_URL` is used by the local Node server only (from `.env`). The Worker reads
the database connection string from the `HYPERDRIVE` binding, not from a secret. You may still
set `CALLING_DATABASE_URL` as a Worker secret if you want it available as a fallback.

## Build + dry run + deploy

```bash
npm install
npm run build:worker
npx wrangler deploy --dry-run --outdir /tmp/vc-worker-dist
npx wrangler deploy
```

`npm run build:worker` regenerates `worker/builtin-templates.js` from `templates/`.
`npm run deploy:worker` runs the build and then `wrangler deploy`.

## Post-deploy checks

```bash
curl -s https://vc-dashboard.codewithpanda28.workers.dev/api/templates | head
curl -s https://vc-dashboard.codewithpanda28.workers.dev/api/saved-scripts | head
curl -s https://vc-dashboard.codewithpanda28.workers.dev/ | head
```

## Local Node server (unchanged)

```bash
npm start            # localhost:3000 (auto next port if busy)
npm run dev          # localhost:4000
```

Local uses `CALLING_DATABASE_URL` from `.env` and the same Postgres tables
(`dashboard_saved_scripts`, `dashboard_template_overrides`).
