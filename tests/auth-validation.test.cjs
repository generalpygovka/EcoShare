const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    registrationInput,
    loginInput,
    activationInput,
    profileInput,
} = require('../src/server/dist/modules/auth-users/auth.input.js');

const validInput = {
    email: 'student@edu.kpi.ua',
    password: 'Password123!',
    displayName: 'Test Student',
    buildingId: 'building-1',
};

function isBadRequest(error) {
    return error.getStatus?.() === 400;
}

test('UT-AUTH-01: Registration normalizes email and display name', () => {
    const result = registrationInput({
        ...validInput,
        email: ' STUDENT@EDU.KPI.UA ',
        displayName: ' Test Student ',
    });

    assert.equal(result.email, 'student@edu.kpi.ua');
    assert.equal(result.displayName, 'Test Student');
});

test('UT-AUTH-02: Registration rejects unauthorized email domains', () => {
    const invalidEmails = [
        'student@gmail.com',
        'student@fakekpi.ua',
        'student@kpi.ua.example.com',
        'invalid-email',
    ];

    for (const email of invalidEmails) {
        assert.throws(
            () => registrationInput({ ...validInput, email }),
            isBadRequest
        );
    }
});

test('UT-AUTH-03: Password minimum length boundary', () => {
    assert.throws(
        () => registrationInput({
            ...validInput,
            password: '1234567',
        }),
        isBadRequest
    );

    const result = registrationInput({
        ...validInput,
        password: '12345678',
    });

    assert.equal(result.password, '12345678');
});

test('UT-AUTH-04: Password maximum byte length boundary', () => {
    const result = registrationInput({
        ...validInput,
        password: 'a'.repeat(72),
    });

    assert.equal(result.password.length, 72);

    assert.throws(
        () => registrationInput({
            ...validInput,
            password: 'a'.repeat(73),
        }),
        isBadRequest
    );
});

test('UT-AUTH-05: Password validation accounts for UTF-8 bytes', () => {
    const validPassword = 'а'.repeat(36);
    const invalidPassword = 'а'.repeat(37);

    assert.equal(Buffer.byteLength(validPassword, 'utf8'), 72);
    assert.equal(Buffer.byteLength(invalidPassword, 'utf8'), 74);

    assert.equal(
        registrationInput({
            ...validInput,
            password: validPassword,
        }).password,
        validPassword
    );

    assert.throws(
        () => registrationInput({
            ...validInput,
            password: invalidPassword,
        }),
        isBadRequest
    );
});

test('UT-AUTH-06: Registration rejects invalid request bodies', () => {
    for (const body of [null, undefined, [], 'invalid']) {
        assert.throws(
            () => registrationInput(body),
            isBadRequest
        );
    }
});

test('UT-AUTH-07: Registration rejects unauthorized role field', () => {
    assert.throws(
        () => registrationInput({
            ...validInput,
            role: 'admin',
        }),
        isBadRequest
    );
});

test('UT-AUTH-08: Login normalizes email without changing password', () => {
    const result = loginInput({
        email: ' STUDENT@EDU.KPI.UA ',
        password: 'Password123!',
    });

    assert.deepEqual(result, {
        email: 'student@edu.kpi.ua',
        password: 'Password123!',
    });
});

test('UT-AUTH-09: Activation accepts four-digit code', () => {
    const result = activationInput({
        email: validInput.email,
        code: '0123',
    });

    assert.equal(result.code, '0123');
});

test('UT-AUTH-10: Activation rejects invalid code formats', () => {
    const invalidCodes = ['123', '12345', 'abcd', 1234, null];

    for (const code of invalidCodes) {
        assert.throws(
            () => activationInput({
                email: validInput.email,
                code,
            }),
            isBadRequest
        );
    }
});

test('UT-AUTH-11: Profile accepts boolean notification settings', () => {
    for (const value of [true, false]) {
        assert.deepEqual(
            profileInput({ notificationsEnabled: value }),
            { notificationsEnabled: value }
        );
    }

    assert.throws(
        () => profileInput({ notificationsEnabled: 'true' }),
        isBadRequest
    );
});

test('UT-AUTH-12: Profile rejects empty updates and restricted fields', () => {
    const invalidInputs = [
        {},
        { role: 'admin' },
        { email: 'other@edu.kpi.ua' },
        { active: true },
    ];

    for (const input of invalidInputs) {
        assert.throws(
            () => profileInput(input),
            isBadRequest
        );
    }
});
