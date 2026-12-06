'use strict';

/**
 * Mirror the local git archive (data/) into Supabase: tables `weeks`, `recipes`,
 * `week_recipes` and the public `recipe-images` storage bucket. Idempotent:
 * rows are upserted, only images missing from the bucket are uploaded.
 *
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (the secret / service_role key — it
 * bypasses RLS, never ship it to the browser). Read from the environment, or from
 * the repo-root `.env` file (gitignored). Plain REST calls via node-fetch so it
 * runs on the same Node 16 as the server.
 */

const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');
const {
  MANUAL,
  dataDir,
  weekDir,
  imageFile,
  listArchivedWeeks,
} = require('./archive');

const BUCKET = 'recipe-images';
const CHUNK = 200;

/** Load KEY=VALUE lines from the repo-root .env into process.env (no override). */
function loadDotEnv() {
  const file = path.join(__dirname, '..', '.env');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

function config() {
  loadDotEnv();
  const url = (process.env.SUPABASE_URL || '').replace(/\/+(rest\/v1\/?)?$/, '');
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return url && key ? { url, key } : null;
}

function isConfigured() {
  return config() !== null;
}

function headers(cfg, extra) {
  const h = { apikey: cfg.key, ...extra };
  // Legacy service_role keys are JWTs and go in Authorization too; the new
  // `sb_secret_…` keys must only be sent as `apikey`.
  if (!cfg.key.startsWith('sb_')) h.Authorization = `Bearer ${cfg.key}`;
  return h;
}

async function check(res, what) {
  if (res.ok) return res;
  const body = await res.text().catch(() => '');
  throw new Error(`Supabase ${what}: HTTP ${res.status} ${body.slice(0, 300)}`);
}

async function upsert(cfg, table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const res = await fetch(`${cfg.url}/rest/v1/${table}?on_conflict=${onConflict}`, {
      method: 'POST',
      headers: headers(cfg, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify(rows.slice(i, i + CHUNK)),
    });
    await check(res, `upsert ${table}`);
  }
}

async function listBucket(cfg) {
  const names = new Set();
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${cfg.url}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: headers(cfg, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: '', limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    const page = await (await check(res, 'list images')).json();
    page.forEach((o) => names.add(o.name));
    if (page.length < 1000) return names;
  }
}

async function uploadImage(cfg, name, file) {
  const res = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST',
    headers: headers(cfg, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'max-age=31536000',
      'x-upsert': 'true',
    }),
    body: fs.readFileSync(file),
  });
  await check(res, `upload ${name}`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function recipeRow(rec, imageName) {
  return {
    id: rec.id,
    name: rec.name,
    headline: rec.headline || '',
    slug: rec.slug || null,
    url: rec.url || null,
    image: imageName,
    tags: rec.tags || [],
    prep_time_min: rec.prepTimeMin != null ? rec.prepTimeMin : null,
    total_time_min: rec.totalTimeMin != null ? rec.totalTimeMin : null,
    is_manual: false,
    season: null,
    added_at: null,
    data: rec,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Push archived weeks and/or hand-saved recipes to Supabase.
 *
 * @param {{ weeks?: string[], manualIds?: string[] | 'all', log?: (msg: string) => void }} [opts]
 *   weeks: ISO weeks to sync (default: every archived week);
 *   manualIds: hand-saved recipe ids (default 'all').
 * @returns {Promise<{ weeks: number, recipes: number, images: number, imagesFailed: string[] }>}
 */
async function syncToSupabase(opts = {}) {
  const cfg = config();
  if (!cfg) throw new Error('SUPABASE_URL / SUPABASE_SECRET_KEY are not set (env or repo-root .env).');
  const log = opts.log || (() => {});

  const weeks = opts.weeks || listArchivedWeeks();
  const recipes = new Map(); // id -> row
  const weekRows = [];
  const weekRecipeRows = [];
  const images = new Map(); // object name -> local file

  const addImage = (group, id) => {
    const file = imageFile(group, id);
    if (!fs.existsSync(file)) return null;
    images.set(`${id}.jpg`, file);
    return `${id}.jpg`;
  };

  for (const week of weeks) {
    const menuFile = path.join(weekDir(week), 'menu.json');
    if (!fs.existsSync(menuFile)) continue; // not (fully) archived
    const menu = readJson(menuFile);
    weekRows.push({
      week,
      week_start: menu.weekStart,
      month: menu.month,
      season: menu.season,
      recipe_count: menu.recipeCount,
      fetched_at: menu.fetchedAt || null,
    });
    for (const c of menu.courses || []) {
      const file = path.join(weekDir(week), 'recipes', `${c.id}.json`);
      if (!fs.existsSync(file)) continue;
      // A recipe in several weeks: the latest week's copy wins (weeks are sorted).
      recipes.set(c.id, recipeRow(readJson(file), addImage(week, c.id)));
      weekRecipeRows.push({
        week,
        recipe_id: c.id,
        position: c.position,
        is_veggie: !!c.isVeggie,
        is_fish: !!c.isFish,
        sold_out: !!c.soldOut,
        tags: c.tags || [],
      });
    }
  }

  const manualDir = path.join(dataDir(), 'manual', 'recipes');
  let manualIds = opts.manualIds === undefined ? 'all' : opts.manualIds;
  if (manualIds === 'all') {
    manualIds = fs.existsSync(manualDir)
      ? fs.readdirSync(manualDir).filter((f) => /^[a-f0-9]{24}\.json$/i.test(f)).map((f) => f.slice(0, -5))
      : [];
  }
  for (const id of manualIds) {
    const file = path.join(manualDir, `${id}.json`);
    if (!fs.existsSync(file)) continue;
    const rec = readJson(file);
    const row = recipes.get(id) || recipeRow(rec, null);
    row.image = row.image || addImage(MANUAL, id);
    row.is_manual = true;
    row.season = rec.season || null;
    row.added_at = rec.archivedAt || null;
    recipes.set(id, row);
  }

  // A recipe synced on its own (e.g. only its week) must not lose a manual flag
  // set by an earlier full sync: only send is_manual/season/added_at when known.
  const recipeRows = [...recipes.values()];
  const plain = recipeRows.filter((r) => !r.is_manual).map((r) => {
    const { is_manual, season, added_at, ...rest } = r; // eslint-disable-line no-unused-vars
    return rest;
  });
  const manual = recipeRows.filter((r) => r.is_manual);

  log(`${weekRows.length} week(s), ${recipeRows.length} recipe(s)…`);
  await upsert(cfg, 'weeks', weekRows, 'week');
  await upsert(cfg, 'recipes', plain, 'id');
  await upsert(cfg, 'recipes', manual, 'id');
  await upsert(cfg, 'week_recipes', weekRecipeRows, 'week,recipe_id');

  const existing = await listBucket(cfg);
  const todo = [...images].filter(([name]) => !existing.has(name));
  log(`${todo.length} image(s) to upload…`);
  const imagesFailed = [];
  let uploaded = 0;
  for (const [name, file] of todo) {
    try {
      await uploadImage(cfg, name, file);
      uploaded += 1;
    } catch (err) {
      imagesFailed.push(`${name}: ${err.message}`);
    }
  }

  return { weeks: weekRows.length, recipes: recipeRows.length, images: uploaded, imagesFailed };
}

module.exports = { syncToSupabase, isConfigured };
