const crypto = require('crypto')
const connection = require('../models/connection')
const httpError = require('../httpError')
const { jwtSecret } = require('../config')

const sign = id => crypto.createHmac('sha256', jwtSecret).update(`ticket:${id}`).digest('hex').slice(0, 20)

// What a ticket's QR code holds. It can't be made up without the server's secret.
const codeFor = id => `SWYFT.${id}.${sign(id)}`

// Returns the booking id, or null if the code was not made by this server
const readCode = code => {
    const [prefix, id, signature = ''] = String(code).trim().split('.')
    if (prefix !== 'SWYFT' || !/^\d+$/.test(id)) return null
    const expected = Buffer.from(sign(id))
    const given = Buffer.from(signature)
    return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? Number(id) : null
}

const board = async code => {
    const id = readCode(code)
    if (!id) throw httpError(400, 'This is not a SwyftRails ticket')

    const [[ticket]] = await connection.execute(
        `SELECT b.status, b.boardedAt, s.arrivalTime < NOW() AS isOver,
            CONCAT(cu.firstName, ' ', cu.surname) AS passengerName,
            t.code AS trainName, st1.name AS fromStation, st2.name AS toStation, s.departureTime,
            (SELECT GROUP_CONCAT(seat.code ORDER BY seat.id SEPARATOR ', ')
             FROM bookedSeats bs JOIN seats seat ON bs.seatId = seat.id WHERE bs.bookingId = b.id) AS seats
         FROM bookings b
         JOIN customers cu ON b.customerId = cu.id
         JOIN schedules s ON b.scheduleId = s.id
         LEFT JOIN trains t ON s.trainId = t.id
         LEFT JOIN stations st1 ON s.departureStation = st1.id
         LEFT JOIN stations st2 ON s.stationId = st2.id
         WHERE b.id = ?`, [id])
    if (!ticket) throw httpError(404, 'This booking no longer exists')
    if (ticket.status !== 'Paid') throw httpError(409, `This booking is ${ticket.status.toLowerCase()}, not paid`)
    if (ticket.isOver) throw httpError(409, 'This trip is over')

    // Only one scan can win, however close together two are
    const [used] = await connection.execute(
        `UPDATE bookings SET boardedAt = NOW() WHERE id = ? AND boardedAt IS NULL AND status = 'Paid'`, [id])
    if (!used.affectedRows) throw httpError(409, 'This ticket has already been used')

    const { status, boardedAt, isOver, ...details } = ticket
    return { bookingId: id, ...details }
}

module.exports = { codeFor, readCode, board }
