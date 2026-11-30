const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('../src/server/node_modules/@prisma/client');
const { createApp } = require('../src/server/dist/create-app.js');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.host, '127.0.0.1:5433');
assert.equal(url.pathname, '/ecoshare_test');

const db = new PrismaClient();
const ids = Array.from({ length: 4 }, () => randomUUID());
const [ownerId, reporterId, moderatorId, adminId] = ids;
const password = 'EcoShareDemo123!';
const email = (id) => 'moderation-' + id + '@edu.kpi.ua';
let app, base, owner, reporter, moderator, admin;

function request(path, token, method = 'GET', body) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(base + '/api' + path, {
        method, headers, body: body ? JSON.stringify(body) : undefined,
    });
}

async function expect(path, token, status, method, body) {
    const response = await request(path, token, method, body);
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
}

before(async () => {
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: 'resident-demo' } });
    const roles = ['resident', 'resident', 'moderator', 'admin'];
    await db.user.createMany({
        data: ids.map((id, i) => ({
            id, email: email(id), passwordHash, displayName: 'Moderation test',
            role: roles[i], buildingId: 'building-1', active: true,
        })),
    });
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    [owner, reporter, moderator, admin] = await Promise.all(ids.map(async (id) =>
        (await expect('/auth/login', null, 200, 'POST', { email: email(id), password })).accessToken,
    ));
});

after(async () => {
    try {
        await app?.close();
        await db.moderationAction.deleteMany({ where: { moderatorId } });
        await db.complaint.deleteMany({ where: { reporterId } });
        await db.reservation.deleteMany({ where: { borrowerId: reporterId } });
        await db.listing.deleteMany({ where: { ownerId } });
        await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
        await db.$disconnect();
    }
});

async function listing(quantity = 1) {
    return (await db.listing.create({ data: {
            ownerId, title: 'Тест модерації', description: 'Тестове оголошення',
            condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1', quantity,
        } })).id;
}

const complaintPath = (id) => '/listings/' + id + '/complaints';
const decisionPath = (id) => '/moderation/complaints/' + id + '/decision';
const report = { reason: 'spam', comment: 'Перевірте оголошення' };

test('A complaint needs a session, a valid reason and a comment', async () => {
    const path = complaintPath(await listing());
    await expect(path, null, 401, 'POST', report);
    await expect(path, owner, 403, 'POST', report);
    await expect(path, reporter, 400, 'POST', { ...report, reason: 'unknown' });
    await expect(path, reporter, 400, 'POST', { ...report, comment: '  ' });
    await expect('/moderation/complaints', reporter, 403);
    await expect('/moderation/actions', reporter, 403);
});

test('Hiding a listing resolves the complaint once and cancels the reservation', async () => {
    const id = await listing();
    const booking = await expect('/listings/' + id + '/reserve', reporter, 201, 'POST');
    const complaint = await expect(complaintPath(id), reporter, 201, 'POST', report);
    assert.equal(complaint.status, 'pending');
    assert.ok((await expect('/moderation/complaints', moderator, 200))
        .some((r) => r.id === complaint.id));

    const path = decisionPath(complaint.id);
    const body = { action: 'hide_listing', reason: 'Порушення правил' };
    await expect(path, reporter, 403, 'POST', body);

    const responses = await Promise.all([
        request(path, moderator, 'POST', body),
        request(path, moderator, 'POST', body),
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await db.listing.findUniqueOrThrow({ where: { id } })).status, 'hidden');
    assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: booking.id } })).status, 'cancelled');
    assert.ok(!(await expect('/listings', reporter, 200)).some((r) => r.id === id));

    const audit = (await expect('/moderation/actions', moderator, 200))
        .filter((r) => r.complaintId === complaint.id);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].moderatorId, moderatorId);
    assert.equal(audit[0].reason, body.reason);
    assert.ok(Number.isFinite(Date.parse(audit[0].createdAt)));
});

test('Dismissing a complaint leaves the listing visible', async () => {
    const id = await listing();
    const complaint = await expect(complaintPath(id), reporter, 201, 'POST', report);
    const result = await expect(decisionPath(complaint.id), moderator, 200, 'POST', {
        action: 'dismiss_complaint', reason: 'Порушення не підтверджено',
    });
    assert.equal(result.status, 'dismissed');
    assert.equal((await db.listing.findUniqueOrThrow({ where: { id } })).status, 'available');
});

test('A temporary block rejects login and existing sessions until it ends', async () => {
    const path = '/moderation/users/' + ownerId + '/block';
    const body = { hours: 1, reason: 'Тестове блокування' };
    await expect(path, reporter, 403, 'POST', body);
    await expect(path, moderator, 400, 'POST', { ...body, hours: 0 });
    await expect('/moderation/users/' + adminId + '/block', moderator, 403, 'POST', body);

    const blocked = await expect(path, moderator, 200, 'POST', body);
    assert.ok(Date.parse(blocked.blockedUntil) > Date.now());
    await expect('/listings', owner, 403);
    await expect('/auth/login', null, 403, 'POST', { email: email(ownerId), password });
    assert.equal(await db.moderationAction.count({
        where: { moderatorId, action: 'block_user' },
    }), 1);

    await db.user.update({
        where: { id: ownerId }, data: { blockedUntil: new Date(Date.now() - 1000) },
    });
    await expect('/listings', owner, 200);
});

test('Only the admin receives aggregate counts without personal data', async () => {
    await expect('/admin/stats', reporter, 403);
    await expect('/admin/stats', moderator, 403);

    const before = await expect('/admin/stats', admin, 200);
    const id = await listing(3);
    const booking = await expect('/listings/' + id + '/reserve', reporter, 201, 'POST');
    await expect('/reservations/' + booking.id + '/transfer', owner, 200, 'POST');

    const after = await expect('/admin/stats', admin, 200);
    assert.deepEqual(after, {
        publishedItems: before.publishedItems + 3,
        transferredItems: before.transferredItems + 3,
    });
});