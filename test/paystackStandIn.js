// A local stand-in for Paystack's two transaction endpoints. No test contacts Paystack.
const http = require('http');

const startPaystack = async () => {
    const transactions = new Map();
    const paystack = {
        down: false,
        refunds: [],
        started: () => [...transactions.values()],
        // Sets what verify reports for a reference
        set: (reference, changes) => Object.assign(transactions.get(reference), changes),
        pay: reference => paystack.set(reference, { status: 'success' }),
    };

    const reply = (res, code, body) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
    };

    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        if (paystack.down) return reply(res, 503, { status: false, message: 'Unavailable' });

        if (req.method === 'POST' && req.url === '/transaction/initialize') {
            const { reference, amount, currency } = JSON.parse(raw);
            if (transactions.has(reference)) return reply(res, 400, { status: false, message: 'Duplicate reference' });
            // Paystack reports an untouched transaction as abandoned
            transactions.set(reference, { reference, amount: Number(amount), currency, status: 'abandoned' });
            return reply(res, 200, {
                status: true,
                data: { reference, access_code: `code-${reference}`, authorization_url: 'https://checkout.example' },
            });
        }

        if (req.method === 'POST' && req.url === '/refund') {
            const { transaction } = JSON.parse(raw);
            paystack.refunds.push(transaction);
            return reply(res, 200, { status: true, data: { transaction, status: 'pending' } });
        }

        const reference = decodeURIComponent(req.url.replace('/transaction/verify/', ''));
        const transaction = transactions.get(reference);
        if (!transaction) return reply(res, 400, { status: false, message: 'Transaction reference not found.' });
        reply(res, 200, { status: true, data: transaction });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    process.env.PAYSTACK_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.PAYSTACK_SECRET_KEY = 'not-a-real-key';
    paystack.close = () => { server.close(); server.closeAllConnections(); };
    return paystack;
};

module.exports = { startPaystack };
