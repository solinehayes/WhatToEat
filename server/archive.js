'use strict';

/**
 * Local JSON archive of the weekly HelloFresh menu.
 *
 * Only the current live week is ever fetchable from HelloFresh, so we snapshot it
 * whenever the app is used. One folder per ISO week under `data/weeks/<week>/`:
 *
 *   menu.json           week metadata + ordered course list (its presence = "archived")
 *   menu.partial.json   written instead of menu.json when some recipes failed
 *   recipes/<id>.json   one trimmed recipe (name / ingredients / steps ...)
 *   images/<id>.jpg     the recipe's main image (480px JPEG); optional
 *
 * Recipes saved by hand from a HelloFresh URL live in `data/manual/` with the
 * same recipes/ + images/ layout (no menu.json). Everywhere a week id is taken,
 * MANUAL ("manual") stands for that folder.
 *
 * Relocate the whole archive with the RECIPEES_DATA_DIR env var.
 */

const fs = require('fs');
const path = require('path');
const {
  fetchMenu,
  fetchRecipeRaw,
  fetchArchiveImage,
  imagePathOf,
  parseDuration,
  round2,
  UpstreamError,
} = require('./hellofresh');

function dataDir() {
  return (
    process.env.RECIPEES_DATA_DIR || path.join(__dirname, '..', 'data')
  );
}

function weeksDir() {
  return path.join(dataDir(), 'weeks');
}

function weekDir(week) {
  return path.join(weeksDir(), week);
}

function menuPath(week) {
  return path.join(weekDir(week), 'menu.json');
}

const MANUAL = 'manual';

/** Folder holding recipes/ and images/ for a week id, or for MANUAL. */
function groupDir(week) {
  return week === MANUAL ? path.join(dataDir(), 'manual') : weekDir(week);
}

function recipeFile(week, id) {
  return path.join(groupDir(week), 'recipes', `${id}.json`);
}

function imageFile(week, id) {
  return path.join(groupDir(week), 'images', `${id}.jpg`);
}

function listManualIds() {
  try {
    return fs
      .readdirSync(path.join(groupDir(MANUAL), 'recipes'))
      .filter((f) => /^[a-f0-9]{24}\.json$/i.test(f))
      .map((f) => f.slice(0, -5));
  } catch {
    return [];
  }
}

function isWeekArchived(week) {
  return fs.existsSync(menuPath(week));
}

function listArchivedWeeks() {
  let entries;
  try {
    entries = fs.readdirSync(weeksDir(), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && fs.existsSync(menuPath(e.name)))
    .map((e) => e.name)
    .sort();
}

/* -------------------------------------------------------------------------- */
/* Date / season helpers                                                       */
/* -------------------------------------------------------------------------- */

/** Monday (YYYY-MM-DD, UTC) of an ISO week id like "2026-W38". */
function isoWeekToMonday(week) {
  const m = /^(\d{4})-W(\d{2})$/.exec(week || '');
  if (!m) throw new Error(`Not an ISO week id: ${week}`);
  const year = Number(m[1]);
  const wk = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7; // Mon=1..Sun=7
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - jan4Dow + 1);
  const monday = new Date(week1Monday);
  monday.setUTCDate(week1Monday.getUTCDate() + (wk - 1) * 7);
  return monday.toISOString().slice(0, 10);
}

const SEASONS = ['hiver', 'printemps', 'ete', 'automne'];

/** Meteorological season (France / northern hemisphere) for a 1..12 month. */
function seasonOfMonth(month) {
  if (month === 12 || month <= 2) return 'hiver';
  if (month <= 5) return 'printemps';
  if (month <= 8) return 'ete';
  return 'automne';
}

/** Season for an ISO week. */
function seasonOf(week) {
  return seasonOfMonth(Number(isoWeekToMonday(week).slice(5, 7)));
}

/** Season of the current date — the default for a hand-saved recipe. */
function currentSeason() {
  return seasonOfMonth(new Date().getMonth() + 1);
}

/* -------------------------------------------------------------------------- */
/* Normalisation                                                               */
/* -------------------------------------------------------------------------- */

function names(list) {
  return Array.isArray(list)
    ? list.map((x) => (x && x.name ? x.name.trim() : null)).filter(Boolean)
    : [];
}

function types(list) {
  return Array.isArray(list)
    ? list.map((x) => x && x.type).filter(Boolean)
    : [];
}

const ARCHIVE_SERVINGS = 2;

/**
 * Ingredient lines for a given serving count. HelloFresh publishes explicit
 * amounts for 1..6; we archive only the 2-serving set and recompute the rest by
 * scaling. Falls back to scaling the nearest published entry if 2 is missing.
 */
function ingredientsForServings(raw, target) {
  const lookup = new Map((raw.ingredients || []).map((ing) => [ing.id, ing]));
  const list = Array.isArray(raw.yields) ? raw.yields : [];
  let entry = list.find((y) => y.yields === target);
  let scale = 1;
  if (!entry) {
    const base = list.find((y) => y.yields === 1) || list[0];
    if (!base) return [];
    entry = base;
    scale = target / (base.yields || 1);
  }
  return (entry.ingredients || []).map((line) => {
    const meta = lookup.get(line.id) || {};
    const amount =
      typeof line.amount === 'number'
        ? Math.round(line.amount * scale * 100) / 100
        : null;
    return {
      id: line.id,
      name: meta.name ? meta.name.trim() : line.id,
      type: meta.type || null,
      amount,
      unit: line.unit || null,
    };
  });
}

/** Reduce a raw recipe API response to the archived shape. */
function normalizeRecipe(raw) {
  const id = raw.id;

  const steps = (Array.isArray(raw.steps) ? raw.steps : []).map((s) => ({
    index: s.index,
    text: (s.instructions || '').trim(),
  }));

  return {
    id,
    uuid: raw.uuid || null,
    uniqueRecipeCode: raw.uniqueRecipeCode || null,
    name: raw.name,
    headline: raw.headline || '',
    description: raw.description || '',
    url:
      raw.websiteUrl ||
      raw.canonicalLink ||
      (raw.slug ? `https://www.hellofresh.fr/recipes/${raw.slug}-${id}` : null),
    slug: raw.slug || null,
    imagePath: imagePathOf(raw),
    cuisines: names(raw.cuisines),
    tags: types(raw.tags),
    allergens: types(raw.allergens),
    utensils: names(raw.utensils),
    prepTimeMin: parseDuration(raw.prepTime),
    totalTimeMin: parseDuration(raw.totalTime),
    difficulty: typeof raw.difficulty === 'number' ? raw.difficulty : null,
    servings: ARCHIVE_SERVINGS,
    ingredients: ingredientsForServings(raw, ARCHIVE_SERVINGS),
    steps,
    hellofreshCreatedAt: raw.createdAt || null,
    hellofreshUpdatedAt: raw.updatedAt || null,
    archivedAt: new Date().toISOString(),
    source: `https://www.hellofresh.fr/gw/api/recipes/${id}?country=FR&locale=fr-FR`,
  };
}

/* -------------------------------------------------------------------------- */
/* Archiving                                                                   */
/* -------------------------------------------------------------------------- */

function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

async function inBatches(items, size, worker) {
  const results = [];
  for (let i = 0; i < items.length; i += size) {
    const slice = items.slice(i, i + size);
    results.push(...(await Promise.all(slice.map(worker))));
  }
  return results;
}

/**
 * Download a recipe's main image next to its JSON, unless already there.
 * Recipes archived before images were kept have no `imagePath`: it is looked up
 * again from the recipe API and saved into the JSON. Returns true if written.
 */
async function ensureImage(week, id, { force = false } = {}) {
  const target = imageFile(week, id);
  if (!force && fs.existsSync(target)) return false;

  const file = recipeFile(week, id);
  const rec = readJson(file);
  if (rec.imagePath === undefined) {
    rec.imagePath = imagePathOf(await fetchRecipeRaw(id));
    writeJson(file, rec);
  }
  if (!rec.imagePath) return false;

  const data = await fetchArchiveImage(rec.imagePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Write then rename, so an interrupted download never looks archived.
  fs.writeFileSync(`${target}.tmp`, data);
  fs.renameSync(`${target}.tmp`, target);
  return true;
}

/**
 * Snapshot a week's menu + every recipe to disk.
 *
 * @param {string} week ISO week id; must equal the current live week
 * @param {{ force?: boolean, concurrency?: number }} [opts]
 * @returns {Promise<{week:string, skipped?:boolean, recipeCount?:number, written?:number, failed?:Array, images?:number, imagesFailed?:Array}>}
 */
async function archiveWeek(week, opts = {}) {
  const { force = false, concurrency = 4 } = opts;

  if (!force && isWeekArchived(week)) {
    return { week, skipped: true };
  }

  const menu = await fetchMenu();
  if (menu.week && week && menu.week !== week) {
    throw new UpstreamError(
      `Only the current week (${menu.week}) can be archived, not ${week}.`
    );
  }
  const activeWeek = menu.week || week;
  const dir = weekDir(activeWeek);
  const recipesDir = path.join(dir, 'recipes');
  fs.mkdirSync(recipesDir, { recursive: true });

  const failed = [];
  const imagesFailed = [];
  let written = 0;
  let images = 0;

  await inBatches(menu.recipes, concurrency, async (r) => {
    const file = path.join(recipesDir, `${r.id}.json`);
    if (force || !fs.existsSync(file)) {
      try {
        const raw = await fetchRecipeRaw(r.id);
        writeJson(file, normalizeRecipe(raw));
        written += 1;
      } catch (err) {
        failed.push({ id: r.id, name: r.name, error: err.message });
        return;
      }
    }
    // A missing image doesn't make the week partial; `--images` retries it.
    try {
      if (await ensureImage(activeWeek, r.id, { force })) images += 1;
    } catch (err) {
      imagesFailed.push({ id: r.id, name: r.name, error: err.message });
    }
  });

  const menuDoc = {
    week: activeWeek,
    weekStart: isoWeekToMonday(activeWeek),
    month: Number(isoWeekToMonday(activeWeek).slice(5, 7)),
    season: seasonOf(activeWeek),
    fetchedAt: new Date().toISOString(),
    recipeCount: menu.recipes.length,
    failed,
    courses: menu.recipes.map((r, i) => ({
      position: i + 1,
      id: r.id,
      name: r.name,
      slug: r.slug,
      tags: r.tags,
      isVeggie: r.isVeggie,
      isFish: r.isFish,
      soldOut: r.soldOut,
      file: `recipes/${r.id}.json`,
    })),
  };

  const partialPath = path.join(dir, 'menu.partial.json');
  if (failed.length === 0) {
    writeJson(menuPath(activeWeek), menuDoc);
    if (fs.existsSync(partialPath)) fs.rmSync(partialPath);
  } else {
    writeJson(partialPath, menuDoc);
  }

  return {
    week: activeWeek,
    recipeCount: menu.recipes.length,
    written,
    failed,
    images,
    imagesFailed,
  };
}

/** Extract the 24-hex recipe id from a HelloFresh recipe URL (or a bare id). */
function recipeIdFromUrl(input) {
  const str = String(input || '').trim();
  if (/^[a-f0-9]{24}$/i.test(str)) return str.toLowerCase();
  let url;
  try {
    url = new URL(str);
  } catch {
    return null;
  }
  if (!/(^|\.)hellofresh\.[a-z.]+$/i.test(url.hostname)) return null;
  const m = /([a-f0-9]{24})\/?$/i.exec(url.pathname);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Save one recipe from its HelloFresh URL into `data/manual/` (any recipe, not
 * only the current menu). Hand-saved recipes don't belong to a menu week, so a
 * season is tagged on them (for the season filter); `season` defaults to the
 * current one when missing/invalid. If it's already archived (in a week or by
 * hand), nothing is fetched — but a season-less hand-saved recipe is backfilled.
 *
 * @param {string} input HelloFresh recipe URL (or bare id)
 * @param {string} [season] one of hiver|printemps|ete|automne
 * @returns {Promise<{id:string, week:string, name:string, season:string|null, alreadySaved:boolean, imageError?:string}>}
 */
async function saveRecipeFromUrl(input, season) {
  const id = recipeIdFromUrl(input);
  if (!id) {
    throw new UpstreamError('Not a HelloFresh recipe URL (expected …/recipes/<name>-<id>).', 400);
  }
  const wanted = SEASONS.includes(season) ? season : currentSeason();

  const existing = readArchivedRecipe(id);
  if (existing) {
    // Re-pasting an already-saved recipe doesn't re-fetch it, but a hand-saved
    // recipe tagged before seasons existed gets the chosen season backfilled.
    let saved = existing.season || null;
    if (existing.week === MANUAL && !saved) {
      const file = recipeFile(MANUAL, id);
      const rec = readJson(file);
      rec.season = wanted;
      writeJson(file, rec);
      recipesCache = null;
      saved = wanted;
    }
    return { id, week: existing.week, name: existing.name, season: saved, alreadySaved: true };
  }

  const raw = await fetchRecipeRaw(id);
  const recipe = normalizeRecipe(raw);
  recipe.season = wanted;
  const file = recipeFile(MANUAL, id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, recipe);
  recipesCache = null;

  const res = { id, week: MANUAL, name: recipe.name, season: wanted, alreadySaved: false };
  try {
    await ensureImage(MANUAL, id);
  } catch (err) {
    res.imageError = err.message;
  }
  return res;
}

/**
 * Download the missing main images of every archived week (past weeks too —
 * HelloFresh still serves old recipes and images by id).
 *
 * @returns {Promise<{checked:number, written:number, failed:Array}>}
 */
async function archiveMissingImages(opts = {}) {
  const { concurrency = 4 } = opts;
  const todo = [];
  for (const week of listArchivedWeeks()) {
    const menu = readJson(menuPath(week));
    for (const c of menu.courses || []) {
      if (fs.existsSync(recipeFile(week, c.id)) && !fs.existsSync(imageFile(week, c.id))) {
        todo.push({ week, id: c.id, name: c.name });
      }
    }
  }
  for (const id of listManualIds()) {
    if (!fs.existsSync(imageFile(MANUAL, id))) todo.push({ week: MANUAL, id, name: id });
  }

  const failed = [];
  let written = 0;
  await inBatches(todo, concurrency, async (t) => {
    try {
      if (await ensureImage(t.week, t.id)) written += 1;
    } catch (err) {
      failed.push({ ...t, error: err.message });
    }
  });
  return { checked: todo.length, written, failed };
}

/* -------------------------------------------------------------------------- */
/* Reading the archive (for the "saved recipes" page)                          */
/* -------------------------------------------------------------------------- */

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** `[{ week, season, month, weekStart, recipeCount }]`, newest week first. */
function listArchivedWeekMeta() {
  return listArchivedWeeks()
    .map((week) => {
      const m = readJson(menuPath(week));
      return {
        week,
        season: m.season,
        month: m.month,
        weekStart: m.weekStart,
        recipeCount: m.recipeCount,
      };
    })
    .sort((a, b) => b.week.localeCompare(a.week));
}

let recipesCache = null; // { key, data }

/**
 * One entry per (week, course) across the whole archive — enough to render the
 * grid. Cached until a week's menu.json changes.
 */
function listArchivedRecipes() {
  const weeks = listArchivedWeeks();
  const mtime = (file) => {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return 0;
    }
  };
  // A dir's mtime changes when files are added to it (backfilled images,
  // recipes saved by hand).
  const key = weeks
    .map((w) => `${w}:${mtime(menuPath(w))}:${mtime(path.join(weekDir(w), 'images'))}`)
    .concat(
      `${MANUAL}:${mtime(path.join(groupDir(MANUAL), 'recipes'))}:${mtime(path.join(groupDir(MANUAL), 'images'))}`
    )
    .join('|');
  if (recipesCache && recipesCache.key === key) return recipesCache.data;

  const data = [];
  for (const week of weeks) {
    let menu;
    try {
      menu = readJson(menuPath(week));
    } catch {
      continue;
    }
    for (const course of menu.courses || []) {
      let rec = {};
      try {
        rec = readJson(recipeFile(week, course.id));
      } catch {
        // partial week / missing file — fall back to the course fields
      }
      data.push({
        week,
        season: menu.season,
        month: menu.month,
        weekStart: menu.weekStart,
        position: course.position,
        id: course.id,
        name: rec.name || course.name,
        headline: rec.headline || '',
        slug: rec.slug || course.slug || null,
        url: rec.url || null,
        image: fs.existsSync(imageFile(week, course.id))
          ? `/api/archive/images/${week}/${course.id}.jpg`
          : null,
        tags: rec.tags || course.tags || [],
        isVeggie: course.isVeggie,
        isFish: course.isFish,
        prepTimeMin: rec.prepTimeMin != null ? rec.prepTimeMin : null,
        totalTimeMin: rec.totalTimeMin != null ? rec.totalTimeMin : null,
      });
    }
  }

  // Saved by hand: newest first, listed before the weeks ("manual" > "2026-…").
  const manual = [];
  for (const id of listManualIds()) {
    try {
      manual.push(readJson(recipeFile(MANUAL, id)));
    } catch {
      // half-written / corrupt file — skip
    }
  }
  manual.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
  manual.forEach((rec, i) => {
    const tags = rec.tags || [];
    data.push({
      week: MANUAL,
      season: rec.season || null,
      month: null,
      weekStart: null,
      addedAt: rec.archivedAt || null,
      position: i + 1,
      id: rec.id,
      name: rec.name,
      headline: rec.headline || '',
      slug: rec.slug || null,
      url: rec.url || null,
      image: fs.existsSync(imageFile(MANUAL, rec.id))
        ? `/api/archive/images/${MANUAL}/${rec.id}.jpg`
        : null,
      tags,
      isVeggie: tags.includes('veggie'),
      isFish: tags.includes('pescatarian'),
      prepTimeMin: rec.prepTimeMin != null ? rec.prepTimeMin : null,
      totalTimeMin: rec.totalTimeMin != null ? rec.totalTimeMin : null,
    });
  });

  data.sort((a, b) => b.week.localeCompare(a.week) || a.position - b.position);

  recipesCache = { key, data };
  return data;
}

/**
 * The full archived recipe for the detail view, merged with its week's
 * season/date. Searches the given week (or MANUAL), or every week (newest first)
 * then the hand-saved recipes if none. Returns null when not archived.
 * `id` / `week` must already be validated.
 */
function readArchivedRecipe(id, week) {
  const candidates = week ? [week] : listArchivedWeeks().slice().reverse().concat(MANUAL);
  for (const w of candidates) {
    const file = recipeFile(w, id);
    if (!fs.existsSync(file)) continue;
    const recipe = readJson(file);
    let meta = {};
    try {
      meta = readJson(menuPath(w));
    } catch {
      // ignore
    }
    return {
      ...recipe,
      week: w,
      // Weeks carry the season in menu.json; hand-saved recipes carry it on the
      // recipe itself (they have no menu.json).
      season: meta.season || recipe.season || null,
      weekStart: meta.weekStart || null,
      addedAt: w === MANUAL ? recipe.archivedAt || null : null,
    };
  }
  return null;
}

/**
 * A saved recipe shaped like `getRecipe()` so it can feed `aggregateShoppingList`.
 * Archived amounts are stored for `ARCHIVE_SERVINGS` (2) only, so other serving
 * counts are scaled linearly (the raw per-yield table isn't kept). `id`/`week`
 * must already be validated. Returns null when the recipe isn't archived.
 */
function readArchivedRecipeForList(id, week, servings = ARCHIVE_SERVINGS) {
  const rec = readArchivedRecipe(id, week);
  if (!rec) return null;
  const scale = servings / ARCHIVE_SERVINGS;
  const ingredients = (rec.ingredients || []).map((ing) => ({
    id: ing.id,
    name: ing.name,
    type: ing.type,
    amount: ing.amount == null ? null : round2(ing.amount * scale),
    unit: ing.unit,
  }));
  return {
    name: rec.name,
    url: rec.url || null,
    image: fs.existsSync(imageFile(rec.week, id))
      ? `/api/archive/images/${rec.week}/${id}.jpg`
      : null,
    servings,
    ingredients,
  };
}

let running = false;

/**
 * Fire-and-forget archive of the current week. Safe to call unawaited from a
 * request handler: it never throws and no-ops if already done or in progress.
 */
function archiveCurrentWeekInBackground(week) {
  if (running || !week || isWeekArchived(week)) return;
  running = true;
  archiveWeek(week)
    .then((res) => {
      if (res.skipped) return;
      let msg = `[archive] ${res.week}: ${res.written} recipe(s), ${res.images} image(s) written`;
      if (res.failed.length) msg += `, ${res.failed.length} recipe(s) failed (menu.partial.json)`;
      if (res.imagesFailed.length) msg += `, ${res.imagesFailed.length} image(s) failed`;
      console.log(msg);
    })
    .catch((err) => console.error('[archive] failed:', err.message))
    .finally(() => {
      running = false;
    });
}

module.exports = {
  MANUAL,
  dataDir,
  weekDir,
  imageFile,
  isWeekArchived,
  listArchivedWeeks,
  listArchivedWeekMeta,
  listArchivedRecipes,
  readArchivedRecipe,
  readArchivedRecipeForList,
  isoWeekToMonday,
  seasonOf,
  normalizeRecipe,
  archiveWeek,
  archiveMissingImages,
  saveRecipeFromUrl,
  archiveCurrentWeekInBackground,
};
