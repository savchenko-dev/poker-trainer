# poker-sync

Sync backend for the poker trainer. Node 22, `node:http`, better-sqlite3.

Run: `npm ci && npm start` (or `npm run dev`), Docker: `docker build -t poker-sync . && docker run -p 8787:8787 -v poker-data:/app/data poker-sync`.

Env: `PORT` (default 8787), `DATA_DIR` (default `./data`, holds `sync.db`). Create `$DATA_DIR/backups/` to enable daily `sync-YYYY-MM-DD.db` copies, 14 kept.

API: `GET /api/health` -> `{ ok: true }`. `POST /api/sync` with header `x-user-id: <64 hex>` and body `{ since, changes: [{ kind: hand|stats|settings, id, updatedAt, deleted, data }] }` -> `{ cursor, changes, serverTime }`.

Limits: 1 MB body (413), 500 changes, 60 requests/min per user id (429), malformed id or body -> 400.

## Live tables

Run `./deploy.sh` from the repository root. The legacy `poker-sync` process owns unversioned
invitations and trainer sync. Deployment keeps that process and existing assets in place.
Each server revision has its own Compose project and `/api/poker/<version>` endpoint.
The invitation carries this version. Rooms live in RAM and do not survive a host reboot.

Before retiring an old revision, send SIGUSR2 to its Node process to disable creation of
new tables. Existing players can continue and rejoin. Wait for `GET /api/poker/<version>`
to return both `draining: true` and `busy: false` before stopping it. Never stop a busy
revision or the revision named by the current frontend. Unattended releases retain old
servers and assets. Monitor disk and RAM before publishing more server revisions.
