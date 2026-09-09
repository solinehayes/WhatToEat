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

Only the **current** week is available — HelloFresh serves just the live week to
the page, and the old per-week API is discontinued.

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
