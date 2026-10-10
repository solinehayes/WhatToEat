# Recipees

Browse the current **HelloFresh FR** weekly menu, keep the vegetarian & fish
options, pick the recipes you want to cook, set the portions for each
(2 by default), and generate one combined shopping list plus a link to each
recipe.

![flow](https://img.shields.io/badge/menu-%E2%86%92%20select%20%E2%86%92%20shopping%20list-1e7a3d)

## Requirements

- Node.js **≥ 16.18** (tested on 16.18.1). Node 20 LTS also works and lets you
  bump the pinned Vite/React versions.
- Internet access (the app reads live data from `hellofresh.fr`).

## Install & run (development)

```bash
npm install          # also installs server/ and client/ deps
npm run dev           # starts API on :3001 and Vite on :5173
```

Open <http://localhost:5173>. The Vite dev server proxies `/api/*` to the
backend.

## Production-ish build

```bash
npm run build         # builds client/ into client/dist
npm start             # serves API + built client on http://localhost:3001
```

## How it works

```
client (React/Vite)  ──/api──▶  server (Express)  ──▶  hellofresh.fr
```

The browser can't call HelloFresh directly (CORS + a bearer token), so a small
Node proxy does it:

| Endpoint | What it does |
| --- | --- |
| `GET /api/menu` | Downloads `https://www.hellofresh.fr/menus`, reads the embedded `__NEXT_DATA__` JSON (`ssrPayload.courses`), and returns a trimmed recipe list plus the active week. Also caches the page's own bearer token. Cached ~30 min. |
| `GET /api/recipe/:id?servings=N` | Calls `https://www.hellofresh.fr/gw/api/recipes/:id` with that token, picks the `yields == N` quantities (N = 1–6, default 2), and joins them with ingredient names/images. Cached ~6 h. |
| `POST /api/shopping-list` | `{ items: [{ id, servings }, ...] }` → fetches each recipe at its own serving count and aggregates ingredients by type, summing amounts per unit. Pantry staples are split into their own section. (Legacy `{ ids: [...] }` still works, defaulting to 2 servings.) |
| `GET /api/archive/status` | `{ archivedWeeks: ["2026-W38", …] }` — which weeks are already saved locally (see **Recipe archive** below). |
| `GET /api/archive/weeks` | `{ weeks: [{ week, season, month, weekStart, recipeCount }] }` for the saved-recipes page filters. |
| `GET /api/archive/recipes` | `{ recipes: [...] }` — one entry per saved (week, recipe), enough for the grid, with its `rating`. Recipes saved from a link have `week: "manual"`. Cached until a week is (re-)archived. |
| `POST /api/archive/recipes` | `{ url, season? }` → saves any HelloFresh recipe from its link (`…/recipes/<name>-<id>`) into `data/manual/`, tagged with `season` (one of `hiver\|printemps\|ete\|automne`, defaults to the current season). Returns `{ id, week, name, season, alreadySaved }`. |
| `PUT /api/archive/ratings/:id` | `{ rating: "star" \| "down" \| null }` — rate an archived recipe. |
| `GET /api/archive/images/<week>/<id>.jpg` | The archived main image of a recipe (served from disk; `<week>` can be `manual`). |
| `GET /api/archive/recipes/:id?week=<w>` | The full archived recipe (ingredients + steps) for the detail view. `id` must be 24 hex chars; `week` must be `YYYY-Www`. |

Only the **current** week is available — HelloFresh serves just the live week to
the page, and the old per-week API is discontinued.

## Recipe archive

HelloFresh could lock the API down one day, and a past week's menu is never
retrievable. So the app keeps a local JSON copy of every week it sees.

- **When** — the first `GET /api/menu` each week kicks off a background job (if
  that week isn't saved yet). It writes ~64 files over ~20–40 s and never blocks
  the app. `npm run archive` does the same on demand — put it on a weekly cron so
  nothing is missed on weeks you don't open the app.
- **Where** — `data/weeks/<ISO-week>/` in the project. Set `RECIPEES_DATA_DIR` to
  put it somewhere else (e.g. an external drive). Back it up by copying the
  folder — it's plain JSON, no database.

```
data/weeks/2026-W38/
  menu.json              # week metadata (weekStart, month, season) + ordered courses
  recipes/<id>.json      # one recipe: name, ingredients (for 2 servings), steps (text),
                         # tags, allergens, utensils, times, HelloFresh timestamps
  images/<id>.jpg        # the recipe's main image, 480px JPEG (~30 KB)
  menu.partial.json      # only if some recipes failed — retried on the next run
```

Recipes saved by hand from a link go to `data/manual/recipes/` + `data/manual/images/`
(same file format, no `menu.json`). Having no menu week, they carry their own
`season` field (chosen when saved) so the season filter can reach them. Ratings live in `data/ratings.json`
(`{ "<id>": "star" | "down" }`, one per recipe, shared by every week it appeared in).

Ingredients are stored **for 2 servings** only; scale for other counts.
Only the main image is kept (no step or ingredient images); nutrition and step
HTML are not kept either. A failed image download doesn't make the week partial —
`npm run archive -- --images` downloads every missing image, for all archived
weeks (HelloFresh still serves old recipes by id).

`menu.json` presence = "this week is archived". Each carries `season`
(`hiver` / `printemps` / `ete` / `automne`), `month` and `weekStart`, so the
archive can later be filtered by time of year.

```bash
npm run archive                 # current week, skip if already done
npm run archive -- --force      # re-fetch and overwrite
npm run archive -- --week 2026-W38 --concurrency 4
npm run archive -- --images     # download missing images for every archived week
```

Size: a trimmed recipe is ~4–6 KB and its image ~30 KB, so a full week is ~2.5 MB,
roughly **130 MB per year**.

### Browsing the archive

The **"Recettes sauvegardées"** tab in the app lists every saved recipe
(one card per week it appeared in, with its saved image) with name search and
Végétarien+Poisson / ★ Favorites / Sans 👎 / season / week filters. Click a card
for the ingredients (for 2) and steps.

- **Rate** a recipe with ★ (favorite) or 👎 on its card or detail page; click
  again to clear. 👎 cards are dimmed; "★ Favorites" shows only starred ones.
- **Save any recipe** by pasting its HelloFresh link (e.g.
  `https://www.hellofresh.fr/recipes/kare-udon-…-64fb2d8d32e9107c6db88674`) in
  the field at the top. It's listed under "Ajoutées depuis un lien".

## Tuning

- **Pantry staples** (oil, salt, pepper, sugar, butter…) are detected in
  [`server/pantry.js`](server/pantry.js) via `PANTRY_STEMS` + a unit-suffix
  check. Add or remove stems there if something is mis-sorted.
- **Servings** default to 2 and are adjustable per selected recipe (1–6, via the
  `+` / `−` stepper that appears on a selected card). The bounds live as
  `MIN_SERVINGS` / `MAX_SERVINGS` in
  [`server/hellofresh.js`](server/hellofresh.js); 1–6 is what HelloFresh
  publishes explicit quantities for (outside that range it scales linearly).

## If it breaks

`GET /api/menu` returns **502** with a message when HelloFresh changes their
page markup or the token stops working. The parsing lives in
`extractNextData()` / `fetchMenu()` in `server/hellofresh.js` — that's the place
to fix.

## Notes

Personal, local use. Respect HelloFresh's Terms of Service; don't hammer their
site (the built-in caches keep requests low).
