const Model = require("./Model");
const connection = require("./connection")

class BookedSeat extends  Model {

    // Seats on this customer's own bookings
    static async findByCustomerId(customerId) {
        const [rows] = await connection.execute(
            `SELECT bs.* FROM ${this.tableName} bs
             JOIN bookings b ON bs.bookingId = b.id
             WHERE b.customerId = ?`,
            [customerId]
        );
        return rows.map(row => new this(row))
    }

}

module.exports = BookedSeat