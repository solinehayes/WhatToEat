/** A labelled − / value / + servings control, shared by the recipe cards and
 *  the selection bar. */
export default function Stepper({
  value,
  onChange,
  min = 1,
  max = 6,
  label = 'Portions',
  className = '',
}) {
  return (
    <div className={`stepper${className ? ` ${className}` : ''}`}>
      {label && <span className="stepper__label">{label}</span>}
      <div className="stepper__controls">
        <button
          type="button"
          aria-label="Retirer une portion"
          onClick={() => onChange(value - 1)}
          disabled={value <= min}
        >
          −
        </button>
        <output className="stepper__value">{value}</output>
        <button
          type="button"
          aria-label="Ajouter une portion"
          onClick={() => onChange(value + 1)}
          disabled={value >= max}
        >
          +
        </button>
      </div>
    </div>
  );
}
