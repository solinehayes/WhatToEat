'use strict';

const path = require('path');
const express = require('express');
const {
  getMenu,
  getRecipe,
  aggregateShoppingList,
  clampServings,
  UpstreamError,
} = require('./hellofresh');
const {
  archiveCurrentWeekInBackground,
  listArchivedWeeks,
  listArchivedWeekMeta,
  listArchivedRecipes,
  readArchivedRecipe,
  readArchivedRecipeForList,
  saveRecipeFromUrl,
  imageFile,
} = require('./archive');
const { RATINGS, readRatings, setRating } = require('./ratings');

const app = express();
const PORT = process.env.PORT || 3001;
const MAX_RECIPES = 15;
const RECIPE_ID = /^[a-f0-9]{24}$/i;
// An ISO week, or "manual" for recipes saved by hand from a URL.
const ARCHIVE_GROUP = /^(\d{4}-W\d{2}|manual)$/;

app.use(express.json());

// Dev convenience: the Vite dev server proxies /api here, but allow direct
// cross-origin calls too.
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get(
  '/api/menu',
  wrap(async (req, res) => {
    const data = await getMenu();
    res.json(data);
    // Opportunistically snapshot this week to the local archive (non-blocking).
    try {
      archiveCurrentWeekInBackground(data.week);
    } catch (err) {
      console.error('[archive] trigger error:', err.message);
    }
  })
);

app.get('/api/archive/status', (req, res) => {
  res.json({ archivedWeeks: listArchivedWeeks() });
});

app.get('/api/archive/weeks', (req, res) => {
  res.json({ weeks: listArchivedWeekMeta() });
});

app.get('/api/archive/recipes', (req, res) => {
  const ratings = readRatings();
  res.json({
    recipes: listArchivedRecipes().map((r) => ({ ...r, rating: ratings[r.id] || null })),
  });
});

app.post(
  '/api/archive/recipes',
  wrap(async (req, res) => {
    const url = req.body && req.body.url;
    const season = req.body && req.body.season;
    if (typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({ error: 'Body must be { url: "https://www.hellofresh.fr/recipes/…" }.' });
    }
    res.json(await saveRecipeFromUrl(url, season));
  })
);

app.put('/api/archive/ratings/:id', (req, res) => {
  const { id } = req.params;
  const rating = req.body ? req.body.rating : undefined;
  if (!RECIPE_ID.test(id)) {
    return res.status(400).json({ error: 'Invalid recipe id.' });
  }
  if (rating !== null && !RATINGS.includes(rating)) {
    return res.status(400).json({ error: `rating must be one of ${RATINGS.join(', ')} or null.` });
  }
  if (!readArchivedRecipe(id)) {
    return res.status(404).json({ error: 'Recipe not in the archive.' });
  }
  res.json({ id, rating: setRating(id, rating) });
});

app.get('/api/archive/recipes/:id', (req, res) => {
  const { id } = req.params;
  const { week } = req.query;
  if (!RECIPE_ID.test(id)) {
    return res.status(400).json({ error: 'Invalid recipe id.' });
  }
  if (week != null && !ARCHIVE_GROUP.test(week)) {
    return res.status(400).json({ error: 'Invalid week.' });
  }
  const recipe = readArchivedRecipe(id, week);
  if (!recipe) {
    return res.status(404).json({ error: 'Recipe not in the archive.' });
  }
  res.json(recipe);
});

app.get('/api/archive/images/:week/:file', (req, res) => {
  const { week, file } = req.params;
  const m = /^([a-f0-9]{24})\.jpg$/i.exec(file);
  if (!m || !ARCHIVE_GROUP.test(week)) {
    return res.status(400).json({ error: 'Invalid image path.' });
  }
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.resolve(imageFile(week, m[1])), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Image not in the archive.' });
  });
});

app.get(
  '/api/recipe/:id',
  wrap(async (req, res) => {
    const servings = req.query.servings ? clampServings(req.query.servings) : undefined;
    res.json(await getRecipe(req.params.id, servings));
  })
);

app.post(
  '/api/shopping-list',
  wrap(async (req, res) => {
    const body = req.body || {};
    // Accept { items: [{ id, servings }] }, or legacy { ids: [id, ...] }.
    let raw = [];
    if (Array.isArray(body.items)) {
      raw = body.items;
    } else if (Array.isArray(body.ids)) {
      raw = body.ids.map((id) => ({ id }));
    }

    const seen = new Set();
    const selections = [];
    for (const entry of raw) {
      const id = entry && typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!RECIPE_ID.test(id) || seen.has(id)) continue;
      // An optional `week` (ISO week or "manual") marks a saved recipe, resolved
      // from the local archive; without it the recipe is fetched live upstream.
      const week =
        entry && typeof entry.week === 'string' && ARCHIVE_GROUP.test(entry.week)
          ? entry.week
          : undefined;
      seen.add(id);
      selections.push({ id, servings: clampServings(entry.servings), week });
    }

    if (selections.length === 0) {
      return res.status(400).json({
        error: 'Body must be { items: [{ id, servings, week? }, ...] } with at least one recipe.',
      });
    }
    if (selections.length > MAX_RECIPES) {
      return res.status(400).json({ error: `Too many recipes (max ${MAX_RECIPES}).` });
    }

    const recipes = await Promise.all(
      selections.map(async (sel) => {
        // Saved recipes come from disk (robust/offline); a stale file falls back
        // to the live fetch since HelloFresh usually still serves old ids.
        if (sel.week) {
          const saved = readArchivedRecipeForList(sel.id, sel.week, sel.servings);
          if (saved) return saved;
        }
        return getRecipe(sel.id, sel.servings);
      })
    );
    res.json(aggregateShoppingList(recipes));
  })
);

// Serve the built client in production.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (err) => {
    if (err) next();
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err instanceof UpstreamError ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Internal error' });
});

app.listen(PORT, () => {
  console.log(`Recipees API listening on http://localhost:${PORT}`);
});
