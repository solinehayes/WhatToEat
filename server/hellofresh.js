'use strict';

const fetch = require('node-fetch');
const { isPantry } = require('./pantry');

const MENU_URL = 'https://www.hellofresh.fr/menus';
const RECIPE_URL = (id) =>
  `https://www.hellofresh.fr/gw/api/recipes/${id}?country=FR&locale=fr-FR`;

// HelloFresh serves images through a Cloudinary-style transform host. The API's
// own `imageLink` points at an origin that 502s for external callers, so we
// rebuild the URL from `imagePath` (e.g. "/image/HF_....jpg").
const MEDIA_BASE = 'https://media.hellofresh.com';
const CARD_TRANSFORM = 'w_640,q_auto,f_auto,c_limit,fl_lossy';
const THUMB_TRANSFORM = 'w_256,q_auto,f_auto,c_fill,h_192';
const INGREDIENT_TRANSFORM = 'w_128,q_auto,f_auto';
// Archived copy of a recipe's main image: forced JPEG so the file extension is
// stable, ~25 KB at this width.
const ARCHIVE_IMAGE_TRANSFORM = 'w_480,q_auto,f_jpg,c_limit';

function imagePathOf(obj) {
  if (!obj) return null;
  if (obj.imagePath) return obj.imagePath;
  if (typeof obj.imageLink === 'string') {
    // strip "https://<host>/<numeric,prefix>" -> "/image/..."
    const m = obj.imageLink.match(/^https?:\/\/[^/]+\/[0-9,]+(\/.+)$/);
    if (m) return m[1];
  }
  return null;
}

function mediaUrl(imagePath, transform) {
  if (!imagePath) return null;
  const path = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  return `${MEDIA_BASE}/${transform}/hellofresh_s3${path}`;
}

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
};

const DEFAULT_SERVINGS = 2;
const MIN_SERVINGS = 1;
const MAX_SERVINGS = 6; // HelloFresh publishes explicit quantities for 1..6
const MENU_TTL_MS = 30 * 60 * 1000; // 30 min
const RECIPE_TTL_MS = 6 * 60 * 60 * 1000; // 6 h
const PACK_UNITS = new Set(['pièce(s)', 'sachet(s)', 'paquet(s)', 'pot(s)', 'bouquet(s)', 'tranche(s)']);

/** @type {{ token: string, expiresAt: number } | null} */
let tokenCache = null;
/** @type {{ data: object, at: number } | null} */
let menuCache = null;
/** raw recipe API responses, keyed by id (servings applied on read) */
/** @type {Map<string, { data: object, at: number }>} */
const recipeCache = new Map();

function clampServings(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_SERVINGS;
  return Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, v));
}

class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

/** Parse an ISO-8601 duration like "PT25M" / "PT1H30M" into whole minutes. */
function parseDuration(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return null;
  const hours = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const total = hours * 60 + mins;
  return total || null;
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip combining diacritics
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function extractNextData(html) {
  const m = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!m) {
    throw new UpstreamError(
      'Could not find __NEXT_DATA__ in the HelloFresh menu page. Their markup likely changed — update extractNextData() in server/hellofresh.js.'
    );
  }
  try {
    return JSON.parse(m[1]);
  } catch (err) {
    throw new UpstreamError('Failed to parse __NEXT_DATA__ JSON: ' + err.message);
  }
}

/** Fetch + parse the weekly menu. Refreshes the shared token as a side effect. */
async function fetchMenu() {
  let res;
  try {
    res = await fetch(MENU_URL, { headers: BROWSER_HEADERS });
  } catch (err) {
    throw new UpstreamError('Network error reaching HelloFresh: ' + err.message);
  }
  if (!res.ok) {
    throw new UpstreamError(`HelloFresh menu page returned HTTP ${res.status}.`);
  }

  const html = await res.text();
  const nextData = extractNextData(html);
  const sp =
    nextData &&
    nextData.props &&
    nextData.props.pageProps &&
    nextData.props.pageProps.ssrPayload;

  if (!sp || !Array.isArray(sp.courses)) {
    throw new UpstreamError(
      'ssrPayload.courses missing from the menu page — update fetchMenu() in server/hellofresh.js.'
    );
  }

  const auth = sp.serverAuth || {};
  if (auth.access_token) {
    const issuedMs = (auth.issued_at ? auth.issued_at * 1000 : Date.now());
    const lifeMs = (auth.expires_in ? auth.expires_in * 1000 : 60 * 60 * 1000);
    tokenCache = {
      token: auth.access_token,
      // refresh a little early
      expiresAt: issuedMs + lifeMs - 5 * 60 * 1000,
    };
  }

  const recipes = sp.courses
    .filter((course) => course && course.recipe)
    .map((course) => {
      const r = course.recipe;
      const tags = Array.isArray(r.tags) ? r.tags.map((t) => t.type) : [];
      return {
        id: r.id,
        name: r.name,
        headline: r.headline || '',
        image: mediaUrl(imagePathOf(r), CARD_TRANSFORM),
        url: r.websiteUrl || (r.slug ? `https://www.hellofresh.fr/recipes/${r.slug}-${r.id}` : null),
        slug: r.slug || null,
        minutes: parseDuration(r.totalTime) || parseDuration(r.prepTime),
        rating: typeof r.averageRating === 'number' ? r.averageRating : null,
        ratingsCount: r.ratingsCount || 0,
        tags,
        isVeggie: tags.includes('veggie'),
        isFish: tags.includes('pescatarian'),
        soldOut: !!course.isSoldOut,
      };
    });

  return { week: sp.activeWeek || sp.currentWeek || null, recipes };
}

/** Cached menu getter. */
async function getMenu() {
  if (menuCache && Date.now() - menuCache.at < MENU_TTL_MS) {
    return menuCache.data;
  }
  const data = await fetchMenu();
  menuCache = { data, at: Date.now() };
  return data;
}

async function getToken() {
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  await fetchMenu(); // refreshes tokenCache
  if (!tokenCache || !tokenCache.token) {
    throw new UpstreamError('Could not obtain a HelloFresh access token.');
  }
  return tokenCache.token;
}

async function fetchRecipeRaw(id) {
  const doFetch = async (token) =>
    fetch(RECIPE_URL(id), {
      headers: { ...BROWSER_HEADERS, Authorization: `Bearer ${token}` },
    });

  let token = await getToken();
  let res = await doFetch(token);

  if (res.status === 401 || res.status === 403) {
    tokenCache = null;
    token = await getToken();
    res = await doFetch(token);
  }

  if (res.status === 404) {
    throw new UpstreamError(`Recipe ${id} not found on HelloFresh.`, 404);
  }
  if (!res.ok) {
    throw new UpstreamError(`HelloFresh recipe API returned HTTP ${res.status} for ${id}.`);
  }
  return res.json();
}

/** Raw recipe API response, cached per id. */
async function getRawRecipe(id) {
  const cached = recipeCache.get(id);
  if (cached && Date.now() - cached.at < RECIPE_TTL_MS) {
    return cached.data;
  }
  const raw = await fetchRecipeRaw(id);
  recipeCache.set(id, { data: raw, at: Date.now() });
  return raw;
}

/** Shape a raw recipe for the UI, with quantities for `servings` people. */
function shapeRecipe(raw, id, servings) {
  const s = clampServings(servings);
  const lookup = new Map((raw.ingredients || []).map((ing) => [ing.id, ing]));

  const yieldsList = Array.isArray(raw.yields) ? raw.yields : [];
  let entry = yieldsList.find((y) => y.yields === s);
  let scale = 1;
  if (!entry) {
    // Out of the published 1..6 range: scale linearly from the closest entry.
    const base =
      yieldsList.find((y) => y.yields === DEFAULT_SERVINGS) ||
      yieldsList.find((y) => y.yields === 1) ||
      yieldsList[0];
    if (base) {
      entry = base;
      scale = s / (base.yields || 1);
    }
  }

  const ingredients = ((entry && entry.ingredients) || []).map((line) => {
    const meta = lookup.get(line.id) || {};
    return {
      id: line.id,
      type: meta.type || null,
      slug: meta.slug || null,
      name: meta.name ? meta.name.trim() : line.id,
      image: mediaUrl(imagePathOf(meta), INGREDIENT_TRANSFORM),
      amount:
        typeof line.amount === 'number' ? round2(line.amount * scale) : null,
      unit: line.unit || null,
    };
  });

  return {
    id: raw.id || id,
    name: raw.name,
    headline: raw.headline || '',
    url:
      raw.websiteUrl ||
      raw.canonicalLink ||
      (raw.slug ? `https://www.hellofresh.fr/recipes/${raw.slug}-${id}` : null),
    image: mediaUrl(imagePathOf(raw), THUMB_TRANSFORM),
    servings: s,
    ingredients,
  };
}

/** Download a recipe's main image (JPEG) for the archive. Returns a Buffer. */
async function fetchArchiveImage(imagePath) {
  const url = mediaUrl(imagePath, ARCHIVE_IMAGE_TRANSFORM);
  if (!url) throw new UpstreamError('Recipe has no image.', 404);
  let res;
  try {
    res = await fetch(url, { headers: BROWSER_HEADERS });
  } catch (err) {
    throw new UpstreamError('Network error reaching HelloFresh media: ' + err.message);
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.startsWith('image/')) {
    throw new UpstreamError(`HelloFresh media returned HTTP ${res.status} (${type}) for ${imagePath}.`);
  }
  return res.buffer();
}

/** Full recipe reduced to what the UI needs, for `servings` people (default 2). */
async function getRecipe(id, servings = DEFAULT_SERVINGS) {
  const raw = await getRawRecipe(id);
  return shapeRecipe(raw, id, servings);
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Resolve each selection to a shaped recipe (live upstream fetch) and aggregate.
 * Each selection carries its own serving count.
 *
 * @param {Array<{ id: string, servings?: number }>} selections
 */
async function buildShoppingList(selections) {
  const recipes = await Promise.all(
    selections.map((sel) => getRecipe(sel.id, sel.servings))
  );
  return aggregateShoppingList(recipes);
}

/**
 * Aggregate the ingredients of several already-shaped recipes into a single
 * shopping list. Common pantry staples are split into their own section. The
 * recipes may come from any source (live upstream or the local archive) as long
 * as each has `{ name, url, image, servings, ingredients[] }` with ingredients
 * shaped `{ id, type, slug?, name, image?, amount, unit }`.
 *
 * @param {Array<{ name: string, url?: string, image?: string|null, servings: number, ingredients: any[] }>} recipes
 */
function aggregateShoppingList(recipes) {
  /** @type {Map<string, any>} */
  const groups = new Map();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      const key =
        ing.type || ing.slug || slugify(ing.name) || ing.id;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          name: ing.name,
          image: ing.image,
          type: ing.type,
          byUnit: new Map(),
          toTaste: false,
          recipes: new Set(),
        };
        groups.set(key, g);
      }
      if (!g.image && ing.image) g.image = ing.image;
      g.recipes.add(recipe.name);
      if (ing.amount == null || ing.unit == null) {
        g.toTaste = true;
      } else {
        g.byUnit.set(ing.unit, round2((g.byUnit.get(ing.unit) || 0) + ing.amount));
      }
    }
  }

  const items = [];
  const pantryByName = new Map();

  for (const g of groups.values()) {
    if (isPantry(g.type)) {
      if (!pantryByName.has(g.name)) {
        pantryByName.set(g.name, { name: g.name, image: g.image });
      }
      continue;
    }
    const quantities = [...g.byUnit.entries()].map(([unit, amount]) => {
      const q = { amount, unit };
      if (PACK_UNITS.has(unit) && Math.ceil(amount) !== amount) {
        q.buy = Math.ceil(amount);
      }
      return q;
    });
    items.push({
      name: g.name,
      image: g.image,
      quantities,
      toTaste: g.toTaste && quantities.length === 0,
      recipes: [...g.recipes],
    });
  }

  items.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const pantry = [...pantryByName.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'fr')
  );

  return {
    items,
    pantry,
    recipes: recipes.map((r) => ({
      name: r.name,
      url: r.url,
      image: r.image,
      servings: r.servings,
    })),
    totalServings: recipes.reduce((sum, r) => sum + r.servings, 0),
  };
}

module.exports = {
  getMenu,
  getRecipe,
  buildShoppingList,
  aggregateShoppingList,
  round2,
  clampServings,
  UpstreamError,
  DEFAULT_SERVINGS,
  MIN_SERVINGS,
  MAX_SERVINGS,
  // lower-level, used by the archive
  fetchMenu,
  fetchRecipeRaw,
  fetchArchiveImage,
  imagePathOf,
  parseDuration,
};
