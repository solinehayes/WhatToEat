# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal, local app to browse the current HelloFresh **FR** weekly menu, pick recipes (with per-recipe servings), build a combined shopping list, and keep a local JSON archive of every week's recipes. The UI text is in French. See [README.md](README.md) for the full API table and archive format.

## Commands

Run from the repo root (the root `package.json` delegates to `server/` and `client/` via `npm --prefix`):

```bash
npm install                    # postinstall also installs server/ and client/ deps
npm run dev                    # nodemon API on :3001 + Vite on :5173 (proxies /api → :3001)
npm run build                  # vite build → client/dist
npm start                      # Express serves API + client/dist on :3001
npm run archive                # archive current week (skips if already archived)
npm run archive -- --force     # re-fetch and overwrite
npm run archive -- --week 2026-W38 --concurrency 4
npm run archive -- --images    # backfill missing recipe images, all archived weeks
```

There are no tests, linter, or formatter configured.

Env vars: `PORT` (server, default 3001), `API_TARGET` (Vite proxy target), `RECIPEES_DATA_DIR` (archive root, default `data/`).

Target runtime is Node ≥ 16.18 — avoid syntax/APIs newer than that, and don't bump the pinned Vite 4 / React 18 versions unless also moving to Node 20.

## Architecture

```
client (React/Vite, ESM)  ──/api──▶  server (Express, CommonJS)  ──▶  hellofresh.fr
                                            │
                                            └──▶  data/weeks/<ISO-week>/  (JSON archive)
```

The server exists because the browser can't call HelloFresh directly (CORS + bearer token).

- [server/hellofresh.js](server/hellofresh.js) — all upstream access. `fetchMenu()` scrapes `https://www.hellofresh.fr/menus`, parses the embedded `__NEXT_DATA__` JSON (`extractNextData()`), and **also harvests the page's bearer token** into `tokenCache`. `getRecipe()` calls the `/gw/api/recipes/:id` endpoint with that token (a 401/403 clears the token, refetches the menu to get a new one, and retries once). In-memory caches: menu 30 min, raw recipes 6 h. Quantities come from the recipe's `yields` entry matching the servings (1–6, `MIN_SERVINGS`/`MAX_SERVINGS`). `buildShoppingList()` aggregates ingredients by type and unit across selections. Upstream failures throw `UpstreamError`, which `index.js` maps to an HTTP status (502 when HelloFresh markup/token breaks — fix in `extractNextData()`/`fetchMenu()`).
- [server/pantry.js](server/pantry.js) — `PANTRY_STEMS` decides which ingredients go in the separate "pantry staples" section of the shopping list.
- [server/archive.js](server/archive.js) — writes/reads the local archive. The first `GET /api/menu` of a new week triggers `archiveCurrentWeekInBackground()` (non-blocking, fire-and-forget). `archive.cli.js` is the same thing on demand. Archived ingredients are normalized **to 2 servings only** (`ARCHIVE_SERVINGS`); nutrition and step HTML are dropped. The main image is downloaded by `ensureImage()` (via `fetchArchiveImage()`); image failures are reported separately and never make a week partial. `listArchivedRecipes()` is cached keyed on each week's `menu.json` and `images/` dir mtimes.
- Recipes saved from a pasted URL (`saveRecipeFromUrl()`) go to `data/manual/`. In `archive.js`, the group id `MANUAL` (`"manual"`) is accepted wherever a week id is (`groupDir()`, `recipeFile()`, `imageFile()`, the image route, `?week=`), and list entries use `week: "manual"`.
- [server/ratings.js](server/ratings.js) — ★/👎 ratings in `data/ratings.json`, keyed by recipe id. They are merged into `/api/archive/recipes` in the route, not inside the cached `listArchivedRecipes()`.
- [server/index.js](server/index.js) — routes, input validation (recipe ids are 24 hex chars, weeks `YYYY-Www`, max 15 recipes per shopping list), and serving `client/dist` in production.
- [client/src/App.jsx](client/src/App.jsx) — single top-level state holder; `view` switches between `menu`, `list` (shopping list), and `archive` (the "Recettes sauvegardées" page, `ArchivePage.jsx`). Selections are a `Map<id, servings>`. All HTTP goes through [client/src/api.js](client/src/api.js).

Only the **current** week is available live — HelloFresh no longer serves past weeks, which is why the archive exists.

## Archive data

`data/weeks/<ISO-week>/` is **committed to git on purpose** (it's the irreplaceable record), not build output. Layout: `menu.json` (week metadata: `weekStart`, `month`, `season` ∈ `hiver|printemps|ete|automne`, plus ordered courses), `recipes/<id>.json`, and `images/<id>.jpg` (served by `GET /api/archive/images/<week>/<id>.jpg`). `data/manual/` (recipes saved from a URL) and `data/ratings.json` are user data too. A recipe JSON with no `imagePath` key predates image archiving; `imagePath: null` means HelloFresh has no image. The presence of `menu.json` means "this week is archived"; `menu.partial.json` (gitignored) means some recipes failed and will be retried next run. Don't hand-edit or delete these files.
