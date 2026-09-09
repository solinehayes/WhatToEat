import { useEffect, useMemo, useState } from 'react';
import { getArchivedWeeks, getArchivedRecipes } from '../api.js';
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
  const [season, setSeason] = useState('all');
  const [weekId, setWeekId] = useState('all');
  const [selected, setSelected] = useState(null); // { id, week } | null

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

  const filtered = useMemo(() => {
    const q = foldText(query.trim());
    return recipes.filter((r) => {
      if (q && !foldText(r.name).includes(q)) return false;
      if (veg === 'veggieFish' && !r.isVeggie && !r.isFish) return false;
      if (season !== 'all' && r.season !== season) return false;
      if (weekId !== 'all' && r.week !== weekId) return false;
      return true;
    });
  }, [recipes, query, veg, season, weekId]);

  if (selected) {
    return (
      <ArchiveRecipeDetail
        id={selected.id}
        week={selected.week}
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
            />
          ))}
        </div>
      )}
    </>
  );
}
