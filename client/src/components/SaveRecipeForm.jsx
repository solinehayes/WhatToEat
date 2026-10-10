import { useState } from 'react';
import { saveRecipeFromUrl } from '../api.js';
import { SEASON_OPTIONS, currentSeason } from '../lib/format.js';

/** "Paste a HelloFresh recipe link" form. Calls onSaved(result) on success. */
export default function SaveRecipeForm({ onSaved }) {
  const [url, setUrl] = useState('');
  // Hand-saved recipes have no menu week, so tag a season (for the filter).
  // Default to the current season; override it when saving an older recipe.
  const [season, setSeason] = useState(currentSeason);
  const [state, setState] = useState('idle'); // idle | saving | error
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!url.trim() || state === 'saving') return;
    setState('saving');
    setError(null);
    try {
      const res = await saveRecipeFromUrl(url.trim(), season);
      setUrl('');
      setState('idle');
      onSaved(res);
    } catch (err) {
      setError(err.message);
      setState('error');
    }
  }

  return (
    <form className="saveform" onSubmit={submit}>
      <input
        type="url"
        className="saveform__input"
        placeholder="Coller un lien de recette HelloFresh…"
        aria-label="Lien de recette HelloFresh"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        required
      />
      <select
        className="saveform__select"
        value={season}
        onChange={(e) => setSeason(e.target.value)}
        aria-label="Saison de la recette"
        title="Saison de la recette"
      >
        {SEASON_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn" disabled={state === 'saving'}>
        {state === 'saving' ? 'Sauvegarde…' : 'Sauvegarder'}
      </button>
      {state === 'error' && <p className="saveform__error">{error}</p>}
    </form>
  );
}
