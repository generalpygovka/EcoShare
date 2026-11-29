import { useEffect, useState, type FormEvent } from 'react';
import { api, type Building, type Session } from './api';

type Mode = 'login' | 'register' | 'activate' | 'resend';
const titles: Record<Mode, string> = {
  login: 'Вхід',
  register: 'Реєстрація',
  activate: 'Активація',
  resend: 'Повторна активація',
};

export function BuildingSelect({ initial = '' }: { initial?: string }) {
  const [items, setItems] = useState<Building[]>([]);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<Building[]>('/auth/buildings', { signal: controller.signal })
      .then(setItems)
      .catch(() => {
        if (!controller.signal.aborted) setError('Не вдалося завантажити корпуси');
      });
    return () => controller.abort();
  }, []);

  return (
    <label>Корпус{' '}
      <select name="buildingId" required value={value}
        onChange={(e) => setValue(e.target.value)}>
        <option value="" disabled>Оберіть корпус</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.dormitoryName} — {item.name}
          </option>
        ))}
      </select>
      {error && <span role="alert">{error}</span>}
    </label>
  );
}

export function AuthPanel({ onLogin }: { onLogin: (session: Session) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const data = { email, password: String(form.get('password') ?? '') };

    const post = (path: string, body: object) => api<{ message: string }>(
      '/auth/' + path, { method: 'POST', body: JSON.stringify(body) }
    );

    setError('');
    setMessage('');
    setBusy(true);

    try {
      if (mode === 'login') {
        onLogin(await api<Session>('/auth/login', {
          method: 'POST', body: JSON.stringify(data),
        }));
      } else if (mode === 'register') {
        const result = await post('register', {
          ...data, displayName: form.get('displayName'), buildingId: form.get('buildingId'),
        });
        setMessage(result.message);
        setMode('activate');
      } else if (mode === 'activate') {
        const result = await post('activate', { email, code: form.get('code') });
        setMessage(result.message);
        setMode('login');
      } else {
        const result = await post('resend-activation', data);
        setMessage(result.message);
        setMode('activate');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Сталася помилка');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <nav aria-label="Дії з акаунтом">
        {(Object.keys(titles) as Mode[]).map((item) => (
          <button key={item} type="button" disabled={busy}
            aria-pressed={mode === item}
            onClick={() => { setMode(item); setError(''); setMessage(''); }}>
            {titles[item]}
          </button>
        ))}
      </nav>
      <h2>{titles[mode]}</h2>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}

      <form key={mode} onSubmit={submit}>
        <fieldset disabled={busy}>
          <p><label>Електронна пошта{' '}
            <input type="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} />
          </label></p>

          {mode === 'register' && <>
            <p><label>Ім’я <input name="displayName" required minLength={2} maxLength={80} /></label></p>
            <p><BuildingSelect /></p>
          </>}

          {mode === 'activate'
            ? <p><label>Код <input name="code" inputMode="numeric"
                pattern="[0-9]{4}" maxLength={4} required /></label></p>
            : <p><label>Пароль <input name="password" type="password"
                minLength={8} maxLength={72} required
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'} /></label></p>}

          <button type="submit">{titles[mode]}</button>
        </fieldset>
      </form>
    </section>
  );
}