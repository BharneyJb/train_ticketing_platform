const Model = require("./Model")
const connection = require("./connection")
const Fare = require("./Fare")
const Seat = require("./Seat")
const httpError = require("../httpError")

// How long an unpaid booking keeps its seats. Starting a payment restarts the clock.
const HOLD_MINUTES = Number(process.env.SEAT_HOLD_MINUTES) || 15;


const MAX_PASSENGERS = 6;

// 'Expired': unpaid, and the seats are no longer held
const SHOWN_STATUS = `IF(
    b.status = 'Pending' AND (b.holdExpiresAt IS NULL OR b.holdExpiresAt <= NOW()),
    'Expired', b.status
)`;

class Booking extends Model {

    // Returns the booking only if it belongs to this customer
    static async findForCustomer(id, customerId) {
        if (!Number.isInteger(Number(id))) return null
        const [rows] = await connection.execute(
            `SELECT * FROM ${this.tableName} WHERE id = ? AND customerId = ?`,
            [Number(id), customerId]
        );
        return rows.length ? new this(rows[0]) : null
    }

    static async findByCustomerId(customerId) {
        const [rows] = await connection.execute(
            `
        SELECT
            b.id,
            b.date,
            b.arrivalTime,
            b.departureTime,
            b.scheduleId,
            b.customerId,
            b.paymentStatus,
            b.holdExpiresAt,
            b.boardedAt,

            ${SHOWN_STATUS} AS status,

            t.code AS trainName,
            t.code AS trainNumber,

            st1.name AS fromStation,
            st2.name AS toStation,

            (
                SELECT GROUP_CONCAT(
                    CONCAT(
                        c.code,
                        REPLACE(seat.code, CONCAT(c.code, '-'), '')
                    )
                    SEPARATOR ', '
                )
                FROM bookedSeats bs
                JOIN seats seat
                    ON bs.seatId = seat.id
                JOIN coaches c
                    ON seat.coachId = c.id
                WHERE bs.bookingId = b.id
            ) AS seats,

            (
                SELECT GROUP_CONCAT(
                    bs.passengerType
                    SEPARATOR ', '
                )
                FROM bookedSeats bs
                WHERE bs.bookingId = b.id
            ) AS passengerTypes,

            (
                SELECT SUM(bs.amount)
                FROM bookedSeats bs
                WHERE bs.bookingId = b.id
            ) AS totalAmount,

            (
                SELECT GROUP_CONCAT(
                    DISTINCT tc.name
                    SEPARATOR ', '
                )
                FROM bookedSeats bs
                JOIN seats seat
                    ON bs.seatId = seat.id
                JOIN coaches c
                    ON seat.coachId = c.id
                JOIN travelClasses tc
                    ON c.travelClassId = tc.id
                WHERE bs.bookingId = b.id
            ) AS travelClass

        FROM bookings b

        JOIN schedules s
            ON b.scheduleId = s.id

        JOIN trains t
            ON s.trainId = t.id

        JOIN stations st1
            ON s.departureStation = st1.id

        JOIN stations st2
            ON s.stationId = st2.id

        WHERE b.customerId = ?

        ORDER BY b.id DESC
        `,
            [customerId]
        );

        return rows;
    }


    // Every customer's bookings, for staff. LEFT JOINs keep a booking listed even
    // when its schedule isn't linked to a train or station.
    static async findAllWithDetails() {
        const [rows] = await connection.query(`
            SELECT
                b.id,
                b.scheduleId,
                b.customerId,
                b.departureTime,
                b.arrivalTime,
                ${SHOWN_STATUS} AS status,
                b.paymentStatus,
                CONCAT(cu.firstName, ' ', cu.surname) AS passengerName,
                cu.email AS passengerEmail,
                cu.phone AS passengerPhone,
                t.code AS trainName,
                st1.name AS fromStation,
                st2.name AS toStation,
                bs.seats,
                bs.totalAmount,
                b.boardedAt,
                (SELECT COUNT(*) FROM payments p WHERE p.bookingId = b.id AND p.status = 'refund_due') AS refundsDue
            FROM bookings b
            JOIN customers cu ON b.customerId = cu.id
            JOIN schedules s ON b.scheduleId = s.id
            LEFT JOIN trains t ON s.trainId = t.id
            LEFT JOIN stations st1 ON s.departureStation = st1.id
            LEFT JOIN stations st2 ON s.stationId = st2.id
            LEFT JOIN (
                SELECT
                    booked.bookingId,
                    GROUP_CONCAT(seat.code ORDER BY seat.id SEPARATOR ', ') AS seats,
                    SUM(booked.amount) AS totalAmount
                FROM bookedSeats booked
                JOIN seats seat ON booked.seatId = seat.id
                GROUP BY booked.bookingId
            ) bs ON bs.bookingId = b.id
            ORDER BY b.id DESC
        `);

        return rows;
    }

    // Runs work(conn, schedule) in a transaction that has the trip to itself. Everything
    // that takes or frees seats goes through here, so two requests can't both see a seat as
    // free. The lock must come first: later reads then see what the last holder committed.
    static async withTripLocked(scheduleId, work) {
        const conn = await connection.getConnection();
        try {
            await conn.beginTransaction();
            const [[schedule]] = await conn.execute(
                `SELECT * FROM schedules WHERE id = ? FOR UPDATE`,
                [scheduleId]
            );
            if (!schedule) throw httpError(404, "Schedule not found");

            const result = await work(conn, schedule);
            await conn.commit();
            return result;
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    }

    // The same, starting from a booking: work(conn, booking, seatIds)
    static async withBookingLocked(bookingId, work) {
        const found = await this.findById(bookingId);
        if (!found) throw httpError(404, "Booking not found");

        return this.withTripLocked(found.scheduleId, async conn => {
            const [[booking]] = await conn.execute(
                `SELECT * FROM bookings WHERE id = ? FOR UPDATE`,
                [bookingId]
            );
            const [seats] = await conn.execute(
                `SELECT seatId, amount FROM bookedSeats WHERE bookingId = ?`,
                [bookingId]
            );
            booking.totalAmount = seats.reduce((sum, seat) => sum + Number(seat.amount), 0);
            return work(conn, booking, seats.map(seat => seat.seatId));
        });
    }

    static async createBooking(data) {

        // Read before opening the transaction, so a booking never holds one
        // pooled connection while waiting for another
        const pricing = await Fare.findWithAmounts();

        const passengers = Array.isArray(data.passengers) ? data.passengers : [];
        const seatIds = passengers.map(passenger => Number(passenger.seatId));
        if (seatIds.length === 0) {
            throw httpError(400, "Choose at least one seat");
        }
        if (seatIds.length > MAX_PASSENGERS) {
            throw httpError(400, `You can book up to ${MAX_PASSENGERS} seats at once`);
        }
        // Anything but 'Adult' would otherwise be charged the child fare
        if (!passengers.every(passenger => ['Adult', 'Child'].includes(passenger.passengerType))) {
            throw httpError(400, "Each passenger must be an Adult or a Child");
        }
        if (new Set(seatIds).size !== seatIds.length) {
            throw httpError(400, "Each passenger needs a different seat");
        }

        const selectedClass = pricing.find(
            item => Number(item.travelClassId) === Number(data.travelClassId)
        );
        if (!selectedClass) {
            throw httpError(400, "Travel class pricing not found");
        }

        return this.withTripLocked(data.scheduleId, async (conn, schedule) => {
            if (!schedule.trainId) {
                throw httpError(400, "Schedule is not linked to a train");
            }

            for (const seatId of seatIds) {
                const [[seat]] = await conn.execute(
                    `SELECT s.*, c.trainId, c.travelClassId
                    FROM seats s
                    INNER JOIN coaches c ON s.coachId = c.id
                    WHERE s.id = ?`,
                    [seatId]
                );
                if (!seat) {
                    throw httpError(400, `Seat ${seatId} does not exist`);
                }
                // Out of service. Whether it is taken on this trip is checked below.
                if (seat.status !== "Available") {
                    throw httpError(409, `Seat ${seat.code} is not available`);
                }
                if (seat.trainId !== schedule.trainId) {
                    throw httpError(400, `Seat ${seat.code} does not belong to this train`);
                }
                if (Number(seat.travelClassId) !== Number(data.travelClassId)) {
                    throw httpError(400, `Seat ${seat.code} doesn't belong to the selected travel class`);
                }
            }

            const superseded = new Set();
            for (const holder of await Seat.findHolders(conn, schedule.id, seatIds)) {
                if (holder.customerId !== data.customerId || holder.status === 'Paid') {
                    throw httpError(409, "Sorry, that seat has just been booked. Please choose another seat.");
                }
                // The customer's own unpaid booking. Replace it only if no payment was
                // started, because a started one may still go through.
                if (holder.paymentStatus !== 'unpaid') {
                    throw httpError(409, "You already have a booking for this seat. Complete its payment from My Tickets.");
                }
                superseded.add(holder.bookingId);
            }
            for (const bookingId of superseded) {
                await conn.execute(`UPDATE bookings SET status = 'Cancelled' WHERE id = ?`, [bookingId]);
            }

            const [{ insertId: bookingId }] = await conn.execute(
                `INSERT INTO bookings
                (date, arrivalTime, departureTime, scheduleId, customerId, status, paymentStatus, holdExpiresAt)
                VALUES (?,?,?,?,?,'Pending','unpaid', NOW() + INTERVAL ? MINUTE)`,
                [
                    schedule.departureTime,
                    schedule.arrivalTime,
                    schedule.departureTime,
                    schedule.id,
                    data.customerId,
                    HOLD_MINUTES
                ]
            );

            for (const passenger of passengers) {
                await conn.execute(
                    `
                    INSERT INTO bookedSeats
                    (
                    bookingId, seatId, passengerType, phone, email, nin, amount
                    )
                    VALUES (?,?,?,?,?,?,?)
                    `,
                    [
                        bookingId,
                        passenger.seatId,
                        passenger.passengerType,
                        passenger.phone || null,
                        passenger.email || null,
                        passenger.nin || null,
                        passenger.passengerType === "Adult"
                            ? selectedClass.adultAmount
                            : selectedClass.childAmount
                    ]
                );
            }

            return bookingId;
        });
    }

    // Holds an unpaid booking's seats for another HOLD_MINUTES so it can be paid for. An
    // expired booking gets its seats back if nobody else took them. Returns the booking.
    static async renewHold(bookingId) {
        return this.withBookingLocked(bookingId, async (conn, booking, seatIds) => {
            if (booking.status !== 'Pending') {
                throw httpError(409, `This booking is ${booking.status.toLowerCase()} and can't be paid for`);
            }
            if (await this.seatsTakenByOthers(conn, booking, seatIds)) {
                throw httpError(409, "Your seat was released and someone else has booked it. Please make a new booking.");
            }
            await conn.execute(
                `UPDATE bookings SET holdExpiresAt = NOW() + INTERVAL ? MINUTE WHERE id = ?`,
                [HOLD_MINUTES, booking.id]
            );
            const [[{ holdExpiresAt }]] = await conn.execute(
                `SELECT holdExpiresAt FROM bookings WHERE id = ?`, [booking.id]
            );
            return { ...booking, holdExpiresAt };
        });
    }

    // Records what Paystack says about one attempt, and issues the ticket if it was paid.
    // Returns {status: the attempt's status, booking}. Safe to call again for the same one.
    static async recordPayment({ id, bookingId }, result) {
        return this.withBookingLocked(bookingId, async (conn, booking, seatIds) => {
            const [[payment]] = await conn.execute(
                `SELECT * FROM payments WHERE id = ? FOR UPDATE`, [id]
            );
            if (['success', 'refund_due', 'refunded'].includes(payment.status)) {
                return { status: payment.status, booking };
            }

            let status = result.status;
            if (status === 'success') {
                const usable = Number(result.amount) === payment.amountKobo
                    && result.currency === 'NGN'
                    && booking.status === 'Pending'
                    && !await this.seatsTakenByOthers(conn, booking, seatIds);

                if (usable) {
                    booking.status = 'Paid';
                    booking.paymentStatus = 'success';
                } else {
                    // Money we can't use: wrong amount, already paid, cancelled, or it came
                    // after the hold ran out and the seat went to someone else
                    status = 'refund_due';
                    if (booking.status !== 'Paid') {
                        booking.status = 'Cancelled';
                        booking.paymentStatus = 'refund_due';
                    }
                }
            } else if (booking.status === 'Pending' && booking.paymentReference === payment.reference) {
                booking.paymentStatus = status;
            }

            await conn.execute(`UPDATE payments SET status = ? WHERE id = ?`, [status, payment.id]);
            await conn.execute(
                `UPDATE bookings SET status = ?, paymentStatus = ? WHERE id = ?`,
                [booking.status, booking.paymentStatus, booking.id]
            );
            return { status, booking };
        });
    }

    // Cancels a booking, which frees its seats. A paid one is marked 'refund_due', but no
    // refund is sent. Pass unpaidOnly to refuse paid bookings.
    static async cancelBooking(bookingId, { unpaidOnly = false } = {}) {
        return this.withBookingLocked(bookingId, async (conn, booking) => {
            if (booking.status === 'Cancelled') {
                throw httpError(409, "This booking is already cancelled");
            }
            const paid = booking.status === 'Paid';
            if (paid && unpaidOnly) {
                throw httpError(409, "This booking has been paid for and can't be cancelled here");
            }
            await conn.execute(
                `UPDATE bookings SET status = 'Cancelled', paymentStatus = ? WHERE id = ?`,
                [paid ? 'refund_due' : booking.paymentStatus, booking.id]
            );
            if (paid) {
                await conn.execute(
                    `UPDATE payments SET status = 'refund_due' WHERE bookingId = ? AND status = 'success'`,
                    [booking.id]
                );
            }
        });
    }

    static async seatsTakenByOthers(conn, booking, seatIds) {
        if (seatIds.length === 0) return false;
        const holders = await Seat.findHolders(conn, booking.scheduleId, seatIds, booking.id);
        return holders.length > 0;
    }

}

module.exports = Booking
