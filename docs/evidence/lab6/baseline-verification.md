# Результати початкового тестування EcoShare

Дата проведення: 03.12.2026.

Гілка: qa/lab6-testing-validation.

Початковий коміт:
30a817588e2e5b1799f7799c1b3ccb67818260e3.

## 1. Мета

Перевірити працездатність функціоналу, реалізованого
в попередніх лабораторних роботах, перед розширенням
набору автоматизованих тестів.

## 2. Юніт-тестування

Команда:

    npm --prefix src/server run test:unit

| ID | Тест | Результат |
|---|---|---|
| BASE-UT-01 | Resident inherits Guest behavior | Passed |
| BASE-UT-02 | Listing rejects empty title | Passed |
| BASE-UT-03 | Service works with repository contract | Passed |
| BASE-UT-04 | Service excludes hidden and closed listings | Passed |

- Tests: 4.
- Passed: 4.
- Failed: 0.
- Skipped: 0.
- Duration: 200.7554 ms.
- Exit code: 0.

## 3. Повне серверне тестування

Команда:

    npm --prefix src/server test

Тестування виконано з використанням окремої
бази даних ecoshare_test на порту 5433.

| Модуль | Кількість тестів | Passed | Failed |
|---|---:|---:|---:|
| Domain | 4 | 4 | 0 |
| API | 9 | 9 | 0 |
| Authentication | 5 | 5 | 0 |
| Listings Management | 5 | 5 | 0 |
| Moderation | 6 | 6 | 0 |
| Reservations | 4 | 4 | 0 |
| Загалом | 33 | 33 | 0 |

- Tests: 33.
- Passed: 33.
- Failed: 0.
- Cancelled: 0.
- Skipped: 0.
- Duration: 14132.4402 ms.
- Exit code: 0.

Чотири доменні тести входять до повного набору
із 33 тестів і не підраховуються повторно.

## 4. Порівняння з лабораторною №5

| Показник | Lab 5 | Lab 6 Baseline |
|---|---:|---:|
| Серверні тести | 33 | 33 |
| Passed | 33 | 33 |
| Failed | 0 | 0 |
| Pass rate | 100% | 100% |

## 5. Висновок

Усі наявні автоматизовані тести пройдено успішно.

Регресійних дефектів у межах виконаних тестових
сценаріїв не виявлено.

Отримані результати підтверджують готовність системи
до розширеного тестування в межах лабораторної №6.

Відсоток успішних тестів не є показником покриття
програмного коду. Code Coverage буде виміряно окремо.

## 6. Докази

- [Unit Test Log](reports/baseline-unit-tests.txt)
- [Server Test Log](reports/baseline-server-tests.txt)
