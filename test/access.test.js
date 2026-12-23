const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createDatabase, startServer } = require('./setup');

const OLD_PUBLIC_KEY = 'swiftrails';
const PASSWORD = 'Test-passw0rd!';
const ADMIN = 'admin@example.com';
const ADA = 'ada@example.com';
const BOLA = 'bola@example.com';

let db, server, request;
let adminToken, adaToken, bolaToken;

const login = async (url, email) => {
    const res = await request('POST', url, { body: { email, password: PASSWORD } });
    assert.equal(res.status, 200, res.text);
    return res.data.token;
};

const seatCount = async bookingId => {
    const [[row]] = await db.query('SELECT COUNT(*) AS n FROM bookedSeats WHERE bookingId = ?', [bookingId]);
    return row.n;
};

const seat = (bookingId, extra = {}) => ({
    bookingId, seatId: 3, passengerType: 'Adult', phone: '08030000000',
    email: 'guest@example.com', nin: '33333333333', amount: 5000, ...extra,
});

before(async () => {
    db = await createDatabase();
    const hash = bcrypt.hashSync(PASSWORD, 4);
    await db.query('INSERT INTO admins (id, name, email, password) VALUES (1, "Admin", ?, ?)', [ADMIN, hash]);
    // Customer 3 registered with the admin's email address.
    await db.query(
        `INSERT INTO customers (id, surname, firstName, email, password, nin) VALUES
         (1, 'Obi', 'Ada', ?, ?, '11111111111'), (2, 'Ade', 'Bola', ?, ?, '22222222222'), (3, 'Eve', 'Eve', ?, ?, NULL)`,
        [ADA, hash, BOLA, hash, ADMIN, hash]
    );
    await db.query(`
        INSERT INTO stations (id, stationCode, name, city) VALUES (1, 'LAG', 'Lagos', 'Lagos'), (2, 'IBD', 'Ibadan', 'Ibadan');
        INSERT INTO trains (id, code) VALUES (1, 'T1');
        INSERT INTO travelClasses (id, name) VALUES (1, 'Standard');
        INSERT INTO amounts (id, amount) VALUES (1, 5000), (2, 2500);
        INSERT INTO fares (passengerType, travelClassId, amountId) VALUES ('Adult', 1, 1), ('Child', 1, 2);
        INSERT INTO coaches (id, code, trainId, travelClassId) VALUES (1, 'A', 1, 1);
        INSERT INTO seats (id, code, coachId, travelClassId) VALUES (1, 'A-1', 1, 1), (2, 'A-2', 1, 1), (3, 'A-3', 1, 1), (4, 'A-4', 1, 1);
        INSERT INTO schedules (id, name, stationId, departureStation, arrivalTime, departureTime, trainId)
            VALUES (1, 'Morning', 2, '1', '2030-01-01 12:00:00', '2030-01-01 09:00:00', 1);
        INSERT INTO bookings (id, date, scheduleId, customerId) VALUES (1, '2030-01-01', 1, 1), (2, '2030-01-01', 1, 2);
        INSERT INTO bookedSeats (id, bookingId, seatId, nin, amount) VALUES (1, 1, 1, '11111111111', 5000), (2, 2, 2, '22222222222', 5000);
    `);
    ({ server, request } = await startServer());
    adminToken = await login('/admin/login', ADMIN);
    adaToken = await login('/login', ADA);
    bolaToken = await login('/login', BOLA);
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    await require('../models/connection').end();
    await db?.end();
});

// ── Tokens ──────────────────────────────────────────────────────────────────

test('real admin and customer tokens are accepted', async () => {
    assert.equal((await request('GET', '/admin/customers', { token: adminToken })).status, 200);
    assert.equal((await request('GET', '/bookings', { token: adaToken })).status, 200);
});

test('tokens forged with the old public key are refused', async () => {
    const admin = jwt.sign({ id: 1, email: ADMIN, role: 'admin' }, OLD_PUBLIC_KEY);
    const customer = jwt.sign({ id: 1, email: ADA, role: 'customer' }, OLD_PUBLIC_KEY);
    assert.equal((await request('GET', '/admin/customers', { token: admin })).status, 401);
    assert.equal((await request('GET', '/bookings', { token: customer })).status, 401);
});

test('unsigned, expired, malformed and missing tokens are refused', async () => {
    const tokens = [
        jwt.sign({ id: 1, email: ADMIN, role: 'admin' }, null, { algorithm: 'none' }),
        jwt.sign({ id: 1, email: ADMIN, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -10 }),
        'not-a-token',
        undefined,
    ];
    for (const token of tokens) {
        assert.equal((await request('GET', '/admin/customers', { token })).status, 401);
    }
});

test('a customer who registered with the admin email does not get admin access', async () => {
    const token = await login('/login', ADMIN);
    assert.equal((await request('GET', '/admin/customers', { token })).status, 401);
});

test('an admin token is not accepted as a customer token', async () => {
    assert.equal((await request('GET', '/bookings', { token: adminToken })).status, 401);
});

test('the server refuses to start with a missing, short or old signing key', () => {
    const load = secret => {
        const env = { ...process.env, JWT_SECRET: secret };
        if (secret === undefined) delete env.JWT_SECRET;
        return spawnSync(process.execPath, ['-e', 'require("./config")'], {
            cwd: path.join(__dirname, '..'), env, encoding: 'utf8',
        });
    };
    for (const secret of [undefined, '', OLD_PUBLIC_KEY, 'short']) {
        const run = load(secret);
        assert.notEqual(run.status, 0);
        assert.match(run.stderr, /JWT_SECRET/);
    }
    assert.equal(load('x'.repeat(32)).status, 0);
});

// ── Bookings ────────────────────────────────────────────────────────────────

test('a passenger can read their own booking but not someone else\'s', async () => {
    const own = await request('GET', '/bookings/1', { token: adaToken });
    assert.equal(own.status, 200);
    assert.equal(own.data.id, 1);

    const other = await request('GET', '/bookings/1', { token: bolaToken });
    const missing = await request('GET', '/bookings/9999', { token: bolaToken });
    assert.equal(other.status, 404);
    // Same reply either way, so booking numbers cannot be probed.
    assert.deepEqual([other.status, other.text], [missing.status, missing.text]);
});

test('the booking list holds only the passenger\'s own bookings', async () => {
    const res = await request('GET', '/bookings', { token: bolaToken });
    assert.deepEqual(res.data.map(b => b.id), [2]);
});

test('a new booking belongs to the logged-in passenger, whatever the body says', async () => {
    const res = await request('POST', '/bookings', {
        token: bolaToken,
        body: { scheduleId: 1, travelClassId: 1, customerId: 1, passengers: [{ seatId: 4, passengerType: 'Adult' }] },
    });
    assert.equal(res.status, 201, res.text);
    const [[row]] = await db.query('SELECT customerId FROM bookings WHERE id = ?', [res.data.bookingId]);
    assert.equal(row.customerId, 2);
});

test('a passenger cannot start payment for someone else\'s booking', async () => {
    const res = await request('POST', '/payments/initialize', { token: bolaToken, body: { bookingId: 1 } });
    assert.equal(res.status, 404);
});

test('an admin can still read any booking', async () => {
    const res = await request('GET', '/admin/bookings/1', { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.data.id, 1);
});

// ── Booked seats ────────────────────────────────────────────────────────────

test('the booked seat list hides other passengers\' details', async () => {
    const res = await request('GET', '/booked-seats', { token: adaToken });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.map(s => s.id), [1]);
    assert.ok(!res.text.includes('22222222222'));
});

test('passengers cannot add seats directly, which would skip the price and seat checks', async () => {
    const before = await seatCount(1);
    const res = await request('POST', '/booked-seats', { token: adaToken, body: seat(1, { amount: -4999 }) });
    assert.equal(res.status, 404);
    assert.equal(await seatCount(1), before);
});

test('extra body fields on a booked seat are ignored', async () => {
    const before = await seatCount(1);
    await request('POST', '/admin/booked-seats', { token: adminToken, body: seat(2, { BOOKINGID: 1, id: 777 }) });
    await request('POST', '/admin/booked-seats', {
        token: adminToken,
        body: seat(2, { 'bookingId) VALUES (1) -- ': 1 }),
    });
    assert.equal(await seatCount(1), before);
    const [chosenId] = await db.query('SELECT 1 FROM bookedSeats WHERE id = 777');
    assert.equal(chosenId.length, 0);
});

test('an admin still sees every booked seat and can add one', async () => {
    const list = await request('GET', '/admin/booked-seats', { token: adminToken });
    assert.ok([1, 2].every(id => list.data.some(s => s.id === id)));
    const before = await seatCount(1);
    const res = await request('POST', '/admin/booked-seats', { token: adminToken, body: seat(1) });
    assert.equal(res.status, 200, res.text);
    assert.equal(await seatCount(1), before + 1);
});

// ── Profile and registration ────────────────────────────────────────────────

test('the profile routes only reach the logged-in passenger', async () => {
    const own = await request('GET', '/customers', { token: bolaToken });
    assert.equal(own.data.id, 2);
    // Changing email keeps the login working, and a body id is ignored
    const res = await request('PUT', '/customers', { token: bolaToken, body: { id: 1, email: 'bola2@example.com' } });
    assert.equal(res.status, 200, res.text);
    assert.equal((await request('GET', '/customers', { token: bolaToken })).data.email, 'bola2@example.com');
    const [[ada]] = await db.query('SELECT email FROM customers WHERE id = 1');
    assert.equal(ada.email, ADA);
});

test('registration ignores unknown fields and refuses an email in use', async () => {
    const body = {
        firstName: 'New', surname: 'Person', gender: 'Male', email: 'new@example.com', dob: '1990-01-01',
        phone: '08030000000', password: PASSWORD, nin: '44444444444',
    };
    // Unfiltered, this field name would become part of the SQL statement
    const injected = { ...body, id: 999, 'createdAt) SELECT * FROM admins -- ': 1 };
    const res = await request('POST', '/register', { body: injected });
    assert.equal(res.status, 201, res.text);
    const [rows] = await db.query('SELECT id FROM customers WHERE email = ?', [body.email]);
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].id, 999);
    assert.equal((await request('POST', '/register', { body })).status, 409);
});

test('a date of birth is returned as entered when the server is ahead of UTC', async () => {
    const serverZone = process.env.TZ;
    process.env.TZ = 'Africa/Lagos';
    try {
        const dob = '1994-05-12';
        const saved = await request('PUT', '/customers', { token: adaToken, body: { dob } });
        assert.equal(saved.data.user.dob, dob);
        assert.equal((await request('GET', '/customers', { token: adaToken })).data.dob, dob);
        const loggedIn = await request('POST', '/login', { body: { email: ADA, password: PASSWORD } });
        assert.equal(loggedIn.data.user.dob, dob);
    } finally {
        if (serverZone === undefined) delete process.env.TZ;
        else process.env.TZ = serverZone;
    }
});
