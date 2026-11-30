
import { useState, type FormEvent } from 'react';
import { api, ApiError } from './api';

export function ComplaintForm({ listingId, token, onExit }: {
  listingId: string;
  token: string;
  onExit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError('');

    try {
      await api(
        '/listings/' + encodeURIComponent(listingId) + '/complaints',
        {
          method: 'POST',
          body: JSON.stringify({
            reason: data.get('reason'),
            comment: data.get('comment'),
          }),
        },
        token
      );

      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onExit();
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Не вдалося подати скаргу'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary>Поскаржитися</summary>

      {sent ? (
        <p role="status">Скаргу подано</p>
      ) : (
        <form onSubmit={submit}>
          <label>
            Причина{' '}
            <select name="reason" required defaultValue="">
              <option value="" disabled>
                Оберіть причину
              </option>
              <option value="spam">Спам</option>
              <option value="prohibited_content">
                Заборонений вміст
              </option>
              <option value="misleading_listing">
                Оманливе оголошення
              </option>
              <option value="other">Інше</option>
            </select>
          </label>

          <label>
            Коментар
            <textarea
              name="comment"
              required
              maxLength={500}
            />
          </label>

          <button disabled={busy}>
            Подати скаргу
          </button>
        </form>
      )}

      {error && <p role="alert">{error}</p>}
    </details>
  );
}
