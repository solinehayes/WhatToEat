export function formatMinutes(mins) {
  if (!mins) return null;
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

/** Drop trailing zeros: 2.00 -> "2", 1.33 -> "1,33" (French decimal comma). */
export function formatAmount(n) {
  if (n == null) return '';
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return String(rounded).replace('.', ',');
}

export function formatWeek(week) {
  if (!week) return '';
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  return m ? `Semaine ${Number(m[2])} · ${m[1]}` : week;
}

const SEASON_LABEL = {
  hiver: 'Hiver',
  printemps: 'Printemps',
  ete: 'Été',
  automne: 'Automne',
};

export function formatSeason(season) {
  return SEASON_LABEL[season] || season || '';
}

/** Seasons in calendar order, as [value, label] — for <select> options. */
export const SEASON_OPTIONS = [
  ['printemps', SEASON_LABEL.printemps],
  ['ete', SEASON_LABEL.ete],
  ['automne', SEASON_LABEL.automne],
  ['hiver', SEASON_LABEL.hiver],
];

/** Season of the current date (northern hemisphere) — default when saving. */
export function currentSeason() {
  const month = new Date().getMonth() + 1;
  if (month === 12 || month <= 2) return 'hiver';
  if (month <= 5) return 'printemps';
  if (month <= 8) return 'ete';
  return 'automne';
}

/** lower-case, accents stripped — for case/accent-insensitive search. */
export function foldText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

/** Where an archived recipe comes from: its menu week, or the day it was added by URL. */
export function formatArchiveOrigin(recipe) {
  if (recipe.week === 'manual') {
    const season = recipe.season ? ` · ${formatSeason(recipe.season)}` : '';
    if (!recipe.addedAt) return `Ajoutée depuis un lien${season}`;
    const day = new Date(recipe.addedAt).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return `Ajoutée le ${day}${season}`;
  }
  return `${formatWeek(recipe.week)} · ${formatSeason(recipe.season)}`;
}
