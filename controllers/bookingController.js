const Booking = require("../models/Booking")
const payments = require("../services/payments")

let storeBooking = async (req, res) => {
    try {
        const customerId = req.customer.id;

        const bookingId = await Booking.createBooking({
            ...req.body,
            customerId
        });

        res.status(201).json({
            message: "Booking created successfully",
            bookingId
        });
    } catch (error) {
        console.error("Error creating booking:", error);

        res.status(error.status || 400).json({
            message: error.message
        });
    }
}

let updateBooking = async (req, res) => {
    const { id } = req.params;
    let booking = await Booking.findByIdOrFail(id)
    booking.setProp(req.body)
    res.send(await booking.update())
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

let deleteBooking = async (req, res) => {
    const { id } = req.params;
    res.send(await Booking.delete(id))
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
    try {
        const customerId = req.customer.id;
        let results = await Booking.findByCustomerId(customerId);
        res.send(results);
    } catch (error) {
        console.error("Error fetching bookings:", error);
        res.status(500).json({ message: "Internal server error" });
    }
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

module.exports = { storeBooking, allBookings, allBookingsForStaff, findBooking, updateBooking, cancelBooking, cancelBookingForStaff, deleteBooking }
