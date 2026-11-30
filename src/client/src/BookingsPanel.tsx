import { useEffect, useState } from 'react';
import { api, ApiError } from './api';

type Booking = {
  id: string;
  listingId: string;
  listingTitle: string;
  status: 'active' | 'cancelled' | 'expired' | 'transferred';
  role: 'owner' | 'borrower';
  expiresAt: string;
  message: { text: string; createdAt: string } | null;
};
type Notice = {
  id: string;
  kind: 'booked' | 'cancelled' | 'expired' | 'message' | 'transferred';
  listingTitle: string;
  readAt: string | null;
};
type Contact = { id: string; contact: string | null; canSendMessage: boolean };

const labels = {
  active: 'Активне', cancelled: 'Скасовано', expired: 'Строк минув', transferred: 'Передано',
};
const eventText = {
  booked: 'Нове бронювання', cancelled: 'Бронювання скасовано',
  expired: 'Строк бронювання минув', message: 'Нове повідомлення', transferred: 'Річ передано',
};

export function reserveListing(token: string, id: string) {
  return api<Booking>('/listings/' + encodeURIComponent(id) + '/reserve', { method: 'POST' }, token);
}

export function BookingsPanel({ token, revision, refresh, onExit }: {
  token: string;
  revision: number;
  refresh: () => void;
  onExit: () => void;
}) {
  const [rows, setRows] = useState<Booking[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [contact, setContact] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const controller = new AbortController();
    setContact(null);

    Promise.all([
      api<Booking[]>('/reservations', { signal: controller.signal }, token),
      api<Notice[]>('/notifications', { signal: controller.signal }, token),
    ]).then(([bookings, messages]) => {
      if (controller.signal.aborted) return;
      setRows(bookings);
      setNotices(messages);
    }).catch((e: unknown) => {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) onExit();
      else setError(e instanceof Error ? e.message : 'Помилка завантаження');
    });

    return () => controller.abort();
  }, [token, revision, onExit]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function run(task: () => Promise<unknown>, update = true) {
    setBusy(true);
    setError('');

    try {
      await task();
      if (update) refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onExit();
      else {
        setError(e instanceof Error ? e.message : 'Не вдалося виконати дію');
        if (e instanceof ApiError && e.status === 409) refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="listing-section" aria-labelledby="bookings-title">
      <h2 id="bookings-title">Бронювання</h2>
      <button type="button" onClick={() => { setError(''); refresh(); }}>
        Оновити бронювання та сповіщення
      </button>

      {error && <p role="alert">{error}</p>}

      {(['borrower', 'owner'] as const).map((role) => (
        <div key={role}>
          <h3>{role === 'borrower' ? 'Мої бронювання' : 'Бронювання моїх речей'}</h3>

          {rows.filter((b) => b.role === role).map((b) => {
            const ms = new Date(b.expiresAt).getTime() - now;
            const active = b.status === 'active' && ms > 0;
            const path = '/reservations/' + encodeURIComponent(b.id);

            return (
              <article className="listing-card" key={b.id}>
                <h4>{b.listingTitle}</h4>
                <p>{b.status === 'active' && !active ? labels.expired : labels[b.status]}</p>
                {active && <p>Залишилося: {Math.ceil(ms / 60_000)} хв.</p>}
                {b.message && <p>Повідомлення: {b.message.text}</p>}

                {active && (
                  <div className="listing-actions">
                    <button disabled={busy} onClick={() => void run(
                      () => api(path + '/cancel', { method: 'POST' }, token),
                    )}>Скасувати бронювання</button>

                    {role === 'owner' ? (
                      <button disabled={busy} onClick={() => void run(
                        () => api(path + '/transfer', { method: 'POST' }, token),
                      )}>Підтвердити передачу</button>
                    ) : (
                      <button disabled={busy} onClick={() => void run(async () => {
                        const result = await api<Omit<Contact, 'id'>>(path + '/contact', {}, token);
                        setContact({ id: b.id, ...result });
                      }, false)}>Показати контакт</button>
                    )}
                  </div>
                )}

                {active && contact?.id === b.id && (
                  <>
                    <p>Контакт: {contact.contact || 'Автор не вказав контакт'}</p>
                    {contact.canSendMessage && !b.message && (
                      <form onSubmit={(event) => {
                        event.preventDefault();
                        const text = String(new FormData(event.currentTarget).get('text') ?? '').trim();
                        if (!text) { setError('Введіть повідомлення'); return; }
                        void run(() => api(path + '/message', {
                          method: 'POST', body: JSON.stringify({ text }),
                        }, token));
                      }}>
                        <label>Повідомлення <textarea name="text" required maxLength={500} /></label>
                        <button type="submit" disabled={busy}>Надіслати</button>
                      </form>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      ))}

      <h3>Сповіщення</h3>
      {notices.length === 0 && <p>Сповіщень немає.</p>}

      <ul>
        {notices.map((n) => (
          <li key={n.id}>
            {eventText[n.kind]}: {n.listingTitle}{' '}
            {!n.readAt && (
              <button disabled={busy} onClick={() => void run(() => api(
                '/notifications/' + encodeURIComponent(n.id) + '/read',
                { method: 'PATCH' },
                token,
              ))}>Прочитано</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}