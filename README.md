# EcoShare

EcoShare — вебсервіс взаємодопомоги та шерингу для мешканців гуртожитків.

У межах лабораторної роботи №4 реалізовано базову структуру проєкту, клієнтську та серверну частини, стрічку оголошень і пошук.

У межах лабораторної роботи №5 інтегровано PostgreSQL, NestJS і React. Працюють навчальна авторизація, публікація та пошук оголошень, бронювання і передавання речей, сповіщення, скарги, модерація та статистика адміністратора.

## Що реалізовано

- **Модульний моноліт на NestJS.** Сервер працює як один застосунок із модулями Auth/Users, Listings, Reservations, Notifications та Moderation.
- **Auth/Users.** Клас Resident успадковує Guest. Публічні дані користувачів отримуються з PostgreSQL через контракт IAuthUsers.
- **Авторизація та захищена стрічка.** Реєстрація, навчальна активація, JWT із сесіями в PostgreSQL, власний профіль і вихід. React має форми для цих дій. Вихід відкликає поточну сесію: її токен більше не відкриває стрічку.
- **Університетська пошта.** Реєстрація дозволена для kpi.ua та його піддоменів (наприклад edu.kpi.ua); код активації містить рівно 4 цифри.
- **Listings.** Публікація з фото, редагування, заміна фото, закриття та поновлення власного оголошення. PostgreSQL зберігає дані, а сервер — файли JPEG, PNG і WebP до 5 МіБ.
- **Стрічка та пошук.** Нові оголошення йдуть першими. Пошук за назвою й описом можна поєднати з фільтрами за категорією, гуртожитком, корпусом і статусом.
- **Життєвий цикл.** Оголошення зі статусом available знімаються після 30 днів без активності. Власник може поновити їх через «Мої оголошення».
- **Сповіщення.** Приватний список, позначення прочитаним і транзакційний запис подій бронювання з налаштуванням одержувача та захистом від дублів.
- **Бронювання.** У React можна забронювати річ на годину, скасувати бронювання або підтвердити передавання як автор. Сервер завершує прострочені бронювання. Контакт автора й одноразове повідомлення доступні лише отримувачу активної броні.
- **Модерація.** У React можна подати скаргу. Панель модератора показує чергу та журнал, дозволяє відхилити скаргу, приховати оголошення чи заблокувати мешканця на 1–168 годин. Окрема панель адміністратора показує кількість опублікованих і переданих речей.
- **Prisma.** Реалізовано схему бази даних, міграцію, демонстраційні дані та підключення до PostgreSQL.
- **Docker Compose.** Налаштовано окремі робочу та тестову бази даних.
- **Тестування.** Основний набір містить 33 автоматичні тести, зокрема сценарії бронювання, модерації та статистики.

Після заповнення демоданими у базі є чотири демонстраційні оголошення. У стрічці відображаються лише доступні та заброньовані.

## Технології

- React
- TypeScript
- Vite
- NestJS
- Node.js 24
- PostgreSQL 17
- Prisma ORM
- Docker Compose
- GitHub Actions

## Локальний запуск

Для запуску потрібні Git, Node.js 24, npm та Docker із підтримкою Docker Compose.

Усі команди виконуються з кореня репозиторію.

```bash
git clone https://github.com/generalpygovka/EcoShare.git
cd EcoShare
```

Створити файл .env як копію .env.example, якщо його ще немає.

Для PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Для Git Bash:

```bash
test -f .env || cp .env.example .env
```

Наявний налаштований файл .env не потрібно перезаписувати.

Для API авторизації додай до .env `NODE_ENV=development`, `AUTH_ACTIVATION_CODE=1234`
та власний `JWT_SECRET`. Один раз згенеруй секрет командою нижче й запиши результат у .env:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Секрет не комітиться. Без нього сервер не запускається. Код 1234 імітує лист тільки в учбовому режимі.
Налаштування, усі запити й відповіді для React: [API авторизації](docs/auth-api.md).

### Запуск PostgreSQL

```bash
docker compose config --quiet
docker compose up -d --wait db
docker compose ps
```

Контейнер бази даних повинен мати статус healthy.

### Підготовка бази даних

```bash
npm --prefix src/server ci
npm --prefix src/server run db:generate
npm --prefix src/server run db:deploy
npm --prefix src/server run db:seed
npm --prefix src/server run db:check
```

Команда db:seed заповнює базу демонстраційними даними. Повторний запуск відновлює початкові значення демонстраційних записів.

### Термінал 1 — сервер NestJS

```bash
npm --prefix src/server run dev
```

Сервер доступний за адресою:

http://127.0.0.1:3000

### Термінал 2 — клієнт React

```bash
npm --prefix src/client ci
npm --prefix src/client run dev
```

Клієнт доступний за адресою:

http://localhost:5173

Обидва процеси повинні залишатися запущеними. Для перевірки публікації увійди,
відкрий «Мої оголошення» й опублікуй новий запис із фото JPEG, PNG або WebP.
Далі знайди його через пошук або фільтри, відредагуй і закрий. Закритий запис
залишиться в «Мої оголошення», але зникне зі стрічки.

## Бази даних PostgreSQL

| Сервіс | База даних | Порт | Призначення |
|---|---|---|---|
| db | ecoshare | 5432 | Локальна розробка та робота сайту |
| test-db | ecoshare_test | 5433 | Автоматичне тестування |

Підключення налаштовується через DATABASE_URL та TEST_DATABASE_URL у файлі .env.

Демонстраційні параметри підключення наведено у файлі .env.example.

Тестова база ізольована від робочої, тому автоматичні тести не змінюють робочі дані.

Зупинити контейнери можна командою:

```bash
docker compose stop
```

Іменований том postgres_data зберігає робочі дані після зупинки та видалення контейнера.

Не потрібно використовувати docker compose down --volumes для звичайної зупинки, оскільки ця команда видаляє томи з даними.

### Резервна копія і пробне відновлення

На локальній демонстраційній БД із застосованими міграціями виконай:

```bash
docker compose up -d --wait db
node scripts/check-db-restore.cjs
```

Скрипт зберігає архів `ecoshare.dump` у тимчасовій папці комп'ютера, відновлює
його в окрему БД `ecoshare_restore_*` та порівнює кількість рядків у шести таблицях.
Докладніше: [пробне відновлення БД](docs/lab5-db-restore.md).

## API

| Запит | Результат |
|---|---|
| GET /api/health | Стан сервера та підключення до PostgreSQL |
| GET /api/users/demo | Публічний профіль демонстраційного користувача |
| GET /api/auth/buildings | Публічний список корпусів для вибору під час реєстрації |
| GET /api/listings | Список доступних і заброньованих оголошень; Bearer-токен обов'язковий |
| GET /api/listings?search=ДРИЛЬ | Пошук оголошень; Bearer-токен обов'язковий |
| GET /api/listings/categories | Довідник категорій |
| GET /api/listings/mine | Власні оголошення |
| POST /api/listings і PATCH /api/listings/:id | Публікація з фото та редагування |
| POST /api/listings/:id/close і POST /api/listings/:id/renew | Закриття та поновлення |
| GET /api/listings/:id/photo | Фото, якщо користувач має доступ |
| GET /api/notifications | Власні сповіщення; чинна сесія обов'язкова |
| PATCH /api/notifications/:id/read | Позначення власного сповіщення прочитаним |
| POST /api/listings/:id/reserve | Бронювання чужої доступної речі на годину |
| GET /api/reservations | Бронювання користувача та його речей |
| POST /api/reservations/:id/cancel і POST /api/reservations/:id/transfer | Скасування учасником та підтвердження передачі автором |
| GET /api/reservations/:id/contact | Контакт автора для отримувача активної броні |
| POST /api/reservations/:id/message | Одне повідомлення від отримувача автору |
| POST /api/moderation/users/:id/block | Тимчасове блокування мешканця модератором із записом у журнал |
| GET /api/admin/stats | Сума опублікованих і переданих речей; лише admin |

Приватні дані користувачів не передаються у публічних відповідях API.

Захищений власний профіль та маршрути реєстрації, активації, входу й виходу описані в
[контракті API авторизації](docs/auth-api.md). GET /api/listings і його пошук також захищені:
гість отримує 401, чинна сесія — 200; після виходу токен поточної сесії відхиляється.
Поля, формати й статуси описані в [контракті API оголошень](docs/listings-api.md).
API та приклад інтеграції з бронюваннями: [контракт сповіщень](docs/notifications-api.md).
Контакт, повідомлення та підключення інтерфейсу: [контракт кроку 8.4](docs/reservation-contact-api.md).
Усі шість маршрутів частини 9 та контракт для React: [модерація, блокування і статистика](docs/moderation-api.md).

Завантажені фото зберігаються в src/server/uploads/; каталог можна змінити через LISTINGS_UPLOAD_DIR
у файлі .env. Для перенесення оголошень із фото зберігай разом базу даних і каталог зображень.

## Демонстраційні дані

| Оголошення | Статус | Відображення у стрічці |
|---|---|---|
| Дриль Bosch | available | Так |
| Книга з програмування | available | Так |
| Приховане оголошення | hidden | Ні |
| Закрите оголошення | closed | Ні |

## Тести та CI

Для запуску автоматичних тестів необхідно налаштувати TEST_DATABASE_URL у файлі .env та запустити тестову базу:

```bash
docker compose up -d --wait test-db
npm --prefix src/server test
```

Поточний набір: 33 тести — 4 доменні, 9 базових API та інтеграційних,
5 сценаріїв авторизації, 6 сценаріїв управління оголошеннями,
4 сценарії бронювання та 5 сценаріїв модерації, блокування й статистики.
[Прогін на коміті `113d3ed`](https://github.com/generalpygovka/EcoShare/actions/runs/46504445627)
підтвердив 33/33 тести, збірку React і перевірку Prisma.
Ручні результати та межі перевірок наведено в [журналі ЛР5](docs/lab5-verification.md).

Додатковий прогін авторизації після npm test: npm --prefix src/server run auth:check.
Він також виконується в CI, перевіряє публічний список корпусів, реєстрацію з отриманим buildingId,
доступ до стрічки та пошуку лише із чинною сесією, відхилення прострочених/підроблених токенів і доступ після виходу.

Перевірка сповіщень після npm test: `npm --prefix src/server run notifications:check`.
Вона також запускається в CI з PostgreSQL і перевіряє власника записів, вихід із сесії,
позначення прочитаним, вимкнення сповіщень, паралельні дублікати та відкат транзакції.

Перевірка контакту й повідомлення після npm test: `npm --prefix src/server run contact:check`.
У CI вона перевіряє права учасників, валідацію, одноразову відправку, відкат транзакції,
сповіщення та закриття доступу після завершення броні на PostgreSQL.

Прогін кроку 9.3 після npm test: `npm --prefix src/server run moderation-admin:check`.
Він також запускається в CI з PostgreSQL: права, валідація, строк блокування,
журнал і відкат транзакції, чинні сесії та агрегати кількості речей.

Для окремого запуску доменних тестів:

```bash
npm --prefix src/server run db:generate
npm --prefix src/server run test:unit
```

Перевірка збірки клієнтської частини:

```bash
npm --prefix src/client run build
```

Перевірка схеми Prisma:

```bash
npm --prefix src/server run db:validate
```

GitHub Actions забезпечує автоматичне тестування серверної частини, збірку React та перевірку схеми Prisma.

Окремий workflow EcoShare PostgreSQL Compose перевіряє конфігурацію Docker, міграції, демонстраційні дані та збереження робочих даних.

[GitHub Actions](https://github.com/generalpygovka/EcoShare/actions)

## Структура репозиторію

| Шлях | Вміст |
|---|---|
| src/server/ | Сервер NestJS |
| src/server/src/prisma/ | Підключення Prisma до NestJS |
| src/server/prisma/ | Схема БД, міграції та демонстраційні дані |
| src/client/ | Клієнт React |
| tests/ | Доменні та інтеграційні тести |
| scripts/ | Окремі перевірки API, навантаження та відновлення БД |
| docs/ | Документація |
| compose.yaml | Конфігурація Docker Compose |
| .github/workflows/ | Автоматичні перевірки CI |

## Документація

- [Архітектура системи](docs/architecture.md)
- [API авторизації](docs/auth-api.md)
- [API оголошень](docs/listings-api.md)
- [API сповіщень і підключення до бронювань](docs/notifications-api.md)
- [Контакт автора та одноразове повідомлення](docs/reservation-contact-api.md)
- [Модерація, блокування та статистика](docs/moderation-api.md)
- [План перевірок](docs/test-plan.md)
- [Результати перевірки лабораторної роботи №5](docs/lab5-verification.md)
- [Серверна перевірка та навантаження ЛР5](docs/lab5-server-verification.md)
- [Пробне відновлення БД](docs/lab5-db-restore.md)

## Команда

| Учасник | Внесок |
|---|---|
| Журавльов Олексій | Початкова структура проєкту, схема Prisma, модуль Listings, підключення оголошень до PostgreSQL |
| Індевич Олег | Каркас NestJS, Auth/Users, GitHub Actions, підключення Prisma та профілів до PostgreSQL, Notifications, контакт і одноразове повідомлення |
| Полєшко Поліна | Інтерфейс React, підключення до API, перевірка інтеграції React із PostgreSQL, оновлення документації |
| Ільницький Нікіта | Демонстраційні дані, тестове середовище, доменні та інтеграційні тести |

### Основні Pull Requests

- [PR №3 — інтерфейс React](https://github.com/generalpygovka/EcoShare/pull/3)
- [PR №4 — схема Prisma](https://github.com/generalpygovka/EcoShare/pull/4)
- [PR №5 — каркас NestJS](https://github.com/generalpygovka/EcoShare/pull/5)
- [PR №6 — Auth/Users](https://github.com/generalpygovka/EcoShare/pull/6)
- [PR №7 — модуль Listings](https://github.com/generalpygovka/EcoShare/pull/7)
- [PR №8 — демонстраційні дані та тести](https://github.com/generalpygovka/EcoShare/pull/8)
- [PR №9 — підключення React до API](https://github.com/generalpygovka/EcoShare/pull/9)
- [PR №10 — GitHub Actions](https://github.com/generalpygovka/EcoShare/pull/10)
- [PR №11 — план і результати перевірок](https://github.com/generalpygovka/EcoShare/pull/11)
- [PR №19 — репозиторій PostgreSQL](https://github.com/generalpygovka/EcoShare/pull/19)
- [PR №20 — тестова база даних](https://github.com/generalpygovka/EcoShare/pull/20)
- [PR №21 — Prisma та профілі користувачів](https://github.com/generalpygovka/EcoShare/pull/21)
- [PR №22 — підключення стрічки до PostgreSQL](https://github.com/generalpygovka/EcoShare/pull/22)
- [PR №23 — інтеграційні тести](https://github.com/generalpygovka/EcoShare/pull/23)
- [PR №30 — форми входу, активації та профілю](https://github.com/generalpygovka/EcoShare/pull/30)
- [PR №31 — захист стрічки через активну сесію](https://github.com/generalpygovka/EcoShare/pull/31)
- [PR №35 — життєвий цикл бронювання](https://github.com/generalpygovka/EcoShare/pull/35)
- [PR №38 — інтерфейс бронювання та сповіщень](https://github.com/generalpygovka/EcoShare/pull/38)
- [PR №39 — схема та міграція для модерації](https://github.com/generalpygovka/EcoShare/pull/39)
- [PR №43 — інтерфейс скарг, модерації та статистики](https://github.com/generalpygovka/EcoShare/pull/43)
- [PR №44 — інтеграційні тести модерації](https://github.com/generalpygovka/EcoShare/pull/44)

Зміни розробляються в окремих гілках та проходять перевірку через Pull Request перед об'єднанням у main.
