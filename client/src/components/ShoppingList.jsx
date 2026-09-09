import { useMemo, useState } from 'react';
import { formatAmount } from '../lib/format.js';

function quantityLabel(q) {
  const base = `${formatAmount(q.amount)} ${q.unit}`.trim();
  return q.buy != null ? `${base} → acheter ${q.buy}` : base;
}

function servingsLabel(n) {
  return `${n} portion${n > 1 ? 's' : ''}`;
}

function toPlainText(data) {
  const lines = [`Liste de courses · ${servingsLabel(data.totalServings)}`, ''];
  lines.push('À ACHETER');
  for (const item of data.items) {
    const q = item.quantities.map(quantityLabel).join(' + ') ||
      (item.toTaste ? 'selon le goût' : '');
    lines.push(`- ${item.name}${q ? ` : ${q}` : ''}`);
  }
  if (data.pantry.length) {
    lines.push('', 'PROBABLEMENT DÉJÀ CHEZ VOUS');
    for (const p of data.pantry) lines.push(`- ${p.name}`);
  }
  lines.push('', 'RECETTES');
  for (const r of data.recipes) {
    lines.push(`- ${r.name} (${servingsLabel(r.servings)})\n  ${r.url}`);
  }
  return lines.join('\n');
}

export default function ShoppingList({ state, error, data, onBack, onRetry }) {
  const [checked, setChecked] = useState(() => new Set());
  const [copied, setCopied] = useState(false);

  const plain = useMemo(() => (data ? toPlainText(data) : ''), [data]);

  function toggleCheck(name) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="app">
      <div className="listhead no-print">
        <button type="button" className="linkbtn" onClick={onBack}>
          ← Retour au menu
        </button>
        <div className="listhead__actions">
          <button type="button" className="btn" onClick={() => window.print()}>
            Imprimer
          </button>
          <button
            type="button"
            className="btn"
            onClick={copy}
            disabled={!data}
          >
            {copied ? 'Copié !' : 'Copier'}
          </button>
        </div>
      </div>

      {state === 'loading' && <p className="notice">Génération de la liste…</p>}

      {state === 'error' && (
        <div className="notice notice--error">
          <p>Impossible de générer la liste.</p>
          <p className="notice__detail">{error}</p>
          <button type="button" className="btn" onClick={onRetry}>
            Réessayer
          </button>
        </div>
      )}

      {state === 'idle' && data && (
        <div className="shopping">
          <h1>
            Liste de courses{' '}
            <span className="shopping__servings">
              · {data.recipes.length} recette{data.recipes.length > 1 ? 's' : ''} ·{' '}
              {servingsLabel(data.totalServings)}
            </span>
          </h1>

          <section className="shopping__section">
            <h2>À acheter</h2>
            <ul className="shoplist">
              {data.items.map((item) => (
                <li
                  key={item.name}
                  className={`shoprow${checked.has(item.name) ? ' is-checked' : ''}`}
                >
                  <label className="shoprow__main">
                    <input
                      type="checkbox"
                      checked={checked.has(item.name)}
                      onChange={() => toggleCheck(item.name)}
                    />
                    {item.image ? (
                      <img src={item.image} alt="" className="shoprow__img" loading="lazy" />
                    ) : (
                      <span className="shoprow__img shoprow__img--empty" aria-hidden="true" />
                    )}
                    <span className="shoprow__name">{item.name}</span>
                  </label>
                  <span className="shoprow__qty">
                    {item.quantities.map(quantityLabel).join(' + ') ||
                      (item.toTaste ? 'selon le goût' : '')}
                  </span>
                  <span className="shoprow__from">
                    {item.recipes.join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {data.pantry.length > 0 && (
            <section className="shopping__section">
              <h2>Probablement déjà chez vous</h2>
              <ul className="pantrylist">
                {data.pantry.map((p) => (
                  <li key={p.name}>{p.name}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="shopping__section">
            <h2>Vos recettes</h2>
            <ul className="recipelinks">
              {data.recipes.map((r) => (
                <li key={r.url || r.name}>
                  {r.image && <img src={r.image} alt="" loading="lazy" />}
                  <span className="recipelinks__name">
                    {r.name}
                    <span className="recipelinks__servings">
                      {servingsLabel(r.servings)}
                    </span>
                  </span>
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      Ouvrir la recette ↗
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
