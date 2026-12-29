const pick = require('../pick')
const BookedSeat = require("../models/bookedSeat.js")

// Model.add() uses property names as column names, so never pass it a raw body
const SEAT_FIELDS = ['seatId', 'passengerType', 'phone', 'email', 'nin', 'amount']

// Staff only. Customers get their seats from POST /bookings, which checks price and availability
let storeBookedSeat = async (req, res) => {
    let bookedSeat = new BookedSeat({ bookingId: req.body.bookingId })
    for (const field of SEAT_FIELDS) {
        if (req.body[field] !== undefined) bookedSeat[field] = req.body[field]
    }
    await bookedSeat.add()
    if (bookedSeat.id) {
        res.send('bookedSeat saved successfully')
    } else {
        res.send('Unable to save bookedSeat')
    }
}

let updateBookedSeat = async (req, res) => {
    const { id } = req.params;
    let bookedSeat = await BookedSeat.findByIdOrFail(id)
    bookedSeat.setProp(pick(req.body, SEAT_FIELDS))
    res.send(await bookedSeat.update())
}

let deleteBookedSeat = async (req, res) => {
    const { id } = req.params;
    res.send(await BookedSeat.delete(id))
}

let findBookedSeat = async (req, res) => {
    const { id } = req.params;
    let bookedSeat = await BookedSeat.findById(id)
    res.send(bookedSeat);
}

let allBookedSeats = async (req, res) => {
    let results = req.admin
        ? await BookedSeat.find()
        : await BookedSeat.findByCustomerId(req.customer.id)
    res.send(results)
}

module.exports = { storeBookedSeat, allBookedSeats, findBookedSeat, updateBookedSeat, deleteBookedSeat }
