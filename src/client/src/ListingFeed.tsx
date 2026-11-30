
import { ComplaintForm } from './ComplaintForm';
import { useEffect, useState } from 'react';
import { ApiError, getListingPhoto } from './api';
import type { ListingStatus, ListingView } from './types';

export const listingStatusLabels: Record<ListingStatus, string> = {
  available: 'Доступно',
  reserved: 'Заброньовано',
  closed: 'Закрито',
  expired: 'Знято автоматично',
  draft: 'Чернетка',
  transferred: 'Передано',
  hidden: 'Приховано',
};

export function ListingImage({ photoUrl, title, token, onExit }: {
  photoUrl: string | null;
  title: string;
  token: string;
  onExit: () => void;
}) {
  const [image, setImage] = useState<{
    source: string;
    url: string;
  } | null>(null);

  const [failedSource, setFailedSource] =
    useState<string | null>(null);

  useEffect(() => {
    if (!photoUrl) return;

    const controller = new AbortController();
    let objectUrl: string | undefined;

    setFailedSource(null);

    getListingPhoto(photoUrl, token, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;

        objectUrl = URL.createObjectURL(blob);

        setImage({
          source: photoUrl,
          url: objectUrl,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;

        if (error instanceof ApiError && error.status === 401) {
          onExit();
        } else {
          setFailedSource(photoUrl);
        }
      });

    return () => {
      controller.abort();

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [photoUrl, token, onExit]);

  if (!photoUrl) {
    return <p className="photo-placeholder">Фото немає</p>;
  }

  if (failedSource === photoUrl) {
    return <p className="photo-placeholder">Фото недоступне</p>;
  }

  if (image?.source !== photoUrl) {
    return (
      <p className="photo-placeholder">
        Завантаження фото…
      </p>
    );
  }

  return (
    <img
      className="listing-photo"
      src={image.url}
      alt={'Фото оголошення «' + title + '»'}
      onError={() => setFailedSource(photoUrl)}
    />
  );
}

export function ListingFeed({
  items,
  token,
  onExit,
  ownIds,
  busy,
  onReserve,
}: {
  items: ListingView[];
  token: string;
  onExit: () => void;
  ownIds?: ReadonlySet<string>;
  busy?: boolean;
  onReserve?: (id: string) => void;
}) {
  if (items.length === 0) {
    return (
      <p role="status">
        За вашим запитом оголошень не знайдено.
      </p>
    );
  }

  return (
    <div className="listing-feed">
      {items.map((item) => (
        <article key={item.id} className="listing-card">
          <div className="card-header">
            <span className="category">
              {item.category}
            </span>

            <span className={`status status-${item.status}`}>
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

          <p className="dormitory">
            {item.dormitory}
          </p>

          <p className="description">
            {item.description}
          </p>

          <p className="owner">
            Автор: {item.ownerName}
          </p>

          {ownIds &&
            !ownIds.has(item.id) &&
            (item.status === 'available' ||
              item.status === 'reserved') && (
              <ComplaintForm
                listingId={item.id}
                token={token}
                onExit={onExit}
              />
            )}

          {ownIds &&
            !ownIds.has(item.id) &&
            item.status === 'available' &&
            onReserve && (
              <div className="listing-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onReserve(item.id)}
                >
                  Забронювати
                </button>
              </div>
            )}
        </article>
      ))}
    </div>
  );
}
