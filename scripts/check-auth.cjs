// Reproducible authentication and protected-feed smoke check on isolated PostgreSQL.
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');

const target = new URL(process.env.TEST_DATABASE_URL || 'invalid:');
assert.ok(['postgresql:', 'postgres:'].includes(target.protocol));
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.port, '5433');
assert.equal(target.pathname, '/ecoshare_test', 'This check may only use the isolated test database');
process.env.DATABASE_URL = target.href;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.AUTH_ACTIVATION_CODE = '1234';

const server = path.resolve(__dirname, '../src/server');
const { createApp } = require(path.join(server, 'dist/create-app.js'));
const { PrismaClient } = require(path.join(server, 'node_modules/@prisma/client'));
const { compare } = require(path.join(server, 'node_modules/bcryptjs'));
const { JwtService } = require(path.join(server, 'node_modules/@nestjs/jwt'));
const { trainingActivationCode } = require(path.join(server, 'dist/modules/auth-users/auth.config.js'));
const { SessionGuard } = require(path.join(server, 'dist/modules/auth-users/session.guard.js'));
const { requireRole } = require(path.join(server, 'dist/modules/auth-users/require-role.js'));
const db = new PrismaClient();
const marker = randomUUID();
const emails = [`auth-${marker}@edu.kpi.ua`, `locked-${marker}@kpi.ua`];
const fixtureBuildingId = `auth-building-${marker}`;
const password = 'EcoShareCheck123!';
let app;
let base;

async function request(method, route, body, status, token) {
  const response = await fetch(base + '/api' + route, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(data.message ?? '')}`);
  return data;
}

async function rejectSession(token, status = 401) {
  await request('GET', '/users/me', undefined, status, token);
  await request('GET', '/listings', undefined, status, token);
}

async function main() {
  try {
    for (const code of ['123', '12345', '12345678']) {
      process.env.AUTH_ACTIVATION_CODE = code;
      assert.throws(trainingActivationCode, (error) => error.getStatus() === 503);
    }
  } finally {
    process.env.AUTH_ACTIVATION_CODE = '1234';
  }
  await db.building.create({
    data: { id: fixtureBuildingId, name: 'Тестовий корпус ' + marker, dormitoryId: 'dorm-1' },
  });
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const buildings = await request('GET', '/auth/buildings', undefined, 200);
  const expectedBuildings = (await db.building.findMany({
    select: { id: true, name: true, dormitory: { select: { name: true } } },
    orderBy: [{ dormitory: { name: 'asc' } }, { name: 'asc' }, { id: 'asc' }],
  })).map(({ id, name, dormitory }) => ({ id, name, dormitory: dormitory.name }));
  assert.deepEqual(buildings, expectedBuildings);
  assert.ok(buildings.length > 0, 'Seeded buildings must be available before registration');
  const selectedBuilding = buildings.find((building) => building.id === fixtureBuildingId);
  assert.ok(selectedBuilding, 'A new PostgreSQL building must appear without a hardcoded client list');
  for (const building of buildings) {
    assert.deepEqual(Object.keys(building).sort(), ['dormitory', 'id', 'name']);
  }
  console.log('PASS public buildings endpoint returns the PostgreSQL directory without authentication');
  const registration = { email: emails[0], password, displayName: 'Перевірка API', buildingId: selectedBuilding.id };
  await request('GET', '/users/me', undefined, 401);
  await request('GET', '/listings', undefined, 401);
  await request('GET', '/listings?search=' + encodeURIComponent('ДРИЛЬ'), undefined, 401);
  await request('GET', '/listings', undefined, 401, 'invalid-token');
  await request('POST', '/auth/logout', {}, 401);
  await request('POST', '/auth/register', { ...registration, role: 'admin' }, 400);
  await request('POST', '/auth/register', { ...registration, buildingId: 'missing' }, 400);
  await request('POST', '/auth/register', { ...registration, password: 'я'.repeat(37) }, 400);
  for (const domain of ['gmail.com', 'example.test', 'evil-kpi.ua', 'kpi.ua.attacker.test', 'edu.kpi.ua.attacker.test', 'edu..kpi.ua']) {
    const email = `rejected-${marker}@${domain}`;
    await request('POST', '/auth/register', { ...registration, email }, 400);
    assert.equal(await db.user.findUnique({ where: { email } }), null);
  }
  console.log('PASS registration rejects external/lookalike domains without creating an account');
  await request('POST', '/auth/register', { ...registration, email: ' ' + emails[0].toUpperCase() + ' ' }, 201);
  await request('POST', '/auth/register', registration, 409);
  let user = await db.user.findUniqueOrThrow({ where: { email: emails[0] } });
  assert.equal(user.active, false);
  assert.equal(user.role, 'resident');
  assert.notEqual(user.passwordHash, password);
  assert.ok(await compare(password, user.passwordHash));
  assert.ok(await compare('1234', user.activationCodeHash));
  await request('POST', '/auth/login', { email: emails[0], password }, 403);
  for (const code of ['123', '12345', '12345678', 1234]) {
    await request('POST', '/auth/activate', { email: emails[0], code }, 400);
  }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).activationAttempts, 0);
  console.log('PASS activation accepts only a four-digit string; malformed codes do not consume attempts');
  await request('POST', '/auth/activate', { email: emails[0], code: '9999' }, 400);
  user = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(user.activationAttempts, 1);
  await request('POST', '/auth/activate', { email: emails[0], code: '1234' }, 200);
  user = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(user.activationCodeHash, null);
  assert.equal(user.active, true);
  console.log('PASS registration, normalization, validation, hashing and activation');

  const login = await request('POST', '/auth/login', { email: emails[0], password }, 200);
  assert.equal(login.tokenType, 'Bearer');
  assert.equal(login.expiresIn, 3600);
  assert.equal(typeof login.accessToken, 'string');
  assert.equal(login.user.email, emails[0]);
  for (const field of ['passwordHash', 'activationCodeHash', 'activationAttempts', 'sessions']) {
    assert.equal(field in login.user, false, field);
  }
  const token = login.accessToken;
  assert.equal((await request('GET', '/users/me', undefined, 200, token)).id, user.id);
  assert.equal((await request('GET', '/listings', undefined, 200, token)).length, 2);
  const search = await request('GET', '/listings?search=' + encodeURIComponent('ДРИЛЬ'), undefined, 200, token);
  assert.equal(search.length, 1);
  assert.equal(search[0].title, 'Дриль Bosch');
  const updated = await request('PATCH', '/users/me', {
    displayName: 'Оновлений профіль', buildingId: 'building-2', contact: '@smoke', notificationsEnabled: false,
  }, 200, token);
  assert.equal(updated.displayName, 'Оновлений профіль');
  assert.equal(updated.dormitory, 'Гуртожиток №2');
  assert.equal(updated.notificationsEnabled, false);
  assert.equal((await request('PATCH', '/users/me', { contact: null }, 200, token)).contact, null);
  await request('PATCH', '/users/me', { role: 'admin' }, 400, token);
  await request('PATCH', '/users/me', { id: 'resident-demo' }, 400, token);
  await request('PATCH', '/users/me', {}, 400, token);
  await request('PATCH', '/users/me', { notificationsEnabled: 'false' }, 400, token);
  console.log('PASS login, protected profile, updates and rejection of privilege/ownership changes');

  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  const claims = jwt.decode(token);
  const guard = app.get(SessionGuard);
  const guardedRequest = async (accessToken = token) => {
    const req = { headers: { authorization: 'Bearer ' + accessToken } };
    assert.equal(await guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }) }), true);
    return req;
  };
  assert.deepEqual((await guardedRequest()).auth, {
    userId: user.id, sessionId: claims.jti, role: 'resident',
  });
  const roleInToken = jwt.sign({ sub: user.id, jti: claims.jti, role: 'admin' }, {
    issuer: 'EcoShare', audience: 'EcoShare', expiresIn: 3600,
  });
  const residentRequest = await guardedRequest(roleInToken);
  requireRole(residentRequest, 'resident');
  for (const role of ['moderator', 'admin']) {
    assert.throws(() => requireRole(residentRequest, role), (error) => error.getStatus() === 403);
  }
  // Change only this fixture; the same token must use the current database role.
  for (const role of ['moderator', 'admin', 'resident']) {
    await db.user.update({ where: { id: user.id }, data: { role } });
    const req = await guardedRequest();
    assert.equal(req.auth.role, role);
    requireRole(req, role);
    for (const other of ['resident', 'moderator', 'admin'].filter((value) => value !== role)) {
      assert.throws(() => requireRole(req, other), (error) => error.getStatus() === 403);
    }
  }
  assert.throws(() => requireRole(residentRequest, 'admin'), (error) => error.getStatus() === 403);
  console.log('PASS current database session role, ignored JWT role claim, live role changes and exact requireRole checks');
  const signatureParts = token.split('.');
  signatureParts[2] = (signatureParts[2][0] === 'a' ? 'b' : 'a') + signatureParts[2].slice(1);
  await rejectSession(signatureParts.join('.'));
  await rejectSession(jwt.sign({ sub: user.id, jti: claims.jti }, {
    issuer: 'EcoShare', audience: 'EcoShare', expiresIn: -1,
  }));
  await rejectSession(jwt.sign({ sub: user.id, jti: claims.jti }, {
    issuer: 'EcoShare', audience: 'wrong-audience', expiresIn: 3600,
  }));
  await rejectSession(jwt.sign({ sub: user.id, jti: claims.jti }, {
    issuer: 'EcoShare', audience: 'EcoShare', algorithm: 'HS384', expiresIn: 3600,
  }));
  await rejectSession(jwt.sign({ sub: user.id, jti: claims.jti }, {
    issuer: 'EcoShare', audience: 'EcoShare', noTimestamp: true,
  }));
  await db.authSession.update({ where: { id: claims.jti }, data: { expiresAt: new Date(0) } });
  await rejectSession(token);
  await db.authSession.update({ where: { id: claims.jti }, data: { expiresAt: new Date(Date.now() + 60_000) } });
  await db.user.update({ where: { id: user.id }, data: { active: false } });
  await rejectSession(token);
  await db.user.update({ where: { id: user.id }, data: { active: true, blockedUntil: new Date(Date.now() + 60_000) } });
  await rejectSession(token, 403);
  await request('POST', '/auth/login', { email: emails[0], password }, 403);
  await db.user.update({ where: { id: user.id }, data: { blockedUntil: null } });
  const second = await request('POST', '/auth/login', { email: emails[0], password }, 200);
  await request('POST', '/auth/logout', {}, 200, token);
  assert.equal(await db.authSession.findUnique({ where: { id: claims.jti } }), null);
  await rejectSession(token);
  await request('GET', '/users/me', undefined, 200, second.accessToken);
  assert.equal((await request('GET', '/listings', undefined, 200, second.accessToken)).length, 2);
  console.log('PASS JWT signature/expiry/audience/algorithm, session expiry, account status and logout revocation');

  for (let i = 0; i < 5; i++) {
    await request('POST', '/auth/login', { email: emails[0], password: 'WrongPassword123!' }, 401);
  }
  await request('POST', '/auth/login', { email: emails[0], password }, 429);
  user = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(user.failedLoginAttempts, 5);
  assert.ok(user.loginLockedUntil > new Date());
  await db.user.update({ where: { id: user.id }, data: { loginLockedUntil: new Date(0) } });
  await request('POST', '/auth/login', { email: emails[0], password }, 200);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).failedLoginAttempts, 0);

  await request('POST', '/auth/register', { ...registration, email: emails[1] }, 201);
  let pending = await db.user.findUniqueOrThrow({ where: { email: emails[1] } });
  const message = await request('POST', '/auth/resend-activation', { email: emails[1] }, 200);
  assert.deepEqual(await request('POST', '/auth/resend-activation', { email: 'missing-' + emails[1] }, 200), message);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: pending.id } })).activationCodeHash, pending.activationCodeHash);
  await db.user.update({ where: { id: pending.id }, data: { activationExpiresAt: new Date(0) } });
  await request('POST', '/auth/activate', { email: emails[1], code: '1234' }, 400);
  await request('POST', '/auth/resend-activation', { email: emails[1] }, 200);
  const failures = await Promise.all(Array.from({ length: 5 }, () =>
    request('POST', '/auth/activate', { email: emails[1], code: '9999' }, 400)));
  assert.equal(failures.length, 5);
  await request('POST', '/auth/activate', { email: emails[1], code: '1234' }, 429);
  pending = await db.user.findUniqueOrThrow({ where: { id: pending.id } });
  assert.equal(pending.activationAttempts, 5);
  await db.user.update({ where: { id: pending.id }, data: { activationExpiresAt: new Date(0) } });
  await request('POST', '/auth/resend-activation', { email: emails[1] }, 200);
  await request('POST', '/auth/activate', { email: emails[1], code: '1234' }, 200);
  console.log('PASS login lockout, activation expiry, resend cooldown and concurrent attempt limits');
  await request('GET', '/listings', undefined, 401);
  console.log('PASS protected feed: guest 401, valid session 200, invalid/expired/revoked sessions rejected');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try {
    if (app) await app.close();
  } finally {
    try {
      await db.user.deleteMany({ where: { email: { in: emails } } });
      await db.building.deleteMany({ where: { id: fixtureBuildingId } });
    } finally {
      await db.$disconnect();
    }
  }
});
