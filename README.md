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

## Accounts (Supabase)

Login and per-user ratings (★ / 👎) live in a free [Supabase](https://supabase.com)
project, along with a copy of the recipe archive (tables `weeks`, `recipes`,
`week_recipes`, images in the public `recipe-images` bucket) that the "Recettes
sauvegardées" page reads. `data/` in git stays the source and backup. One-time setup:

1. Create a project on supabase.com.
2. **SQL Editor** → run [`supabase/schema.sql`](supabase/schema.sql) (tables, Row Level
   Security — each user only sees their own ratings, recipes are read-only — and the
   image bucket). Re-running it is safe.
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up"
   (accounts are created by hand).
4. **Authentication → Users → Add user → Create new user**: email
   `<username>@recipees.local`, a password, tick "Auto Confirm User". The app's login
   form asks for the username only and appends `@recipees.local` itself.
5. Copy `client/.env.example` to `client/.env.local` and fill in the project URL and
   **anon** key (Project Settings → API). Never put the `service_role` key in the client.
6. Recipes: copy `.env.example` to `.env` (repo root) with the project URL and the
   **secret** key (Project Settings → API Keys), then `npm run sync` to push the whole
   git archive (weeks, hand-saved recipes, images) to Supabase. Re-running is safe.
   Afterwards the server mirrors new weeks / hand-saved recipes automatically, and so
   does the GitHub Action once the `SUPABASE_URL` and `SUPABASE_SECRET_KEY` repo
   secrets are set (Settings → Secrets and variables → Actions).
7. Optional — move the old shared ratings onto an account:
   `node supabase/import-ratings.js <username>`, then run the printed SQL in the SQL Editor.

## Production-ish build

```bash
npm run build         # builds client/ into client/dist
npm start             # serves API + built client on http://localhost:3001
```

## How it works

```
                       ┌── GitHub Action (Wed + Sat) ──▶ hellofresh.fr
                       │      archive.cli.js → data/ in git → Supabase
browser (React) ───────┤
  login, menu, saved   └── Supabase (auth, ratings, weeks/recipes, images)
  recipes, shopping list
  computed in the browser

local only:  npm run dev ── Express ──▶ hellofresh.fr   ("add from URL")
```

- **Menu de la semaine** = the latest week in Supabase (the Action archives each
  new HelloFresh menu). HelloFresh only serves the current week, and the browser
  can't call it directly (CORS + bearer token), hence the Action.
- **Shopping list**: computed in the browser ([`client/src/lib/shoppingList.js`](client/src/lib/shoppingList.js))
  from the saved recipes. Ingredients are stored for 2 servings and scaled
  linearly; grouped by ingredient type and summed per unit; pantry staples apart.
- **Local Express server** ([`server/index.js`](server/index.js)) — only for what
  must reach HelloFresh from your machine:

| Endpoint | What it does |
| --- | --- |
| `GET /api/health` | `{ ok: true }` — the client shows "add from URL" only when this answers. |
| `POST /api/archive/recipes` | `{ url, season? }` → saves any HelloFresh recipe from its link (`…/recipes/<name>-<id>`) into `data/manual/`, tagged with `season` (`hiver\|printemps\|ete\|automne`, defaults to the current one), then mirrors it to Supabase. Returns `{ id, week, name, season, alreadySaved, syncError? }`. |

## Recipe archive

HelloFresh could lock the API down one day, and a past week's menu is never
retrievable. So the app keeps a local JSON copy of every week it sees.

- **When** — the GitHub Action runs `npm run archive` every Wednesday and Saturday
  (a week already saved is skipped), commits it, and mirrors it to Supabase.
  `npm run archive` does the same on demand.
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
`season` field (chosen when saved) so the season filter can reach them. Ratings are per user,
in Supabase (`ratings` table, one per user and recipe id, shared by every week the recipe
appeared in); `data/ratings.json` is the old shared file, kept for the record.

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

A GitHub Action ([`.github/workflows/archive-week.yml`](.github/workflows/archive-week.yml))
runs the archive every Wednesday and Saturday and commits the new week to the repo;
it can also be started by hand from the Actions tab (with a "force" option).

Size: a trimmed recipe is ~4–6 KB and its image ~30 KB, so a full week is ~2.5 MB,
roughly **130 MB per year**.

### Browsing the archive

The **"Recettes sauvegardées"** tab in the app lists every saved recipe
(one card per week it appeared in, with its saved image) with name search and
Végétarien+Poisson / ★ Favorites / Sans 👎 / season / week filters. Click a card
for the ingredients (for 2) and steps.

- **Rate** a recipe with ★ (favorite) or 👎 on its card or detail page; click
  again to clear. 👎 cards are dimmed; "★ Favorites" shows only starred ones.
- **Save any recipe** (only when the local server runs) by pasting its HelloFresh link (e.g.
  `https://www.hellofresh.fr/recipes/kare-udon-…-64fb2d8d32e9107c6db88674`) in
  the field at the top. It's listed under "Ajoutées depuis un lien".

## Tuning

- **Pantry staples** (oil, salt, pepper, sugar, butter…) are detected in
  [`client/src/lib/shoppingList.js`](client/src/lib/shoppingList.js) via `PANTRY_STEMS` + a unit-suffix
  check. Add or remove stems there if something is mis-sorted.
- **Servings** default to 2 and are adjustable per selected recipe (1–6, via the
  `+` / `−` stepper that appears on a selected card). The bounds live as
  `MIN_SERVINGS` / `MAX_SERVINGS` in [`client/src/App.jsx`](client/src/App.jsx);
  quantities are scaled linearly from the saved 2-serving amounts.

## If it breaks

The archive (`npm run archive`, or the GitHub Action) fails with a message when
HelloFresh changes their page markup or the token stops working. The parsing lives in
`extractNextData()` / `fetchMenu()` in `server/hellofresh.js` — that's the place
to fix.

## Notes

Personal, local use. Respect HelloFresh's Terms of Service; don't hammer their
site (the Action fetches each week once).
