const Booking = require("../models/Booking")
const payments = require("../services/payments")
const tickets = require("../services/tickets")

let storeBooking = async (req, res) => {
    const bookingId = await Booking.createBooking({
        ...req.body,
        customerId: req.customer.id
    });

    res.status(201).json({
        message: "Booking created successfully",
        bookingId
    });
}

// Lets a customer give up an unpaid booking, so its seats are free at once
let cancelBooking = async (req, res) => {
    const booking = await Booking.findForCustomer(req.params.id, req.customer.id)
    if (!booking) return res.status(404).json({ message: 'Booking not found' })

    // An attempt we haven't heard about may have gone through
    await payments.settleEarlierAttempts(booking.id)
    await Booking.cancelBooking(booking.id, { unpaidOnly: true })
    res.json({ message: 'Booking cancelled', bookingId: booking.id, status: 'Cancelled' })
}

let findBooking = async (req, res) => {
    const { id } = req.params;
    // This handler also serves the admin route, where any booking may be read
    let booking = req.admin
        ? await Booking.findById(id)
        : await Booking.findForCustomer(id, req.customer.id)
    if (!booking) return res.status(404).json({ message: 'Booking not found' })
    res.send(booking);
}

let allBookings = async (req, res) => {
    const results = await Booking.findByCustomerId(req.customer.id);
    // A paid ticket carries a signed code for its QR
    res.send(results.map(booking => booking.status === 'Paid'
        ? { ...booking, ticketCode: tickets.codeFor(booking.id) }
        : booking));
}

// Sends back the money for payments that could not be kept
let refundBooking = async (req, res) => {
    const { id } = await Booking.findByIdOrFail(req.params.id);
    const count = await payments.refund(id);
    res.json({ message: count === 1 ? 'Refund sent to Paystack' : `${count} refunds sent to Paystack` });
}

// A scan at the gate: checks the ticket and marks it used
let boardTicket = async (req, res) => {
    res.json(await tickets.board(req.body.code));
}

// Staff list: every customer's bookings
let allBookingsForStaff = async (req, res) => {
    res.send(await Booking.findAllWithDetails());
}

// Staff may cancel any booking, paid or not. A paid one is marked refund_due.
let cancelBookingForStaff = async (req, res) => {
    const { id } = await Booking.findByIdOrFail(req.params.id);

    // An attempt we haven't heard about may have gone through
    await payments.settleEarlierAttempts(id);
    await Booking.cancelBooking(id);
    res.json({ message: 'Booking cancelled' });
}

module.exports = { storeBooking, allBookings, allBookingsForStaff, findBooking, cancelBooking, cancelBookingForStaff, refundBooking, boardTicket }
