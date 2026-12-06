import { useCallback, useEffect, useMemo, useState } from 'react';
import { getArchivedWeeks, getArchivedRecipes, setRecipeRating, hasLocalServer } from '../api.js';
import { formatWeek, foldText, SEASON_OPTIONS } from '../lib/format.js';
import ArchiveCard from './ArchiveCard.jsx';
import ArchiveRecipeDetail from './ArchiveRecipeDetail.jsx';
import SaveRecipeForm from './SaveRecipeForm.jsx';

const SEASONS = [['all', 'Toutes saisons'], ...SEASON_OPTIONS];

export default function ArchivePage({
  selections,
  onToggle,
  onServings,
  minServings = 1,
  maxServings = 6,
}) {
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState(null);
  const [weeks, setWeeks] = useState([]);
  const [recipes, setRecipes] = useState([]);

  const [query, setQuery] = useState('');
  const [veg, setVeg] = useState('all'); // all | veggieFish
  const [rated, setRated] = useState('all'); // all | star | hideDown
  const [season, setSeason] = useState('all');
  const [weekId, setWeekId] = useState('all'); // all | manual | <ISO week>
  const [openRecipe, setOpenRecipe] = useState(null); // { id, week } | null — detail view
  const [flash, setFlash] = useState(null); // { text, error?, open?: { id, week } }
  // Saving from a URL needs the local Express server (absent on the deployed site).
  const [canSaveFromUrl, setCanSaveFromUrl] = useState(false);

  useEffect(() => {
    let alive = true;
    hasLocalServer().then((ok) => alive && setCanSaveFromUrl(ok));
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(
    () =>
      Promise.all([getArchivedWeeks(), getArchivedRecipes()]).then(([w, r]) => {
        setWeeks(w.weeks || []);
        setRecipes(r.recipes || []);
      }),
    []
  );

  useEffect(() => {
    let alive = true;
    load()
      .then(() => alive && setStatus('ready'))
      .catch((err) => {
        if (!alive) return;
        setError(err.message);
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [load]);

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

  function onSaved(res) {
    setFlash({
      text: res.alreadySaved
        ? `« ${res.name} » était déjà sauvegardée.`
        : `« ${res.name} » a été sauvegardée.` +
          (res.imageError ? ' (image non récupérée)' : '') +
          (res.syncError ? ` Copie vers Supabase échouée : ${res.syncError}` : ''),
      error: Boolean(res.syncError),
      open: { id: res.id, week: res.week },
    });
    load().catch((err) => setFlash({ text: err.message, error: true }));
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

  if (openRecipe) {
    return (
      <ArchiveRecipeDetail
        id={openRecipe.id}
        week={openRecipe.week}
        rating={recipes.find((r) => r.id === openRecipe.id)?.rating || null}
        onRate={(rating) => rate(openRecipe.id, rating)}
        onBack={() => setOpenRecipe(null)}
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

  return (
    <>
      {canSaveFromUrl && <SaveRecipeForm onSaved={onSaved} />}

      {flash && (
        <div className={`flash${flash.error ? ' flash--error' : ''}`} role="status">
          <span>{flash.text}</span>
          {flash.open && (
            <button type="button" className="linkbtn" onClick={() => setOpenRecipe(flash.open)}>
              Ouvrir
            </button>
          )}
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

      {recipes.length === 0 ? (
        <p className="notice">
          Aucune recette sauvegardée pour le moment. Ouvrez le menu de la semaine :
          les recettes se sauvegardent automatiquement. Vous pouvez aussi coller
          le lien d’une recette HelloFresh ci-dessus.
        </p>
      ) : (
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
              <option value="manual">Ajoutées depuis un lien</option>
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
                  onOpen={() => setOpenRecipe({ id: r.id, week: r.week })}
                  onRate={(rating) => rate(r.id, rating)}
                  selected={selections.has(r.id)}
                  servings={selections.get(r.id)?.servings}
                  onToggleSelect={() => onToggle(r, r.week)}
                  onServings={(v) => onServings(r.id, v)}
                  minServings={minServings}
                  maxServings={maxServings}
                />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
