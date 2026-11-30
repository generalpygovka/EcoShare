import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from 'react';

import {
  ApiError,
  changeListingStatus,
  getBuildings,
  getListingCategories,
  getListings,
  getOwnListings,
  saveListing,
} from './api';

import {
  ListingFeed,
  ListingImage,
  listingStatusLabels,
} from './ListingFeed';

import { ListingForm } from './ListingForm';
import { BookingsPanel, reserveListing } from './BookingsPanel';
import { StaffPanel } from './StaffPanel';
import type { ListingFilters, OwnedListing } from './types';

type Loading<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; message: string };

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Не вдалося виконати запит';
}

function useListingData<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onExit: () => void,
  revision: number,
) {
  const [result, setResult] = useState<Loading<T>>({
    status: 'loading',
  });

  useEffect(() => {
    const controller = new AbortController();

    setResult({ status: 'loading' });

    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setResult({
            status: 'ready',
            data,
          });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;

        if (error instanceof ApiError && error.status === 401) {
          onExit();
        } else {
          setResult({
            status: 'error',
            message: errorMessage(error),
          });
        }
      },
    );

    return () => controller.abort();
  }, [load, onExit, revision]);

  return result;
}

export function ListingsPage({
  token,
  location,
  onExit,
  role,
}: {
  token: string;
  location: string;
  onExit: () => void;
  role: 'resident' | 'moderator' | 'admin';
}) {
  const [filters, setFilters] =
    useState<ListingFilters>({});

  const [applied, setApplied] =
    useState<ListingFilters>({});

  const [editing, setEditing] =
    useState<OwnedListing | 'new' | null>(null);

  const [revision, setRevision] = useState(0);
  const [directoryRevision, setDirectoryRevision] = useState(0);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const refresh = useCallback(() => {
    setRevision((n) => n + 1);
  }, []);

  const loadDirectory = useCallback(
    (signal: AbortSignal) =>
      Promise.all([
        getListingCategories(token, signal),
        getBuildings(signal),
      ]),
    [token],
  );

  const loadMine = useCallback(
    (signal: AbortSignal) =>
      getOwnListings(token, signal),
    [token],
  );

  const loadFeed = useCallback(
    (signal: AbortSignal) =>
      getListings(applied, token, signal),
    [applied, token],
  );

  const directory = useListingData(
    loadDirectory,
    onExit,
    directoryRevision,
  );

  const mine = useListingData(
    loadMine,
    onExit,
    revision,
  );

  const feed = useListingData(
    loadFeed,
    onExit,
    revision,
  );

  const [categories, buildings] =
    directory.status === 'ready'
      ? directory.data
      : [[], []];

  const dormitories = [
    ...new Set(
      buildings.map(({ dormitory }) => dormitory),
    ),
  ];

  const filteredBuildings = buildings.filter(
    ({ dormitory }) =>
      !filters.dormitory ||
      filters.dormitory === dormitory,
  );

  function selectDormitory(value: string) {
    setFilters((previous) => ({
      ...previous,

      dormitory: value,

      buildingId:
        !value ||
        buildings.some(
          (building) =>
            building.id === previous.buildingId &&
            building.dormitory === value,
        )
          ? previous.buildingId
          : '',
    }));
  }

  function submitFilters(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setApplied({ ...filters });
  }

  function openEditor(listing: OwnedListing | 'new') {
    setNotice('');
    setActionError('');
    setEditing(listing);
  }

  async function mutate(
    action: () => Promise<OwnedListing>,
    success: string,
  ) {
    if (busy) return;

    setBusy(true);
    setNotice('');
    setActionError('');

    try {
      const result = await action();

      setNotice(
        '«' + result.title + '» ' + success,
      );

      setRevision((n) => n + 1);

      setEditing((current) =>
        current === 'new' ||
        current?.id === result.id
          ? null
          : current,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onExit();
      } else {
        setActionError(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  async function reserve(id: string) {
    if (busy) return;

    setBusy(true);
    setActionError('');
    setNotice('');

    try {
      await reserveListing(token, id);

      setNotice(
        'Річ заброньовано на одну годину',
      );

      refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onExit();
      } else {
        setActionError(errorMessage(error));

        if (
          error instanceof ApiError &&
          error.status === 409
        ) {
          refresh();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section
        className="listing-section"
        aria-labelledby="listings-mine"
      >
        <h2 id="listings-mine">
          Мої оголошення
        </h2>

        {directory.status === 'error' && (
          <p role="alert">
            {directory.message}{' '}

            <button
              type="button"
              onClick={() =>
                setDirectoryRevision((n) => n + 1)
              }
            >
              Повторити завантаження довідників
            </button>
          </p>
        )}

        {directory.status === 'ready' &&
          categories.length === 0 && (
            <p>
              У довіднику немає категорій.
            </p>
          )}

        <div className="listing-actions">
          <button
            type="button"
            disabled={busy || !categories.length}
            onClick={() => openEditor('new')}
          >
            Створити оголошення
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setRevision((n) => n + 1)
            }
          >
            Оновити оголошення
          </button>
        </div>

        {actionError && (
          <p role="alert">
            {actionError}
          </p>
        )}

        {notice && (
          <p role="status">
            {notice}
          </p>
        )}

        {editing && (
          <ListingForm
            key={
              editing === 'new'
                ? 'new'
                : editing.id
            }
            categories={categories}
            listing={
              editing === 'new'
                ? null
                : editing
            }
            location={
              editing === 'new'
                ? location
                : editing.dormitory +
                  ' — ' +
                  editing.buildingName
            }
            busy={busy}
            onSave={(form) =>
              mutate(
                () =>
                  saveListing(
                    token,
                    form,
                    editing === 'new'
                      ? undefined
                      : editing.id,
                  ),
                editing === 'new'
                  ? 'опубліковано.'
                  : 'оновлено.',
              )
            }
            onCancel={() => {
              setEditing(null);
              setActionError('');
            }}
          />
        )}

        {mine.status === 'loading' && (
          <p role="status">
            Завантаження ваших оголошень…
          </p>
        )}

        {mine.status === 'error' && (
          <p role="alert">
            {mine.message}
          </p>
        )}

        {mine.status === 'ready' &&
          (mine.data.length ? (
            <div className="listing-feed">
              {mine.data.map((item) => {
                const editable =
                  item.status === 'available' ||
                  item.status === 'reserved';

                return (
                  <article
                    key={item.id}
                    className="listing-card"
                  >
                    <div className="card-header">
                      <span className="category">
                        {item.category}
                      </span>

                      <span
                        className={
                          'status status-' + item.status
                        }
                      >
                        {listingStatusLabels[item.status]}
                      </span>
                    </div>

                    <h3>{item.title}</h3>

                    <ListingImage
                      photoUrl={item.photoUrl}
                      title={item.title}
                      token={token}
                      onExit={onExit}
                    />

                    <p className="description">
                      {item.description}
                    </p>

                    <p>
                      {item.dormitory} — {item.buildingName}
                      {' · '}
                      Кількість: {item.quantity}
                      {' · '}
                      Стан: {item.condition}
                    </p>

                    <div className="listing-actions">
                      {editable && (
                        <>
                          <button
                            type="button"
                            disabled={
                              busy || !categories.length
                            }
                            onClick={() => openEditor(item)}
                          >
                            Редагувати
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void mutate(
                                () =>
                                  changeListingStatus(
                                    token,
                                    item.id,
                                    'close',
                                  ),
                                'закрито.',
                              )
                            }
                          >
                            Закрити
                          </button>
                        </>
                      )}

                      {item.status === 'expired' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              () =>
                                changeListingStatus(
                                  token,
                                  item.id,
                                  'renew',
                                ),
                              'поновлено.',
                            )
                          }
                        >
                          Поновити
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p>
              У вас ще немає оголошень.
            </p>
          ))}
      </section>

      <section
        className="listing-section"
        aria-labelledby="listings-feed"
      >
        <h2 id="listings-feed">
          Стрічка оголошень
        </h2>

        <form
          className="listing-filters"
          onSubmit={submitFilters}
        >
          <label>
            Пошук оголошень

            <input
              name="search"
              placeholder="Назва або опис"
              maxLength={200}
              value={filters.search ?? ''}
              onChange={(e) =>
                setFilters({
                  ...filters,
                  search: e.target.value,
                })
              }
            />
          </label>

          <label>
            Гуртожиток

            <select
              name="dormitory"
              value={filters.dormitory ?? ''}
              onChange={(e) =>
                selectDormitory(e.target.value)
              }
            >
              <option value="">
                Усі гуртожитки
              </option>

              {dormitories.map((name) => (
                <option
                  key={name}
                  value={name}
                >
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Корпус

            <select
              name="buildingId"
              value={filters.buildingId ?? ''}
              onChange={(e) =>
                setFilters({
                  ...filters,
                  buildingId: e.target.value,
                })
              }
            >
              <option value="">
                Усі корпуси
              </option>

              {filteredBuildings.map(
                ({ id, name, dormitory }) => (
                  <option
                    key={id}
                    value={id}
                  >
                    {dormitory} — {name}
                  </option>
                ),
              )}
            </select>
          </label>

          <label>
            Категорія

            <select
              name="categoryId"
              value={filters.categoryId ?? ''}
              onChange={(e) =>
                setFilters({
                  ...filters,
                  categoryId: e.target.value,
                })
              }
            >
              <option value="">
                Усі категорії
              </option>

              {categories.map(({ id, name }) => (
                <option
                  key={id}
                  value={id}
                >
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Статус

            <select
              name="status"
              value={filters.status ?? ''}
              onChange={(e) => {
                const value = e.target.value;

                setFilters({
                  ...filters,
                  status:
                    value === 'available' ||
                    value === 'reserved'
                      ? value
                      : '',
                });
              }}
            >
              <option value="">
                Усі статуси
              </option>

              <option value="available">
                Доступно
              </option>

              <option value="reserved">
                Заброньовано
              </option>
            </select>
          </label>

          <div className="listing-actions">
            <button type="submit">
              Знайти
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters({});
                setApplied({});
              }}
            >
              Скинути фільтри
            </button>
          </div>
        </form>

        {feed.status === 'loading' && (
          <p role="status">
            Завантаження стрічки…
          </p>
        )}

        {feed.status === 'error' && (
          <p role="alert">
            {feed.message}
          </p>
        )}

        {feed.status === 'ready' && (
          <ListingFeed
            items={feed.data}
            token={token}
            onExit={onExit}
            busy={busy}
            ownIds={
              mine.status === 'ready'
                ? new Set(
                    mine.data.map((item) => item.id),
                  )
                : undefined
            }
            onReserve={(id) => void reserve(id)}
          />
        )}
      </section>

      <BookingsPanel
        token={token}
        revision={revision}
        refresh={refresh}
        onExit={onExit}
      />

      {role !== 'resident' && (
        <StaffPanel
          role={role}
          token={token}
          onExit={onExit}
          onListingChanged={refresh}
        />
      )}
    </>
  );
}
