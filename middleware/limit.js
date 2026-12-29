const { rateLimit } = require('express-rate-limit')

// Slows down password and code guessing. Only failed requests count.
module.exports = () => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many tries. Please wait 15 minutes and try again.' },
})
