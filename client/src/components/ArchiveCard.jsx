import { formatMinutes, formatWeek, formatSeason } from '../lib/format.js';

export default function ArchiveCard({ recipe, onOpen }) {
  const time = formatMinutes(recipe.totalTimeMin || recipe.prepTimeMin);
  return (
    <button type="button" className="archivecard" onClick={onOpen}>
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
    </button>
  );
}
