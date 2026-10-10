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
    if (!recipe.addedAt) return 'Ajoutée depuis un lien';
    const day = new Date(recipe.addedAt).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return `Ajoutée le ${day}`;
  }
  return `${formatWeek(recipe.week)} · ${formatSeason(recipe.season)}`;
}
