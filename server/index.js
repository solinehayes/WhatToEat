'use strict';

/**
 * Local-only Express server. The deployed site is static and reads everything
 * from Supabase; this server only adds what needs to reach HelloFresh from a
 * machine (the browser can't: CORS + bearer token):
 *
 *   GET  /api/health           lets the client detect it (and show "add from URL")
 *   POST /api/archive/recipes  save a recipe from its HelloFresh URL into data/manual/
 *                              and mirror it to Supabase
 *
 * It also serves client/dist in production (`npm start`).
 */

const path = require('path');
const express = require('express');
const { UpstreamError } = require('./hellofresh');
const { saveRecipeFromUrl } = require('./archive');
const { syncToSupabase, isConfigured: supabaseConfigured } = require('./supabase-sync');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post(
  '/api/archive/recipes',
  wrap(async (req, res) => {
    const url = req.body && req.body.url;
    const season = req.body && req.body.season;
    if (typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({ error: 'Body must be { url: "https://www.hellofresh.fr/recipes/…" }.' });
    }
    const saved = await saveRecipeFromUrl(url, season);
    // The saved-recipes page reads Supabase: mirror the new recipe there first.
    if (saved.week === 'manual') {
      if (!supabaseConfigured()) {
        saved.syncError = 'SUPABASE_URL / SUPABASE_SECRET_KEY absents du .env';
      } else {
        try {
          await syncToSupabase({ weeks: [], manualIds: [saved.id] });
        } catch (err) {
          console.error('[supabase] sync failed:', err.message);
          saved.syncError = err.message;
        }
      }
    }
    res.json(saved);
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
  console.log(`Recipees local server on http://localhost:${PORT}`);
});
