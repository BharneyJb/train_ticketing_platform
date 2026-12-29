const crypto = require('crypto');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const paystack = require('./paystack');
const httpError = require('../httpError');

// Paystack is still moving the money, so starting again could charge the customer twice
const IN_PROGRESS = ['pending', 'processing', 'queued'];

const REFUND_DUE = 'We received your payment but could not use it for this booking. Please contact support for a refund.';

// Asks Paystack about one attempt and records the answer. Returns {status, booking}.
const settle = async payment => {
    const result = await paystack.verify(payment.reference);
    return Booking.recordPayment(payment, result);
};

// Checks every earlier attempt at paying for this booking, so that money already sent is
// never missed or asked for again. Returns true if the booking turns out to be paid.
const settleEarlierAttempts = async bookingId => {
    for (const payment of await Payment.findUnsettled(bookingId)) {
        const { status, booking } = await settle(payment);
        if (booking.status === 'Paid') return true;
        if (status === 'refund_due' && booking.status === 'Cancelled') {
            throw httpError(409, REFUND_DUE);
        }
        if (IN_PROGRESS.includes(status)) {
            throw httpError(409, 'Your last payment is still being processed. Please check again in a few minutes.');
        }
    }
    return false;
};

// Opens a new Paystack transaction. The attempt is saved first, so it can be traced even
// if Paystack's reply is lost.
const start = async (booking, email) => {
    const reference = `SWYFT-${booking.id}-${crypto.randomUUID()}`;
    const amountKobo = Math.round(Number(booking.totalAmount) * 100);
    await Payment.start(booking.id, reference, amountKobo);
    return paystack.initialize({
        email,
        amountKobo,
        reference,
        metadata: { bookingId: booking.id, customerId: booking.customerId },
    });
};

// Refunds every payment of this booking that is marked refund_due. Returns how many.
const refund = async bookingId => {
    let sent = 0;
    for (const payment of await Payment.findRefundDue(bookingId)) {
        // Claimed before Paystack is called, so two staff can't refund the same money twice
        if (!await Payment.changeStatus(payment.id, 'refund_due', 'refunded')) continue;
        try {
            await paystack.refund(payment.reference);
        } catch (error) {
            await Payment.changeStatus(payment.id, 'refunded', 'refund_due');
            throw error;
        }
        sent++;
    }
    if (!sent) throw httpError(409, 'There is nothing to refund on this booking');
    await Payment.markBookingRefunded(bookingId);
    return sent;
};

module.exports = { settle, settleEarlierAttempts, start, refund, REFUND_DUE };
