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

/** @param {Array<{ id: string, servings: number }>} items */
export function getShoppingList(items) {
  return request('/api/shopping-list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
}
