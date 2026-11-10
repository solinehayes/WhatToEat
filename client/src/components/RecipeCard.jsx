import { formatMinutes } from '../lib/format.js';
import Stepper from './Stepper.jsx';

export default function RecipeCard({
  recipe,
  selected,
  servings,
  onToggle,
  onServings,
  minServings = 1,
  maxServings = 6,
}) {
  const time = formatMinutes(recipe.minutes);
  return (
    <article className={`card${selected ? ' card--selected' : ''}`}>
      <button
        type="button"
        className="card__toggle"
        aria-pressed={selected}
        onClick={onToggle}
      >
        <div className="card__media">
          {recipe.image ? (
            <img src={recipe.image} alt="" loading="lazy" />
          ) : (
            <div className="card__media-fallback" aria-hidden="true" />
          )}
          <span className="card__check" aria-hidden="true">
            ✓
          </span>
          <div className="card__tags">
            {recipe.isVeggie && (
              <span className="tag tag--veggie">Végétarien</span>
            )}
            {recipe.isFish && <span className="tag tag--fish">Poisson</span>}
          </div>
        </div>
        <div className="card__body">
          <h3 className="card__title">{recipe.name}</h3>
          {recipe.headline && (
            <p className="card__headline">{recipe.headline}</p>
          )}
          <div className="card__meta">
            {time && <span>⏱ {time}</span>}
            {recipe.rating > 0 && <span>★ {recipe.rating.toFixed(1)}</span>}
          </div>
        </div>
      </button>

      {recipe.url && (
        <a
          className="card__link"
          href={recipe.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Voir la recette ↗
        </a>
      )}

      {selected && (
        <Stepper
          value={servings}
          onChange={onServings}
          min={minServings}
          max={maxServings}
        />
      )}
    </article>
  );
}
