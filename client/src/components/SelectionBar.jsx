export default function SelectionBar({ selected, onClear, onGenerate }) {
  const n = selected.length;
  if (n === 0) return null;
  const portions = selected.reduce((sum, r) => sum + (r.servings || 0), 0);
  return (
    <div className="selectionbar">
      <div className="selectionbar__inner">
        <span className="selectionbar__count">
          {n} recette{n > 1 ? 's' : ''} · {portions} portion{portions > 1 ? 's' : ''}
        </span>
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
