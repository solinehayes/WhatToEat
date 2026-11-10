import RecipeCard from './RecipeCard.jsx';

export default function RecipeGrid({
  recipes,
  selections,
  onToggle,
  onServings,
  minServings,
  maxServings,
}) {
  if (recipes.length === 0) {
    return <p className="notice">Aucune recette ne correspond à ce filtre.</p>;
  }
  return (
    <div className="grid">
      {recipes.map((r) => (
        <RecipeCard
          key={r.id}
          recipe={r}
          selected={selections.has(r.id)}
          servings={selections.get(r.id)?.servings}
          onToggle={() => onToggle(r)}
          onServings={(v) => onServings(r.id, v)}
          minServings={minServings}
          maxServings={maxServings}
        />
      ))}
    </div>
  );
}
