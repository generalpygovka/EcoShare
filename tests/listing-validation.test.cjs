const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    listingWriteInput,
    listingFeedInput,
    MAX_LISTING_QUANTITY,
} = require('../src/server/dist/modules/listings/listing-write.input.js');

const validInput = {
    title: 'Test listing',
    description: 'Test description',
    quantity: '1',
    condition: 'Good',
    categoryId: 'category-1',
};

function isBadRequest(error) {
    return error.getStatus?.() === 400;
}

test('UT-LIST-01: Listing accepts valid data and converts quantity', () => {
    const result = listingWriteInput(validInput);

    assert.equal(result.title, 'Test listing');
    assert.equal(result.quantity, 1);
    assert.equal(result.categoryId, 'category-1');
});

test('UT-LIST-02: Listing title minimum length boundary', () => {
    assert.throws(
        () => listingWriteInput({
            ...validInput,
            title: 'ab',
        }),
        isBadRequest
    );

    assert.equal(
        listingWriteInput({
            ...validInput,
            title: 'abc',
        }).title,
        'abc'
    );
});

test('UT-LIST-03: Listing title maximum length boundary', () => {
    assert.equal(
        listingWriteInput({
            ...validInput,
            title: 'a'.repeat(80),
        }).title.length,
        80
    );

    assert.throws(
        () => listingWriteInput({
            ...validInput,
            title: 'a'.repeat(81),
        }),
        isBadRequest
    );
});

test('UT-LIST-04: Listing description length boundaries', () => {
    for (const length of [1, 2000]) {
        const result = listingWriteInput({
            ...validInput,
            description: 'a'.repeat(length),
        });

        assert.equal(result.description.length, length);
    }

    for (const length of [0, 2001]) {
        assert.throws(
            () => listingWriteInput({
                ...validInput,
                description: 'a'.repeat(length),
            }),
            isBadRequest
        );
    }
});

test('UT-LIST-05: Listing quantity accepts valid boundaries', () => {
    for (const value of [1, MAX_LISTING_QUANTITY]) {
        const result = listingWriteInput({
            ...validInput,
            quantity: String(value),
        });

        assert.equal(result.quantity, value);
    }
});

test('UT-LIST-06: Listing rejects invalid quantity values', () => {
    const invalidQuantities = [
        '0',
        '-1',
        '1.5',
        'abc',
        '',
        '01',
        '1e3',
        String(MAX_LISTING_QUANTITY + 1),
        null,
    ];

    for (const quantity of invalidQuantities) {
        assert.throws(
            () => listingWriteInput({
                ...validInput,
                quantity,
            }),
            isBadRequest
        );
    }
});

test('UT-LIST-07: Listing rejects restricted input fields', () => {
    for (const extra of [
        { ownerId: 'another-user' },
        { status: 'hidden' },
        { id: 'custom-id' },
    ]) {
        assert.throws(
            () => listingWriteInput({
                ...validInput,
                ...extra,
            }),
            isBadRequest
        );
    }
});

test('UT-LIST-08: Feed accepts and normalizes valid filters', () => {
    const result = listingFeedInput({
        search: ' drill ',
        categoryId: ' category-1 ',
        status: 'available',
    });

    assert.equal(result.search, 'drill');
    assert.equal(result.filters.categoryId, 'category-1');
    assert.equal(result.filters.status, 'available');
});

test('UT-LIST-09: Feed rejects invalid and non-public statuses', () => {
    for (const status of [
        'hidden',
        'closed',
        'expired',
        'transferred',
        'unknown',
    ]) {
        assert.throws(
            () => listingFeedInput({ status }),
            isBadRequest
        );
    }
});

test('UT-LIST-10: Feed rejects invalid search parameters', () => {
    const invalidInputs = [
        { search: ['drill', 'book'] },
        { search: 'a'.repeat(201) },
        { unsupportedFilter: 'value' },
    ];

    for (const input of invalidInputs) {
        assert.throws(
            () => listingFeedInput(input),
            isBadRequest
        );
    }
});
