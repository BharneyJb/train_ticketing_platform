const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { createDatabase, startServer } = require('./setup');

const PASSWORD = 'Test-passw0rd!';
const ADMIN = 'admin@example.com';
const ADA = 'ada@example.com';

let db, server, request;
let adminToken, adaToken;

const login = async (url, email) => {
    const res = await request('POST', url, { body: { email, password: PASSWORD } });
    assert.equal(res.status, 200, res.text);
    return res.data.token;
};

const createAdmin = (args, password) => spawnSync(
    process.execPath,
    [path.join(__dirname, '..', 'scripts', 'create-admin.js'), ...args],
    { env: { ...process.env, ADMIN_PASSWORD: password }, encoding: 'utf8' }
);

before(async () => {
    db = await createDatabase();
    const hash = bcrypt.hashSync(PASSWORD, 4);
    await db.query('INSERT INTO admins (name, email, password) VALUES ("Admin", ?, ?)', [ADMIN, hash]);
    await db.query(
        `INSERT INTO customers (id, surname, firstName, email, phone, password) VALUES
         (1, 'Obi', 'Ada', ?, '08030000000', ?), (2, 'Ade', 'Bola', 'bola@example.com', NULL, ?)`,
        [ADA, hash, hash]
    );
    await db.query(`
        INSERT INTO stations (id, stationCode, name, city) VALUES (1, 'LAG', 'Lagos', 'Lagos'), (2, 'IBD', 'Ibadan', 'Ibadan');
        INSERT INTO trains (id, code) VALUES (1, 'T1');
        INSERT INTO travelClasses (id, name) VALUES (1, 'Standard'), (2, 'First'), (3, 'New');
        INSERT INTO amounts (id, amount) VALUES (1, 5000), (2, 2500);
        INSERT INTO fares (passengerType, travelClassId, amountId) VALUES
            ('Adult', 1, 1), ('Child', 1, 2), ('Adult', 2, 1), ('Child', 2, 2);
        INSERT INTO coaches (id, code, trainId, travelClassId) VALUES (1, 'A', 1, 1);
        INSERT INTO seats (id, code, coachId, travelClassId) VALUES (1, 'A-1', 1, 1), (2, 'A-2', 1, 1);
        INSERT INTO schedules (id, name, stationId, departureStation, arrivalTime, departureTime, trainId) VALUES
            (1, 'Morning', 2, '1', '2030-01-01 12:00:00', '2030-01-01 09:00:00', 1),
            (2, 'No train yet', 2, '1', '2030-01-02 12:00:00', '2030-01-02 09:00:00', NULL);
        INSERT INTO bookings (id, scheduleId, customerId, status, paymentStatus) VALUES
            (1, 1, 1, 'Paid', 'success'), (2, 2, 2, 'Pending', 'unpaid');
        INSERT INTO bookedSeats (bookingId, seatId, amount) VALUES (1, 1, 5000), (1, 2, 2500);
    `);
    ({ server, request } = await startServer());
    adminToken = await login('/admin/login', ADMIN);
    adaToken = await login('/login', ADA);
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    await require('../models/connection').end();
    await db?.end();
});

test('staff see every booking, including one with no train or seats', async () => {
    const res = await request('GET', '/admin/bookings', { token: adminToken });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.data.map(b => b.id), [2, 1]);

    const [incomplete, full] = res.data;
    assert.equal(incomplete.passengerName, 'Bola Ade');
    assert.equal(incomplete.trainName, null);
    assert.equal(incomplete.seats, null);
    assert.equal(incomplete.status, 'Expired'); // unpaid, and its hold has lapsed

    assert.equal(full.passengerName, 'Ada Obi');
    assert.equal(full.passengerEmail, ADA);
    assert.equal(full.trainName, 'T1');
    assert.equal(full.fromStation, 'Lagos');
    assert.equal(full.toStation, 'Ibadan');
    assert.equal(full.seats, 'A-1, A-2');
    assert.equal(full.totalAmount, 7500);
    assert.equal(full.status, 'Paid');
    assert.equal(full.paymentStatus, 'success');
    assert.ok(!('password' in full));
});

test('passengers cannot reach the staff endpoints', async () => {
    const calls = [
        ['GET', '/admin/bookings'], ['GET', '/admin/trains'], ['GET', '/admin/stations'],
        ['GET', '/admin/fares/pricing'], ['PUT', '/admin/fares/pricing/1'], ['DELETE', '/admin/stations/1'],
        ['POST', '/admin/bookings/1/cancel'],
    ];
    for (const [method, url] of calls) {
        const body = method === 'PUT' ? { adultAmount: 1, childAmount: 1 } : undefined;
        assert.equal((await request(method, url, { token: adaToken, body })).status, 401, `${method} ${url}`);
        assert.equal((await request(method, url, { body })).status, 401, `${method} ${url} signed out`);
    }
});

test('passengers still see only their own bookings', async () => {
    const res = await request('GET', '/bookings', { token: adaToken });
    assert.deepEqual(res.data.map(b => b.id), [1]);
});

test('staff can cancel a paid booking once, and it is marked for refund', async () => {
    const cancel = id => request('POST', `/admin/bookings/${id}/cancel`, { token: adminToken });
    assert.equal((await cancel(1)).status, 200);

    const list = (await request('GET', '/admin/bookings', { token: adminToken })).data;
    const booking = list.find(b => b.id === 1);
    assert.equal(booking.status, 'Cancelled');
    assert.equal(booking.paymentStatus, 'refund_due');

    assert.equal((await cancel(1)).status, 409);
    assert.equal((await cancel(99)).status, 404);
});

test('updating one class\'s pricing leaves classes that shared its amounts alone', async () => {
    const res = await request('PUT', '/admin/fares/pricing/1', {
        token: adminToken, body: { adultAmount: 6000, childAmount: 3000 },
    });
    assert.equal(res.status, 200, res.text);

    const pricing = (await request('GET', '/admin/fares/pricing', { token: adminToken })).data;
    assert.deepEqual(pricing, [
        { travelClassId: 1, travelClass: 'Standard', adultAmount: 6000, childAmount: 3000 },
        { travelClassId: 2, travelClass: 'First', adultAmount: 5000, childAmount: 2500 },
    ]);
});

test('pricing can be set for a class that has none, and bad input is refused', async () => {
    const put = (id, body) => request('PUT', `/admin/fares/pricing/${id}`, { token: adminToken, body });
    assert.equal((await put(3, { adultAmount: 900, childAmount: 400 })).status, 200);
    const pricing = (await request('GET', '/admin/fares/pricing', { token: adminToken })).data;
    assert.equal(pricing.find(p => p.travelClassId === 3).childAmount, 400);

    assert.equal((await put(99, { adultAmount: 900, childAmount: 400 })).status, 404);
    for (const body of [{}, { adultAmount: 0, childAmount: 5 }, { adultAmount: '900', childAmount: 400 }]) {
        assert.equal((await put(1, body)).status, 400);
    }
});

test('create-admin makes an account that can sign in, and refuses duplicates', async () => {
    const run = createAdmin(['New Staff', 'new@example.com'], PASSWORD);
    assert.equal(run.status, 0, run.stderr);
    await login('/admin/login', 'new@example.com');

    assert.equal(createAdmin(['New Staff', 'new@example.com'], PASSWORD).status, 1);
    assert.equal(createAdmin(['Other', 'other@example.com'], 'short').status, 1);
    assert.equal(createAdmin([], PASSWORD).status, 1);
});
