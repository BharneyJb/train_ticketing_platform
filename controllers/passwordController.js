const bcrypt = require('bcrypt')
const Customer = require('../models/Customer')
const PasswordReset = require('../models/PasswordReset')
const email = require('../services/email')
const httpError = require('../httpError')

const WRONG_CODE = 'That code is wrong or has expired. Ask for a new one.'

const ensureSetUp = () => {
    if (!email.isConfigured()) throw httpError(503, "Password reset by email isn't set up on this server yet.")
}

const forgotPassword = async (req, res) => {
    ensureSetUp()
    const address = req.body.email
    const customer = await Customer.findByEmail(address)
    const code = customer && await PasswordReset.create(customer.email)
    if (code) {
        await email.send({
            to: customer.email,
            subject: 'Your SwyftRails password code',
            text: `Hi ${customer.firstName},\n\nYour code is ${code}. It works for ${PasswordReset.MINUTES} minutes.\n\nIf you didn't ask for it, you can ignore this email.`,
        }).catch(async error => {
            await PasswordReset.remove(customer.email)
            throw error
        })
    }
    // The same reply whether or not the account exists
    res.json({ message: 'If that email has an account, a code is on its way.' })
}

const verifyCode = async (req, res) => {
    if (!await PasswordReset.check(req.body.email, req.body.code)) throw httpError(400, WRONG_CODE)
    res.json({ message: 'Code accepted' })
}

const resetPassword = async (req, res) => {
    const { email: address, code, password } = req.body
    const customer = await Customer.findByEmail(address)
    if (!customer || !await PasswordReset.check(customer.email, code)) throw httpError(400, WRONG_CODE)

    customer.password = bcrypt.hashSync(password, 10)
    await customer.update()
    await PasswordReset.remove(customer.email)
    res.json({ message: 'Password changed. Please log in.' })
}

module.exports = { forgotPassword, verifyCode, resetPassword }
