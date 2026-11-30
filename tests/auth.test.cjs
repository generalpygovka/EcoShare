
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createApp } = require('../src/server/dist/create-app.js');
const { PrismaClient } = require('../src/server/node_modules/@prisma/client');

assert.ok(process.env.DATABASE_URL);

const databaseUrl = new URL(process.env.DATABASE_URL);

assert.ok(['postgresql:', 'postgres:'].includes(databaseUrl.protocol));
assert.equal(databaseUrl.hostname, '127.0.0.1');
assert.equal(databaseUrl.port, '5433');
assert.equal(databaseUrl.pathname, '/ecoshare_test');

const db = new PrismaClient();

let app;
let base;

before(async () => {
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
});

after(async () => {
    try {
        if (app) await app.close();
    } finally {
        await db.$disconnect();
    }
});

async function call(path, method = 'GET', body, token) {
    const headers = {};

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    if (token) {
        headers.Authorization = 'Bearer ' + token;
    }

    const response = await fetch(base + '/api/' + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    return {
        status: response.status,
        data: response.status === 204 ? null : await response.json(),
    };
}

async function withAccount(check) {
    const credentials = {
        email: 'auth-' + randomUUID() + '@edu.kpi.ua',
        password: 'TestEcoShare42!',
    };

    const details = {
        ...credentials,
        displayName: 'Тестовий студент',
        buildingId: 'building-1',
    };

    const code = {
        email: credentials.email,
        code: process.env.AUTH_ACTIVATION_CODE,
    };

    try {
        await check(credentials, details, code);
    } finally {
        await db.user.deleteMany({
            where: { email: credentials.email }
        });
    }
}

test('Registration validates input and stores an inactive resident', async () => {
    await withAccount(async ({ email }, details) => {
        const building = await db.building.findUnique({
            where: { id: details.buildingId }
        });

        assert.ok(building);

        for (const invalid of [
            { ...details, email: 'invalid-email' },
            { ...details, email: email.replace('@edu.kpi.ua', '@gmail.com') },
            { ...details, email: email.replace('@edu.kpi.ua', '@evil-kpi.ua') },
            { ...details, email: email.replace('@edu.kpi.ua', '@kpi.ua.attacker.test') },
            { ...details, email: email.replace('@edu.kpi.ua', '@edu.kpi.ua.attacker.test') },
            { ...details, role: 'admin' },
            { ...details, buildingId: 'not-found' },
            { ...details, password: '🔒'.repeat(19) },
        ]) {
            const response = await call(
                'auth/register', 'POST', invalid
            );

            assert.equal(response.status, 400);
        }

        const registration = await call(
            'auth/register', 'POST', details
        );

        assert.equal(registration.status, 201);
        assert.equal(registration.data.email, email);
        assert.equal(registration.data.activationRequired, true);

        assert.equal(
            (await call('auth/register', 'POST', details)).status,
            409
        );

        const row = await db.user.findUniqueOrThrow({
            where: { email }
        });

        assert.equal(row.active, false);
        assert.equal(row.role, 'resident');
        assert.match(row.passwordHash, /^\$2[aby]\$/);
        assert.notEqual(row.passwordHash, details.password);
    });
});

test('Activation, login, editing own profile and logout', async () => {
    await withAccount(async (credentials, details, code) => {
        assert.equal(
            (await call('auth/register', 'POST', details)).status,
            201
        );

        for (const invalidCode of ['123', '12345', '12345678', 1234]) {
            const response = await call('auth/activate', 'POST', { ...code, code: invalidCode });
            assert.equal(response.status, 400);
        }
        assert.equal((await db.user.findUniqueOrThrow({ where: { email: credentials.email } })).activationAttempts, 0);

        assert.equal(
            (await call('auth/login', 'POST', credentials)).status,
            403
        );

        assert.equal(
            (await call('auth/activate', 'POST', {
                ...code,
                code: '0000'
            })).status,
            400
        );

        assert.equal(
            (await call('auth/activate', 'POST', code)).status,
            200
        );

        const login = await call(
            'auth/login', 'POST', credentials
        );

        assert.equal(login.status, 200);

        const token = login.data.accessToken;

        assert.equal(typeof token, 'string');
        assert.equal(login.data.tokenType, 'Bearer');

        assert.equal(
            (await call('users/me')).status,
            401
        );

        assert.equal(
            (await call(
                'users/me', 'GET', undefined, 'invalid-token'
            )).status,
            401
        );

        const me = await call(
            'users/me', 'GET', undefined, token
        );

        assert.equal(me.status, 200);
        assert.equal(me.data.email, credentials.email);
        assert.equal('passwordHash' in me.data, false);
        assert.equal('activationCodeHash' in me.data, false);
        assert.equal('sessions' in me.data, false);

        const saved = await call(
            'users/me',
            'PATCH',
            {
                displayName: 'Нове ім’я',
                buildingId: 'building-2',
                contact: '@test',
                notificationsEnabled: false,
            },
            token
        );

        assert.equal(saved.status, 200);
        assert.equal(saved.data.displayName, 'Нове ім’я');
        assert.equal(saved.data.buildingId, 'building-2');
        assert.equal(saved.data.contact, '@test');
        assert.equal(saved.data.notificationsEnabled, false);

        assert.equal(
            (await call(
                'users/me', 'PATCH', { role: 'admin' }, token
            )).status,
            400
        );

        const logout = await call(
            'auth/logout', 'POST', undefined, token
        );

        assert.equal(logout.status, 200);
        assert.equal(logout.data.message, 'Вихід виконано');

        assert.equal(
            (await call('users/me', 'GET', undefined, token)).status,
            401
        );
    });
});

test('Logging out revokes feed access only for the session that ended', async () => {
    const credentials = { email: 'demo@edu.kpi.ua', password: 'EcoShareDemo123!' };
    const liveTokens = new Set();

    try {
        assert.equal((await call('listings')).status, 401);

        for (let i = 0; i < 2; i++) {
            const login = await call('auth/login', 'POST', credentials);
            assert.equal(login.status, 200);
            assert.equal(typeof login.data.accessToken, 'string');
            liveTokens.add(login.data.accessToken);
        }

        const [first, second] = liveTokens;
        assert.equal(liveTokens.size, 2);
        assert.equal((await call('listings?search=дриль', 'GET', undefined, first)).status, 200);
        assert.equal((await call('auth/logout', 'POST', undefined, first)).status, 200);
        liveTokens.delete(first);
        assert.equal((await call('listings', 'GET', undefined, first)).status, 401);
        assert.equal((await call('listings', 'GET', undefined, second)).status, 200);
    } finally {
        for (const token of liveTokens) {
            await call('auth/logout', 'POST', undefined, token);
        }
    }
});

test('Expired or exhausted activation requires a fresh request', async () => {
    await withAccount(async (credentials, details, code) => {
        assert.equal(
            (await call('auth/register', 'POST', details)).status,
            201
        );

        const where = { email: credentials.email };

        await db.user.update({
            where,
            data: {
                activationExpiresAt: new Date(0)
            }
        });

        assert.equal(
            (await call('auth/activate', 'POST', code)).status,
            400
        );

        assert.equal(
            (await call('auth/resend-activation', 'POST', {
                email: credentials.email
            })).status,
            200
        );

        await db.user.update({
            where,
            data: {
                activationAttempts: 4
            }
        });

        assert.equal(
            (await call('auth/activate', 'POST', {
                ...code,
                code: '0000'
            })).status,
            400
        );

        assert.equal(
            (await call('auth/activate', 'POST', code)).status,
            429
        );

        assert.equal(
            (await call('auth/resend-activation', 'POST', {
                email: credentials.email
            })).status,
            200
        );

        const pending = await db.user.findUniqueOrThrow({
            where
        });

        assert.equal(pending.activationAttempts, 5);

        await db.user.update({
            where,
            data: {
                activationExpiresAt: new Date(0)
            }
        });

        assert.equal(
            (await call('auth/resend-activation', 'POST', {
                email: credentials.email
            })).status,
            200
        );

        const renewed = await db.user.findUniqueOrThrow({
            where
        });

        assert.equal(renewed.activationAttempts, 0);

        assert.equal(
            (await call('auth/activate', 'POST', code)).status,
            200
        );
    });
});

test('Password attempt limit and blocking of an active session', async () => {
    await withAccount(async (credentials, details, code) => {
        assert.equal(
            (await call('auth/register', 'POST', details)).status,
            201
        );

        assert.equal(
            (await call('auth/activate', 'POST', code)).status,
            200
        );

        const where = { email: credentials.email };

        await db.user.update({
            where,
            data: {
                failedLoginAttempts: 4
            }
        });

        assert.equal(
            (await call('auth/login', 'POST', {
                ...credentials,
                password: 'WrongPass42!',
            })).status,
            401
        );

        assert.equal(
            (await call('auth/login', 'POST', credentials)).status,
            429
        );

        await db.user.update({
            where,
            data: {
                loginLockedUntil: new Date(0)
            }
        });

        const login = await call(
            'auth/login', 'POST', credentials
        );

        assert.equal(login.status, 200);

        const row = await db.user.findUniqueOrThrow({
            where
        });

        assert.equal(row.failedLoginAttempts, 0);

        await db.user.update({
            where,
            data: {
                blockedUntil: new Date(Date.now() + 60_000)
            }
        });

        assert.equal(
            (await call(
                'users/me',
                'GET',
                undefined,
                login.data.accessToken
            )).status,
            403
        );
    });
});
