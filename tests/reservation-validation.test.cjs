const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    ReservationsService,
} = require('../src/server/dist/modules/reservations/reservations.service.js');

const OWNER = 'owner-1';
const BORROWER = 'borrower-1';
const STRANGER = 'stranger-1';
const LISTING = 'listing-1';
const BOOKING = 'booking-1';

function booking(overrides = {}) {
    return {
        id: BOOKING,
        listingId: LISTING,
        borrowerId: BORROWER,
        status: 'active',
        createdAt: new Date('2026-01-01'),
        expiresAt: new Date('2100-01-01'),
        closedAt: null,
        message: null,
        listing: {
            ownerId: OWNER,
            title: 'Test listing',
            status: 'reserved',
        },
        ...overrides,
    };
}

function fixture(t, options = {}) {
    const b = booking({
        ...options.booking,
    });

    const listing = {
        id: LISTING,
        ownerId: OWNER,
        status: options.listingStatus ?? 'reserved',
    };

    const tx = {
        $queryRaw: t.mock.fn(async () =>
            options.listingExists === false ? [] : [listing]
        ),

        listing: {
            updateMany: t.mock.fn(async () => ({
                count: options.updatedCount ?? 1,
            })),
        },

        reservation: {
            findFirst: t.mock.fn(async () =>
                options.previous ?? null
            ),

            findUnique: t.mock.fn(async () =>
                options.bookingExists === false
                    ? null
                    : { listingId: LISTING }
            ),

            findUniqueOrThrow: t.mock.fn(async () => b),

            create: t.mock.fn(async ({ data }) =>
                booking(data)
            ),

            update: t.mock.fn(async ({ where, data }) => ({
                ...b,
                id: where.id,
                ...data,
            })),
        },
    };

    const db = {
        $transaction: t.mock.fn(async (callback) =>
            callback(tx)
        ),

        reservation: {
            findMany: t.mock.fn(async () =>
                options.due ?? []
            ),
        },
    };

    const notifications = {
        record: t.mock.fn(async () => undefined),
    };

    const service = new ReservationsService(
        db,
        notifications
    );

    return {
        service,
        db,
        tx,
        notifications,
    };
}

function hasStatus(status) {
    return error => error.getStatus?.() === status;
}

function assertNoWrites(tx, notifications) {
    assert.equal(tx.listing.updateMany.mock.callCount(), 0);
    assert.equal(tx.reservation.create.mock.callCount(), 0);
    assert.equal(tx.reservation.update.mock.callCount(), 0);
    assert.equal(notifications.record.mock.callCount(), 0);
}

test('UT-RES-01: Available listing can be reserved', async t => {
    const { service, tx, notifications } = fixture(t, {
        listingStatus: 'available',
    });

    const result = await service.reserve(LISTING, BORROWER);

    assert.equal(result.status, 'active');
    assert.equal(result.role, 'borrower');
    assert.equal(result.listingId, LISTING);

    const change =
        tx.listing.updateMany.mock.calls[0].arguments[0];

    assert.deepEqual(change.where, {
        id: LISTING,
        status: 'available',
    });

    assert.equal(change.data.status, 'reserved');

    const created =
        tx.reservation.create.mock.calls[0].arguments[0].data;

    assert.equal(created.borrowerId, BORROWER);

    assert.equal(
        created.expiresAt.getTime() -
        change.data.lastActivityAt.getTime(),
        3600000
    );

    assert.deepEqual(
        notifications.record.mock.calls[0].arguments[1],
        {
            recipientId: OWNER,
            reservationId: BOOKING,
            kind: 'booked',
        }
    );
});

test('UT-RES-02: Owner cannot reserve own listing', async t => {
    const { service, tx, notifications } = fixture(t, {
        listingStatus: 'available',
    });

    await assert.rejects(
        service.reserve(LISTING, OWNER),
        hasStatus(403)
    );

    assertNoWrites(tx, notifications);
});

test('UT-RES-03: Missing listing returns NotFound', async t => {
    const { service, tx, notifications } = fixture(t, {
        listingExists: false,
    });

    await assert.rejects(
        service.reserve(LISTING, BORROWER),
        hasStatus(404)
    );

    assertNoWrites(tx, notifications);
});

test('UT-RES-04: Unavailable listing cannot be reserved', async t => {
    const { service, tx, notifications } = fixture(t, {
        listingStatus: 'reserved',
        updatedCount: 0,
        previous: booking(),
    });

    await assert.rejects(
        service.reserve(LISTING, BORROWER),
        hasStatus(409)
    );

    assert.equal(tx.reservation.create.mock.callCount(), 0);
    assert.equal(tx.reservation.update.mock.callCount(), 0);
    assert.equal(notifications.record.mock.callCount(), 0);
});

test('UT-RES-05: Expired reservation allows a new booking', async t => {
    const previous = booking({
        id: 'old-booking',
        expiresAt: new Date('2000-01-01'),
    });

    const { service, tx, notifications } = fixture(t, {
        previous,
    });

    const result = await service.reserve(LISTING, BORROWER);

    const statuses = tx.listing.updateMany.mock.calls.map(
        call => call.arguments[0].data.status
    );

    assert.deepEqual(statuses, ['available', 'reserved']);

    const expired =
        tx.reservation.update.mock.calls[0].arguments[0];

    assert.equal(expired.where.id, 'old-booking');
    assert.equal(expired.data.status, 'expired');
    assert.equal(result.status, 'active');

    assert.deepEqual(
        notifications.record.mock.calls.map(
            call => call.arguments[1].kind
        ),
        ['expired', 'expired', 'booked']
    );
});

test('UT-RES-06: Either participant can cancel booking', async t => {
    for (const actor of [OWNER, BORROWER]) {
        const { service, tx, notifications } = fixture(t);

        const result = await service.cancel(BOOKING, actor);

        assert.equal(result.status, 'cancelled');

        assert.equal(
            tx.listing.updateMany.mock.calls[0]
                .arguments[0].data.status,
            'available'
        );

        assert.equal(
            tx.reservation.update.mock.calls[0]
                .arguments[0].data.status,
            'cancelled'
        );

        const recipient =
            actor === OWNER ? BORROWER : OWNER;

        assert.deepEqual(
            notifications.record.mock.calls[0].arguments[1],
            {
                recipientId: recipient,
                reservationId: BOOKING,
                kind: 'cancelled',
            }
        );
    }
});

test('UT-RES-07: Owner can confirm item transfer', async t => {
    const { service, tx, notifications } = fixture(t);

    const result = await service.transfer(BOOKING, OWNER);

    assert.equal(result.status, 'transferred');
    assert.equal(result.role, 'owner');

    assert.equal(
        tx.listing.updateMany.mock.calls[0]
            .arguments[0].data.status,
        'transferred'
    );

    assert.equal(
        tx.reservation.update.mock.calls[0]
            .arguments[0].data.status,
        'transferred'
    );

    assert.deepEqual(
        notifications.record.mock.calls[0].arguments[1],
        {
            recipientId: BORROWER,
            reservationId: BOOKING,
            kind: 'transferred',
        }
    );
});

test('UT-RES-08: Borrower cannot confirm item transfer', async t => {
    const { service, tx, notifications } = fixture(t);

    await assert.rejects(
        service.transfer(BOOKING, BORROWER),
        hasStatus(403)
    );

    assertNoWrites(tx, notifications);
});

test('UT-RES-09: Stranger cannot access another booking', async t => {
    const { service, tx, notifications } = fixture(t);

    await assert.rejects(
        service.cancel(BOOKING, STRANGER),
        hasStatus(404)
    );

    await assert.rejects(
        service.transfer(BOOKING, STRANGER),
        hasStatus(404)
    );

    assertNoWrites(tx, notifications);
});

test('UT-RES-10: Inactive or expired booking rejects operations', async t => {
    const invalidBookings = [
        { status: 'cancelled' },
        { status: 'expired' },
        { status: 'transferred' },
        { expiresAt: new Date('2000-01-01') },
        {
            listing: {
                ownerId: OWNER,
                title: 'Test listing',
                status: 'closed',
            },
        },
    ];

    for (const invalid of invalidBookings) {
        const { service, tx, notifications } = fixture(t, {
            booking: invalid,
        });

        await assert.rejects(
            service.cancel(BOOKING, BORROWER),
            hasStatus(409)
        );

        assertNoWrites(tx, notifications);
    }
});

test('UT-RES-11: Expiration sweep releases expired booking', async t => {
    const now = new Date('2026-12-04T12:00:00Z');

    const { service, db, tx, notifications } = fixture(t, {
        booking: {
            expiresAt: now,
        },
        due: [{ id: BOOKING }],
    });

    await service.expireDue(now);

    const query =
        db.reservation.findMany.mock.calls[0].arguments[0];

    assert.deepEqual(query.where, {
        status: 'active',
        expiresAt: { lte: now },
    });

    assert.equal(
        tx.listing.updateMany.mock.calls[0]
            .arguments[0].data.status,
        'available'
    );

    const updated =
        tx.reservation.update.mock.calls[0].arguments[0];

    assert.equal(updated.data.status, 'expired');
    assert.equal(updated.data.closedAt, now);

    assert.deepEqual(
        notifications.record.mock.calls.map(
            call => call.arguments[1].recipientId
        ),
        [BORROWER, OWNER]
    );

    const future = fixture(t, {
        due: [{ id: BOOKING }],
    });

    await future.service.expireDue(now);

    assertNoWrites(future.tx, future.notifications);
});

test('UT-RES-12: Closing listing cancels booking without reopening it', async t => {
    const { service, tx, notifications } = fixture(t, {
        previous: booking(),
    });

    await service.cancelForClosedListing(tx, LISTING);

    assert.equal(tx.listing.updateMany.mock.callCount(), 0);

    assert.equal(
        tx.reservation.update.mock.calls[0]
            .arguments[0].data.status,
        'cancelled'
    );

    assert.deepEqual(
        notifications.record.mock.calls[0].arguments[1],
        {
            recipientId: BORROWER,
            reservationId: BOOKING,
            kind: 'cancelled',
        }
    );

    const empty = fixture(t);

    await empty.service.cancelForClosedListing(
        empty.tx,
        LISTING
    );

    assertNoWrites(empty.tx, empty.notifications);
});
