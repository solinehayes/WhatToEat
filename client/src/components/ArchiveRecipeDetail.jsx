import { useEffect, useState } from 'react';
import { getArchivedRecipe } from '../api.js';
import { formatAmount, formatWeek, formatSeason } from '../lib/format.js';
import RatingButtons from './RatingButtons.jsx';

function ingredientQty(ing) {
  if (ing.amount == null) return ing.unit || '';
  return `${formatAmount(ing.amount)} ${ing.unit || ''}`.trim();
}

export default function ArchiveRecipeDetail({ id, week, rating, onRate, onBack }) {
  const [state, setState] = useState('loading'); // loading | ready | error
  const [recipe, setRecipe] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    setState('loading');
    getArchivedRecipe(id, week)
      .then((data) => {
        if (!alive) return;
        setRecipe(data);
        setState('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message);
        setState('error');
      });
    return () => {
      alive = false;
    };
  }, [id, week]);

  return (
    <div className="app">
      <div className="listhead no-print">
        <button type="button" className="linkbtn" onClick={onBack}>
          ← Retour aux recettes sauvegardées
        </button>
        {recipe && (
          <div className="listhead__actions">
            <RatingButtons rating={rating} onRate={onRate} />
            <button type="button" className="btn" onClick={() => window.print()}>
              Imprimer
            </button>
            {recipe.url && (
              <a
                className="btn"
                href={recipe.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Voir sur HelloFresh ↗
              </a>
            )}
          </div>
        )}
      </div>

      {state === 'loading' && <p className="notice">Chargement de la recette…</p>}

      {state === 'error' && (
        <div className="notice notice--error">
          <p>Impossible d’ouvrir cette recette.</p>
          <p className="notice__detail">{error}</p>
        </div>
      )}

      {state === 'ready' && recipe && (
        <div className="recipe-detail">
          <h1>{recipe.name}</h1>
          {recipe.headline && (
            <p className="recipe-detail__headline">{recipe.headline}</p>
          )}

          <div className="recipe-detail__chips">
            {recipe.totalTimeMin && <span>⏱ {recipe.totalTimeMin} min</span>}
            {recipe.difficulty != null && (
              <span>Difficulté {recipe.difficulty}/3</span>
            )}
            {recipe.cuisines && recipe.cuisines.length > 0 && (
              <span>{recipe.cuisines.join(' · ')}</span>
            )}
            {recipe.isVeggie && <span className="tag tag--veggie">Végétarien</span>}
            {recipe.isFish && <span className="tag tag--fish">Poisson</span>}
            <span className="recipe-detail__week">
              {formatWeek(recipe.week)} · {formatSeason(recipe.season)}
            </span>
          </div>

          {recipe.description && (
            <p className="recipe-detail__desc">{recipe.description}</p>
          )}

          <div className="recipe-detail__cols">
            <section>
              <h2>
                Ingrédients{' '}
                <span className="recipe-detail__for">pour 2 personnes</span>
              </h2>
              <ul className="inglist">
                {recipe.ingredients.map((ing, i) => (
                  <li key={`${ing.id}-${i}`} className="ing-row">
                    <span>{ing.name}</span>
                    <span className="ing-row__qty">{ingredientQty(ing)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h2>Étapes</h2>
              <ol className="steplist">
                {recipe.steps.map((s) => (
                  <li key={s.index}>{s.text}</li>
                ))}
              </ol>
            </section>
          </div>

          {(recipe.utensils?.length > 0 || recipe.allergens?.length > 0) && (
            <div className="recipe-detail__meta">
              {recipe.utensils?.length > 0 && (
                <p>
                  <strong>Ustensiles :</strong> {recipe.utensils.join(', ')}
                </p>
              )}
              {recipe.allergens?.length > 0 && (
                <p>
                  <strong>Allergènes :</strong> {recipe.allergens.join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
