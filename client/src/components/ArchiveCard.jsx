import { formatMinutes, formatArchiveOrigin } from '../lib/format.js';
import RatingButtons from './RatingButtons.jsx';
import Stepper from './Stepper.jsx';

export default function ArchiveCard({
  recipe,
  onOpen,
  onRate,
  selected = false,
  servings,
  onToggleSelect,
  onServings,
  minServings = 1,
  maxServings = 6,
}) {
  const time = formatMinutes(recipe.totalTimeMin || recipe.prepTimeMin);
  const mod = recipe.rating ? ` archivecard--${recipe.rating}` : '';
  return (
    <article className={`archivecard${mod}${selected ? ' archivecard--selected' : ''}`}>
      {/* A dedicated control: the card body itself opens the detail view. */}
      <button
        type="button"
        className="archivecard__select"
        aria-pressed={selected}
        aria-label={selected ? 'Retirer de la sélection' : 'Ajouter à la sélection'}
        onClick={onToggleSelect}
      >
        <span aria-hidden="true">{selected ? '✓' : '+'}</span>
      </button>
      <button type="button" className="archivecard__open" onClick={onOpen}>
        <div className="archivecard__media">
          {recipe.image ? (
            <img src={recipe.image} alt="" loading="lazy" />
          ) : (
            <div className="card__media-fallback" aria-hidden="true" />
          )}
        </div>
        <div className="archivecard__body">
          <h3 className="archivecard__title">{recipe.name}</h3>
          {recipe.headline && (
            <p className="archivecard__headline">{recipe.headline}</p>
          )}
          <div className="archivecard__meta">
            {time && <span>⏱ {time}</span>}
            {recipe.isVeggie && <span className="tag tag--veggie">Végétarien</span>}
            {recipe.isFish && <span className="tag tag--fish">Poisson</span>}
            <span className="archivecard__week">{formatArchiveOrigin(recipe)}</span>
          </div>
        </div>
      </button>
      {selected && (
        <Stepper
          value={servings}
          onChange={onServings}
          min={minServings}
          max={maxServings}
        />
      )}
      <RatingButtons
        className="archivecard__rating"
        rating={recipe.rating}
        onRate={onRate}
      />
    </article>
  );
}
