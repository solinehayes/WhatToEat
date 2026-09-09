import { formatWeek } from '../lib/format.js';

const ARCHIVE_LABEL = {
  saving: '⏳ Archivage de la semaine…',
  saved: '✓ Semaine archivée',
};

export default function FilterBar({ filter, onChange, week, count, archiveState }) {
  const archiveLabel = ARCHIVE_LABEL[archiveState];
  return (
    <div className="filterbar">
      <div className="segmented" role="group" aria-label="Filtrer les recettes">
        <button
          type="button"
          className={filter === 'veggieFish' ? 'is-active' : ''}
          aria-pressed={filter === 'veggieFish'}
          onClick={() => onChange('veggieFish')}
        >
          Végétarien + Poisson
        </button>
        <button
          type="button"
          className={filter === 'all' ? 'is-active' : ''}
          aria-pressed={filter === 'all'}
          onClick={() => onChange('all')}
        >
          Tout
        </button>
      </div>
      <div className="filterbar__meta">
        <span className="filterbar__count">{count} recettes</span>
        {week && <span className="filterbar__week">{formatWeek(week)}</span>}
        {archiveLabel && (
          <span
            className={`filterbar__archive filterbar__archive--${archiveState}`}
            title="Sauvegarde locale des recettes de la semaine"
          >
            {archiveLabel}
          </span>
        )}
      </div>
    </div>
  );
}
