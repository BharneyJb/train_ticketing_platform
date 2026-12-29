const { body } = require('express-validator')
const checkValidationResult = require('./checkValidationResult')

const email = body('email').isEmail().withMessage('Enter a valid email address')
const code = body('code').matches(/^\d{6}$/).withMessage('Enter the 6-digit code')
const password = body('password').isStrongPassword()
    .withMessage('Password needs at least 8 characters, a capital letter, a small letter, a number and a symbol')

module.exports = {
    forgot: [email, checkValidationResult],
    verify: [email, code, checkValidationResult],
    reset: [email, code, password, checkValidationResult],
}
