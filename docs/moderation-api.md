# Модерація, блокування та статистика — частина 9

Схема й міграція — крок 9.1; SessionGuard/requireRole — підготовчий крок Олега;
скарги, рішення та журнал — 9.2; блокування та статистика — 9.3.
Усі маршрути потребують `Authorization: Bearer <accessToken>` і чинної сесії.
Роль визначається поточним записом User у PostgreSQL; точна перевірка ролей
не надає адміністратору права модератора.

## Шість маршрутів для React

Існуючий клієнтський api() сам додає /api. У таблиці наведені повні серверні адреси.

| Метод і маршрут | Роль | Тіло/результат |
|---|---|---|
| POST /api/listings/:id/complaints | Авторизований учасник, крім власника оголошення | `{ reason, comment }` → 201, `{ id, status: "pending" }` |
| GET /api/moderation/complaints | moderator | 200, до 50 pending-скарг, найстаріші першими |
| POST /api/moderation/complaints/:id/decision | moderator | `{ action, reason }` → 200, `{ id, status }` |
| GET /api/moderation/actions | moderator | 200, до 50 записів журналу, найновіші першими |
| POST /api/moderation/users/:id/block | moderator | `{ hours, reason }` → 200, `{ userId, blockedUntil }` |
| GET /api/admin/stats | admin | 200, `{ publishedItems, transferredItems }` |

Complaint reason: spam, prohibited_content, misleading_listing, other.
Comment та текст причини рішення/блокування — рядок 1–500 після trim.
Дії рішення: hide_listing (статус resolved) або dismiss_complaint (dismissed).
Приховування, скасування активної броні, рішення та його журнал виконуються
в одній транзакції. Повторне рішення повертає 409.

Черга має поля id, listingId, reason, comment, status, createdAt, listingTitle,
listingStatus, ownerId. ownerId можна використати для блокування автора.
GET журналу повертає ModerationAction, включно з moderatorId, action, reason,
createdAt, complaintId, targetListingId, targetUserId та blockedUntil.

## Тимчасове блокування — крок 9.3

Реалізація: `src/server/src/modules/moderation/moderation-admin.controller.ts`.
Контролер зареєстрований поруч із ModerationController у ModerationModule.

```json
{ "hours": 1, "reason": "Повторне порушення правил" }
```

hours — JSON-число, ціле, від 1 до 168 включно. Рядок "1", дроби, відсутня
причина, порожній текст і зайві поля повертають 400. Клієнт не передає
moderatorId, role або blockedUntil: виконавець береться із сесії, дату обчислює сервер.

```json
{ "userId": "resident-uuid", "blockedUntil": "2026-12-01T00:00:00.000Z" }
```

Модератор може блокувати лише resident. Неіснуючий id — 404; moderator/admin
як ціль — 403. Повторне блокування встановлює нову дату від часу нового запиту
і записує нову дію. User.blockedUntil і ModerationAction з action block_user
оновлюються однією транзакцією. Журнал містить виконавця, ціль, причину, дату
дії та строк; complaintId і targetListingId для блокування дорівнюють null.
Помилка запису журналу відкочує блокування.

AuthService вже перевіряє blockedUntil під час входу та кожного захищеного
запиту: раніше виданий токен теж отримує 403. Після завершення строку чинна
сесія знову працює; якщо її JWT/сесія вже завершилися, потрібно ввійти заново.
Цей маршрут не видаляє акаунт чи оголошення і не скасовує його бронювання.

## Статистика — крок 9.3

```json
{ "publishedItems": 12, "transferredItems": 3 }
```

Повертаються лише два числа. PublishedItems — сума quantity для всіх оголошень
зі статусом, відмінним від draft, включно з hidden, closed та expired.
TransferredItems — сума quantity зі статусом transferred. Це кількість речей:
одне оголошення quantity=3 дає три речі. Порожня сума повертається як 0.
Обидва агрегати читаються в транзакції RepeatableRead з одного знімка бази.
Відповідь має `Cache-Control: private, no-store`, без персональних даних.

## Помилки й підключення інтерфейсу

Без чинної сесії — 401; невідповідна роль або заблокований акаунт — 403.
У React форма скарги доступна на оголошеннях інших користувачів.
У StaffPanel модератор бачить чергу та журнал, адміністратор — статистику.
Після успішного block оновлюються журнал і повідомлення зі строком блокування;
після рішення — також стрічка. На 401 виконується вихід, на 403 показується
помилка доступу. Інтерфейс інтегровано
в [PR №43](https://github.com/generalpygovka/EcoShare/pull/43).

## Перевірка кроку 9.3

```bash
docker compose up -d --wait test-db
npm --prefix src/server test
npm --prefix src/server run moderation-admin:check
```

scripts/check-moderation-admin.cjs працює лише з ecoshare_test на 127.0.0.1:5433.
Власні випадкові користувачі та записи прибираються після перевірки. Прогін
перевіряє ролі, валідацію, 1/168 годин, запис журналу, вхід і чинну сесію
під час та після блокування, відкат при контрольованій помилці журналу,
всі статуси статистики, quantity=3 при реальній передачі та відкликання прав.
Він запускається в CI після auth:check, notifications:check і contact:check.
Основний набір містить 33 тести, зокрема 5 сценаріїв
у [moderation.test.cjs](../tests/moderation.test.cjs).
Результати наведено в [журналі ЛР5](lab5-verification.md).
Перевірка запису до журналу не вимірює строк його зберігання.
