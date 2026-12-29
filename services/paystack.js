// The only file that talks to Paystack. PAYSTACK_BASE_URL lets the tests use a stand-in.
const axios = require('axios');

const TIMEOUT_MS = 20000;

const client = () => axios.create({
    baseURL: process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co',
    timeout: TIMEOUT_MS,
    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
});

// Turns any Paystack failure into an error the customer can be shown
const call = async request => {
    try {
        const { data } = await request();
        if (!data.status || !data.data) throw new Error(data.message || 'Empty reply');
        return data.data;
    } catch (cause) {
        console.error('Paystack error:', cause.response?.data || cause.message);
        const error = new Error('The payment service is not responding. Please try again.');
        error.status = 502;
        error.paystackStatus = cause.response?.status;
        throw error;
    }
};

const initialize = ({ email, amountKobo, reference, metadata }) =>
    call(() => client().post('/transaction/initialize', {
        email,
        amount: String(amountKobo),
        currency: 'NGN',
        reference,
        metadata,
    }));

// Returns {status, amount, currency}. Paystack answers 400 or 404 for a reference it has
// never seen, which means nothing was paid.
const verify = async reference => {
    try {
        return await call(() => client().get(`/transaction/verify/${encodeURIComponent(reference)}`));
    } catch (error) {
        if ([400, 404].includes(error.paystackStatus)) return { status: 'failed' };
        throw error;
    }
};

// Asks Paystack to send the whole amount back to the customer
const refund = reference => call(() => client().post('/refund', { transaction: reference }));

module.exports = { initialize, verify, refund };
