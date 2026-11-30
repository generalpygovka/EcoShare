# API сповіщень — крок 8.2

Модуль використовує схему Reservation/Notification із кроку 8.1. Обидва маршрути
вимагають `Authorization: Bearer <accessToken>` і чинну сесію PostgreSQL.
Користувач визначається через SessionGuard, а не через параметри запиту чи тіло.

## Отримання власних сповіщень

`GET /api/notifications` повертає 200 і масив, від найновішого запису:

```json
[
  {
    "id": "notification-uuid",
    "kind": "booked",
    "reservationId": "reservation-uuid",
    "readAt": null,
    "createdAt": "2026-11-30T12:00:00.000Z",
    "listingTitle": "Дриль Bosch"
  }
]
```

Можливі `kind`: `booked`, `cancelled`, `expired`, `message`, `transferred`.
Дати передаються як ISO 8601; `readAt` містить дату першого прочитання або null.
Відповідь має `Cache-Control: private, no-store`. Email, контакт і дані інших
користувачів не передаються. За відсутності записів результат — `[]`.

## Позначення прочитаним

`PATCH /api/notifications/:id/read` без тіла повертає 200:

```json
{ "read": true }
```

Повторний запит успішний і не змінює початковий `readAt`.
Для чужого або відсутнього сповіщення повертається однакова помилка 404.
Без чинного токена/сесії обидва маршрути повертають 401; заблокований
користувач отримує 403 відповідно до спільного SessionGuard.

## Підключення до бронювань — крок 8.3

Файл сервісу та модуля: `src/server/src/modules/notifications/notifications.module.ts`.
NotificationsModule уже підключений в AppModule. Майбутній ReservationsModule
повинен також імпортувати NotificationsModule, щоб отримати його експортований сервіс:

```ts
import {
  NotificationsModule, NotificationsService,
} from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, AuthUsersModule, NotificationsModule],
  // controllers/providers модуля бронювань
})
export class ReservationsModule {}
```

У сервісі бронювань інжектується `NotificationsService` і викликається
`record(tx, event)` у тій самій транзакції, яка змінює бронювання:

```ts
await this.db.$transaction(async (tx) => {
  // Тут створюється або змінюється бронювання.
  await this.notifications.record(tx, {
    recipientId: ownerId,
    reservationId: reservation.id,
    kind: 'booked',
  });
});
```

Метод повертає `Promise<void>`. Він перевіряє поточне `notificationsEnabled`
одержувача через переданий tx. Якщо налаштування вимкнене, запис не створюється;
наявні сповіщення залишаються доступними. Повторна подія з однаковими
`recipientId + reservationId + kind` пропускається через унікальний індекс і
`createMany({ skipDuplicates: true })`, зокрема за паралельних викликів.
Відкат транзакції бронювання відкочує і створене сповіщення.

ReservationsService із кроку 8.3 уже викликає record під час створення,
скасування, передачі й завершення броні. ReservationContactController із кроку
8.4 записує подію message під час одноразової відправки. Контракт цього маршруту:
[контакт і повідомлення](reservation-contact-api.md). Порожній список залишається
очікуваним, якщо користувач ще не отримував подій або вимкнув сповіщення.

## Перевірка

Після налаштування `.env` і запуску тестової бази з кореня репозиторію:

```bash
docker compose up -d --wait test-db
npm --prefix src/server test
npm --prefix src/server run notifications:check
```

Окремий скрипт `scripts/check-notifications.cjs` дозволяє лише
`TEST_DATABASE_URL` із хостом `127.0.0.1`, портом 5433 і базою `ecoshare_test`.
Він створює та прибирає власні тестові записи, перевіряє приватність API,
відкликання сесії, позначення прочитаним, налаштування одержувача,
паралельні дублікати та відкат транзакції. У CI він запускається після основних
24 тестів і прогону авторизації. Командні тести життєвого циклу бронювання
додаються окремо на кроці 8.6.
