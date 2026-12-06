'use strict';

const fetch = require('node-fetch');

const MENU_URL = 'https://www.hellofresh.fr/menus';
const RECIPE_URL = (id) =>
  `https://www.hellofresh.fr/gw/api/recipes/${id}?country=FR&locale=fr-FR`;

// HelloFresh serves images through a Cloudinary-style transform host. The API's
// own `imageLink` points at an origin that 502s for external callers, so we
// rebuild the URL from `imagePath` (e.g. "/image/HF_....jpg").
const MEDIA_BASE = 'https://media.hellofresh.com';
const CARD_TRANSFORM = 'w_640,q_auto,f_auto,c_limit,fl_lossy';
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

/** @type {{ token: string, expiresAt: number } | null} */
let tokenCache = null;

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

module.exports = {
  UpstreamError,
  fetchMenu,
  fetchRecipeRaw,
  fetchArchiveImage,
  imagePathOf,
  parseDuration,
};
