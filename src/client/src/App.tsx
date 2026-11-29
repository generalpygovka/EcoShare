import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, getListings, type Profile, type Session } from './api';
import { AuthPanel, BuildingSelect } from './AuthPanel';
import { ListingFeed } from './ListingFeed';
import type { ListingView } from './types';
// @ts-ignore
import './styles.css';

function MemberPage({ session, onExit }: { session: Session; onExit: () => void }) {
  const token = session.accessToken;
  const [profile, setProfile] = useState(session.user);
  const [items, setItems] = useState<ListingView[]>([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function handleError(error: unknown, setError: (message: string) => void) {
    if (error instanceof ApiError && error.status === 401) onExit();
    else setError(error instanceof Error ? error.message : 'Сталася помилка');
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFeedError('');

    getListings(query, token, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setItems(data); })
      .catch((error) => {
        if (!controller.signal.aborted) handleError(error, setFeedError);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, [query, token]);

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setProfileError('');
    setMessage('');

    try {
      const data = await api<Profile>('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: form.get('displayName'),
          buildingId: form.get('buildingId'),
          contact: form.get('contact') || null,
          notificationsEnabled: form.has('notificationsEnabled'),
        }),
      }, token);
      setProfile(data);
      setMessage('Профіль збережено');
    } catch (error) {
      handleError(error, setProfileError);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setProfileError('');
    try {
      await api<void>('/auth/logout', { method: 'POST' }, token);
      onExit();
    } catch (error) {
      handleError(error, setProfileError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Мій профіль</h2>
      <p>{profile.email} · {profile.dormitoryName} · {profile.buildingName}</p>
      <button type="button" disabled={busy} onClick={() => void logout()}>Вийти</button>
      {profileError && <p role="alert">{profileError}</p>}
      {message && <p role="status">{message}</p>}

      <form onSubmit={saveProfile}>
        <fieldset disabled={busy} key={JSON.stringify(profile)}>
          <p><label>Ім’я <input name="displayName" defaultValue={profile.displayName}
            required minLength={2} maxLength={80} /></label></p>
          <p><BuildingSelect initial={profile.buildingId} /></p>
          <p><label>Контакт <input name="contact" defaultValue={profile.contact ?? ''}
            maxLength={160} /></label></p>
          <p><label><input type="checkbox" name="notificationsEnabled"
            defaultChecked={profile.notificationsEnabled} /> Сповіщення</label></p>
          <button type="submit">Зберегти профіль</button>
        </fieldset>
      </form>

      <h2>Оголошення</h2>
      <form className="search-form" onSubmit={(e) => {
        e.preventDefault();
        setQuery(search);
      }}>
        <input className="search-input" aria-label="Пошук оголошень"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="search-btn" type="submit">Знайти</button>
      </form>

      {loading && <p role="status">Завантаження...</p>}
      {feedError && <p role="alert">{feedError}</p>}
      {!loading && !feedError && <ListingFeed items={items} />}
    </>
  );
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);

  return (
    <main className="container">
      <h1>EcoShare</h1>
      {session
        ? <MemberPage key={session.accessToken}
            session={session} onExit={() => setSession(null)} />
        : <AuthPanel onLogin={setSession} />}
    </main>
  );
}

export default App;