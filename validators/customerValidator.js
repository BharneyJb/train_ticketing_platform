const {body} = require('express-validator')
const checkValidationResult = require("./checkValidationResult")

// The app shows each message under the field it belongs to
const name = (field, label) => body(field)
    .notEmpty().withMessage(`${label} is required`)
    .isAlpha().withMessage(`${label} must be letters only, with no spaces or hyphens`)
    .isLength({max:255}).withMessage(`${label} cannot be more than 255 characters`)

const customerValidator = [
    name('firstName', 'First name'),
    name('surname', 'Surname'),
    body('gender').isIn(['Male', 'Female']).withMessage('Choose Male or Female'),
    body('email').notEmpty().withMessage('Email is required').isEmail().withMessage('Enter a valid email address').isLength({ max: 255 }).withMessage('Email cannot be more than 255 characters'),
    body('dob').notEmpty().withMessage('Date of birth is required').isDate().withMessage('Date of birth must look like 1995-05-23').isBefore().withMessage('Date of birth cannot be in the future'),
    body('phone').notEmpty().withMessage('Phone number is required').isMobilePhone("en-NG").withMessage('Enter a Nigerian number, such as 08031234567'),
    body('password').notEmpty().withMessage('Password is required').isStrongPassword().withMessage('Password needs at least 8 characters, a capital letter, a small letter, a number and a symbol'),
    body('nin').notEmpty().withMessage('NIN is required').isNumeric().withMessage('NIN must be numbers only').isLength({max: 11}).withMessage('NIN cannot be more than 11 digits'),
    checkValidationResult
]

// For editing a profile: only what was sent is checked
const profileValidator = [
    body(['firstName', 'surname']).optional().isAlpha().withMessage('Letters only, with no spaces or hyphens').isLength({ max: 255 }),
    body('gender').optional({ values: 'falsy' }).isIn(['Male', 'Female']).withMessage('Choose Male or Female'),
    body('email').optional().isEmail().withMessage('Enter a valid email address').isLength({ max: 255 }),
    body('dob').optional({ values: 'falsy' }).isDate().withMessage('Date of birth must look like 1995-05-23').isBefore().withMessage('Date of birth cannot be in the future'),
    body('phone').optional({ values: 'falsy' }).isMobilePhone('en-NG').withMessage('Enter a Nigerian number, such as 08031234567'),
    body('nin').optional({ values: 'falsy' }).isNumeric().withMessage('NIN must be numbers only').isLength({ max: 11 }).withMessage('NIN cannot be more than 11 digits'),
    checkValidationResult
]

module.exports = customerValidator
module.exports.profile = profileValidator
