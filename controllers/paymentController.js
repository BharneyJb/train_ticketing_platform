const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const payments = require('../services/payments');

const PAID = { status: 'Paid', paymentStatus: 'success' };

// Used for the first payment and for every retry
const initializePayment = async (req, res) => {
    const { bookingId } = req.body;
    if (!bookingId) {
        return res.status(400).json({ message: 'Booking ID is required' });
    }

    let booking = await Booking.findForCustomer(bookingId, req.customer.id);
    if (!booking) {
        return res.status(404).json({ message: 'Booking not found' });
    }
    if (booking.status === 'Paid') {
        return res.status(400).json({ message: 'This booking has already been paid for' });
    }

    if (await payments.settleEarlierAttempts(booking.id)) {
        return res.status(200).json({
            message: 'Your earlier payment went through',
            bookingId: booking.id,
            ...PAID
        });
    }

    booking = await Booking.renewHold(booking.id);
    if (!(Number(booking.totalAmount) > 0)) {
        return res.status(400).json({ message: 'Invalid booking amount' });
    }

    const transaction = await payments.start(booking, req.customer.email);

    res.status(200).json({
        message: 'Payment initialized successfully',
        bookingId: booking.id,
        accessCode: transaction.access_code,
        authorizationUrl: transaction.authorization_url,
        reference: transaction.reference,
        amount: Number(booking.totalAmount),
        holdExpiresAt: booking.holdExpiresAt
    });
};


const verifyPayment = async (req, res) => {
    const payment = await Payment.findForCustomer(req.params.reference, req.customer.id);
    if (!payment) {
        return res.status(404).json({ message: 'Booking associated with this payment was not found' });
    }

    const { status, booking } = await payments.settle(payment);

    if (status === 'refund_due') {
        return res.status(409).json({
            message: payments.REFUND_DUE,
            bookingId: booking.id,
            status: booking.status,
            paymentStatus: status
        });
    }
    if (status !== 'success') {
        return res.status(400).json({
            message: 'Payment was not successful',
            bookingId: booking.id,
            paymentStatus: status
        });
    }

    res.status(200).json({
        message: 'Payment verified successfully',
        bookingId: booking.id,
        ...PAID,
        reference: payment.reference
    });
};


module.exports = {
    initializePayment,
    verifyPayment
};
