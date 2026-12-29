const { body } = require('express-validator')
const checkValidationResult = require('./checkValidationResult')

const id = (field, label) => body(field).isInt({ min: 1 }).withMessage(`Choose ${label}`)
const time = (field, label) => body(field).isISO8601().withMessage(`${label} must be a date and time`)

const scheduleValidator = [
    body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 255 }).withMessage('Name cannot be more than 255 characters'),
    body('distance').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Distance must be zero or more'),
    id('trainId', 'a train'),
    id('departureStation', 'where it leaves from'),
    id('stationId', 'where it goes')
        .custom((value, { req }) => Number(value) !== Number(req.body.departureStation))
        .withMessage('The two stations must be different'),
    time('departureTime', 'Departure time'),
    time('arrivalTime', 'Arrival time')
        .custom((value, { req }) => new Date(value) > new Date(req.body.departureTime))
        .withMessage('The train must arrive after it leaves'),
    checkValidationResult
]

module.exports = scheduleValidator
