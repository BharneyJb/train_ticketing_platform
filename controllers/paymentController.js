const axios = require('axios');
const crypto = require('crypto');
const connection = require('../models/connection');

const initializePayment = async (req, res) => {
    try {
        const customerId = req.customer.id;

        const {
            bookingId
        } = req.body;

        if (!bookingId) {
            return res.status(400).json({
                message: 'Booking ID is required'
            });
        }

        // Get the booking and make sure it belongs to the logged-in customer
        const [bookingRows] = await connection.execute(
            `
            SELECT
                b.id,
                b.customerId,
                b.status,
                c.email,
                (
                    SELECT SUM(bs.amount)
                    FROM bookedSeats bs
                    WHERE bs.bookingId = b.id
                ) AS totalAmount
            FROM bookings b
            INNER JOIN customers c
                ON b.customerId = c.id
            WHERE b.id = ?
            AND b.customerId = ?
            `,
            [bookingId, customerId]
        );

        if (bookingRows.length === 0) {
            return res.status(404).json({
                message: 'Booking not found'
            });
        }

        const booking = bookingRows[0];

        if (booking.status === 'Paid') {
            return res.status(400).json({
                message: 'This booking has already been paid for'
            });
        }

        if (!booking.totalAmount || Number(booking.totalAmount) <= 0) {
            return res.status(400).json({
                message: 'Invalid booking amount'
            });
        }

        // Generate a unique reference for Paystack
        const paymentReference =
            `SWYFT-${booking.id}-${crypto.randomUUID()}`;

        // Paystack expects the amount in the smallest currency unit.
        // ₦5,000 becomes 500000 kobo.
        const amountInKobo =
            Math.round(Number(booking.totalAmount) * 100);

        const paystackResponse = await axios.post(
            'https://api.paystack.co/transaction/initialize',
            {
                email: booking.email,
                amount: amountInKobo.toString(),
                currency: 'NGN',
                reference: paymentReference,
                metadata: {
                    bookingId: booking.id,
                    customerId: customerId
                }
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        if (!paystackResponse.data.status) {
            return res.status(400).json({
                message: 'Unable to initialize payment'
            });
        }

        const paymentData = paystackResponse.data.data;

        // Save Paystack reference against our booking
        await connection.execute(
            `
            UPDATE bookings
            SET
                paymentReference = ?,
                paymentStatus = 'initialized'
            WHERE id = ?
            `,
            [paymentData.reference, booking.id]
        );

        res.status(200).json({
            message: 'Payment initialized successfully',
            bookingId: booking.id,
            accessCode: paymentData.access_code,
            authorizationUrl: paymentData.authorization_url,
            reference: paymentData.reference,
            amount: Number(booking.totalAmount)
        });

    } catch (error) {
        console.error(
            'Paystack initialization error:',
            error.response?.data || error.message
        );

        res.status(500).json({
            message: 'Failed to initialize payment',
            error: error.response?.data?.message || error.message
        });
    }
};


const verifyPayment = async (req, res) => {
    try {
        const { reference } = req.params;
        const customerId = req.customer.id;

        if (!reference) {
            return res.status(400).json({
                message: 'Payment reference is required'
            });
        }

        // Verify the payment directly with Paystack
        const paystackResponse = await axios.get(
            `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`
                }
            }
        );

        const payment = paystackResponse.data.data;

        if (!payment) {
            return res.status(400).json({
                message: 'Payment verification failed'
            });
        }

        // Find the booking associated with this reference
        const [bookingRows] = await connection.execute(
            `
            SELECT
                b.id,
                b.customerId,
                b.status,
                b.paymentReference,
                (
                    SELECT SUM(bs.amount)
                    FROM bookedSeats bs
                    WHERE bs.bookingId = b.id
                ) AS totalAmount
            FROM bookings b
            WHERE b.paymentReference = ?
            AND b.customerId = ?
            `,
            [reference, customerId]
        );

        if (bookingRows.length === 0) {
            return res.status(404).json({
                message: 'Booking associated with this payment was not found'
            });
        }

        const booking = bookingRows[0];

        const expectedAmount =
            Math.round(Number(booking.totalAmount) * 100);

        // Make sure the amount paid matches our booking amount
        if (Number(payment.amount) !== expectedAmount) {
            return res.status(400).json({
                message: 'Payment amount does not match booking amount'
            });
        }

        if (payment.status !== 'success') {
            await connection.execute(
                `
                UPDATE bookings
                SET paymentStatus = ?
                WHERE id = ?
                `,
                [payment.status, booking.id]
            );

            return res.status(400).json({
                message: 'Payment was not successful',
                paymentStatus: payment.status
            });
        }

        // Payment is confirmed
        await connection.execute(
            `
            UPDATE bookings
            SET
                status = 'Paid',
                paymentStatus = 'success'
            WHERE id = ?
            `,
            [booking.id]
        );

        res.status(200).json({
            message: 'Payment verified successfully',
            bookingId: booking.id,
            status: 'Paid',
            paymentStatus: 'success',
            reference: payment.reference
        });

    } catch (error) {
        console.error(
            'Paystack verification error:',
            error.response?.data || error.message
        );

        res.status(500).json({
            message: 'Failed to verify payment',
            error: error.response?.data?.message || error.message
        });
    }
};


module.exports = {
    initializePayment,
    verifyPayment
};