const { initializePayment, verifyPayment } = require("../controllers/paymentController");
const { Router } = require("express");
const { allCoaches, findCoach } = require("../controllers/coachController");
const { findBooking, storeBooking, allBookings, cancelBooking } = require("../controllers/bookingController");
const { storeCustomer, findCustomer, updateCustomer } = require("../controllers/customerController");
const { allSchedules, findSchedule, getSchedulesByRoute, getScheduleOptions, getUpcomingSchedules } = require("../controllers/scheduleController");
const { findSeat, allSeats } = require("../controllers/seatController");
const { allStations, findStation } = require("../controllers/stationController");
const { allFares, findFare, faresWithAmounts } = require("../controllers/faresController");
const { allBookedSeats } = require("../controllers/bookedSeatController");
const { allTrains, findTrain } = require("../controllers/trainController");
const { findAmount } = require("../controllers/amountController");
const customerValidator = require("../validators/customerValidator");
const passwordValidator = require("../validators/passwordValidator");
const limit = require("../middleware/limit");
const { forgotPassword, verifyCode, resetPassword } = require("../controllers/passwordController");

const router = Router()
const customerAuth = require("../middleware/customerAuth")
const { customerLogin } = require('../controllers/customerAuthController')

// ─── Public routes (no auth required) ────────────────────────────────────────
router.post('/login', limit(), customerLogin)

// Password reset: an emailed 6-digit code
router.post('/forgot-password', limit(), passwordValidator.forgot, forgotPassword)
router.post('/verify-otp', limit(), passwordValidator.verify, verifyCode)
router.post('/reset-password', limit(), passwordValidator.reset, resetPassword)

// Register: must sit above customerAuth middleware so unauthenticated users can access it
router.post('/register', customerValidator, storeCustomer)

// ─── Public read-only routes (no auth required) ───────────────────────────────
// Schedules and stations are public — browsing trains shouldn't require login
// IMPORTANT: specific paths must come BEFORE wildcard :id routes
router.get("/schedules/upcoming", getUpcomingSchedules);  // home screen fast-track list
router.get("/schedules/popular", allSchedules);            // alias for all schedules
router.get("/schedules/route/:fromStationId/:toStationId", getSchedulesByRoute);
router.get("/schedules", allSchedules);
router.get("/schedules/:id/options", getScheduleOptions);
router.get("/schedules/:id", findSchedule);

router.get("/stations", allStations);
router.get("/stations/:id", findStation);

// ─── All routes below this line require a valid JWT ──────────────────────────
router.use(customerAuth);

// coach routes
router.get("/coaches", allCoaches);
router.get("/coaches/:id", findCoach);

// customer routes (the logged-in customer's own profile)
router.get("/customers", findCustomer);
router.put("/customers", customerValidator.profile, updateCustomer);

// booking routes
router.get("/bookings", allBookings);
router.get("/bookings/:id", findBooking);
router.post("/bookings", storeBooking);
router.post("/bookings/:id/cancel", cancelBooking);

//payment
router.post('/payments/initialize', initializePayment);
router.get("/payments/verify/:reference", verifyPayment);

// seat routes
router.get("/seats", allSeats);
router.get("/seats/:id", findSeat);

// station routes
router.get("/stations", allStations);
router.get("/stations/:id", findStation);

// fare routes
router.get("/fares", allFares);
router.get("/fares/pricing", faresWithAmounts);
router.get("/fares/:id", findFare);

// booked-seat routes (seats are added by POST /bookings, which checks price and availability)
router.get("/booked-seats", allBookedSeats);


// train routes
router.get("/trains", allTrains);
router.get("/trains/:id", findTrain);

// amount routes
router.get("/amounts/:id", findAmount);


module.exports = router;
