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

export function getMenu() {
  return request('/api/menu');
}

export function getArchiveStatus() {
  return request('/api/archive/status');
}

export function getArchivedWeeks() {
  return request('/api/archive/weeks');
}

export function getArchivedRecipes() {
  return request('/api/archive/recipes');
}

export function getArchivedRecipe(id, week) {
  const q = week ? `?week=${encodeURIComponent(week)}` : '';
  return request(`/api/archive/recipes/${encodeURIComponent(id)}${q}`);
}

/** @param {Array<{ id: string, servings: number }>} items */
export function getShoppingList(items) {
  return request('/api/shopping-list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
}

/** Save one recipe from its HelloFresh URL into the archive, tagged with a season. */
export function saveRecipeFromUrl(url, season) {
  return request('/api/archive/recipes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, season }),
  });
}

/** @param {'star' | 'down' | null} rating */
export function setRecipeRating(id, rating) {
  return request(`/api/archive/ratings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating }),
  });
}
