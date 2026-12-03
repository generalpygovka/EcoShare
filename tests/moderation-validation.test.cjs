const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    requiredText,
} = require('../src/server/dist/modules/moderation/moderation-input.js');

const {
    requireRole,
} = require('../src/server/dist/modules/auth-users/require-role.js');

function isBadRequest(error) {
    return error.getStatus?.() === 400;
}

function isForbidden(error) {
    return error.getStatus?.() === 403;
}

test('UT-MOD-01: Moderation normalizes comment text', () => {
    assert.equal(
        requiredText(' Test comment ', 'Comment'),
        'Test comment'
    );
});

test('UT-MOD-02: Moderation rejects empty or invalid comments', () => {
    for (const value of ['', '   ', null, undefined, 123]) {
        assert.throws(
            () => requiredText(value, 'Comment'),
            isBadRequest
        );
    }
});

test('UT-MOD-03: Moderation comment maximum length boundary', () => {
    assert.equal(
        requiredText('a'.repeat(500), 'Comment').length,
        500
    );

    assert.throws(
        () => requiredText('a'.repeat(501), 'Comment'),
        isBadRequest
    );
});

test('UT-MOD-04: Role validation permits required role', () => {
    for (const role of ['resident', 'moderator', 'admin']) {
        assert.doesNotThrow(() => {
            requireRole({ auth: { role } }, role);
        });
    }
});

test('UT-MOD-05: Resident cannot access moderation operations', () => {
    assert.throws(
        () => requireRole(
            { auth: { role: 'resident' } },
            'moderator'
        ),
        isForbidden
    );
});

test('UT-MOD-06: Non-admin roles cannot access admin operations', () => {
    for (const role of ['resident', 'moderator']) {
        assert.throws(
            () => requireRole(
                { auth: { role } },
                'admin'
            ),
            isForbidden
        );
    }
});
