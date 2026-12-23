const BookedSeat = require("../models/bookedSeat.js")
const Booking = require("../models/Booking")

// Model.add() uses property names as column names, so never pass it a raw body
const SEAT_FIELDS = ['seatId', 'passengerType', 'phone', 'email', 'nin', 'amount']

let storeBookedSeat = async (req, res) => {
    let { bookingId } = req.body
    // This handler also serves the admin route, where any booking may be changed
    if (!req.admin) {
        const booking = await Booking.findForCustomer(bookingId, req.customer.id)
        if (!booking) return res.status(404).json({ message: 'Booking not found' })
        bookingId = booking.id
    }
    let bookedSeat = new BookedSeat({ bookingId })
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
    bookedSeat.setProp(req.body)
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