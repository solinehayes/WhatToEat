import { useEffect, useMemo, useState } from 'react';
import { getMenu, getShoppingList } from './api.js';
import FilterBar from './components/FilterBar.jsx';
import RecipeGrid from './components/RecipeGrid.jsx';
import SelectionBar from './components/SelectionBar.jsx';
import ShoppingList from './components/ShoppingList.jsx';
import ArchivePage from './components/ArchivePage.jsx';

export default function App({ username, onSignOut }) {
  const [week, setWeek] = useState(null);
  const [recipes, setRecipes] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState(null);

  const DEFAULT_SERVINGS = 2;
  const MIN_SERVINGS = 1;
  const MAX_SERVINGS = 6;

  const [filter, setFilter] = useState('veggieFish'); // veggieFish | all
  // recipe id -> { servings, week, name, image, url }
  // `week` = the ISO week the recipe was picked from, or "manual".
  const [selections, setSelections] = useState(() => new Map());

  const [view, setView] = useState('menu'); // menu | list | archive
  const [listState, setListState] = useState('idle'); // idle | loading | error
  const [shoppingList, setShoppingList] = useState(null);
  const [listError, setListError] = useState(null);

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

  const visibleRecipes = useMemo(() => {
    if (filter === 'all') return recipes;
    return recipes.filter((r) => r.isVeggie || r.isFish);
  }, [recipes, filter]);

  // `week` = the ISO week the recipe was picked from, or "manual".
  function toggle(recipe, week) {
    setSelections((prev) => {
      const next = new Map(prev);
      if (next.has(recipe.id)) {
        next.delete(recipe.id);
      } else {
        next.set(recipe.id, {
          servings: DEFAULT_SERVINGS,
          week,
          name: recipe.name,
          image: recipe.image,
          url: recipe.url,
        });
      }
      return next;
    });
  }

  function setServings(id, value) {
    setSelections((prev) => {
      const entry = prev.get(id);
      if (!entry) return prev;
      const clamped = Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, value));
      const next = new Map(prev);
      next.set(id, { ...entry, servings: clamped });
      return next;
    });
  }

  function removeSelection(id) {
    setSelections((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }

  function clearSelection() {
    setSelections(new Map());
  }

  async function generate() {
    const items = [...selections].map(([id, e]) => ({
      id,
      servings: e.servings,
      week: e.week || undefined,
    }));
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

  // Built from the selection Map itself (not the live `recipes` array) so saved
  // recipes picked on the archive page are included too.
  const selectedRecipes = [...selections].map(([id, e]) => ({ id, ...e }));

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
          <span className="sitenav__user">
            {username}
            <button type="button" className="sitenav__logout" onClick={onSignOut}>
              Se déconnecter
            </button>
          </span>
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

      {view === 'archive' && (
        <ArchivePage
          selections={selections}
          onToggle={toggle}
          onServings={setServings}
          minServings={MIN_SERVINGS}
          maxServings={MAX_SERVINGS}
        />
      )}

      {view === 'menu' && (
        <>
          {status === 'loading' && (
            <p className="notice">Chargement du menu…</p>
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
              />
              <RecipeGrid
                recipes={visibleRecipes}
                selections={selections}
                onToggle={(recipe) => toggle(recipe, week)}
                onServings={setServings}
                minServings={MIN_SERVINGS}
                maxServings={MAX_SERVINGS}
              />
            </>
          )}
        </>
      )}

      {/* Global: visible on both the menu and the saved-recipes page. */}
      <SelectionBar
        selected={selectedRecipes}
        onClear={clearSelection}
        onGenerate={generate}
        onRemove={removeSelection}
        onServings={setServings}
        minServings={MIN_SERVINGS}
        maxServings={MAX_SERVINGS}
      />
    </div>
  );
}
