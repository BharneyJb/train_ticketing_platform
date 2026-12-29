// The only file that sends email. It uses Brevo's HTTPS API, because many hosts
// (Railway's cheaper plans among them) block the usual mail ports.
const axios = require('axios')
const httpError = require('../httpError')

const isConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM)

const send = async ({ to, subject, text }) => {
    try {
        await axios.post(
            `${process.env.BREVO_BASE_URL || 'https://api.brevo.com'}/v3/smtp/email`,
            {
                sender: { name: 'SwyftRails', email: process.env.EMAIL_FROM },
                to: [{ email: to }],
                subject,
                textContent: text,
            },
            { headers: { 'api-key': process.env.BREVO_API_KEY }, timeout: 15000 },
        )
    } catch (cause) {
        console.error('Email error:', cause.response?.data || cause.message)
        throw httpError(502, "We couldn't send the email. Please try again.")
    }
}

module.exports = { isConfigured, send }
