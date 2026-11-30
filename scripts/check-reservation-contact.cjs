// Developer verification of step 8.4; the team reservation suite is added in step 8.6.
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');

const target = new URL(process.env.TEST_DATABASE_URL || 'invalid:');
assert.ok(['postgresql:', 'postgres:'].includes(target.protocol));
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.port, '5433');
assert.equal(target.pathname, '/ecoshare_test', 'Only the isolated test database is allowed');
process.env.DATABASE_URL = target.href;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.AUTH_ACTIVATION_CODE = '1234';

const server = path.resolve(__dirname, '../src/server');
const { PrismaClient } = require(path.join(server, 'node_modules/@prisma/client'));
const { createApp } = require(path.join(server, 'dist/create-app.js'));
const { NotificationsService } = require(path.join(server, 'dist/modules/notifications/notifications.module.js'));
const db = new PrismaClient();
const ids = [randomUUID(), randomUUID(), randomUUID()];
const [owner, borrower] = ids;
const listingIds = [];
const email = (id) => `contact-${id}@edu.kpi.ua`;
let app, base, a, b, c;

async function request(route, token, method = 'GET', body) {
  const response = await fetch(base + '/api' + route, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

async function expect(route, token, status, method = 'GET', body) {
  const result = await request(route, token, method, body);
  assert.equal(result.status, status, `${method} ${route}: ${JSON.stringify(result.data.message ?? '')}`);
  return result;
}

async function booking() {
  const id = randomUUID();
  listingIds.push(id);
  await db.listing.create({ data: {
    id, ownerId: owner, title: 'Тест контакту', description: 'Тестовий запис',
    condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1',
  } });
  return (await expect('/listings/' + id + '/reserve', b, 201, 'POST')).data;
}

const route = (r, suffix) => '/reservations/' + r.id + '/' + suffix;
const countMessages = (r) => db.reservationMessage.count({ where: { reservationId: r.id } });
const countNotices = (r) => db.notification.count({ where: { reservationId: r.id, kind: 'message' } });

async function main() {
  const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: 'resident-demo' } });
  await db.user.createMany({ data: ids.map((id) => ({
    id, email: email(id), displayName: 'Тест контакту', passwordHash,
    buildingId: 'building-1', active: true,
  })) });
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  [a, b, c] = await Promise.all(ids.map(async (id) => (await expect('/auth/login', null, 200, 'POST', {
    email: email(id), password: 'EcoShareDemo123!',
  })).data.accessToken));

  const r = await booking();
  const contact = route(r, 'contact');
  const message = route(r, 'message');
  await expect(contact, null, 401);
  await expect(message, null, 401, 'POST', { text: 'Привіт' });
  await expect(contact, c, 404);
  await expect(message, c, 404, 'POST', { text: 'Привіт' });
  await expect(contact, a, 403);
  await expect(message, a, 403, 'POST', { text: 'Привіт' });
  await expect('/reservations/' + randomUUID() + '/contact', b, 404);
  await expect('/reservations/' + randomUUID() + '/message', b, 404, 'POST', { text: 'Привіт' });
  assert.deepEqual((await expect(contact, b, 200)).data, { contact: null, canSendMessage: true });
  await db.user.update({ where: { id: owner }, data: { contact: '@contact_fixture' } });
  const visible = await expect(contact, b, 200);
  assert.equal(visible.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(visible.data, { contact: '@contact_fixture', canSendMessage: true });
  console.log('PASS contact privacy: borrower only, guest 401, owner 403, stranger/missing 404, nullable contact and no-store');

  for (const body of [null, [], 'text', 1, {}, { text: 1 }, { text: '' },
    { text: '  \n\t ' }, { text: 'x'.repeat(501) }, { text: 'ok', recipientId: owner }]) {
    await expect(message, b, 400, 'POST', body);
  }
  assert.equal(await countMessages(r), 0);
  assert.equal(await countNotices(r), 0);
  const text = 'я'.repeat(500);
  const sent = await Promise.all([
    request(message, b, 'POST', { text: '  ' + text + '\n' }),
    request(message, b, 'POST', { text: '  ' + text + '\n' }),
  ]);
  assert.deepEqual(sent.map((result) => result.status).sort(), [201, 409]);
  const success = sent.find((result) => result.status === 201).data;
  assert.deepEqual(Object.keys(success).sort(), ['createdAt', 'id']);
  assert.ok(Number.isFinite(Date.parse(success.createdAt)));
  assert.equal(await countMessages(r), 1);
  assert.equal(await countNotices(r), 1);
  const stored = await db.reservationMessage.findUniqueOrThrow({ where: { reservationId: r.id } });
  assert.equal(stored.text, text);
  await expect(message, b, 409, 'POST', { text: 'Не можна замінити' });
  assert.equal((await db.reservationMessage.findUniqueOrThrow({ where: { reservationId: r.id } })).text, text);
  assert.equal((await expect(contact, b, 200)).data.canSendMessage, false);
  for (const token of [a, b]) {
    const rows = (await expect('/reservations', token, 200)).data;
    assert.equal(rows.find((row) => row.id === r.id).message.text, text);
  }
  assert.deepEqual((await expect('/reservations', c, 200)).data, []);
  const notices = (await expect('/notifications', a, 200)).data.filter((row) => row.reservationId === r.id);
  assert.deepEqual(notices.map((row) => row.kind).sort(), ['booked', 'message']);
  console.log('PASS one-time message: strict payload, trim, 500-character boundary, concurrent 201/409 and owner notification');

  const disabled = await booking();
  await expect('/users/me', a, 200, 'PATCH', { notificationsEnabled: false });
  await expect(route(disabled, 'message'), b, 201, 'POST', { text: ' я ' });
  assert.equal((await db.reservationMessage.findUniqueOrThrow({ where: { reservationId: disabled.id } })).text, 'я');
  assert.equal(await countNotices(disabled), 0);
  await expect('/users/me', a, 200, 'PATCH', { notificationsEnabled: true });

  // Fault injection verifies that a failed notification also rolls back its message.
  const rollback = await booking();
  const notifications = app.get(NotificationsService);
  const original = notifications.record;
  notifications.record = async () => { throw new Error('contact-fixture-rollback'); };
  try {
    await expect(route(rollback, 'message'), b, 500, 'POST', { text: 'Відкат' });
  } finally {
    notifications.record = original;
  }
  assert.equal(await countMessages(rollback), 0);
  assert.equal(await countNotices(rollback), 0);
  assert.equal((await expect(route(rollback, 'contact'), b, 200)).data.canSendMessage, true);
  await expect(route(rollback, 'message'), b, 201, 'POST', { text: 'Повтор після відкату' });
  assert.equal(await countNotices(rollback), 1);
  console.log('PASS notification opt-out preserves message; notification failure rolls back message and permits retry');

  await expect(route(r, 'cancel'), b, 200, 'POST');
  const transferred = await booking();
  await expect(route(transferred, 'transfer'), a, 200, 'POST');
  const expired = await booking();
  await db.reservation.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  const closed = await booking();
  await expect('/listings/' + closed.listingId + '/close', a, 200, 'POST');
  for (const ended of [r, transferred, expired, closed]) {
    await expect(route(ended, 'contact'), b, 409);
    await expect(route(ended, 'message'), b, 409, 'POST', { text: 'Занадто пізно' });
  }

  const race = await booking();
  const [racingMessage, cancelled] = await Promise.all([
    request(route(race, 'message'), b, 'POST', { text: 'Одночасно зі скасуванням' }),
    request(route(race, 'cancel'), a, 'POST'),
  ]);
  assert.equal(cancelled.status, 200);
  assert.ok([201, 409].includes(racingMessage.status));
  assert.equal(await countMessages(race), racingMessage.status === 201 ? 1 : 0);
  assert.equal(await countNotices(race), racingMessage.status === 201 ? 1 : 0);
  await expect(route(race, 'contact'), b, 409);
  console.log('PASS access closes after cancellation, transfer, expiration and listing closure; message/cancel race stays consistent');

  await db.user.update({ where: { id: borrower }, data: { blockedUntil: new Date(Date.now() + 60_000) } });
  await expect(route(disabled, 'contact'), b, 403);
  await expect(route(disabled, 'message'), b, 403, 'POST', { text: 'Привіт' });
  await db.user.update({ where: { id: borrower }, data: { blockedUntil: null } });
  await expect('/auth/logout', b, 200, 'POST');
  await expect(route(disabled, 'contact'), b, 401);
  await expect(route(disabled, 'message'), b, 401, 'POST', { text: 'Привіт' });
  console.log('PASS blocked and revoked sessions cannot access contact or send messages');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try {
    if (app) await app.close();
  } finally {
    try {
      await db.reservation.deleteMany({ where: { listingId: { in: listingIds } } });
      await db.listing.deleteMany({ where: { id: { in: listingIds } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  }
});
