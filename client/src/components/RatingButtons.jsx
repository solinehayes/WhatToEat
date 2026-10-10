/** ★ / 👎 toggle pair. Clicking the active one clears the rating. */
export default function RatingButtons({ rating, onRate, className = '' }) {
  const toggle = (value) => onRate(rating === value ? null : value);
  return (
    <div className={`rating ${className}`.trim()} role="group" aria-label="Note">
      <button
        type="button"
        className={`rating__btn rating__btn--star${rating === 'star' ? ' is-on' : ''}`}
        aria-pressed={rating === 'star'}
        title={rating === 'star' ? 'Retirer des favorites' : 'Ajouter aux favorites'}
        onClick={() => toggle('star')}
      >
        {rating === 'star' ? '★' : '☆'}
      </button>
      <button
        type="button"
        className={`rating__btn rating__btn--down${rating === 'down' ? ' is-on' : ''}`}
        aria-pressed={rating === 'down'}
        title={rating === 'down' ? 'Retirer le pouce bas' : 'Pas aimée'}
        onClick={() => toggle('down')}
      >
        👎
      </button>
    </div>
  );
}
