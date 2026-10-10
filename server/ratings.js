'use strict';

/**
 * Personal ratings of archived recipes, one per recipe id (shared by every week
 * the recipe appeared in): `data/ratings.json` = { "<id>": "star" | "down" }.
 */

const fs = require('fs');
const path = require('path');
const { dataDir } = require('./archive');

const RATINGS = ['star', 'down'];

function ratingsPath() {
  return path.join(dataDir(), 'ratings.json');
}

function readRatings() {
  try {
    return JSON.parse(fs.readFileSync(ratingsPath(), 'utf8'));
  } catch {
    return {};
  }
}

/** Set (or clear, with null) a recipe's rating. Returns the new rating. */
function setRating(id, rating) {
  const all = readRatings();
  if (rating) all[id] = rating;
  else delete all[id];

  const file = ratingsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Sorted keys keep git diffs of the file small and stable.
  const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(sorted, null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
  return rating || null;
}

module.exports = { RATINGS, readRatings, setRating };
