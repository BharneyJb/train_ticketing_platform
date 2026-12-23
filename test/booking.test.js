const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDatabase, startServer } = require('./setup');
const { startPaystack } = require('./paystackStandIn');

const MONDAY = 1, TUESDAY = 2; // two trips by the same train
let db, server, request, paystack, Booking, ada, bola;

before(async () => {
    db = await createDatabase();
    await db.query(`
        INSERT INTO customers (id, surname, firstName, email, password) VALUES
            (1, 'Obi', 'Ada', 'ada@example.com', 'x'), (2, 'Ade', 'Bola', 'bola@example.com', 'x');
        INSERT INTO stations (id, stationCode, name, city) VALUES (1, 'LAG', 'Lagos', 'Lagos'), (2, 'IBD', 'Ibadan', 'Ibadan');
        INSERT INTO trains (id, code) VALUES (1, 'T1'), (2, 'T2');
        INSERT INTO travelClasses (id, name) VALUES (1, 'Standard');
        INSERT INTO amounts (id, amount) VALUES (1, 5000.5), (2, 2500);
        INSERT INTO fares (passengerType, travelClassId, amountId) VALUES ('Adult', 1, 1), ('Child', 1, 2);
        INSERT INTO coaches (id, code, trainId, travelClassId) VALUES (1, 'A', 1, 1), (2, 'B', 2, 1);
        INSERT INTO seats (id, code, coachId, travelClassId, status) VALUES
            (1, 'A-1', 1, 1, 'Available'), (2, 'A-2', 1, 1, 'Available'), (3, 'A-3', 1, 1, 'Unavailable'), (4, 'B-1', 2, 1, 'Available');
        INSERT INTO schedules (id, name, stationId, departureStation, arrivalTime, departureTime, trainId) VALUES
            (1, 'Monday', 2, '1', '2035-01-01 12:00:00', '2035-01-01 09:00:00', 1),
            (2, 'Tuesday', 2, '1', '2035-01-02 12:00:00', '2035-01-02 09:00:00', 1);
    `);
    paystack = await startPaystack();
    ({ server, request } = await startServer());
    Booking = require('../models/Booking');
    const { signToken } = require('../middleware/token');
    ada = signToken({ id: 1 }, 'customer', '1h');
    bola = signToken({ id: 2 }, 'customer', '1h');
});

beforeEach(async () => {
    paystack.down = false;
    await db.query('DELETE FROM payments; DELETE FROM bookedSeats; DELETE FROM bookings');
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    paystack?.close();
    await require('../models/connection').end();
    await db?.end();
});

const book = (token, scheduleId = MONDAY, seats = [1], extra = {}) => request('POST', '/bookings', {
    token,
    body: {
        scheduleId, travelClassId: 1,
        passengers: seats.map(seatId => ({ seatId, passengerType: 'Adult', ...extra })),
    },
});
const booked = async (...args) => {
    const res = await book(...args);
    assert.equal(res.status, 201, res.text);
    return res.data.bookingId;
};
const startPayment = (token, bookingId) => request('POST', '/payments/initialize', { token, body: { bookingId } });
const reference = async (token, bookingId) => {
    const res = await startPayment(token, bookingId);
    assert.equal(res.status, 200, res.text);
    return res.data.reference;
};
const verify = (token, ref) => request('GET', `/payments/verify/${ref}`, { token });
const cancel = (token, id) => request('POST', `/bookings/${id}/cancel`, { token });
const expire = id => db.query('UPDATE bookings SET holdExpiresAt = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [id]);
const listed = async (token, id) =>
    (await request('GET', '/bookings', { token })).data.find(b => b.id === id);
const seatStatus = async (scheduleId, seatId = 1) => {
    const res = await request('GET', `/schedules/${scheduleId}/options?travelClassId=1`);
    return res.data.coaches.flatMap(c => c.seats).find(s => s.id === seatId).status;
};
const freeSeats = async url =>
    (await request('GET', url)).data.map(s => s.available_seats);

// ── Seats are tracked per trip ──────────────────────────────────────────────

test('a booked seat is taken on that trip only', async () => {
    await booked(ada, MONDAY);
    assert.equal(await seatStatus(MONDAY), 'Unavailable');
    assert.equal(await seatStatus(TUESDAY), 'Available');
    assert.equal((await book(bola, MONDAY)).status, 409);
    await booked(bola, TUESDAY);
});

test('free seat counts are per trip and per train, and can reach zero', async () => {
    for (const url of ['/schedules', '/schedules/upcoming']) {
        assert.deepEqual(await freeSeats(url), [2, 2]);
    }
    await booked(ada, MONDAY, [1, 2]);
    assert.deepEqual(await freeSeats('/schedules'), [0, 2]);
    assert.deepEqual(await freeSeats('/schedules/upcoming'), [2]);
});

test('when many people book one seat at once, exactly one gets it', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => book(i % 2 ? ada : bola)));
    // Someone with an unpaid booking may replace their own, so count who holds the seat
    assert.ok(results.some(r => r.status === 201));
    const [holders] = await db.query("SELECT id FROM bookings WHERE status = 'Pending'");
    assert.equal(holders.length, 1);
});

test('out-of-service, foreign, repeated and missing seats are refused', async () => {
    for (const seats of [[3], [4], [999], [1, 1], []]) {
        const res = await book(ada, MONDAY, seats);
        assert.ok([400, 409].includes(res.status), `${seats}: ${res.status} ${res.text}`);
    }
    const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM bookings');
    assert.equal(n, 0);
});

// ── Unpaid seats are released ───────────────────────────────────────────────

test('an unpaid booking lets go of its seat when the hold runs out', async () => {
    const id = await booked(ada);
    await expire(id);
    assert.equal(await seatStatus(MONDAY), 'Available');
    assert.equal((await listed(ada, id)).status, 'Expired');
    await booked(bola);
});

test('cancelling frees the seat at once, and only the owner can do it', async () => {
    const id = await booked(ada);
    assert.equal((await cancel(bola, id)).status, 404);
    assert.equal(await seatStatus(MONDAY), 'Unavailable');
    assert.equal((await cancel(ada, id)).status, 200);
    assert.equal(await seatStatus(MONDAY), 'Available');
    assert.equal((await cancel(ada, id)).status, 409);
});

test('booking the same seat again replaces your own booking if payment never started', async () => {
    const first = await booked(ada);
    const second = await booked(ada);
    assert.equal((await listed(ada, first)).status, 'Cancelled');
    assert.equal((await listed(ada, second)).status, 'Pending');

    await reference(ada, second);
    const third = await book(ada);
    assert.equal(third.status, 409);
    assert.match(third.data.message, /My Tickets/);
});

// ── Payment and retries ─────────────────────────────────────────────────────

test('a booking becomes a ticket only once it is paid, and then keeps its seat', async () => {
    const id = await booked(ada);
    const ref = await reference(ada, id);
    assert.equal(paystack.started().at(-1).amount, 500050);
    assert.equal((await verify(ada, ref)).status, 400);
    assert.equal((await listed(ada, id)).status, 'Pending');

    paystack.pay(ref);
    assert.equal((await verify(bola, ref)).status, 404);
    const res = await verify(ada, ref);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.status, 'Paid');
    assert.equal((await verify(ada, ref)).status, 200); // asking twice is harmless

    await expire(id);
    assert.equal((await listed(ada, id)).status, 'Paid');
    assert.equal(await seatStatus(MONDAY), 'Unavailable');
    assert.equal((await cancel(ada, id)).status, 409);
    assert.equal((await startPayment(ada, id)).status, 400);
});

test('a failed payment can be retried on the same booking', async () => {
    const id = await booked(ada);
    const first = await reference(ada, id);
    paystack.set(first, { status: 'failed' });
    assert.equal((await verify(ada, first)).data.paymentStatus, 'failed');

    const second = await reference(ada, id);
    assert.notEqual(second, first);
    paystack.pay(second);
    assert.equal((await verify(ada, second)).data.status, 'Paid');
});

test('a retry after the hold ran out works if the seat is still free', async () => {
    const id = await booked(ada);
    await expire(id);
    await reference(ada, id);
    assert.equal(await seatStatus(MONDAY), 'Unavailable');
});

test('a retry after someone else took the seat is refused before any money moves', async () => {
    const id = await booked(ada);
    await expire(id);
    await booked(bola);
    const before = paystack.started().length;
    const res = await startPayment(ada, id);
    assert.equal(res.status, 409);
    assert.match(res.data.message, /someone else/);
    assert.equal(paystack.started().length, before);
});

test('a retry notices that the earlier payment went through and does not charge again', async () => {
    const id = await booked(ada);
    paystack.pay(await reference(ada, id)); // the app closed before verifying
    const before = paystack.started().length;
    const res = await startPayment(ada, id);
    assert.equal(res.data.status, 'Paid', res.text);
    assert.equal(paystack.started().length, before);
    assert.equal((await listed(ada, id)).status, 'Paid');
});

test('a retry waits while the earlier payment is still being processed', async () => {
    const id = await booked(ada);
    paystack.set(await reference(ada, id), { status: 'processing' });
    assert.equal((await startPayment(ada, id)).status, 409);
});

test('when Paystack is down the booking survives and can be retried', async () => {
    const id = await booked(ada);
    paystack.down = true;
    const res = await startPayment(ada, id);
    assert.equal(res.status, 502);
    assert.match(res.data.message, /not responding/);
    paystack.down = false;
    await reference(ada, id);
});

test('money that arrives after the seat was resold is marked for refund', async () => {
    const id = await booked(ada);
    const ref = await reference(ada, id);
    await expire(id);
    const other = await booked(bola);
    paystack.pay(ref);
    assert.equal((await verify(ada, ref)).status, 409);
    const late = await listed(ada, id);
    assert.deepEqual([late.status, late.paymentStatus], ['Cancelled', 'refund_due']);
    assert.equal((await listed(bola, other)).status, 'Pending');
});

test('late money still buys the ticket if the seat is free', async () => {
    const id = await booked(ada);
    const ref = await reference(ada, id);
    await expire(id);
    paystack.pay(ref);
    assert.equal((await verify(ada, ref)).data.status, 'Paid');
});

test('a second successful payment is marked for refund and the ticket stays valid', async () => {
    const id = await booked(ada);
    const first = await reference(ada, id);
    const second = await reference(ada, id);
    paystack.pay(first);
    paystack.pay(second);
    assert.equal((await verify(ada, second)).status, 200);
    assert.equal((await verify(ada, first)).status, 409);
    const [rows] = await db.query('SELECT status FROM payments ORDER BY id');
    assert.deepEqual(rows.map(r => r.status), ['refund_due', 'success']);
    assert.equal((await listed(ada, id)).status, 'Paid');
});

test('a payment of the wrong amount does not issue a ticket', async () => {
    const id = await booked(ada);
    const ref = await reference(ada, id);
    paystack.set(ref, { status: 'success', amount: 100 });
    assert.equal((await verify(ada, ref)).status, 409);
    assert.notEqual((await listed(ada, id)).status, 'Paid');
});

test('cancelling cannot throw away a payment that went through', async () => {
    const id = await booked(ada);
    paystack.pay(await reference(ada, id));
    assert.equal((await cancel(ada, id)).status, 409);
    assert.equal((await listed(ada, id)).status, 'Paid');
});

test('staff can cancel a paid booking: the seat is freed and a refund is due', async () => {
    const id = await booked(ada);
    const ref = await reference(ada, id);
    paystack.pay(ref);
    await verify(ada, ref);
    await Booking.cancelBooking(id);
    const row = await listed(ada, id);
    assert.deepEqual([row.status, row.paymentStatus], ['Cancelled', 'refund_due']);
    assert.equal(await seatStatus(MONDAY), 'Available');
});

// ── Migration ───────────────────────────────────────────────────────────────

test('the migration frees seats held by old unpaid bookings and keeps paid ones', async () => {
    await db.query(`
        DROP TABLE payments;
        ALTER TABLE bookings DROP COLUMN holdExpiresAt;
        UPDATE seats SET status = 'Unavailable' WHERE id IN (1, 2);
        INSERT INTO bookings (id, scheduleId, customerId, status, paymentStatus, paymentReference) VALUES
            (901, 1, 1, 'Paid', 'success', 'old-paid'), (902, 1, 1, 'Pending', 'initialized', 'old-unpaid');
        INSERT INTO bookedSeats (bookingId, seatId, amount) VALUES (901, 1, 5000), (902, 2, 5000);
    `);
    const sql = fs.readFileSync(path.join(__dirname, '../migrations/002_track_seats_per_trip.sql'), 'utf8');
    await db.query(sql);

    assert.equal(await seatStatus(MONDAY, 1), 'Unavailable');
    assert.equal(await seatStatus(TUESDAY, 1), 'Available');
    assert.equal(await seatStatus(MONDAY, 2), 'Available');
    assert.equal(await seatStatus(MONDAY, 3), 'Unavailable'); // out of service, never booked
    const [rows] = await db.query('SELECT reference, amountKobo, status FROM payments ORDER BY id');
    assert.deepEqual(rows.map(r => ({ ...r })), [
        { reference: 'old-paid', amountKobo: 500000, status: 'success' },
        { reference: 'old-unpaid', amountKobo: 500000, status: 'initialized' },
    ]);

    // Running it again must not put seats back on sale that staff took out of service
    await db.query("UPDATE seats SET status = 'Unavailable' WHERE id = 1");
    await db.query(sql);
    assert.equal(await seatStatus(TUESDAY, 1), 'Unavailable');
    await db.query("UPDATE seats SET status = 'Available' WHERE id = 1");
});
