# Фінальна серверна перевірка Олега — крок 10.3

Дата: 30.11.2026. Версія застосунку: `113d3ed11c5dfcd669a61ec8ce0ca7e24c1e9630`
(main після PR №44). Код застосунку під час цього прогону не змінювався.
Цей файл та каталог evidence/step10 — готові результати для підсумкового журналу Нікіти.

## Середовище та ізоляція

| Параметр | Фактичне значення |
|---|---|
| ОС | Windows 11 Home x64, build 26200 |
| CPU | Intel Core i7-14650HX, 24 логічні процесори |
| RAM | 16 763 248 640 байтів, приблизно 15,61 GiB |
| Node.js | v24.22.1 |
| PostgreSQL | 17.12, офіційні Windows binaries EDB |
| k6 | v2.4.0, windows/amd64, commit dd9395906d |
| API | 127.0.0.1:3000, звичайна TypeScript-збірка NestJS |
| Бази | Нові ecoshare_test і ecoshare_load на 127.0.0.1:5433 |
| Локаль БД | ICU, und, UTF-8 |

На ноуті не було Docker/PostgreSQL/k6. Використані portable binaries з офіційних
джерел; системні служби не встановлювалися. PostgreSQL слухав лише loopback,
пароль БД і JWT_SECRET були випадковими, конфігурація зберігалася поза Git.
Тестовий runner використовував тільки ecoshare_test; навантаження — окрему ecoshare_load.
Наявні робочі дані та локальні файли користувача не змінювалися.
Після прогону тимчасові API й PostgreSQL зупинені; [перевірка портів](evidence/step10/cleanup.json).

Архіви перевірені за офіційними SHA-256:

- PostgreSQL 17.12-2 Windows x64: `520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91`.
- k6 v2.4.0 Windows amd64: `aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3`.

[Метадані середовища й SHA-256 сценарію](evidence/step10/environment.json).

## Серверні перевірки

Залежності встановлено через `npm ci`. Через відсутність кореневого .env
конфігурацію передано штатним Node `--env-file=<тимчасовий qa.env>`.
Точки входу ті самі, що у відповідних npm scripts; секрети в журнали не виводилися.

| Перевірка | Результат | Доказ |
|---|---|---|
| Prisma validate | Успішно | [schema-validation.txt](evidence/step10/schema-validation.txt) |
| Основний runner: generate → TypeScript build → міграції → seed → node --test | 33 тести, 33 pass, 0 fail | [server-tests.txt](evidence/step10/server-tests.txt) |
| auth:check | Усі 9 груп PASS | [auth-check.txt](evidence/step10/auth-check.txt) |
| notifications:check | Усі 4 групи PASS | [notifications-check.txt](evidence/step10/notifications-check.txt) |
| contact:check | Усі 5 груп PASS | [reservation-contact-check.txt](evidence/step10/reservation-contact-check.txt) |
| moderation-admin:check | Усі 5 груп PASS | [moderation-admin-check.txt](evidence/step10/moderation-admin-check.txt) |

Чотири додаткові прогони — окремі групи сценаріїв, вони не включені в число 33.
Вони перевіряють, серед іншого, ролі із БД, відкликання сесії, приватність,
паралельні запити, блокування та транзакційний відкат.

Початковий локальний прогін на libc-локалі C мав 32/33: не пройшов тест
кириличного пошуку без урахування регістру. Це налаштування створеного тут
portable-стенда. Його бази збережено під окремими назвами *_c_locale, а нові
бази створено з ICU und. Повторний прогін дав 33/33; lower('ДРИЛЬ') і ILIKE
також перевірено в метаданих. Код пошуку не змінювався, тест не послаблювався.
[Початковий результат](evidence/step10/server-tests-c-locale.txt).

`npm audit` на наявному lockfile повідомив 6 high, 0 critical. Це зафіксоване
обмеження залежностей, а не результат навантажувального тесту; оновлення з
потенційними несумісностями не виконувалося. [Фактичний audit](evidence/step10/dependency-audit.json).

## Запуск із чистої БД

До застосування міграцій у ecoshare_load було **0 таблиць public**:
[clean-db-before.json](evidence/step10/clean-db-before.json).
На ній успішно виконані 4 міграції, одноразовий seed і prisma/check.cjs:
[clean-start.txt](evidence/step10/clean-start.txt).

Після запуску API пройшли health з PostgreSQL, вхід other@edu.kpi.ua,
отримання стрічки (2 записи), пошук «дриль» (1 запис) та вихід — усі з HTTP 200.
[Журнал старту](evidence/step10/clean-api-start.txt),
[статуси та розмір БД](evidence/step10/environment.json).

Окремо перевірено наявний успішний
[Compose run](https://github.com/generalpygovka/EcoShare/actions/runs/46498933567)
на `34ef801`: міграції, seed/check, пересоздання контейнера й повторний check
без seed зі збереженим томом. Compose-конфігурація, схема/міграції та package-файли
між цим комітом і 113d3ed не змінилися. Це CI-перевірка Docker і збереження тому;
локальний Windows-прогін виконувався з native PostgreSQL.
Відновлення з backup виконує Олексій окремо: цей результат його не підміняє.

Актуальний [CI на main 113d3ed](https://github.com/generalpygovka/EcoShare/actions/runs/46504445627)
успішний: 33/33, додаткові серверні перевірки, React build та Prisma.
[Походження CI-доказів](evidence/step10/ci-provenance.json).

## NFR-01: навантаження стрічки та пошуку

Сценарій: [scripts/load-feed.k6.js](../scripts/load-feed.k6.js).
50 постійних VU, задані 30 секунд; кожен послідовно виконує GET listings,
GET listings?search=дриль і паузу 1 секунду. У setup один раз виконується вхід;
**50 віртуальних клієнтів використовують одну демосесію на локальному стенді**.
Усі HTTP-запити спрямовані на зафіксований loopback URL, не на зовнішній сайт.

Розмір БД до заміру: 4 користувачі, 4 оголошення, 0 бронювань, повідомлень,
сповіщень, скарг і дій модерації. У стрічці 2 видимі записи; у результаті пошуку 1.

| Маршрут | Запитів | Середній час | p95 | Максимум | Ціль p95 ≤ 2000 мс |
|---|---|---|---|---|---|
| GET /api/listings | 1500 | 10,22 мс | **21,18 мс** | 262,93 мс | Виконано |
| GET /api/listings?search=дриль | 1500 | 7,43 мс | **19,54 мс** | 48,76 мс | Виконано |

- 1500 завершених ітерацій, 0 перерваних.
- 3000/3000 перевірок HTTP 200 успішні, 0 невдалих перевірок.
- 3001 HTTP-запит разом із входом, http_req_failed rate=0.
- Задана тривалість навантаження 30 с, повний testRunDuration 30,8349268 с.
- Обидва окремі пороги p95, checks rate==1 та http_req_failed rate==0 пройдені; exit code 0.

Докази: [повний JSON метрик](evidence/step10/load-summary.json),
[консоль k6](evidence/step10/k6-run.txt), [конфігурація inspect](evidence/step10/k6-inspect.txt).
Значення http_req_duration у k6 наведені в мілісекундах.

### Повторення

На окремій новій демобазі налаштувати .env, застосувати міграції й один раз seed;
запустити сервер за README. Не перезаписувати наявну робочу базу повторним seed.
Потрібні Node 24, PostgreSQL 17 та k6. З кореня репозиторію:

```powershell
npm --prefix src/server ci
npm --prefix src/server run db:generate
npm --prefix src/server run db:validate
npm --prefix src/server test
npm --prefix src/server run auth:check
npm --prefix src/server run notifications:check
npm --prefix src/server run contact:check
npm --prefix src/server run moderation-admin:check
```

Залишити `npm --prefix src/server run dev` запущеним з конфігурацією демобази.
В іншому терміналі, щоб не перезаписувати історичний доказ:

```powershell
$env:K6_NO_USAGE_REPORT = 'true'
$env:SUMMARY_PATH = Join-Path $env:TEMP 'ecoshare-load-repeat.json'
k6 inspect .\scripts\load-feed.k6.js
k6 run .\scripts\load-feed.k6.js
```

### Межі висновку

Це один 30-секундний прогін двох API-маршрутів на маленькій демобазі,
із сервером, PostgreSQL і генератором на одному ноуті. Він не підтверджує
10 000 акаунтів, довготривалу стабільність, повний браузерний UX чи навантаження
50 незалежних сесій. Інтернет, TLS, зображення та React не входять у цей замір.
Місячна доступність, щоденні backup і зберігання журналу 180 днів цим не перевіряються.

## Що далі за планом

Серверні перевірки, чистий старт, сценарій k6 та результати кроку 10.3 готові.
Нікіта може взяти ці дані до docs/lab5-verification.md. Поліна завершує перевірки
інтерфейсу, Олексій — backup/restore й README. Окремого наступного запланованого
кроку Олега немає: після об'єднання результатів потрібні лише виправлення
знайдених серверних дефектів і повтор заторкнутих сценаріїв на новому коміті,
якщо зміниться код. Підсумковий CI на main має бути зеленим.

Джерела інструментів: [PostgreSQL Windows](https://www.postgresql.org/download/windows/),
[EDB binaries](https://www.enterprisedb.com/download-postgresql-binaries),
[k6 installation](https://grafana.com/docs/k6/latest/set-up/install-k6/),
[k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/),
[PostgreSQL locale provider](https://www.postgresql.org/docs/17/sql-createdatabase.html).
