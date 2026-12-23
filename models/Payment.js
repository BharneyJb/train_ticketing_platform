const Model = require("./Model")
const connection = require("./connection")

// One row per attempt to pay for a booking, so a retry never loses track of an earlier one.
// status is Paystack's own status, or 'refund_due' if the money arrived but can't be used.
class Payment extends Model {

    static async start(bookingId, reference, amountKobo) {
        await connection.execute(
            `INSERT INTO payments (bookingId, reference, amountKobo) VALUES (?,?,?)`,
            [bookingId, reference, amountKobo]
        );
        await connection.execute(
            `UPDATE bookings SET paymentReference = ?, paymentStatus = 'initialized'
             WHERE id = ? AND status = 'Pending'`,
            [reference, bookingId]
        );
    }

    static async findForCustomer(reference, customerId) {
        const [rows] = await connection.execute(
            `SELECT p.* FROM payments p
             JOIN bookings b ON p.bookingId = b.id
             WHERE p.reference = ? AND b.customerId = ?`,
            [reference, customerId]
        );
        return rows.length ? new this(rows[0]) : null
    }

    // Attempts whose money is not accounted for. A failed or abandoned one counts too,
    // because the customer can still finish it in a checkout page that is open somewhere.
    static async findUnsettled(bookingId) {
        const [rows] = await connection.execute(
            `SELECT * FROM payments
             WHERE bookingId = ? AND status NOT IN ('success', 'refund_due')
             ORDER BY id DESC`,
            [bookingId]
        );
        return rows.map(row => new this(row))
    }

}

module.exports = Payment
