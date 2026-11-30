import { useState, type FormEvent } from 'react';
import type { Category, OwnedListing } from './types';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export function ListingForm({ categories, listing, location, busy, onSave, onCancel }: {
  categories: Category[];
  listing: OwnedListing | null;
  location: string;
  busy: boolean;
  onSave: (form: FormData) => Promise<void>;
  onCancel: () => void;
}) {
  const [photoError, setPhotoError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPhotoError('');
    const form = new FormData(event.currentTarget);
    const photo = form.get('photo');

    if (!(photo instanceof File) || !photo.name) {
      if (!listing) {
        setPhotoError('Додайте фото оголошення.');
        return;
      }
      form.delete('photo');
    } else if (photo.size === 0 || photo.size > MAX_PHOTO_BYTES) {
      setPhotoError('Оберіть непорожнє фото розміром до 5 МБ.');
      return;
    }

    void onSave(form);
  }

  return (
    <form className="listing-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{listing ? 'Редагування оголошення' : 'Нове оголошення'}</legend>
        <p><strong>Розташування:</strong> {location}</p>
        <label>Назва
          <input name="title" required minLength={3} maxLength={80} defaultValue={listing?.title} />
        </label>
        <label>Опис
          <textarea name="description" required maxLength={2000} rows={3} defaultValue={listing?.description} />
        </label>
        <div className="listing-fields">
          <label>Кількість
            <input name="quantity" type="number" required min={1} max={2_147_483_647} step={1}
              defaultValue={listing?.quantity ?? 1} />
          </label>
          <label>Стан речі
            <input name="condition" required maxLength={120} defaultValue={listing?.condition} />
          </label>
        </div>
        <label>Категорія
          <select name="categoryId" required defaultValue={listing?.categoryId ?? ''}>
            <option value="" disabled>Оберіть категорію</option>
            {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>{listing ? 'Нове фото (необов’язково)' : 'Фото'}
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required={!listing} />
        </label>
        <small>JPEG, PNG або WebP до 5 МБ.</small>
        {photoError && <p role="alert">{photoError}</p>}
        <div className="listing-actions">
          <button type="submit">{listing ? 'Зберегти оголошення' : 'Опублікувати'}</button>
          <button type="button" onClick={onCancel}>Скасувати</button>
        </div>
      </fieldset>
    </form>
  );
}
