// Adds what newer code needs to an existing database. Runs at start-up, only ever
// adds, and is safe to run again.
const connection = require('./connection')

module.exports = async () => {
    await connection.query(`
        CREATE TABLE IF NOT EXISTS passwordResets (
            email VARCHAR(255) PRIMARY KEY,
            codeHash CHAR(64) NOT NULL,
            attempts INT UNSIGNED NOT NULL DEFAULT 0,
            sentAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            expiresAt TIMESTAMP NOT NULL
        )`)
    const [columns] = await connection.query(`SHOW COLUMNS FROM bookings LIKE 'boardedAt'`)
    if (!columns.length) await connection.query('ALTER TABLE bookings ADD COLUMN boardedAt TIMESTAMP NULL')
}
