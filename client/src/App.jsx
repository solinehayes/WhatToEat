import { useEffect, useMemo, useState } from 'react';
import { getMenu, getShoppingList, getArchiveStatus } from './api.js';
import FilterBar from './components/FilterBar.jsx';
import RecipeGrid from './components/RecipeGrid.jsx';
import SelectionBar from './components/SelectionBar.jsx';
import ShoppingList from './components/ShoppingList.jsx';
import ArchivePage from './components/ArchivePage.jsx';

export default function App() {
  const [week, setWeek] = useState(null);
  const [recipes, setRecipes] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState(null);

  const DEFAULT_SERVINGS = 2;
  const MIN_SERVINGS = 1;
  const MAX_SERVINGS = 6;

  const [filter, setFilter] = useState('veggieFish'); // veggieFish | all
  // recipe id -> number of servings
  const [selections, setSelections] = useState(() => new Map());

  const [view, setView] = useState('menu'); // menu | list | archive
  const [listState, setListState] = useState('idle'); // idle | loading | error
  const [shoppingList, setShoppingList] = useState(null);
  const [listError, setListError] = useState(null);

  const [archiveState, setArchiveState] = useState('unknown'); // unknown | saving | saved

  useEffect(() => {
    let alive = true;
    getMenu()
      .then((data) => {
        if (!alive) return;
        setWeek(data.week);
        setRecipes(data.recipes || []);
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

  // Reflect whether this week's recipes have been snapshotted to the local
  // archive yet. The server starts that in the background on the first /api/menu.
  useEffect(() => {
    if (status !== 'ready' || !week) return undefined;
    let alive = true;
    let timer;

    const check = (scheduleRetry) =>
      getArchiveStatus()
        .then(({ archivedWeeks }) => {
          if (!alive) return;
          if (archivedWeeks.includes(week)) {
            setArchiveState('saved');
          } else {
            setArchiveState('saving');
            if (scheduleRetry) timer = setTimeout(() => check(false), 45000);
          }
        })
        .catch(() => {});

    check(true);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [status, week]);

  const visibleRecipes = useMemo(() => {
    if (filter === 'all') return recipes;
    return recipes.filter((r) => r.isVeggie || r.isFish);
  }, [recipes, filter]);

  function toggle(id) {
    setSelections((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else next.set(id, DEFAULT_SERVINGS);
      return next;
    });
  }

  function setServings(id, value) {
    setSelections((prev) => {
      if (!prev.has(id)) return prev;
      const clamped = Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, value));
      const next = new Map(prev);
      next.set(id, clamped);
      return next;
    });
  }

  function clearSelection() {
    setSelections(new Map());
  }

  async function generate() {
    const items = [...selections].map(([id, servings]) => ({ id, servings }));
    if (items.length === 0) return;
    setView('list');
    setListState('loading');
    setListError(null);
    try {
      const data = await getShoppingList(items);
      setShoppingList(data);
      setListState('idle');
    } catch (err) {
      setListError(err.message);
      setListState('error');
    }
  }

  if (view === 'list') {
    return (
      <ShoppingList
        state={listState}
        error={listError}
        data={shoppingList}
        onBack={() => setView('menu')}
        onRetry={generate}
      />
    );
  }

  const selectedRecipes = recipes
    .filter((r) => selections.has(r.id))
    .map((r) => ({ ...r, servings: selections.get(r.id) }));

  return (
    <div className="app">
      <header className="site-header">
        <nav className="sitenav">
          <button
            type="button"
            className={view === 'menu' ? 'is-active' : ''}
            aria-pressed={view === 'menu'}
            onClick={() => setView('menu')}
          >
            Menu de la semaine
          </button>
          <button
            type="button"
            className={view === 'archive' ? 'is-active' : ''}
            aria-pressed={view === 'archive'}
            onClick={() => setView('archive')}
          >
            Recettes sauvegardées
          </button>
        </nav>

        {view === 'menu' ? (
          <>
            <h1>Recettes de la semaine</h1>
            <p className="tagline">
              Choisissez vos recettes végétariennes &amp; poisson, ajustez le
              nombre de portions, puis générez votre liste de courses.
            </p>
          </>
        ) : (
          <h1>Recettes sauvegardées</h1>
        )}
      </header>

      {view === 'archive' && <ArchivePage />}

      {view === 'menu' && (
        <>
          {status === 'loading' && (
            <p className="notice">Chargement du menu HelloFresh…</p>
          )}

          {status === 'error' && (
            <div className="notice notice--error">
              <p>Impossible de charger le menu.</p>
              <p className="notice__detail">{error}</p>
            </div>
          )}

          {status === 'ready' && (
            <>
              <FilterBar
                filter={filter}
                onChange={setFilter}
                week={week}
                count={visibleRecipes.length}
                archiveState={archiveState}
              />
              <RecipeGrid
                recipes={visibleRecipes}
                selections={selections}
                onToggle={toggle}
                onServings={setServings}
                minServings={MIN_SERVINGS}
                maxServings={MAX_SERVINGS}
              />
              <SelectionBar
                selected={selectedRecipes}
                onClear={clearSelection}
                onGenerate={generate}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
