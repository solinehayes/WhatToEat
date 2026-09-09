'use strict';

/**
 * Ingredients HelloFresh expects you to already own ("vos placards"): oil, salt,
 * pepper, sugar, butter, vinegar, flour, honey, water.
 *
 * On the recipe API these have descriptive French `type` slugs carrying a unit
 * suffix, e.g. `huile-dolive-cs`, `beurre-cc`, `sucre-cc`,
 * `vinaigre-balsamique-noir-cs`, `poivre-et-sel-au-gout`. Real box ingredients
 * instead use short types like `onion`, `garlic-clove`, `coconut-milk`.
 *
 * Tune PANTRY_STEMS if something is mis-classified.
 */
const PANTRY_STEMS = [
  'huile',
  'beurre',
  'sucre',
  'sel',
  'poivre',
  'poivre-et-sel',
  'vinaigre',
  'farine',
  'miel',
  'eau',
];

const UNIT_SUFFIX = /-(cs|cc|c-a-c|c-a-s|ml|cl|l|g|kg|pc|piece|pieces|au-gout)$/;

/**
 * @param {string} type ingredient `type` slug from the recipe API
 * @returns {boolean} true if this is a common pantry staple
 */
function isPantry(type) {
  if (!type) return false;
  const t = String(type).toLowerCase();
  const words = t.split('-');
  const hasStem = PANTRY_STEMS.some(
    (stem) => words.includes(stem) || t.startsWith(stem + '-')
  );
  if (!hasStem) return false;
  return UNIT_SUFFIX.test(t) || t.includes('poivre-et-sel') || t.includes('au-gout');
}

module.exports = { PANTRY_STEMS, isPantry };
