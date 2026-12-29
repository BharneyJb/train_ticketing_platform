const crypto = require('crypto')
const connection = require('./connection')
const { jwtSecret } = require('../config')

const MINUTES = 10
const MAX_ATTEMPTS = 5

// Keyed with the server's secret: a 6-digit code would be easy to recover from a plain hash
const hash = (email, code) =>
    crypto.createHmac('sha256', jwtSecret).update(`${email.toLowerCase()}:${code}`).digest('hex')

// Returns a new code, or null if one was sent less than a minute ago
const create = async email => {
    const [recent] = await connection.execute(
        'SELECT 1 FROM passwordResets WHERE email = ? AND sentAt > NOW() - INTERVAL 1 MINUTE', [email])
    if (recent.length) return null

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
    await connection.execute(
        `REPLACE INTO passwordResets (email, codeHash, attempts, sentAt, expiresAt)
         VALUES (?, ?, 0, NOW(), NOW() + INTERVAL ${MINUTES} MINUTE)`,
        [email, hash(email, code)])
    return code
}

// True if the code is right and still usable. Every wrong guess counts against it.
const check = async (email, code) => {
    // Counting first means guesses made at the same moment can't all slip through
    const [counted] = await connection.execute(
        `UPDATE passwordResets SET attempts = attempts + 1
         WHERE email = ? AND expiresAt > NOW() AND attempts < ${MAX_ATTEMPTS}`, [email])
    if (!counted.affectedRows) return false

    const [rows] = await connection.execute(
        'SELECT 1 FROM passwordResets WHERE email = ? AND codeHash = ?', [email, hash(email, code)])
    if (!rows.length) return false
    // A right code is not a guess
    await connection.execute('UPDATE passwordResets SET attempts = attempts - 1 WHERE email = ?', [email])
    return true
}

const remove = email => connection.execute('DELETE FROM passwordResets WHERE email = ?', [email])

module.exports = { create, check, remove, MINUTES }
