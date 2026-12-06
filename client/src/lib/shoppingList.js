/**
 * Shopping list, computed in the browser from saved recipes (Supabase `recipes.data`).
 * Saved ingredient amounts are for ARCHIVE_SERVINGS (2) people; other serving
 * counts are scaled linearly.
 */

export const ARCHIVE_SERVINGS = 2;

const PACK_UNITS = new Set(['pièce(s)', 'sachet(s)', 'paquet(s)', 'pot(s)', 'bouquet(s)', 'tranche(s)']);

/*
 * Ingredients HelloFresh expects you to already own ("vos placards"): oil, salt,
 * pepper, sugar, butter, vinegar, flour, honey, water. On the recipe API these
 * have descriptive French `type` slugs with a unit suffix (`huile-dolive-cs`,
 * `poivre-et-sel-au-gout`), unlike real box ingredients (`onion`, `garlic-clove`).
 * Tune PANTRY_STEMS if something is mis-classified.
 */
const PANTRY_STEMS = ['huile', 'beurre', 'sucre', 'sel', 'poivre', 'poivre-et-sel', 'vinaigre', 'farine', 'miel', 'eau'];
const UNIT_SUFFIX = /-(cs|cc|c-a-c|c-a-s|ml|cl|l|g|kg|pc|piece|pieces|au-gout)$/;

export function isPantry(type) {
  if (!type) return false;
  const t = String(type).toLowerCase();
  const words = t.split('-');
  const hasStem = PANTRY_STEMS.some((stem) => words.includes(stem) || t.startsWith(`${stem}-`));
  if (!hasStem) return false;
  return UNIT_SUFFIX.test(t) || t.includes('poivre-et-sel') || t.includes('au-gout');
}

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/** A saved recipe's ingredients scaled to `servings` people. */
export function scaleRecipe(rec, servings, image) {
  const scale = servings / ARCHIVE_SERVINGS;
  return {
    name: rec.name,
    url: rec.url || null,
    image: image || null,
    servings,
    ingredients: (rec.ingredients || []).map((ing) => ({
      id: ing.id,
      name: ing.name,
      type: ing.type,
      amount: ing.amount == null ? null : round2(ing.amount * scale),
      unit: ing.unit,
    })),
  };
}

/**
 * Aggregate the ingredients of several scaled recipes into one shopping list:
 * grouped by ingredient type and summed per unit; pantry staples are listed apart.
 *
 * @param {Array<{ name, url, image, servings, ingredients: Array<{ id, type, name, amount, unit, image? }> }>} recipes
 */
export function aggregateShoppingList(recipes) {
  const groups = new Map();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      const key = ing.type || ing.slug || slugify(ing.name) || ing.id;
      let g = groups.get(key);
      if (!g) {
        g = { key, name: ing.name, image: ing.image || null, type: ing.type, byUnit: new Map(), toTaste: false, recipes: new Set() };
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
      if (!pantryByName.has(g.name)) pantryByName.set(g.name, { name: g.name, image: g.image });
      continue;
    }
    const quantities = [...g.byUnit.entries()].map(([unit, amount]) => {
      const q = { amount, unit };
      if (PACK_UNITS.has(unit) && Math.ceil(amount) !== amount) q.buy = Math.ceil(amount);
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
  const pantry = [...pantryByName.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  return {
    items,
    pantry,
    recipes: recipes.map((r) => ({ name: r.name, url: r.url, image: r.image, servings: r.servings })),
    totalServings: recipes.reduce((sum, r) => sum + r.servings, 0),
  };
}
