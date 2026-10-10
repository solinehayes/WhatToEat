import { formatMinutes, formatWeek, formatSeason } from '../lib/format.js';
import RatingButtons from './RatingButtons.jsx';

export default function ArchiveCard({ recipe, onOpen, onRate }) {
  const time = formatMinutes(recipe.totalTimeMin || recipe.prepTimeMin);
  const mod = recipe.rating ? ` archivecard--${recipe.rating}` : '';
  return (
    <article className={`archivecard${mod}`}>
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
            <span className="archivecard__week">
              {formatWeek(recipe.week)} · {formatSeason(recipe.season)}
            </span>
          </div>
        </div>
      </button>
      <RatingButtons
        className="archivecard__rating"
        rating={recipe.rating}
        onRate={onRate}
      />
    </article>
  );
}
