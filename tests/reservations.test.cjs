const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('../src/server/node_modules/@prisma/client');
const { createApp } = require('../src/server/dist/create-app.js');
const { ReservationsService } = require('../src/server/dist/modules/reservations/reservations.service.js');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.host, '127.0.0.1:5433');
assert.equal(url.pathname, '/ecoshare_test');

const db = new PrismaClient();
const ids = [randomUUID(), randomUUID(), randomUUID()];
const [owner] = ids;
const email = (id) => 'booking-' + id + '@edu.kpi.ua';
let app, base, a, b, c;

before(async () => {
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: 'resident-demo' } });

    await db.user.createMany({ data: ids.map((id) => ({
            id, email: email(id), displayName: 'Booking test', passwordHash, buildingId: 'building-1',
            contact: id === owner ? '@booking_test' : null, active: true,
        })) });

    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();

    [a, b, c] = await Promise.all(ids.map(async (id) => (await expect(
        '/auth/login', null, 200, 'POST', { email: email(id), password: 'EcoShareDemo123!' },
    )).accessToken));
});

after(async () => {
    try {
        await app?.close();
        await db.reservation.deleteMany({ where: { borrowerId: { in: ids } } });
        await db.listing.deleteMany({ where: { ownerId: owner } });
        await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
        await db.$disconnect();
    }
});

function request(path, token, method = 'GET', body) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(base + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

async function expect(path, token, status, method, body) {
    const response = await request(path, token, method, body);
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
}

async function listing() {
    return (await db.listing.create({ data: {
            ownerId: owner, title: 'Річ для бронювання', description: 'Тестове оголошення',
            condition: 'Добрий', categoryId: 'category-tools', buildingId: 'building-1',
        } })).id;
}

const reserve = (id, token) => expect('/listings/' + id + '/reserve', token, 201, 'POST');
const path = (id) => '/reservations/' + id;
const statusOf = async (id) => (await db.listing.findUniqueOrThrow({ where: { id } })).status;

test('One active reservation wins a concurrent request; either side can cancel', async () => {
    const id = await listing();
    const url = '/listings/' + id + '/reserve';

    await expect(url, null, 401, 'POST');
    await expect(url, a, 403, 'POST');

    const results = await Promise.all([request(url, b, 'POST'), request(url, c, 'POST')]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);

    const winner = await results.find((r) => r.status === 201).json();
    assert.ok(Date.parse(winner.expiresAt) - Date.parse(winner.createdAt) > 3_595_000);
    assert.equal(await db.reservation.count({ where: { listingId: id, status: 'active' } }), 1);
    assert.equal(await statusOf(id), 'reserved');

    await expect(path(winner.id) + '/cancel', a, 200, 'POST');

    const second = await reserve(id, b);
    await expect(path(second.id) + '/cancel', b, 200, 'POST');
    assert.equal(await statusOf(id), 'available');
});

test('Only the borrower may see contact or send one message; only the owner may transfer', async () => {
    const id = await listing();
    const r = await reserve(id, b);
    const p = path(r.id);

    await expect(p + '/contact', c, 404);
    await expect(p + '/contact', a, 403);
    assert.deepEqual(await expect(p + '/contact', b, 200), {
        contact: '@booking_test', canSendMessage: true,
    });

    const messages = await Promise.all([
        request(p + '/message', b, 'POST', { text: 'Можу забрати ввечері' }),
        request(p + '/message', b, 'POST', { text: 'Можу забрати ввечері' }),
    ]);
    assert.deepEqual(messages.map((r) => r.status).sort(), [201, 409]);

    const bookings = await expect('/reservations', a, 200);
    assert.equal(bookings.find((row) => row.id === r.id).message.text, 'Можу забрати ввечері');

    const notices = (await expect('/notifications', a, 200)).filter((n) => n.reservationId === r.id);
    assert.deepEqual(notices.map((n) => n.kind).sort(), ['booked', 'message']);
    await expect('/notifications/' + notices[0].id + '/read', c, 404, 'PATCH');
    await expect('/notifications/' + notices[0].id + '/read', a, 200, 'PATCH');

    await expect(p + '/transfer', b, 403, 'POST');
    assert.equal((await expect(p + '/transfer', a, 200, 'POST')).status, 'transferred');
    assert.equal(await statusOf(id), 'transferred');
    assert.ok(!(await expect('/listings', b, 200)).some((l) => l.id === id));
});

test('An expired reservation closes access and releases the listing', async () => {
    const id = await listing();
    const r = await reserve(id, b);
    const now = new Date();

    await db.reservation.update({ where: { id: r.id }, data: { expiresAt: now } });
    await expect(path(r.id) + '/contact', b, 409);

    await app.get(ReservationsService).expireDue(now);

    assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status, 'expired');
    assert.equal(await statusOf(id), 'available');
});

test('Closing a reserved listing cancels the reservation without reopening the listing', async () => {
    const id = await listing();
    const r = await reserve(id, b);

    await expect('/listings/' + id + '/close', a, 200, 'POST');
    await app.get(ReservationsService).expireDue(new Date(Date.now() + 3_601_000));

    assert.equal((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status, 'cancelled');
    assert.equal(await statusOf(id), 'closed');
});

test('CT-RES-05: Missing listings and reservations return 404', async () => {
    const missingId = randomUUID();

    await expect(
        '/listings/' + missingId + '/reserve',
        b,
        404,
        'POST'
    );

    await expect(
        path(missingId) + '/cancel',
        b,
        404,
        'POST'
    );

    await expect(
        path(missingId) + '/transfer',
        a,
        404,
        'POST'
    );

    await expect(
        path(missingId) + '/contact',
        b,
        404
    );

    assert.equal(
        await db.reservation.count({
            where: { listingId: missingId },
        }),
        0
    );
});

test('CT-RES-06: Booking history is private and repeated cancellation is rejected', async () => {
    const id = await listing();
    const reservation = await reserve(id, b);

    const ownerHistory = await expect(
        '/reservations', a, 200
    );

    const borrowerHistory = await expect(
        '/reservations', b, 200
    );

    const strangerHistory = await expect(
        '/reservations', c, 200
    );

    assert.equal(
        ownerHistory.find(
            row => row.id === reservation.id
        )?.role,
        'owner'
    );

    assert.equal(
        borrowerHistory.find(
            row => row.id === reservation.id
        )?.role,
        'borrower'
    );

    assert.ok(
        !strangerHistory.some(
            row => row.id === reservation.id
        )
    );

    await expect(
        path(reservation.id) + '/cancel',
        c,
        404,
        'POST'
    );

    assert.equal(
        await statusOf(id),
        'reserved'
    );

    await expect(
        path(reservation.id) + '/cancel',
        b,
        200,
        'POST'
    );

    const cancelled =
        await db.reservation.findUniqueOrThrow({
            where: { id: reservation.id },
        });

    assert.equal(cancelled.status, 'cancelled');
    assert.ok(cancelled.closedAt);

    await expect(
        path(reservation.id) + '/cancel',
        b,
        409,
        'POST'
    );

    await expect(
        path(reservation.id) + '/transfer',
        a,
        409,
        'POST'
    );

    const unchanged =
        await db.reservation.findUniqueOrThrow({
            where: { id: reservation.id },
        });

    assert.equal(unchanged.status, 'cancelled');

    assert.equal(
        unchanged.closedAt.getTime(),
        cancelled.closedAt.getTime()
    );

    assert.equal(await statusOf(id), 'available');
});

test('CT-RES-07: Expired reservation permits a new active reservation', async () => {
    const id = await listing();
    const previous = await reserve(id, b);

    await db.reservation.update({
        where: { id: previous.id },
        data: {
            expiresAt: new Date(Date.now() - 1000),
        },
    });

    const current = await reserve(id, c);

    assert.notEqual(current.id, previous.id);
    assert.equal(current.status, 'active');

    const expired =
        await db.reservation.findUniqueOrThrow({
            where: { id: previous.id },
        });

    assert.equal(expired.status, 'expired');
    assert.ok(expired.closedAt);

    assert.equal(
        await db.reservation.count({
            where: {
                listingId: id,
                status: 'active',
            },
        }),
        1
    );

    assert.equal(await statusOf(id), 'reserved');

    await expect(
        path(previous.id) + '/contact',
        b,
        409
    );

    await expect(
        path(current.id) + '/contact',
        c,
        200
    );

    await expect(
        path(current.id) + '/cancel',
        c,
        200,
        'POST'
    );

    assert.equal(await statusOf(id), 'available');
});
