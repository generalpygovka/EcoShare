/// <reference types="vite/client" />

import { useEffect, useState, type FormEvent } from 'react';

import {
  api,
  ApiError,
  getBuildings,
  type Building,
  type Session,
  type RegistrationResult,
  type ActivationResult,
  type MessageResult,
} from './api';

type Mode = 'login' | 'register' | 'activate' | 'resend';

const titles: Record<Mode, string> = {
  login: 'Вхід',
  register: 'Реєстрація',
  activate: 'Активація',
  resend: 'Повторна активація',
};

export function BuildingSelect({
  initial = '',
  currentLabel = '',
}: {
  initial?: string;
  currentLabel?: string;
}) {
  const [items, setItems] = useState<Building[]>([]);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    getBuildings(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setItems(data);
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;

        if (
          import.meta.env.DEV &&
          error instanceof ApiError &&
          error.status === 404
        ) {
          setManual(true);
          setError(
            'API корпусів ще недоступне. Введіть ID корпусу для тестування.'
          );
        } else {
          setError('Не вдалося завантажити корпуси');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  if (manual) {
    return (
      <label>
        ID корпусу{' '}
        <input
          name="buildingId"
          value={value}
          placeholder="building-1"
          onChange={(e) => setValue(e.target.value)}
          maxLength={100}
          required
        />

        <small role="status">
          {error}
        </small>
      </label>
    );
  }

  return (
    <label>
      Корпус{' '}
      <select
        name="buildingId"
        required
        value={value}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="" disabled>
          {loading ? 'Завантаження...' : 'Оберіть корпус'}
        </option>

        {initial && !items.some((item) => item.id === initial) && (
          <option value={initial}>
            {currentLabel || initial}
          </option>
        )}

        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.dormitoryName} — {item.name}
          </option>
        ))}
      </select>

      {error && <small role="alert">{error}</small>}

      {!loading && !error && items.length === 0 && (
        <small>Список корпусів порожній</small>
      )}
    </label>
  );
}

export function AuthPanel({
  onLogin,
}: {
  onLogin: (session: Session) => void;
}) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const form = new FormData(e.currentTarget);

    const normalizedEmail = email.trim().toLowerCase();
    const password = String(form.get('password') ?? '');

    setError('');
    setMessage('');
    setBusy(true);

    try {
      if (
        (mode === 'register' || mode === 'login') &&
        new TextEncoder().encode(password).length > 72
      ) {
        throw new Error(
          'Пароль має займати не більше 72 байтів UTF-8'
        );
      }

      if (mode === 'login') {
        const session = await api<Session>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: normalizedEmail,
            password,
          }),
        });

        onLogin(session);
      }

      else if (mode === 'register') {
        const buildingId = String(
          form.get('buildingId') ?? ''
        ).trim();

        if (!buildingId) {
          throw new Error('Оберіть або вкажіть корпус');
        }

        const result = await api<RegistrationResult>(
          '/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              email: normalizedEmail,
              password,
              displayName: String(
                form.get('displayName') ?? ''
              ).trim(),
              buildingId,
              contact:
                String(form.get('contact') ?? '').trim() ||
                null,
            }),
          }
        );

        setEmail(result.email);
        setMessage(
          'Акаунт створено. Введіть код активації.'
        );
        setMode('activate');
      }

      else if (mode === 'activate') {
        const result = await api<ActivationResult>(
          '/auth/activate',
          {
            method: 'POST',
            body: JSON.stringify({
              email: normalizedEmail,
              code: String(form.get('code') ?? ''),
            }),
          }
        );

        if (!result.activated) {
          throw new Error('Не вдалося активувати акаунт');
        }

        setMessage(
          'Акаунт успішно активовано. Тепер можна увійти.'
        );
        setMode('login');
      }

      else if (mode === 'resend') {
        const result = await api<MessageResult>(
          '/auth/resend-activation',
          {
            method: 'POST',
            body: JSON.stringify({
              email: normalizedEmail,
            }),
          }
        );

        setMessage(result.message);
        setMode('activate');
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Сталася помилка'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <nav aria-label="Дії з акаунтом">
        {(Object.keys(titles) as Mode[]).map((item) => (
          <button
            key={item}
            type="button"
            disabled={busy}
            aria-pressed={mode === item}
            onClick={() => {
              setMode(item);
              setError('');
              setMessage('');
            }}
          >
            {titles[item]}
          </button>
        ))}
      </nav>

      <h2>{titles[mode]}</h2>

      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}

      <form key={mode} onSubmit={submit}>
        <fieldset disabled={busy}>
          <p>
            <label>
              Електронна пошта{' '}
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          </p>

          {mode === 'register' && (
            <>
              <p>
                <label>
                  Ім’я{' '}
                  <input
                    name="displayName"
                    required
                    maxLength={100}
                  />
                </label>
              </p>

              <p>
                <BuildingSelect />
              </p>

              <p>
                <label>
                  Контакт{' '}
                  <input
                    name="contact"
                    maxLength={200}
                    placeholder="Необов’язково"
                  />
                </label>
              </p>
            </>
          )}

          {mode === 'activate' && (
            <p>
              <label>
                Код активації{' '}
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]{4,8}"
                  minLength={4}
                  maxLength={8}
                  autoComplete="one-time-code"
                  required
                />
              </label>
            </p>
          )}

          {(mode === 'register' || mode === 'login') && (
            <p>
              <label>
                Пароль{' '}
                <input
                  name="password"
                  type="password"
                  minLength={8}
                  maxLength={72}
                  required
                  autoComplete={
                    mode === 'register'
                      ? 'new-password'
                      : 'current-password'
                  }
                />
              </label>
            </p>
          )}

          <button type="submit">
            {busy ? 'Зачекайте...' : titles[mode]}
          </button>
        </fieldset>
      </form>
    </section>
  );
}