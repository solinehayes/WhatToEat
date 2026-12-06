import { supabase } from './supabase.js';
import { aggregateShoppingList, scaleRecipe } from './lib/shoppingList.js';

async function request(path, options) {
  const res = await fetch(path, options);
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = (body && body.error) || `Erreur ${res.status}`;
    throw new Error(msg);
  }
  return body;
}

/**
 * Whether the local Express server is running (`npm run dev` / `npm start`).
 * Only it can fetch from HelloFresh, so features needing it (saving a recipe
 * from a URL) are hidden on the static deployed site.
 */
export async function hasLocalServer() {
  try {
    const res = await fetch('/api/health');
    const body = res.ok ? await res.json() : null;
    return Boolean(body && body.ok);
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------------------
 * Saved recipes: read from Supabase (tables weeks / recipes / week_recipes,
 * images in the public `recipe-images` bucket), mirrored from the git archive.
 * ------------------------------------------------------------------------- */

const IMAGE_BUCKET = 'recipe-images';
const PAGE = 1000; // PostgREST's default max rows per request

function imageUrl(name) {
  return name ? supabase.storage.from(IMAGE_BUCKET).getPublicUrl(name).data.publicUrl : null;
}

/** Run a query builder factory page by page until every row is read. */
async function selectAll(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/**
 * The menu of the week = the latest week saved in Supabase (the GitHub Action
 * archives each new HelloFresh menu). `{ week, recipes: [...] }`.
 */
export async function getMenu() {
  const { data: latest, error } = await supabase
    .from('weeks')
    .select('week')
    .order('week', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  if (!latest.length) throw new Error('Aucune semaine sauvegardée pour le moment.');
  const week = latest[0].week;

  const { data, error: err } = await supabase
    .from('week_recipes')
    .select('recipe_id, is_veggie, is_fish, sold_out, tags, recipes(name, headline, slug, url, image, total_time_min, prep_time_min)')
    .eq('week', week)
    .order('position');
  if (err) throw new Error(err.message);

  return {
    week,
    recipes: data.map((wr) => ({
      id: wr.recipe_id,
      name: wr.recipes.name,
      headline: wr.recipes.headline || '',
      image: imageUrl(wr.recipes.image),
      url: wr.recipes.url,
      slug: wr.recipes.slug,
      minutes: wr.recipes.total_time_min || wr.recipes.prep_time_min,
      tags: wr.tags || [],
      isVeggie: wr.is_veggie,
      isFish: wr.is_fish,
      soldOut: wr.sold_out,
    })),
  };
}

/** `{ weeks: [{ week, season, month, weekStart, recipeCount }] }`, newest first. */
export async function getArchivedWeeks() {
  const { data, error } = await supabase
    .from('weeks')
    .select('week, season, month, week_start, recipe_count')
    .order('week', { ascending: false });
  if (error) throw new Error(error.message);
  return {
    weeks: data.map((w) => ({
      week: w.week,
      season: w.season,
      month: w.month,
      weekStart: w.week_start,
      recipeCount: w.recipe_count,
    })),
  };
}

const LIST_FIELDS = 'name, headline, slug, url, image, tags, prep_time_min, total_time_min';

/**
 * One entry per (week, recipe) plus the hand-saved recipes (`week: "manual"`),
 * newest week first, each with the logged-in user's own `rating` merged in.
 */
export async function getArchivedRecipes() {
  const [inWeeks, manual, ratings] = await Promise.all([
    selectAll(() =>
      supabase
        .from('week_recipes')
        .select(`week, recipe_id, position, is_veggie, is_fish, tags, weeks(season, month, week_start), recipes(${LIST_FIELDS})`)
        .order('week', { ascending: false })
        .order('position')
    ),
    selectAll(() =>
      supabase
        .from('recipes')
        .select(`id, season, added_at, ${LIST_FIELDS}`)
        .eq('is_manual', true)
        .order('added_at', { ascending: false })
    ),
    getMyRatings(),
  ]);

  const common = (id, r) => ({
    id,
    name: r.name,
    headline: r.headline || '',
    slug: r.slug,
    url: r.url,
    image: imageUrl(r.image),
    prepTimeMin: r.prep_time_min,
    totalTimeMin: r.total_time_min,
    rating: ratings[id] || null,
  });

  const recipes = [
    ...manual.map((r, i) => {
      const tags = r.tags || [];
      return {
        ...common(r.id, r),
        week: 'manual',
        season: r.season,
        month: null,
        weekStart: null,
        addedAt: r.added_at,
        position: i + 1,
        tags,
        isVeggie: tags.includes('veggie'),
        isFish: tags.includes('pescatarian'),
      };
    }),
    ...inWeeks.map((wr) => ({
      ...common(wr.recipe_id, wr.recipes),
      week: wr.week,
      season: wr.weeks.season,
      month: wr.weeks.month,
      weekStart: wr.weeks.week_start,
      position: wr.position,
      tags: (wr.recipes.tags && wr.recipes.tags.length ? wr.recipes.tags : wr.tags) || [],
      isVeggie: wr.is_veggie,
      isFish: wr.is_fish,
    })),
  ];
  return { recipes };
}

/**
 * The full saved recipe for the detail view, with its week's season / date.
 * `week` is an ISO week, "manual", or omitted (latest week it appeared in).
 */
export async function getArchivedRecipe(id, week) {
  const { data: row, error } = await supabase
    .from('recipes')
    .select('data, image, is_manual, season, added_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error('Recette absente des recettes sauvegardées.');

  let group = week;
  if (!group) {
    const { data: last } = await supabase
      .from('week_recipes')
      .select('week')
      .eq('recipe_id', id)
      .order('week', { ascending: false })
      .limit(1);
    group = last && last.length ? last[0].week : 'manual';
  }

  let meta = null;
  if (group !== 'manual') {
    const { data: w, error: wErr } = await supabase
      .from('weeks')
      .select('season, week_start')
      .eq('week', group)
      .maybeSingle();
    if (wErr) throw new Error(wErr.message);
    meta = w;
  }

  return {
    ...row.data,
    image: imageUrl(row.image),
    week: group,
    season: (meta && meta.season) || row.season || null,
    weekStart: (meta && meta.week_start) || null,
    addedAt: group === 'manual' ? row.added_at || row.data.archivedAt || null : null,
  };
}

/** The logged-in user's ratings, from Supabase: `{ [recipeId]: 'star' | 'down' }`. */
export async function getMyRatings() {
  const { data, error } = await supabase.from('ratings').select('recipe_id, rating');
  if (error) throw new Error(error.message);
  return Object.fromEntries(data.map((r) => [r.recipe_id, r.rating]));
}

/**
 * Shopping list for the selected saved recipes, computed in the browser.
 * @param {Array<{ id: string, servings: number }>} items
 */
export async function getShoppingList(items) {
  const { data, error } = await supabase
    .from('recipes')
    .select('id, data, image')
    .in('id', items.map((i) => i.id));
  if (error) throw new Error(error.message);
  const byId = new Map(data.map((r) => [r.id, r]));
  const missing = items.filter((i) => !byId.has(i.id));
  if (missing.length) throw new Error(`${missing.length} recette(s) introuvable(s) dans la base.`);
  return aggregateShoppingList(
    items.map((i) => {
      const row = byId.get(i.id);
      return scaleRecipe(row.data, i.servings, imageUrl(row.image));
    })
  );
}

/** Save one recipe from its HelloFresh URL into the archive, tagged with a season (local server only). */
export function saveRecipeFromUrl(url, season) {
  return request('/api/archive/recipes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, season }),
  });
}

/**
 * Set (or clear, with null) the logged-in user's rating of a recipe. Row Level
 * Security scopes both writes to the user's own rows.
 * @param {'star' | 'down' | null} rating
 */
export async function setRecipeRating(id, rating) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Session expirée, reconnectez-vous.');
  const { error } = rating
    ? await supabase.from('ratings').upsert({
        user_id: session.user.id,
        recipe_id: id,
        rating,
        updated_at: new Date().toISOString(),
      })
    : await supabase.from('ratings').delete().eq('recipe_id', id);
  if (error) throw new Error(error.message);
  return { id, rating };
}
