const Model = require("./Model")
const connection = require("./connection")

// A paid booking keeps its seats. A pending one keeps them until its hold runs out.
const HOLDS_SEATS = `(b.status = 'Paid' OR (b.status = 'Pending' AND b.holdExpiresAt > NOW()))`;

class Seat extends Model {

    // SQL condition: is this seat taken on this trip? Both arguments are SQL expressions.
    static takenSql(seatId, scheduleId) {
        return `EXISTS (
            SELECT 1 FROM bookedSeats bs
            JOIN bookings b ON bs.bookingId = b.id
            WHERE bs.seatId = ${seatId} AND b.scheduleId = ${scheduleId} AND ${HOLDS_SEATS}
        )`;
    }

    // SQL count of the seats still free on the trip in the outer query's "s" (schedules) row
    static freeSeatsSql() {
        return `(
            SELECT COUNT(*) FROM seats se
            JOIN coaches c ON se.coachId = c.id
            WHERE c.trainId = s.trainId
            AND se.status = 'Available'
            AND NOT ${this.takenSql('se.id', 's.id')}
        )`;
    }

    // The coach's seats, with status showing whether each can be booked on this trip
    static async findByCoachForTrip(coachId, scheduleId) {
        const [rows] = await connection.execute(
            `SELECT se.id, se.code, se.coachId, se.travelClassId,
                IF(se.status = 'Available' AND NOT ${this.takenSql('se.id', '?')},
                    'Available', 'Unavailable') AS status
             FROM seats se WHERE se.coachId = ? ORDER BY se.id`,
            [scheduleId, coachId]
        );
        return rows;
    }

    // Live bookings on this trip that hold any of these seats
    static async findHolders(conn, scheduleId, seatIds, exceptBookingId = 0) {
        const [rows] = await conn.query(
            `SELECT bs.seatId, b.id AS bookingId, b.customerId, b.status, b.paymentStatus
             FROM bookedSeats bs
             JOIN bookings b ON bs.bookingId = b.id
             WHERE b.scheduleId = ? AND bs.seatId IN (?) AND b.id <> ? AND ${HOLDS_SEATS}`,
            [scheduleId, seatIds, exceptBookingId]
        );
        return rows;
    }

}

module.exports = Seat
