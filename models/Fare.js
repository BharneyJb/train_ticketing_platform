const Model = require("./Model")
const connection = require("./connection")
class Fare extends Model {
    static async findWithAmounts() {
        const sql = `
                        SELECT
                        tc.id AS travelClassId,
                        tc.name AS travelClass,

                        MAX(
                            CASE 
                                WHEN f.passengerType = 'Adult' 
                                THEN a.amount
                         END
                        ) AS adultAmount,

                        MAX(
                        CASE 
                            WHEN f.passengerType = 'Child'
                            THEN a.amount
                        END    
    ) AS childAmount

    FROM  fares f

    INNER JOIN travelClasses tc ON f.travelClassId = tc.id

    INNER JOIN amounts a ON  f.amountId = a.id

    GROUP BY tc.id, tc.name 
    ORDER BY tc.id

                `;
        const [rows] = await connection.query(sql)
        return rows;
    }

    // amounts: { Adult: number, Child: number }. Each price gets a new amounts row,
    // because an existing row may be shared with another travel class.
    static async setPricing(travelClassId, amounts) {
        const conn = await connection.getConnection();

        try {
            await conn.beginTransaction();

            for (const [passengerType, amount] of Object.entries(amounts)) {
                const [{ insertId: amountId }] = await conn.execute(
                    `INSERT INTO amounts (amount) VALUES (?)`,
                    [amount]
                );
                const [updated] = await conn.execute(
                    `UPDATE fares SET amountId = ? WHERE travelClassId = ? AND passengerType = ?`,
                    [amountId, travelClassId, passengerType]
                );
                if (updated.affectedRows === 0) {
                    await conn.execute(
                        `INSERT INTO fares (passengerType, travelClassId, amountId) VALUES (?, ?, ?)`,
                        [passengerType, travelClassId, amountId]
                    );
                }
            }

            await conn.commit();
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    }
}


module.exports = Fare