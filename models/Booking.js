const Model = require("./Model")
const connection = require("./connection")
const Fare = require("./Fare")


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
                b.status,
                b.paymentStatus,
                CONCAT(cu.firstName, ' ', cu.surname) AS passengerName,
                cu.email AS passengerEmail,
                cu.phone AS passengerPhone,
                t.code AS trainName,
                st1.name AS fromStation,
                st2.name AS toStation,
                bs.seats,
                bs.totalAmount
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


    static async createBooking(data) {

        // Read before opening the transaction, so a booking never holds one
        // pooled connection while waiting for another
        const pricing = await Fare.findWithAmounts();

        const conn = await connection.getConnection();

        try {

            // const [testRows] = await conn.execute(
            //     `SELECT id, code, status FROM seats WHERE id = ?`,
            //     [2]
            // );

            // console.log("NODE SEAT TEST:", testRows);
            await conn.beginTransaction();

            //Get Schedule and train
            const [scheduleRows] = await conn.execute(
                `SELECT * FROM schedules WHERE id = ?`,
                [data.scheduleId]
            );

            if (scheduleRows.length === 0) {
                throw new Error("Schedule not found");

            };

            const schedule = scheduleRows[0];

            if (!schedule.trainId) {
                throw new Error("Schedule is not linked to a train");
            }


            const bookingResult = await conn.execute(
                `INSERT INTO bookings
    (date, arrivalTime, departureTime, scheduleId, customerId, status, paymentStatus)
    VALUES (?,?,?,?,?,?,?)`,
                [
                    schedule.departureTime,
                    schedule.arrivalTime,
                    schedule.departureTime,
                    data.scheduleId,
                    data.customerId,
                    'Pending',
                    'unpaid'
                ]
            );
            const bookingId = bookingResult[0].insertId;

            const selectedClass = pricing.find(
                item => Number(item.travelClassId) === Number(data.travelClassId)
            );

            if (!selectedClass) {
                throw new Error("Travel class pricing not found");
            }

            for (const passenger of data.passengers) {

                //check if seat exists and is available

                const [seatRows] = await conn.execute(
                    `SELECT s.*, c.trainId, c.travelClassId
                    FROM seats s
                    INNER JOIN coaches c ON s.coachId = c.id
                    WHERE s.id = ?
                    FOR UPDATE`,
                    [passenger.seatId]
                );

                if (seatRows.length === 0) {
                    throw new Error(
                        `Seat ${passenger.seatId} does not exist`
                    );
                }

                const seat = seatRows[0];

                if (seat.status !== "Available") {
                    throw new Error(
                        `Seat ${passenger.seatId} is not available`
                    );
                }

                //seat must belong to the same train as the schedule
                if (seat.trainId !== schedule.trainId) {
                    throw new Error(
                        `Seat ${passenger.seatId} does not belong to this train`
                    );
                }

                if (
                    data.travelClassId &&
                    Number(seat.travelClassId) !== Number(data.travelClassId)
                ) {
                    throw new Error(
                        `Seat ${passenger.seatId} doesn't belong to the selected travel class `
                    );
                }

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

                await conn.execute(
                    `
                    UPDATE seats
                    SET status = 'Unavailable'
                    WHERE id = ?
                    `,
                    [passenger.seatId]
                );
            }

            await conn.commit();
            return bookingId;


        } catch (error) {
            await conn.rollback();
            throw error;

        }

        finally {
            conn.release();
        }
    }

}

module.exports = Booking