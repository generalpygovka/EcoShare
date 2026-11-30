// Stage 8.2 developer verification; does not implement the reservation lifecycle.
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
const { createApp } = require(path.join(server, 'dist/create-app.js'));
const { PrismaClient } = require(path.join(server, 'node_modules/@prisma/client'));
const { NotificationsService } = require(path.join(server, 'dist/modules/notifications/notifications.module.js'));
const db = new PrismaClient();
const ids = [randomUUID(), randomUUID(), randomUUID()];
const [owner, borrower, stranger] = ids;
const listingId = randomUUID();
const reservationId = randomUUID();
const email = (id) => `notifications-${id}@edu.kpi.ua`;
let app;
let base;

async function request(route, token, status, method = 'GET', body) {
  const response = await fetch(base + '/api' + route, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(data.message ?? '')}`);
  return { data, headers: response.headers };
}

async function main() {
  const demo = await db.user.findUniqueOrThrow({ where: { id: 'resident-demo' }, select: { passwordHash: true } });
  await db.user.createMany({
    data: ids.map((id) => ({
      id, email: email(id), displayName: 'Тест сповіщень', passwordHash: demo.passwordHash,
      buildingId: 'building-1', active: true, notificationsEnabled: id !== borrower,
      contact: '@private_notification_fixture',
    })),
  });
  // A fixture satisfies the schema's FK, without adding any booking API/business logic.
  await db.listing.create({ data: {
    id: listingId, ownerId: owner, title: 'Тест сповіщень', description: 'Тестовий запис',
    condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1', status: 'reserved',
  } });
  await db.reservation.create({ data: {
    id: reservationId, listingId, borrowerId: borrower, expiresAt: new Date(Date.now() + 3_600_000),
  } });
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const [a, b, c] = await Promise.all(ids.map(async (id) => (await request(
    '/auth/login', null, 200, 'POST', { email: email(id), password: 'EcoShareDemo123!' },
  )).data.accessToken));
  const notifications = app.get(NotificationsService);
  const record = (recipientId, kind) => db.$transaction((tx) => notifications.record(tx, {
    recipientId, reservationId, kind,
  }));

  await request('/notifications', null, 401);
  await request('/notifications/' + randomUUID() + '/read', null, 401, 'PATCH');
  assert.deepEqual((await request('/notifications', a, 200)).data, []);
  await Promise.all([record(owner, 'booked'), record(owner, 'booked')]);
  assert.equal(await db.notification.count({ where: { recipientId: owner, reservationId, kind: 'booked' } }), 1);
  await record(borrower, 'cancelled');
  assert.equal(await db.notification.count({ where: { recipientId: borrower } }), 0);
  await db.user.update({ where: { id: borrower }, data: { notificationsEnabled: true } });
  await record(borrower, 'cancelled');
  assert.equal(await db.notification.count({ where: { recipientId: borrower } }), 1);
  await db.user.update({ where: { id: owner }, data: { notificationsEnabled: false } });
  await record(owner, 'transferred');
  assert.equal(await db.notification.count({ where: { recipientId: owner, kind: 'transferred' } }), 0);
  await db.user.update({ where: { id: owner }, data: { notificationsEnabled: true } });
  await assert.rejects(db.$transaction(async (tx) => {
    await notifications.record(tx, { recipientId: owner, reservationId, kind: 'expired' });
    throw new Error('notification-fixture-rollback');
  }), /notification-fixture-rollback/);
  assert.equal(await db.notification.count({ where: { recipientId: owner, kind: 'expired' } }), 0);
  console.log('PASS notification recording: transaction rollback, concurrent deduplication and current user preferences');

  await record(owner, 'message');
  await db.notification.updateMany({ where: { recipientId: owner, kind: 'booked' }, data: { createdAt: new Date('2026-01-01T00:00:00Z') } });
  await db.notification.updateMany({ where: { recipientId: owner, kind: 'message' }, data: { createdAt: new Date('2026-01-02T00:00:00Z') } });
  const response = await request('/notifications', a, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(response.data.map((row) => row.kind), ['message', 'booked']);
  for (const row of response.data) {
    assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'id', 'kind', 'listingTitle', 'readAt', 'reservationId']);
    assert.equal(row.listingTitle, 'Тест сповіщень');
    assert.equal(row.reservationId, reservationId);
    assert.equal(row.readAt, null);
    assert.ok(Number.isFinite(Date.parse(row.createdAt)));
  }
  assert.deepEqual((await request('/notifications?recipientId=' + borrower, a, 200)).data, response.data);
  assert.deepEqual((await request('/notifications', b, 200)).data.map((row) => row.kind), ['cancelled']);
  assert.deepEqual((await request('/notifications', c, 200)).data, []);
  console.log('PASS private notification lists, safe response fields, newest-first order and public guest rejection');

  const noticeId = response.data[0].id;
  await request('/notifications/' + noticeId + '/read', c, 404, 'PATCH', { recipientId: owner });
  await request('/notifications/' + randomUUID() + '/read', a, 404, 'PATCH');
  assert.deepEqual((await request('/notifications/' + noticeId + '/read', a, 200, 'PATCH')).data, { read: true });
  assert.ok((await db.notification.findUniqueOrThrow({ where: { id: noticeId } })).readAt);
  const alreadyRead = new Date('2026-01-03T00:00:00Z');
  await db.notification.update({ where: { id: noticeId }, data: { readAt: alreadyRead } });
  await request('/notifications/' + noticeId + '/read', a, 200, 'PATCH');
  assert.equal((await db.notification.findUniqueOrThrow({ where: { id: noticeId } })).readAt.getTime(), alreadyRead.getTime());
  console.log('PASS mark-read ownership, missing/foreign 404 and idempotent read timestamp');

  await db.user.update({ where: { id: owner }, data: { blockedUntil: new Date(Date.now() + 60_000) } });
  await request('/notifications', a, 403);
  await request('/notifications/' + noticeId + '/read', a, 403, 'PATCH');
  await db.user.update({ where: { id: owner }, data: { blockedUntil: null } });
  await request('/auth/logout', a, 200, 'POST');
  await request('/notifications', a, 401);
  await request('/notifications/' + noticeId + '/read', a, 401, 'PATCH');
  await request('/notifications', b, 200);
  console.log('PASS blocked account rejection and access revocation after logout; another user session remains valid');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try {
    if (app) await app.close();
  } finally {
    try {
      await db.reservation.deleteMany({ where: { id: reservationId } });
      await db.listing.deleteMany({ where: { id: listingId } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  }
});
