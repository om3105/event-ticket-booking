# Deploy Frontrow on Vercel

Build the React client from the repository root and stage a standalone FastAPI project. The staging command runs locally and never contacts a database or a hosting service.

```sh
npm --prefix client ci
npm --prefix client run build
work=$(mktemp -d)
python3 deploy/vercel/bundle.py "$work/frontrow"
```

The bundle includes the shared API modules, a Vercel entrypoint and the built client. FastAPI serves the home page from `index.html`. The assets live in `public/`. A fresh staging directory avoids leftover assets from previous builds.

## Configure the database

Use a Turso database dedicated to this deployment. Set these environment variables in the Vercel project.

| Variable | Value |
| --- | --- |
| `TURSO_DATABASE_URL` | Connection URL of the chosen database |
| `TURSO_AUTH_TOKEN` | Database token with read and write access |
| `JWT_SECRET` | Stable random secret of at least 32 characters, used for sessions and admission codes |

Keep credentials in your environment or secret manager. Use a separate database and secret for previews so test bookings stay separate.

To initialize a database, make its two Turso variables available in your shell and confirm they point to the intended database. Run the following with Python 3.13.

```sh
python3.13 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install -r "$work/frontrow/requirements.txt"
"$work/venv/bin/python" "$work/frontrow/initialize.py"
```

The script creates missing tables and indexes, then inserts missing sample events and programme details using stable event IDs. Repeating it preserves existing dates, prices, capacity, edits and bookings. It creates no accounts. Run it again when a release adds tables or indexes. The server does not run it on startup.

## Publish

From the staged directory, use the Vercel CLI to link the intended project. Check the selected account and project before publishing.

```sh
cd "$work/frontrow"
vercel link
vercel deploy --prod
```

Check `/health` and sign in to verify that the event list loads. A successful health check alone does not exercise the database. For later releases, rebuild the client and stage a fresh bundle or pass a dedicated, already linked staging directory to `bundle.py`. It replaces matching files and keeps the existing project link.
