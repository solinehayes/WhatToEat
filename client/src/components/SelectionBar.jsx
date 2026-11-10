import { useState } from 'react';
import { formatWeek } from '../lib/format.js';
import Stepper from './Stepper.jsx';

/** Where a selected recipe came from, shown as a chip in the expanded list. */
function originLabel(week) {
  if (!week) return 'Menu de la semaine';
  if (week === 'manual') return 'Sauvegardée';
  return formatWeek(week);
}

export default function SelectionBar({
  selected,
  onClear,
  onGenerate,
  onRemove,
  onServings,
  minServings = 1,
  maxServings = 6,
}) {
  const [open, setOpen] = useState(false);
  const n = selected.length;
  if (n === 0) return null;
  const portions = selected.reduce((sum, r) => sum + (r.servings || 0), 0);

  return (
    <div className={`selectionbar${open ? ' selectionbar--open' : ''}`}>
      {open && (
        <ul className="selectionbar__list">
          {selected.map((r) => (
            <li key={r.id} className="selectionbar__item">
              <div className="selectionbar__media">
                {r.image ? (
                  <img src={r.image} alt="" loading="lazy" />
                ) : (
                  <div className="card__media-fallback" aria-hidden="true" />
                )}
              </div>
              <div className="selectionbar__itembody">
                <span className="selectionbar__name">{r.name}</span>
                <span className="selectionbar__origin">{originLabel(r.week)}</span>
              </div>
              <Stepper
                value={r.servings}
                onChange={(v) => onServings(r.id, v)}
                min={minServings}
                max={maxServings}
                label=""
                className="stepper--compact"
              />
              <button
                type="button"
                className="selectionbar__remove"
                aria-label={`Retirer ${r.name}`}
                onClick={() => onRemove(r.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="selectionbar__inner">
        <button
          type="button"
          className="selectionbar__toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="selectionbar__caret" aria-hidden="true">
            {open ? '▾' : '▴'}
          </span>
          <span className="selectionbar__count">
            {n} recette{n > 1 ? 's' : ''} · {portions} portion{portions > 1 ? 's' : ''}
          </span>
        </button>
        <button type="button" className="linkbtn" onClick={onClear}>
          Vider
        </button>
        <button type="button" className="btn btn--primary" onClick={onGenerate}>
          Générer la liste de courses
        </button>
      </div>
    </div>
  );
}
