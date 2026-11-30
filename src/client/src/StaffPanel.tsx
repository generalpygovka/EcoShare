
import { useState, type FormEvent } from 'react';
import { api, ApiError } from './api';

type Complaint = {
  id: string;
  listingTitle: string;
  ownerId: string;
  reason: string;
  comment: string;
};

type Audit = {
  id: string;
  moderatorId: string;
  action: string;
  reason: string;
  createdAt: string;
};

type Stats = {
  publishedItems: number;
  transferredItems: number;
};

export function StaffPanel({
  role,
  token,
  onExit,
  onListingChanged,
}: {
  role: 'moderator' | 'admin';
  token: string;
  onExit: () => void;
  onListingChanged: () => void;
}) {
  const [queue, setQueue] =
    useState<Complaint[] | null>(null);

  const [actions, setActions] =
    useState<Audit[]>([]);

  const [stats, setStats] =
    useState<Stats | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');

    try {
      await work();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onExit();
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Запит не виконано'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function load() {
    if (role === 'admin') {
      setStats(
        await api<Stats>('/admin/stats', {}, token)
      );

      return;
    }

    const [complaints, audit] = await Promise.all([
      api<Complaint[]>('/moderation/complaints', {}, token),
      api<Audit[]>('/moderation/actions', {}, token),
    ]);

    setQueue(complaints);
    setActions(audit);
  }

  function decide(
    e: FormEvent<HTMLFormElement>,
    id: string
  ) {
    e.preventDefault();

    const reason =
      new FormData(e.currentTarget).get('reason');

    const action =
      (e.nativeEvent as SubmitEvent)
        .submitter?.getAttribute('value');

    if (!action) return;

    void run(async () => {
      await api(
        '/moderation/complaints/' +
          encodeURIComponent(id) +
          '/decision',
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            reason,
          }),
        },
        token
      );

      onListingChanged();

      await load();

      setMessage('Рішення записано');
    });
  }

  function block(
    e: FormEvent<HTMLFormElement>,
    id: string
  ) {
    e.preventDefault();

    const form = new FormData(e.currentTarget);

    void run(async () => {
      const result = await api<{
        blockedUntil: string;
      }>(
        '/moderation/users/' +
          encodeURIComponent(id) +
          '/block',
        {
          method: 'POST',
          body: JSON.stringify({
            hours: Number(form.get('hours')),
            reason: form.get('reason'),
          }),
        },
        token
      );

      await load();

      setMessage(
        'Заблоковано до ' +
          new Date(result.blockedUntil).toLocaleString()
      );
    });
  }

  return (
    <section
      className="listing-section"
      aria-labelledby="staff-title"
    >
      <h2 id="staff-title">
        {role === 'moderator'
          ? 'Модерація'
          : 'Статистика'}
      </h2>

      <button
        type="button"
        disabled={busy}
        onClick={() => void run(load)}
      >
        Оновити
      </button>

      {error && (
        <p role="alert">{error}</p>
      )}

      {message && (
        <p role="status">{message}</p>
      )}

      {role === 'admin' && stats && (
        <dl>
          <dt>Опубліковано речей</dt>
          <dd>{stats.publishedItems}</dd>

          <dt>Передано речей</dt>
          <dd>{stats.transferredItems}</dd>
        </dl>
      )}

      {role === 'moderator' && queue && (
        <>
          <h3>Черга скарг</h3>

          {!queue.length && (
            <p>Нових скарг немає</p>
          )}

          {queue.map((row) => (
            <article
              key={row.id}
              className="listing-card"
            >
              <h4>{row.listingTitle}</h4>

              <p>
                {row.reason}: {row.comment}
              </p>

              <form
                onSubmit={(e) => decide(e, row.id)}
              >
                <label>
                  Причина рішення
                  <input
                    name="reason"
                    required
                    maxLength={500}
                  />
                </label>

                <button
                  value="dismiss_complaint"
                  disabled={busy}
                >
                  Відхилити скаргу
                </button>

                <button
                  value="hide_listing"
                  disabled={busy}
                >
                  Приховати оголошення
                </button>
              </form>

              <form
                onSubmit={(e) => block(e, row.ownerId)}
              >
                <label>
                  Години
                  <input
                    name="hours"
                    type="number"
                    min={1}
                    max={168}
                    required
                  />
                </label>

                <label>
                  Причина блокування
                  <input
                    name="reason"
                    required
                    maxLength={500}
                  />
                </label>

                <button disabled={busy}>
                  Тимчасово блокувати автора
                </button>
              </form>
            </article>
          ))}

          <h3>Журнал дій</h3>

          <ul>
            {actions.map((row) => (
              <li key={row.id}>
                {new Date(row.createdAt).toLocaleString()}
                {' · '}
                {row.moderatorId}
                {' · '}
                {row.action}
                {' · '}
                {row.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
