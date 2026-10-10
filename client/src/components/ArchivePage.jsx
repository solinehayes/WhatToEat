import { useEffect, useMemo, useState } from 'react';
import { getArchivedWeeks, getArchivedRecipes, setRecipeRating } from '../api.js';
import { formatWeek, foldText } from '../lib/format.js';
import ArchiveCard from './ArchiveCard.jsx';
import ArchiveRecipeDetail from './ArchiveRecipeDetail.jsx';

const SEASONS = [
  ['all', 'Toutes saisons'],
  ['printemps', 'Printemps'],
  ['ete', 'Été'],
  ['automne', 'Automne'],
  ['hiver', 'Hiver'],
];

export default function ArchivePage() {
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState(null);
  const [weeks, setWeeks] = useState([]);
  const [recipes, setRecipes] = useState([]);

  const [query, setQuery] = useState('');
  const [veg, setVeg] = useState('all'); // all | veggieFish
  const [rated, setRated] = useState('all'); // all | star | hideDown
  const [season, setSeason] = useState('all');
  const [weekId, setWeekId] = useState('all');
  const [selected, setSelected] = useState(null); // { id, week } | null
  const [flash, setFlash] = useState(null); // { text, error? }

  useEffect(() => {
    let alive = true;
    Promise.all([getArchivedWeeks(), getArchivedRecipes()])
      .then(([w, r]) => {
        if (!alive) return;
        setWeeks(w.weeks || []);
        setRecipes(r.recipes || []);
        setStatus('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message);
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, []);

  // A recipe that appeared in several weeks shares one rating: update every card.
  function rate(id, rating) {
    const previous = recipes.find((r) => r.id === id)?.rating || null;
    const apply = (value) =>
      setRecipes((rs) => rs.map((r) => (r.id === id ? { ...r, rating: value } : r)));
    apply(rating);
    setRecipeRating(id, rating).catch((err) => {
      apply(previous);
      setFlash({ text: `Note non enregistrée : ${err.message}`, error: true });
    });
  }

  const starredCount = useMemo(
    () => new Set(recipes.filter((r) => r.rating === 'star').map((r) => r.id)).size,
    [recipes]
  );

  const filtered = useMemo(() => {
    const q = foldText(query.trim());
    return recipes.filter((r) => {
      if (q && !foldText(r.name).includes(q)) return false;
      if (veg === 'veggieFish' && !r.isVeggie && !r.isFish) return false;
      if (rated === 'star' && r.rating !== 'star') return false;
      if (rated === 'hideDown' && r.rating === 'down') return false;
      if (season !== 'all' && r.season !== season) return false;
      if (weekId !== 'all' && r.week !== weekId) return false;
      return true;
    });
  }, [recipes, query, veg, rated, season, weekId]);

  if (selected) {
    return (
      <ArchiveRecipeDetail
        id={selected.id}
        week={selected.week}
        rating={recipes.find((r) => r.id === selected.id)?.rating || null}
        onRate={(rating) => rate(selected.id, rating)}
        onBack={() => setSelected(null)}
      />
    );
  }

  if (status === 'loading') {
    return <p className="notice">Chargement des recettes sauvegardées…</p>;
  }
  if (status === 'error') {
    return (
      <div className="notice notice--error">
        <p>Impossible de charger les recettes sauvegardées.</p>
        <p className="notice__detail">{error}</p>
      </div>
    );
  }
  if (recipes.length === 0) {
    return (
      <p className="notice">
        Aucune recette sauvegardée pour le moment. Ouvrez le menu de la semaine :
        les recettes se sauvegardent automatiquement.
      </p>
    );
  }

  return (
    <>
      {flash && (
        <div className={`flash${flash.error ? ' flash--error' : ''}`} role="status">
          <span>{flash.text}</span>
          <button
            type="button"
            className="flash__close"
            aria-label="Fermer"
            onClick={() => setFlash(null)}
          >
            ×
          </button>
        </div>
      )}

      <div className="archive-controls">
        <input
          type="search"
          className="archive-controls__search"
          placeholder="Rechercher une recette…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="segmented" role="group" aria-label="Filtrer">
          <button
            type="button"
            className={veg === 'veggieFish' ? 'is-active' : ''}
            aria-pressed={veg === 'veggieFish'}
            onClick={() => setVeg('veggieFish')}
          >
            Végétarien + Poisson
          </button>
          <button
            type="button"
            className={veg === 'all' ? 'is-active' : ''}
            aria-pressed={veg === 'all'}
            onClick={() => setVeg('all')}
          >
            Tout
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Note">
          <button
            type="button"
            className={rated === 'all' ? 'is-active' : ''}
            aria-pressed={rated === 'all'}
            onClick={() => setRated('all')}
          >
            Toutes
          </button>
          <button
            type="button"
            className={rated === 'star' ? 'is-active' : ''}
            aria-pressed={rated === 'star'}
            onClick={() => setRated('star')}
          >
            ★ Favorites ({starredCount})
          </button>
          <button
            type="button"
            className={rated === 'hideDown' ? 'is-active' : ''}
            aria-pressed={rated === 'hideDown'}
            onClick={() => setRated('hideDown')}
          >
            Sans 👎
          </button>
        </div>
        <select
          className="archive-controls__select"
          value={season}
          onChange={(e) => setSeason(e.target.value)}
          aria-label="Saison"
        >
          {SEASONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="archive-controls__select"
          value={weekId}
          onChange={(e) => setWeekId(e.target.value)}
          aria-label="Semaine"
        >
          <option value="all">Toutes les semaines</option>
          {weeks.map((w) => (
            <option key={w.week} value={w.week}>
              {formatWeek(w.week)}
            </option>
          ))}
        </select>
        <span className="archive-controls__count">{filtered.length} recettes</span>
      </div>

      {filtered.length === 0 ? (
        <p className="notice">Aucune recette ne correspond à ces filtres.</p>
      ) : (
        <div className="grid">
          {filtered.map((r) => (
            <ArchiveCard
              key={`${r.week}/${r.id}`}
              recipe={r}
              onOpen={() => setSelected({ id: r.id, week: r.week })}
              onRate={(rating) => rate(r.id, rating)}
            />
          ))}
        </div>
      )}
    </>
  );
}
