const auth = require('../middleware/auth')
const limit = require('../middleware/limit')
const { Router } = require('express');
const router = Router();
const { allCoaches, storeCoach, findCoach, updateCoach, deleteCoach, coachSeats } = require('../controllers/coachController');
const { allBookingsForStaff, cancelBookingForStaff, refundBooking, boardTicket, findBooking } = require('../controllers/bookingController');
const { allCustomers, storeCustomer, findCustomer, updateCustomer, deleteCustomer } = require('../controllers/customerController');
const { allSchedules, storeSchedule, findSchedule, updateSchedule, deleteSchedule } = require('../controllers/scheduleController');
const { allSeats, storeSeat, findSeat, updateSeat, deleteSeat, setSeatStatus } = require('../controllers/seatController');
const { allStations, storeStation, findStation, updateStation, deleteStation } = require('../controllers/stationController');
const { storeFare, allFares, findFare, updateFare, deleteFare, faresWithAmounts, updatePricing } = require('../controllers/faresController');
const { allBookedSeats, storeBookedSeat, findBookedSeat, updateBookedSeat, deleteBookedSeat } = require('../controllers/bookedSeatController');
const { allTrains, storeTrain, findTrain, updateTrain, deleteTrain } = require('../controllers/trainController');
const { allAmounts, storeAmount, findAmount, updateAmount, deleteAmount } = require('../controllers/amountController');
const { allTravelClasses, storeTravelClass, findTravelClass, updateTravelClass, deleteTravelClass } = require('../controllers/travelClassController');
const { allAdmins, storeAdmin, findAdmin, updateAdmin, deleteAdmin } = require('../controllers/adminController');
const customerValidator = require('../validators/customerValidator');
const stationValidator = require('../validators/stationValidator');
const trainValidator = require('../validators/trainValidator');
const fareValidator = require('../validators/fareValidator');
const bookedSeatValidator = require('../validators/bookedSeatValidator');
const scheduleValidator = require('../validators/scheduleValidator');
const seatValidator = require('../validators/seatValidator');
const coachValidator = require('../validators/coachValidator');
const travelClassValidator = require('../validators/travelClassValidator');
const { login } = require('../controllers/authcontroller');

router.post('/login', limit(), login)

// Everything below needs a staff token
router.use(auth);

router.get('/', (req, res) => res.send(`Welcome, ${req.admin.name}`))

// Bookings and tickets
router.get('/bookings', allBookingsForStaff)
router.get('/bookings/:id', findBooking)
router.post('/bookings/:id/cancel', cancelBookingForStaff)
router.post('/bookings/:id/refund', refundBooking)
router.post('/tickets/board', boardTicket)

// Coaches and seats
router.route('/coaches').get(allCoaches).post(coachValidator, storeCoach)
router.get('/coaches/:id/seats', coachSeats)
router.route('/coaches/:id').get(findCoach).put(coachValidator, updateCoach).delete(deleteCoach)
router.route('/seats').get(allSeats).post(seatValidator, storeSeat)
router.put('/seats/:id/status', setSeatStatus)
router.route('/seats/:id').get(findSeat).put(seatValidator, updateSeat).delete(deleteSeat)

// Timetable
router.route('/schedules').get(allSchedules).post(scheduleValidator, storeSchedule)
router.route('/schedules/:id').get(findSchedule).put(scheduleValidator, updateSchedule).delete(deleteSchedule)
router.route('/stations').get(allStations).post(stationValidator, storeStation)
router.route('/stations/:id').get(findStation).put(stationValidator, updateStation).delete(deleteStation)
router.route('/trains').get(allTrains).post(trainValidator, storeTrain)
router.route('/trains/:id').get(findTrain).put(trainValidator, updateTrain).delete(deleteTrain)

// Fares
router.route('/fares').get(allFares).post(fareValidator, storeFare)
router.get('/fares/pricing', faresWithAmounts)
router.put('/fares/pricing/:travelClassId', updatePricing)
router.route('/fares/:id').get(findFare).put(fareValidator, updateFare).delete(deleteFare)
router.route(['/travelclasses', '/travel-class']).get(allTravelClasses).post(travelClassValidator, storeTravelClass)
router.route(['/travelclasses/:id', '/travel-class/:id']).get(findTravelClass).put(travelClassValidator, updateTravelClass).delete(deleteTravelClass)
router.route(['/amounts', '/amount']).get(allAmounts).post(storeAmount)
router.route(['/amounts/:id', '/amount/:id']).get(findAmount).put(updateAmount).delete(deleteAmount)

// People
router.route('/customers').get(allCustomers).post(customerValidator, storeCustomer)
router.route('/customers/:id').get(findCustomer).put(customerValidator.profile, updateCustomer).delete(deleteCustomer)
router.route('/booked-seats').get(allBookedSeats).post(bookedSeatValidator, storeBookedSeat)
router.route('/booked-seats/:id').get(findBookedSeat).put(updateBookedSeat).delete(deleteBookedSeat)
router.route('/admins').get(allAdmins).post(storeAdmin)
router.route('/admins/:id').get(findAdmin).put(updateAdmin).delete(deleteAdmin)

module.exports = router
