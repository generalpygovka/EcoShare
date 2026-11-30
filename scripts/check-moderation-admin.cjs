// Developer verification of step 9.3, separate from the team's step 9.5 test suite.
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
const { PrismaService } = require(path.join(server, 'dist/prisma/prisma.service.js'));
const db = new PrismaClient();
const ids = Array.from({ length: 4 }, () => randomUUID());
const [resident, other, moderator, admin] = ids;
const roles = ['resident', 'resident', 'moderator', 'admin'];
const email = (id) => `admin-check-${id}@edu.kpi.ua`;
const block = (id) => '/moderation/users/' + id + '/block';
const valid = { hours: 1, reason: '  Тестове блокування  ' };
let app, base, a, b, m, d;

async function expect(route, token, status, method = 'GET', body) {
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
  const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: 'resident-demo' } });
  await db.user.createMany({ data: ids.map((id, i) => ({
    id, email: email(id), displayName: 'Перевірка модерації', passwordHash,
    role: roles[i], buildingId: 'building-1', active: true,
  })) });
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  [a, b, m, d] = await Promise.all(ids.map(async (id) => (await expect('/auth/login', null, 200, 'POST', {
    email: email(id), password: 'EcoShareDemo123!',
  })).data.accessToken));

  await expect('/admin/stats', null, 401);
  await expect(block(resident), null, 401, 'POST', valid);
  for (const token of [a, b, m]) await expect('/admin/stats', token, 403);
  for (const token of [a, b, d]) await expect(block(resident), token, 403, 'POST', valid);
  for (const id of [moderator, admin]) await expect(block(id), m, 403, 'POST', valid);
  await expect(block(randomUUID()), m, 404, 'POST', valid);
  for (const body of [null, [], {}, { reason: 'Тест' },
    ...[0, -1, 169, 1.5, '1', null].map((hours) => ({ ...valid, hours })),
    { hours: 1 }, { hours: 1, reason: ' \n ' }, { hours: 1, reason: 1 },
    { hours: 1, reason: 'x'.repeat(501) }, { ...valid, role: 'admin' }]) {
    await expect(block(resident), m, 400, 'POST', body);
  }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: resident } })).blockedUntil, null);
  assert.equal(await db.moderationAction.count({ where: { moderatorId: moderator } }), 0);
  console.log('PASS block permissions, resident-only target, unknown user 404 and strict hour/reason validation without writes');

  const before = Date.now();
  const result = (await expect(block(resident), m, 200, 'POST', valid)).data;
  assert.deepEqual(Object.keys(result).sort(), ['blockedUntil', 'userId']);
  assert.equal(result.userId, resident);
  const until = Date.parse(result.blockedUntil);
  assert.ok(until >= before + 3_600_000 && until <= Date.now() + 3_600_000);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: resident } })).blockedUntil.getTime(), until);
  const audit = await db.moderationAction.findMany({ where: { moderatorId: moderator } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, 'block_user');
  assert.equal(audit[0].targetUserId, resident);
  assert.equal(audit[0].reason, valid.reason.trim());
  assert.equal(audit[0].blockedUntil.getTime(), until);
  assert.equal(audit[0].complaintId, null);
  assert.equal(audit[0].targetListingId, null);
  assert.ok(audit[0].createdAt.getTime() <= until);
  assert.ok((await expect('/moderation/actions', m, 200)).data.some((row) => row.id === audit[0].id));
  await expect('/listings', a, 403);
  await expect('/users/me', a, 403);
  await expect('/auth/login', null, 403, 'POST', { email: email(resident), password: 'EcoShareDemo123!' });
  await expect('/listings', b, 200);
  await db.user.update({ where: { id: resident }, data: { blockedUntil: new Date(0) } });
  await expect('/listings', a, 200);
  await expect('/auth/login', null, 200, 'POST', { email: email(resident), password: 'EcoShareDemo123!' });
  assert.equal(await db.moderationAction.count({ where: { id: audit[0].id } }), 1);
  const maximum = (await expect(block(other), m, 200, 'POST', { hours: 168, reason: 'я'.repeat(500) })).data;
  assert.ok(Date.parse(maximum.blockedUntil) > Date.now() + 167 * 3_600_000);
  await db.user.update({ where: { id: other }, data: { blockedUntil: null } });
  console.log('PASS 1/168-hour blocks and durable audit; existing session and login denied until expiry, another user unaffected');

  // Keep real PostgreSQL updates, but fail the audit write inside the same transaction.
  const prisma = app.get(PrismaService);
  const transaction = prisma.$transaction.bind(prisma);
  prisma.$transaction = (work, options) => transaction(
    typeof work !== 'function' ? work : (tx) => work(new Proxy(tx, {
      get(target, key) {
        if (key === 'moderationAction') return {
          create: async () => { throw new Error('moderation-audit-fixture-rollback'); },
        };
        return target[key];
      },
    })), options,
  );
  try {
    await expect(block(other), m, 500, 'POST', valid);
  } finally {
    prisma.$transaction = transaction;
  }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: other } })).blockedUntil, null);
  assert.equal(await db.moderationAction.count({ where: { moderatorId: moderator } }), 2);
  await expect('/listings', b, 200);
  console.log('PASS audit failure rolls back the real account update');

  const initial = await expect('/admin/stats', d, 200);
  assert.equal(initial.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(Object.keys(initial.data).sort(), ['publishedItems', 'transferredItems']);
  for (const value of Object.values(initial.data)) assert.ok(Number.isInteger(value) && value >= 0);
  const statuses = ['draft', 'available', 'reserved', 'transferred', 'closed', 'expired', 'hidden'];
  await db.listing.createMany({ data: statuses.map((status, i) => ({
    ownerId: resident, title: 'Тест статистики', description: 'Ізольований тестовий запис',
    condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1', status, quantity: i + 1,
  })) });
  assert.deepEqual((await expect('/admin/stats', d, 200)).data, {
    publishedItems: initial.data.publishedItems + 27,
    transferredItems: initial.data.transferredItems + 4,
  });
  const listing = await db.listing.create({ data: {
    ownerId: resident, title: 'Три речі', description: 'Перевірка передачі', quantity: 3,
    condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1',
  } });
  const reservation = (await expect('/listings/' + listing.id + '/reserve', b, 201, 'POST')).data;
  await expect('/reservations/' + reservation.id + '/transfer', a, 200, 'POST');
  assert.deepEqual((await expect('/admin/stats', d, 200)).data, {
    publishedItems: initial.data.publishedItems + 30,
    transferredItems: initial.data.transferredItems + 7,
  });
  console.log('PASS private aggregate statistics count quantity, exclude drafts, include hidden/closed items and reflect real transfers');

  await db.user.update({ where: { id: admin }, data: { role: 'resident' } });
  await expect('/admin/stats', d, 403);
  await db.user.update({ where: { id: admin }, data: { role: 'admin' } });
  await db.user.update({ where: { id: moderator }, data: { role: 'resident' } });
  await expect(block(other), m, 403, 'POST', valid);
  await db.user.update({ where: { id: moderator }, data: { role: 'moderator' } });
  await expect('/auth/logout', m, 200, 'POST');
  await expect(block(other), m, 401, 'POST', valid);
  await expect('/auth/logout', d, 200, 'POST');
  await expect('/admin/stats', d, 401);
  console.log('PASS live role downgrade and revoked sessions deny privileged actions');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try {
    if (app) await app.close();
  } finally {
    try {
      await db.moderationAction.deleteMany({ where: { moderatorId: moderator } });
      await db.reservation.deleteMany({ where: { listing: { ownerId: resident } } });
      await db.listing.deleteMany({ where: { ownerId: resident } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  }
});
