
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const { createApp } = require(
    path.join(__dirname, '..', 'src', 'server', 'dist', 'create-app.js')
);

const { PrismaClient } = require(
    path.join(__dirname, '..', 'src/server/node_modules/@prisma/client')
);

const { AUTH_USERS } = require(
    path.join(
        __dirname,
        '..',
        'src/server/dist/modules/auth-users/auth.contract.js'
    )
);

assert.ok(process.env.DATABASE_URL);

const databaseUrl = new URL(process.env.DATABASE_URL);

assert.equal(databaseUrl.hostname, '127.0.0.1');
assert.equal(databaseUrl.port, '5433');
assert.equal(databaseUrl.pathname, '/ecoshare_test');

const db = new PrismaClient();

let app;
let base;
let feedToken;

before(async () => {
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    const response = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'demo@edu.kpi.ua', password: 'EcoShareDemo123!' }),
    });
    assert.equal(response.status, 200);
    feedToken = (await response.json()).accessToken;
    assert.equal(typeof feedToken, 'string');
});

after(async () => {
    try {
        if (app && feedToken) {
            const response = await fetch(`${base}/api/auth/logout`, {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + feedToken },
            });
            assert.equal(response.status, 200);
        }
    } finally {
        try {
            if (app) await app.close();
        } finally {
            await db.$disconnect();
        }
    }
});

function fetchFeed(url) {
    return fetch(url, { headers: { Authorization: 'Bearer ' + feedToken } });
}

test('Health endpoint returns OK', async () => {
    const response = await fetch(`${base}/api/health`);
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.status, 'ok');
    assert.equal(data.project, 'EcoShare');
    assert.equal(data.database, 'ok');
    assert.equal(data.storage, 'postgresql');
});

test('Listings API returns visible listings', async () => {
    const response = await fetchFeed(`${base}/api/listings`);
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.length, 2);

    assert.deepEqual(
        data.map(item => item.status),
        ['available', 'available']
    );
});

test('Search is case insensitive', async () => {
    const response = await fetchFeed(
        `${base}/api/listings?search=${encodeURIComponent('ДРИЛЬ')}`
    );

    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.length, 1);
    assert.equal(data[0].title, 'Дриль Bosch');
});

test('Listings expose only public fields', async () => {
    const response = await fetchFeed(`${base}/api/listings`);
    const data = await response.json();

    const expectedFields = [
        'category',
        'description',
        'dormitory',
        'id',
        'ownerName',
        'photoUrl',
        'status',
        'title'
    ];

    assert.deepEqual(
        Object.keys(data[0]).sort(),
        expectedFields
    );
});

test('Demo user does not expose private data', async () => {
    const response = await fetch(`${base}/api/users/demo`);
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.displayName, 'Демо мешканець');

    assert.equal('email' in data, false);
    assert.equal('contact' in data, false);
});

test('Repeated search parameter returns 400', async () => {
    const response = await fetchFeed(
        `${base}/api/listings?search=one&search=two`
    );

    assert.equal(response.status, 400);
});

async function withListingFixture(run) {
    const marker = randomUUID();
    const userId = 'test-user-' + marker;
    const listingId = 'test-listing-' + marker;

    try {
        await db.user.create({
            data: {
                id: userId,
                email: marker + '@example.test',
                displayName: 'Автор із PostgreSQL',
                passwordHash: 'unused-test-fixture',
                buildingId: 'building-1',
                contact: '@private_fixture',
                active: true
            }
        });

        await db.listing.create({
            data: {
                id: listingId,
                title: 'Тестова річ',
                description: marker,
                ownerId: userId,
                categoryId: 'category-tools',
                buildingId: 'building-1',
                condition: 'Добрий',
                status: 'available'
            }
        });

        await run({ marker, userId, listingId });
    } finally {
        await db.listing.deleteMany({
            where: { id: listingId }
        });

        await db.user.deleteMany({
            where: { id: userId }
        });
    }
}

async function searchFeed(marker) {
    const response = await fetchFeed(
        base + '/api/listings?search=' + encodeURIComponent(marker)
    );

    assert.equal(response.status, 200);

    return response.json();
}

test('Listings return changes made in PostgreSQL', async () => {
    await withListingFixture(async ({ marker, userId, listingId }) => {
        const [initial] = await searchFeed(marker);

        assert.equal(initial?.id, listingId);
        assert.equal(initial?.ownerName, 'Автор із PostgreSQL');

        await db.listing.update({
            where: { id: listingId },
            data: { title: 'Оновлена тестова річ' }
        });

        await db.user.update({
            where: { id: userId },
            data: { displayName: 'Оновлений автор' }
        });

        const [updated] = await searchFeed(marker);

        assert.equal(updated?.title, 'Оновлена тестова річ');
        assert.equal(updated?.ownerName, 'Оновлений автор');
    });
});

test('Listings hide non-public statuses in PostgreSQL', async () => {
    await withListingFixture(async ({ marker, listingId }) => {
        assert.equal((await searchFeed(marker)).length, 1);

        for (const status of [
            'draft',
            'hidden',
            'closed',
            'expired',
            'transferred'
        ]) {
            await db.listing.update({
                where: { id: listingId },
                data: { status }
            });

            assert.deepEqual(
                await searchFeed(marker),
                [],
                status
            );
        }
    });
});

test('Auth/Users returns only public fields from PostgreSQL', async () => {
    await withListingFixture(async ({ userId }) => {
        const users = app.get(AUTH_USERS);

        const expected = {
            id: userId,
            displayName: 'Автор із PostgreSQL',
            dormitory: 'Гуртожиток №1'
        };

        assert.deepEqual(
            await users.findPublicById(userId),
            expected
        );

        assert.deepEqual(
            await users.findPublicByIds([userId, userId]),
            [expected]
        );

        assert.equal(
            await users.findPublicById('missing-' + randomUUID()),
            undefined
        );
    });
});
