const Model = require("./Model")
const connection = require("./connection")
const httpError = require("../httpError")

class Coach extends Model {
    static async findByIdTrainAndClass(trainId, travelClassId) {
        const sql = `SELECT * FROM  coaches
                                WHERE trainId = ?
                                AND travelClassId = ?
                                ORDER BY id
                        `;

        const [rows] = await connection.query(sql, [
            trainId, travelClassId
        ]);

        return rows;
    }

    static async findAllWithDetails() {
        const [rows] = await connection.query(`
            SELECT c.id, c.code, c.trainId, c.travelClassId, t.code AS trainCode, tc.name AS travelClass,
                (SELECT COUNT(*) FROM seats s WHERE s.coachId = c.id) AS seatCount
            FROM coaches c
            JOIN trains t ON c.trainId = t.id
            JOIN travelClasses tc ON c.travelClassId = tc.id
            ORDER BY t.code, c.code`);
        return rows;
    }

    static async seats(coachId) {
        const [rows] = await connection.execute(
            'SELECT id, code, status FROM seats WHERE coachId = ? ORDER BY id', [coachId]);
        return rows;
    }

    static async createWithSeats({ code, trainId, travelClassId }, seatCount) {
        const [taken] = await connection.execute(
            'SELECT 1 FROM coaches WHERE trainId = ? AND code = ?', [trainId, code]);
        if (taken.length) throw httpError(409, `This train already has a coach ${code}`);

        const conn = await connection.getConnection();
        try {
            await conn.beginTransaction();
            const [{ insertId }] = await conn.execute(
                'INSERT INTO coaches (code, trainId, travelClassId) VALUES (?,?,?)', [code, trainId, travelClassId]);
            for (let n = 1; n <= seatCount; n++) {
                await conn.execute('INSERT INTO seats (code, coachId, travelClassId) VALUES (?,?,?)',
                    [`${code}-${n}`, insertId, travelClassId]);
            }
            await conn.commit();
            return insertId;
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    }

    // The database refuses this if any of the seats has ever been booked
    static async deleteWithSeats(id) {
        const conn = await connection.getConnection();
        try {
            await conn.beginTransaction();
            await conn.execute('DELETE FROM seats WHERE coachId = ?', [id]);
            const [result] = await conn.execute('DELETE FROM coaches WHERE id = ?', [id]);
            await conn.commit();
            return result.affectedRows > 0;
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    }

}




module.exports = Coach