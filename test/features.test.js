// Password reset, refunds, ticket scanning, staff timetable tools and the security fixes
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcrypt');
const { createDatabase, startServer } = require('./setup');
const { startPaystack } = require('./paystackStandIn');

const PASSWORD = 'Test-passw0rd!';
let db, server, request, paystack, mail, admin, ada;
const emails = [];

const login = async (url, email, password = PASSWORD) =>
    (await request('POST', url, { body: { email, password } })).data.token;

before(async () => {
    db = await createDatabase();
    const hash = bcrypt.hashSync(PASSWORD, 4);
    await db.query('INSERT INTO admins (name, email, password) VALUES ("Admin", "admin@example.com", ?)', [hash]);
    await db.query(`INSERT INTO customers (id, surname, firstName, email, password) VALUES (1, 'Obi', 'Ada', 'ada@example.com', ?)`, [hash]);
    await db.query(`
        INSERT INTO stations (id, stationCode, name, city) VALUES (1, 'LAG', 'Lagos', 'Lagos'), (2, 'IBD', 'Ibadan', 'Ibadan');
        INSERT INTO trains (id, code) VALUES (1, 'LI-1');
        INSERT INTO travelClasses (id, name) VALUES (1, 'Standard');
        INSERT INTO amounts (id, amount) VALUES (1, 5000), (2, 2500);
        INSERT INTO fares (passengerType, travelClassId, amountId) VALUES ('Adult', 1, 1), ('Child', 1, 2);
    `);
    mail = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        emails.push(JSON.parse(raw));
        res.end('{}');
    });
    await new Promise(resolve => mail.listen(0, '127.0.0.1', resolve));
    process.env.BREVO_BASE_URL = `http://127.0.0.1:${mail.address().port}`;
    paystack = await startPaystack();
    ({ server, request } = await startServer());
    await require('../models/migrate')();
    await require('../models/migrate')(); // safe to repeat
    admin = await login('/admin/login', 'admin@example.com');
    ada = await login('/login', 'ada@example.com');
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    mail?.close();
    paystack?.close();
    await require('../models/connection').end();
    await db?.end();
});

const staff = (method, url, body) => request(method, url, { token: admin, body });
const inHours = hours => new Date(Date.now() + hours * 3600000).toISOString();
let scheduleId, coachId, seats;

test('staff can add a coach with seats and a trip', async () => {
    let res = await staff('POST', '/admin/coaches', { code: 'A', trainId: 1, travelClassId: 1, seatCount: 8 });
    assert.equal(res.status, 201, res.text);
    coachId = res.data.id;
    assert.equal((await staff('POST', '/admin/coaches', { code: 'A', trainId: 1, travelClassId: 1, seatCount: 1 })).status, 409);
    assert.equal((await staff('GET', '/admin/coaches')).data[0].seatCount, 8);
    seats = (await staff('GET', `/admin/coaches/${coachId}/seats`)).data;
    assert.deepEqual(seats.map(s => s.code).slice(0, 2), ['A-1', 'A-2']);

    const trip = { name: 'Morning', trainId: 1, departureStation: 1, stationId: 2, departureTime: inHours(5), arrivalTime: inHours(8) };
    res = await staff('POST', '/admin/schedules', { ...trip, arrivalTime: inHours(1) });
    assert.equal(res.status, 422);
    assert.ok(res.data.errors.arrivalTime);
    assert.equal((await staff('POST', '/admin/schedules', { ...trip, stationId: 1 })).status, 422);
    res = await staff('POST', '/admin/schedules', trip);
    assert.equal(res.status, 201, res.text);
    scheduleId = res.data.id;
});

test('a seat taken out of service cannot be booked', async () => {
    assert.equal((await staff('PUT', `/admin/seats/${seats[7].id}/status`, { status: 'Unavailable' })).status, 200);
    const res = await request('POST', '/bookings', { token: ada, body: { scheduleId, travelClassId: 1, passengers: [{ seatId: seats[7].id, passengerType: 'Adult' }] } });
    assert.equal(res.status, 409);
});

const book = passengers => request('POST', '/bookings', { token: ada, body: { scheduleId, travelClassId: 1, passengers } });
const pay = async bookingId => {
    const started = await request('POST', '/payments/initialize', { token: ada, body: { bookingId } });
    paystack.pay(started.data.reference);
    return request('GET', `/payments/verify/${started.data.reference}`, { token: ada });
};
const mine = async id => (await request('GET', '/bookings', { token: ada })).data.find(b => b.id === id);

test('several passengers share one booking, each at their own fare', async () => {
    assert.equal((await book([{ seatId: seats[0].id, passengerType: 'Infant' }])).status, 400);
    assert.equal((await book(seats.slice(0, 7).map(s => ({ seatId: s.id, passengerType: 'Adult' })))).status, 400);
});

let ticket;
test('a paid ticket carries a code that staff can use exactly once', async () => {
    const { data } = await book([{ seatId: seats[0].id, passengerType: 'Adult' }, { seatId: seats[1].id, passengerType: 'Child' }]);
    ticket = data.bookingId;
    assert.equal((await mine(ticket)).totalAmount, 7500);
    assert.equal((await mine(ticket)).ticketCode, undefined);
    assert.equal((await pay(ticket)).status, 200);
    const { ticketCode } = await mine(ticket);

    const board = code => staff('POST', '/admin/tickets/board', { code });
    assert.equal((await board(`BOOKING-${ticket}`)).status, 400);
    assert.equal((await board(ticketCode.slice(0, -1) + 'x')).status, 400);
    assert.equal((await request('POST', '/admin/tickets/board', { token: ada, body: { code: ticketCode } })).status, 401);
    const results = await Promise.all([board(ticketCode), board(ticketCode)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(results.find(r => r.status === 200).data.seats, 'A-1, A-2');
});

test('staff can send a refund once, and only when one is due', async () => {
    const refund = () => staff('POST', `/admin/bookings/${ticket}/refund`);
    assert.equal((await refund()).status, 409);
    assert.equal((await staff('POST', `/admin/bookings/${ticket}/cancel`)).status, 200);
    assert.equal((await staff('GET', '/admin/bookings')).data.find(b => b.id === ticket).refundsDue, 1);

    paystack.down = true;
    assert.equal((await refund()).status, 502);
    paystack.down = false;
    const results = await Promise.all([refund(), refund()]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(paystack.refunds.length, 1);
    assert.equal((await mine(ticket)).paymentStatus, 'refunded');
});

test('password hashes are never sent, and field names cannot carry SQL', async () => {
    for (const url of ['/admin/customers', '/admin/admins', '/admin/customers/1', '/admin/admins/1']) {
        const res = await staff('GET', url);
        assert.equal(res.status, 200, url);
        assert.ok(!res.text.includes('$2b$'), url);
    }
    await staff('POST', '/admin/trains', { code: 'AB-2', 'code) VALUES (1) -- ': 1 });
    assert.equal((await staff('GET', '/admin/trains')).data.length, 2);
    await request('PUT', '/customers', { token: ada, body: { password: 'Another-passw0rd!' } });
    assert.ok(await login('/login', 'ada@example.com'));
    assert.equal((await request('PUT', '/customers', { token: ada, body: { gender: 'Other' } })).status, 422);
});

test('a password can be reset with the emailed code', async () => {
    const forgot = email => request('POST', '/forgot-password', { body: { email } });
    assert.equal((await forgot('ada@example.com')).status, 503);
    process.env.BREVO_API_KEY = 'not-a-real-key';
    process.env.EMAIL_FROM = 'no-reply@example.com';

    const unknown = await forgot('nobody@example.com');
    const known = await forgot('ada@example.com');
    assert.deepEqual(unknown.data, known.data);
    await forgot('ada@example.com'); // within a minute: no second email
    assert.equal(emails.length, 1);
    const code = emails[0].textContent.match(/\b\d{6}\b/)[0];
    const wrong = code === '000000' ? '000001' : '000000';

    const body = { email: 'ada@example.com', password: 'Fresh-passw0rd!' };
    assert.equal((await request('POST', '/verify-otp', { body: { email: body.email, code: wrong } })).status, 400);
    assert.equal((await request('POST', '/verify-otp', { body: { email: body.email, code } })).status, 200);
    assert.equal((await request('POST', '/reset-password', { body: { ...body, code } })).status, 200);
    assert.ok(await login('/login', body.email, body.password));
    assert.equal((await request('POST', '/reset-password', { body: { ...body, code } })).status, 400);
});

test('five wrong guesses kill a code', async () => {
    const PasswordReset = require('../models/PasswordReset');
    const code = await PasswordReset.create('guess@example.com');
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) assert.equal(await PasswordReset.check('guess@example.com', wrong), false);
    assert.equal(await PasswordReset.check('guess@example.com', code), false);
});

test('repeated wrong passwords are slowed down', async () => {
    let status;
    for (let i = 0; i < 12; i++) status = (await request('POST', '/login', { body: { email: 'ada@example.com', password: 'no' } })).status;
    assert.equal(status, 429);
});
