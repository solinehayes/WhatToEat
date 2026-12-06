# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal, local app to browse the current HelloFresh **FR** weekly menu, pick recipes (with per-recipe servings), build a combined shopping list, and keep a local JSON archive of every week's recipes. The UI text is in French. See [README.md](README.md) for the full API table and archive format.

## Commands

Run from the repo root (the root `package.json` delegates to `server/` and `client/` via `npm --prefix`):

```bash
npm install                    # postinstall also installs server/ and client/ deps
npm run dev                    # Vite on :5173 + local server on :3001 (only for "add from URL")
npm run build                  # vite build → client/dist
npm start                      # Express serves API + client/dist on :3001
npm run archive                # archive current week (skips if already archived)
npm run archive -- --force     # re-fetch and overwrite
npm run archive -- --week 2026-W38 --concurrency 4
npm run archive -- --images    # backfill missing recipe images, all archived weeks
npm run sync                   # push data/ (weeks, manual recipes, images) to Supabase
```

There are no tests, linter, or formatter configured.

Env vars: `PORT` (server, default 3001), `API_TARGET` (Vite proxy target), `RECIPEES_DATA_DIR` (archive root, default `data/`); client: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (`client/.env.local`); server/sync: `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (repo-root `.env`).

Target runtime is Node ≥ 16.18 — avoid syntax/APIs newer than that, and don't bump the pinned Vite 4 / React 18 versions unless also moving to Node 20.

## Architecture

```
browser (React/Vite, ESM) ──▶ Supabase (auth, ratings, weeks/recipes tables, recipe-images bucket)
GitHub Action (Wed+Sat) ──▶ archive.cli.js ──▶ hellofresh.fr ──▶ data/ in git ──▶ Supabase
local only: Express (CommonJS) ──▶ hellofresh.fr   ("add from URL")
```

The client no longer needs a server: it reads everything from Supabase, so it can be deployed as a static site. The browser can't call HelloFresh (CORS + bearer token), so fetching happens in Node: the weekly GitHub Action, or the local Express server.

- [client/src/App.jsx](client/src/App.jsx) — single top-level state holder; `view` switches between `menu`, `list` (shopping list), and `archive` (the "Recettes sauvegardées" page, `ArchivePage.jsx`). Selections are a `Map<id, { servings, week, … }>`. All data access goes through [client/src/api.js](client/src/api.js).
- **Menu de la semaine** = the latest week in the `weeks` table (`getMenu()` in `api.js`), not a live fetch.
- **Shopping list** is computed in the browser ([client/src/lib/shoppingList.js](client/src/lib/shoppingList.js)): saved ingredients are for 2 servings (`ARCHIVE_SERVINGS`), scaled linearly, aggregated by ingredient type + unit; `PANTRY_STEMS` decides the "pantry staples" section.
- **Supabase**, called directly from the browser ([client/src/supabase.js](client/src/supabase.js)): auth (usernames mapped to the pseudo-email `<username>@recipees.local`, a full email is accepted too; sign-ups disabled, accounts created in the dashboard), per-user ★/👎 `ratings`, and the recipe tables. Schema: [supabase/schema.sql](supabase/schema.sql) — `ratings` (RLS: own rows only), `weeks` / `recipes` (full recipe JSON in `data`) / `week_recipes` (read-only for `authenticated`), public bucket `recipe-images` (`<id>.jpg`). [client/src/main.jsx](client/src/main.jsx) shows `LoginPage` until there's a session. Config: `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `client/.env.local`.
- [server/hellofresh.js](server/hellofresh.js) — upstream access, used by the archive. `fetchMenu()` scrapes `https://www.hellofresh.fr/menus`, parses the embedded `__NEXT_DATA__` JSON (`extractNextData()`), and **also harvests the page's bearer token** into `tokenCache`. `fetchRecipeRaw()` calls `/gw/api/recipes/:id` with that token (a 401/403 clears the token, refetches the menu, and retries once). Failures throw `UpstreamError` — when HelloFresh markup/token breaks, fix `extractNextData()`/`fetchMenu()`.
- [server/archive.js](server/archive.js) — writes the git archive. `archive.cli.js` archives the current week (then syncs it to Supabase if configured). Archived ingredients are normalized **to 2 servings only** (`ARCHIVE_SERVINGS`); nutrition and step HTML are dropped. The main image is downloaded by `ensureImage()`; image failures never make a week partial. Recipes saved from a pasted URL (`saveRecipeFromUrl()`) go to `data/manual/`; the group id `MANUAL` (`"manual"`) is accepted wherever a week id is.
- [server/supabase-sync.js](server/supabase-sync.js) — mirrors `data/` into Supabase (plain REST via node-fetch, secret key from env or repo-root `.env`; idempotent upserts, uploads only missing images). Run by `npm run sync`, after `archive.cli.js`, and after `saveRecipeFromUrl`. **git `data/` stays the source of truth**; Supabase is the copy the site reads.
- [server/index.js](server/index.js) — local-only: `GET /api/health` (the client shows "add from URL" only when it answers) and `POST /api/archive/recipes`; serves `client/dist` with `npm start`.
- [.github/workflows/archive-week.yml](.github/workflows/archive-week.yml) — runs `archive.cli.js` Wed + Sat (with `SUPABASE_URL` / `SUPABASE_SECRET_KEY` repo secrets), commits `data/weeks/`.

Only the **current** week is available from HelloFresh — past weeks are gone, which is why the archive exists.

## Archive data

`data/weeks/<ISO-week>/` is **committed to git on purpose** (it's the irreplaceable record), not build output. Layout: `menu.json` (week metadata: `weekStart`, `month`, `season` ∈ `hiver|printemps|ete|automne`, plus ordered courses), `recipes/<id>.json`, and `images/<id>.jpg` (mirrored to the Supabase `recipe-images` bucket). `data/manual/` (recipes saved from a URL) are user data too; `data/ratings.json` is the pre-Supabase shared ratings file, kept for the record. A recipe JSON with no `imagePath` key predates image archiving; `imagePath: null` means HelloFresh has no image. The presence of `menu.json` means "this week is archived"; `menu.partial.json` (gitignored) means some recipes failed and will be retried next run. Don't hand-edit or delete these files.
