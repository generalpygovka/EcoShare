const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, readFile, readdir, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { createApp } = require('../src/server/dist/create-app.js');
const { ListingExpirationService } = require('../src/server/dist/modules/listings/listing-expiration.service.js');
const { PrismaClient } = require('../src/server/node_modules/@prisma/client');

const target = new URL(process.env.DATABASE_URL);
assert.ok(['postgresql:', 'postgres:'].includes(target.protocol));
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.port, '5433');
assert.equal(target.pathname, '/ecoshare_test');

// Small, valid 64×48 images generated for these tests.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAU0lEQVR4nO3PQQ3AIADAQEAHVvGA5IngcVnSU9DOfc/4s6UDXjWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaB96P0BiYDuCt0AAAAASUVORK5CYII=', 'base64');
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDKooorpPjQooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');
const webp = Buffer.from('UklGRkwAAABXRUJQVlA4IEAAAACwAwCdASpAADAAPm02mEkkIyKhIqgAgA2JZwAAD0QCu+QkfWPDAAD+nEef4Mttio//+dg//un/534B79AAAAAA', 'base64');
const day = 24 * 60 * 60 * 1000;
const db = new PrismaClient();
const [ownerId, otherId] = [randomUUID(), randomUUID()];
const phrase = 'Тест оголошення ' + randomUUID();
const fields = {
    title: 'Набір інструментів',
    description: phrase,
    quantity: '2',
    condition: 'Добрий',
    categoryId: 'category-tools',
};

let app;
let base;
let uploadDir;
let ownerToken;
let otherToken;
let expiredAtStartup;

before(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'ecoshare-listings-'));
    process.env.LISTINGS_UPLOAD_DIR = uploadDir;
    const { passwordHash } = await db.user.findUniqueOrThrow({
        where: { id: 'resident-demo' },
        select: { passwordHash: true },
    });

    await db.user.createMany({
        data: [ownerId, otherId].map((id, index) => ({
            id,
            email: 'listing-' + id + '@edu.kpi.ua',
            displayName: index === 0 ? 'Власник тесту' : 'Інший мешканець тесту',
            passwordHash,
            buildingId: index === 0 ? 'building-1' : 'building-2',
            active: true,
        })),
    });

    expiredAtStartup = await fixture({ lastActivityAt: new Date(Date.now() - 31 * day) });
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    ownerToken = await login(ownerId);
    otherToken = await login(otherId);
});

after(async () => {
    try {
        await app?.close();
    } finally {
        try {
            await db.listing.deleteMany({ where: { ownerId: { in: [ownerId, otherId] } } });
            await db.user.deleteMany({ where: { id: { in: [ownerId, otherId] } } });
        } finally {
            await db.$disconnect();
            if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
        }
    }
});

function fixture(changes = {}) {
    return db.listing.create({
        data: {
            ...fields,
            quantity: 2,
            ownerId,
            buildingId: 'building-1',
            ...changes,
        },
    });
}

function form(data, photo) {
    const result = new FormData();
    for (const [key, value] of Object.entries(data)) result.set(key, value);
    if (photo) {
        const [buffer, type = 'image/png'] = photo;
        result.set('photo', new Blob([buffer], { type }), 'file');
    }
    return result;
}

function request(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    const json = body !== undefined && !(body instanceof FormData);
    if (json) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(base + path, { method, headers, body: json ? JSON.stringify(body) : body });
}

async function json(path, options, expected = 200) {
    const res = await request(path, options);
    const body = await res.json();
    assert.equal(res.status, expected, JSON.stringify(body));
    return body;
}

async function login(id) {
    const { accessToken } = await json('/api/auth/login', {
        method: 'POST',
        body: { email: 'listing-' + id + '@edu.kpi.ua', password: 'EcoShareDemo123!' },
    });
    assert.equal(typeof accessToken, 'string');
    return accessToken;
}

function publish(data = fields, photo = [png], token = ownerToken) {
    return json('/api/listings', { method: 'POST', body: form(data, photo), token }, 201);
}

function change(id, action, token = ownerToken, expected = 200) {
    return json('/api/listings/' + id + '/' + action, { method: 'POST', token }, expected);
}

function edit(id, data, photo, token = ownerToken, expected = 200) {
    return json('/api/listings/' + id, { method: 'PATCH', token, body: form(data, photo) }, expected);
}

function search(filters, token = ownerToken, expected = 200) {
    return json('/api/listings?' + new URLSearchParams(filters), { token }, expected);
}

async function fetchPhoto(listing, token, expected) {
    const res = await request(listing.photoUrl, { token });
    assert.equal(res.status, expected);
    return res;
}

test('Listing creation saves JPEG, PNG and WebP with their detected types', async () => {
    for (const [buffer, type] of [[jpeg, 'image/jpeg'], [png, 'image/png'], [webp, 'image/webp']]) {
        const created = await publish(fields, [buffer, 'application/octet-stream']);
        assert.equal(created.status, 'available');
        assert.equal(created.quantity, 2);
        assert.equal(created.condition, 'Добрий');
        assert.equal(created.buildingId, 'building-1');

        const row = await db.listing.findUniqueOrThrow({
            where: { id: created.id },
            include: { photos: true },
        });
        assert.equal(row.ownerId, ownerId);
        assert.equal(row.photos.length, 1);
        assert.equal(row.photos[0].mimeType, type);
        assert.equal(row.photos[0].byteSize, buffer.length);
        assert.deepEqual(await readFile(join(uploadDir, row.photos[0].filePath)), buffer);

        const result = await fetchPhoto(created, otherToken, 200);
        assert.match(result.headers.get('content-type'), new RegExp('^' + type + '$'));
        assert.equal(result.headers.get('cache-control'), 'private, no-store');
        assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
        assert.deepEqual(Buffer.from(await result.arrayBuffer()), buffer);
        assert.equal((await search({ search: phrase })).find(({ id }) => id === created.id)?.photoUrl, created.photoUrl);
    }
});

test('Listing validation rejects invalid fields and missing, unsupported or oversized photos', async () => {
    const countBefore = await db.listing.count({ where: { ownerId } });
    const filesBefore = await readdir(uploadDir);
    for (const [data, photo, expected] of [
        [{ ...fields, title: '  ' }, [png], 400],
        [{ ...fields, description: '' }, [png], 400],
        [{ ...fields, quantity: '0' }, [png], 400],
        [{ ...fields, quantity: '2147483648' }, [png], 400],
        [{ ...fields, categoryId: 'nonexistent' }, [png], 400],
        [{ ...fields, ownerId: otherId }, [png], 400],
        [fields, undefined, 400],
        [fields, [Buffer.from('текст замість фото')], 400],
        [fields, [Buffer.alloc(5 * 1024 * 1024 + 1)], 413],
    ]) {
        await json('/api/listings', {
            method: 'POST', token: ownerToken, body: form(data, photo),
        }, expected);
    }
    assert.equal(await db.listing.count({ where: { ownerId } }), countBefore);
    assert.deepEqual(await readdir(uploadDir), filesBefore);

    const exactSize = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 - png.length)]);
    const atLimit = await publish(fields, [exactSize]);
    const image = await db.listingPhoto.findFirstOrThrow({ where: { listingId: atLimit.id } });
    assert.equal(image.byteSize, 5 * 1024 * 1024);
});

test('Private listing routes and photos require a session; mine only returns the caller’s listings', async () => {
    const own = await publish();
    const their = await publish(fields, [png], otherToken);

    for (const path of ['/api/listings/categories', '/api/listings/mine', own.photoUrl]) {
        assert.equal((await request(path)).status, 401);
    }
    assert.equal((await request('/api/listings', { method: 'POST', body: form(fields, [png]) })).status, 401);
    const directory = await json('/api/listings/categories', { token: ownerToken });
    assert.ok(directory.some(({ id, name }) => id === 'category-tools' && name === 'Інструменти'));
    const mine = await json('/api/listings/mine', { token: ownerToken });
    assert.ok(mine.some(({ id }) => id === own.id));
    assert.ok(!mine.some(({ id }) => id === their.id));
    assert.ok(!mine.some((item) => 'filePath' in item || 'ownerId' in item));
});

test('Only the owner can edit or close a listing, and photo replacement preserves consistent files', async () => {
    const listing = await publish();
    const original = await db.listingPhoto.findFirstOrThrow({ where: { listingId: listing.id } });
    const changed = { ...fields, title: 'Оновлений набір', quantity: '3' };

    await edit(listing.id, changed, [jpeg, 'image/jpeg'], otherToken, 403);
    await change(listing.id, 'close', otherToken, 403);
    const originalRow = await db.listing.findUniqueOrThrow({ where: { id: listing.id } });
    assert.equal(originalRow.title, listing.title);
    assert.equal(originalRow.status, 'available');
    assert.equal((await db.listingPhoto.findFirstOrThrow({ where: { listingId: listing.id } })).id, original.id);

    const textEdit = await edit(listing.id, changed);
    assert.equal(textEdit.title, changed.title);
    assert.equal(textEdit.quantity, 3);
    assert.equal(textEdit.photoUrl, listing.photoUrl);

    await edit(listing.id, { ...changed, title: 'Невдала заміна' }, [Buffer.from('invalid')], ownerToken, 400);
    assert.equal((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).title, changed.title);

    const imageEdit = await edit(listing.id, changed, [webp, 'image/webp']);
    assert.notEqual(imageEdit.photoUrl, listing.photoUrl);
    const imageRows = await db.listingPhoto.findMany({ where: { listingId: listing.id } });
    assert.equal(imageRows.length, 1);
    assert.equal(imageRows[0].mimeType, 'image/webp');
    assert.deepEqual(await readFile(join(uploadDir, imageRows[0].filePath)), webp);
    await assert.rejects(stat(join(uploadDir, original.filePath)), { code: 'ENOENT' });

    const closed = await change(listing.id, 'close');
    assert.equal(closed.status, 'closed');
    assert.ok(!(await search({ search: changed.title })).some(({ id }) => id === listing.id));
    assert.equal((await json('/api/listings/mine', { token: ownerToken })).find(({ id }) => id === listing.id).status, 'closed');
    await fetchPhoto(closed, ownerToken, 200);
    await fetchPhoto(closed, otherToken, 404);
    await change(listing.id, 'renew', ownerToken, 409);
    await change('missing', 'close', ownerToken, 404);
});

test('Feed filters apply together and search treats percent signs as text', async () => {
    const target = await fixture({ title: 'Стан 100% перевірено', status: 'reserved' });
    await fixture({ title: 'Стан 100X перевірено', status: 'reserved' });
    await fixture({ title: target.title, status: 'available' });
    await fixture({ title: target.title, status: 'reserved', buildingId: 'building-2' });
    await fixture({ title: target.title, status: 'reserved', categoryId: 'category-other' });
    const filters = {
        search: '100%',
        categoryId: 'category-tools',
        buildingId: 'building-1',
        dormitory: 'Гуртожиток №1',
        status: 'reserved',
    };
    assert.deepEqual((await search(filters)).map(({ id }) => id), [target.id]);
    assert.deepEqual(await search({ ...filters, dormitory: 'Гуртожиток №2' }), []);
    assert.deepEqual(await search({ ...filters, categoryId: 'nonexistent' }), []);
    await search({ status: 'hidden' }, ownerToken, 400);
    await json('/api/listings?buildingId=building-1&buildingId=building-2', { token: ownerToken }, 400);
});

test('Inactive listings expire on startup and on a later sweep, and only the owner can renew', async () => {
    const state = async (id) => (await db.listing.findUniqueOrThrow({ where: { id } })).status;
    assert.equal(await state(expiredAtStartup.id), 'expired');

    const now = new Date();
    const old = new Date(now.getTime() - 31 * day);
    const stale = await fixture({ lastActivityAt: old });
    const boundary = await fixture({ lastActivityAt: new Date(now.getTime() - 30 * day) });
    const reserved = await fixture({ lastActivityAt: old, status: 'reserved' });
    const sweep = app.get(ListingExpirationService);
    await sweep.expireStale(now);
    assert.equal(await state(stale.id), 'expired');
    assert.equal(await state(boundary.id), 'available');
    assert.equal(await state(reserved.id), 'reserved');

    assert.ok(!(await search({ search: phrase })).some(({ id }) => id === stale.id));
    await change(stale.id, 'renew', otherToken, 403);
    const renewed = await change(stale.id, 'renew');
    assert.equal(renewed.status, 'available');
    const fresh = await db.listing.findUniqueOrThrow({ where: { id: stale.id } });
    assert.ok(fresh.lastActivityAt >= now);
    assert.ok((await search({ search: phrase })).some(({ id }) => id === stale.id));
});


test('CT-LIST-07: Listing boundaries are validated and rejected edits preserve stored data', async () => {
    const created = await publish({
        ...fields,
        title: 'ABC',
        description: 'A',
        quantity: '1',
    });

    assert.equal(created.title, 'ABC');
    assert.equal(created.quantity, 1);

    const validUpdate = {
        ...fields,
        title: 'A'.repeat(80),
        description: 'B'.repeat(2000),
        quantity: '2',
    };

    await edit(created.id, validUpdate);

    const before = await db.listing.findUniqueOrThrow({
        where: { id: created.id },
        include: { photos: true },
    });

    assert.equal(before.title.length, 80);
    assert.equal(before.description.length, 2000);
    assert.equal(before.quantity, 2);
    assert.equal(before.photos.length, 1);

    const filesBefore = (await readdir(uploadDir)).sort();

    const invalidUpdates = [
        { title: 'AB' },
        { title: 'A'.repeat(81) },
        { description: 'B'.repeat(2001) },
        { quantity: '0' },
        { quantity: '1.5' },
    ];

    for (const invalid of invalidUpdates) {
        await edit(
            created.id,
            {
                ...validUpdate,
                ...invalid,
            },
            undefined,
            ownerToken,
            400
        );
    }

    const after = await db.listing.findUniqueOrThrow({
        where: { id: created.id },
        include: { photos: true },
    });

    assert.equal(after.title, before.title);
    assert.equal(after.description, before.description);
    assert.equal(after.quantity, before.quantity);
    assert.equal(after.status, before.status);

    assert.equal(
        after.photos[0].id,
        before.photos[0].id
    );

    assert.equal(
        after.photos[0].filePath,
        before.photos[0].filePath
    );

    assert.deepEqual(
        (await readdir(uploadDir)).sort(),
        filesBefore
    );
});

test('CT-LIST-08: Search treats underscores as literal characters', async () => {
    const marker = 'QA-' + randomUUID();

    const expected = await fixture({
        title: marker + '_test',
        status: 'available',
    });

    await fixture({
        title: marker + 'Xtest',
        status: 'available',
    });

    const result = await search({
        search: marker + '_test',
    });

    assert.deepEqual(
        result.map(item => item.id),
        [expected.id]
    );
});
