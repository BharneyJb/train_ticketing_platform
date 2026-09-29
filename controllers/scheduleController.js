const Schedule = require("../models/Schedule")
const Coach = require("../models/Coach");
const Fare = require("../models/Fare");
const TravelClass = require("../models/TravelClass");
const Seat = require("../models/Seat");

let storeSchedule = async (req, res) => {
    let schedule = new Schedule(req.body)
    await schedule.add()
    if (schedule.id) {
        res.send('Schedule saved')
    } else {
        res.send('Unable to save schedule')
    }
}

let updateSchedule = async (req, res) => {
    const { id } = req.params;
    let schedule = await Schedule.findById(id)
    schedule.setProp(req.body)
    res.send(await schedule.update())
}

let deleteSchedule = async (req, res) => {
    const { id } = req.params;
    res.send(await Schedule.delete(id))
}

let findSchedule = async (req, res) => {
    const { id } = req.params;
    let schedule = await Schedule.findById(id)
    res.send(schedule);
}

let allSchedules = async (req, res) => {
    try {
        const connection = require("../models/connection");

        // departureStation column stores a station ID (int), stationId is the arrival station FK
        const sql = `
            SELECT
                s.id,
                s.name,
                s.departureTime,
                s.arrivalTime,
                s.departureStation,
                s.stationId,
                s.distance,
                s.trainId,
                from_st.name   AS fromStationName,
                from_st.city   AS fromCity,
                to_st.name     AS toStationName,
                to_st.city     AS toCity,
                (
                    SELECT COUNT(*) FROM seats se
                    JOIN coaches c ON se.coachId = c.id
                    WHERE se.status = 'Available'
                ) AS available_seats
            FROM schedules s
            LEFT JOIN stations from_st ON s.departureStation = from_st.id
            LEFT JOIN stations to_st   ON s.stationId        = to_st.id
            ORDER BY s.departureTime ASC
        `;

        const [rows] = await connection.query(sql);

        // Map to field names the Flutter app understands
        const schedules = rows.map(r => ({
            id:              r.id,
            name:            r.name,
            trainName:       r.name,
            from:            r.fromStationName || r.fromCity || String(r.departureStation || ''),
            to:              r.toStationName   || r.toCity   || '',
            departureStation: r.fromStationName || String(r.departureStation || ''),
            stationId:       r.stationId,
            trainId:         r.trainId,
            departureTime:   r.departureTime,
            arrivalTime:     r.arrivalTime,
            available_seats: Number(r.available_seats) || 1,
            price:           0,
        }));

        res.send(schedules);
    } catch (error) {
        console.error('Error fetching schedules:', error);
        res.status(500).send({ error: 'Failed to fetch schedules', message: error.message });
    }
}

/**
 * GET /schedules/upcoming
 * Returns only bookable trains for today:
 *   - departureTime is today's date (server local)
 *   - departureTime is still in the future (not departed yet)
 *   - at least 1 seat with status='Available' exists for that train
 * This powers the "Upcoming Trains" fast-track list on the Home screen.
 */
let getUpcomingSchedules = async (req, res) => {
    try {
        const connection = require("../models/connection");

        const sql = `
            SELECT
                s.id,
                s.name,
                s.departureTime,
                s.arrivalTime,
                s.departureStation,
                s.stationId,
                s.distance,
                s.trainId,
                from_st.name  AS fromStationName,
                from_st.city  AS fromCity,
                to_st.name    AS toStationName,
                to_st.city    AS toCity,
                (
                    SELECT COUNT(*)
                    FROM   seats se
                    JOIN   coaches c ON se.coachId = c.id
                    WHERE  c.trainId = s.trainId
                    AND    se.status = 'Available'
                ) AS available_seats
            FROM   schedules s
            LEFT JOIN stations from_st ON s.departureStation = from_st.id
            LEFT JOIN stations to_st   ON s.stationId        = to_st.id
            WHERE  DATE(s.departureTime) = CURDATE()
            AND    s.departureTime       > NOW()
            HAVING available_seats       > 0
            ORDER  BY s.departureTime ASC
        `;

        const [rows] = await connection.query(sql);

        const schedules = rows.map(r => ({
            id:               r.id,
            name:             r.name,
            trainName:        r.name,
            from:             r.fromStationName || r.fromCity || String(r.departureStation || ''),
            to:               r.toStationName   || r.toCity   || '',
            departureStation: r.fromStationName || String(r.departureStation || ''),
            stationId:        r.stationId,
            trainId:          r.trainId,
            departureTime:    r.departureTime,
            arrivalTime:      r.arrivalTime,
            available_seats:  Number(r.available_seats),
            price:            0,
        }));

        res.send(schedules);
    } catch (error) {
        console.error('Error fetching upcoming schedules:', error);
        res.status(500).send({ error: 'Failed to fetch upcoming schedules', message: error.message });
    }
}

let getSchedulesByRoute = async (req, res) => {
    try {
        const { fromStationId, toStationId } = req.params;
        const { date } = req.query;

        const connection = require("../models/connection");

        let sql = `
            SELECT s.*, t.code as trainName, t.code as trainNumber, st1.name as fromStation, st1.name as toStation
            FROM schedules s
            JOIN trains t ON s.trainId = t.id
            JOIN stations st1 ON s.stationId = st1.id
            WHERE s.stationId = ?
        `;

        const params = [fromStationId, toStationId];

        if (date) {
            sql += ` AND DATE(s.departureTime) = DATE(?)`;
            params.push(date);
        }

        const [rows] = await connection.query(sql, params);

        res.send({
            schedules: rows,
            count: rows.length
        });
    } catch (error) {
        console.error('Error fetching schedules by route:', error);
        res.status(500).send({
            error: 'Failed to fetch schedules',
            message: error.message
        });
    }
}

let getScheduleOptions = async (req, res) => {
    try {
        const { id } = req.params;
        const { travelClassId } = req.query;

        if (!travelClassId) {
            return res.status(400).send({
                message: "travelClassId is required"
            });
        }
        const schedule = await Schedule.findById(id);

        if (!schedule) {
            return res.status(404).send({
                message: "Schedule not found"
            });
        }

        const coaches = await Coach.findByIdTrainAndClass(
            schedule.trainId, travelClassId
        );

        for (const coach of coaches) {
            coach.seats = await Seat.findByCoach(coach.id);
        }

        const pricing = await Fare.findWithAmounts();

        const selectedClass = pricing.find(
            itemn => itemn.travelClassId == travelClassId
        );

        if (!selectedClass) {
            return res.status(404).send({
                message: "Travel class pricing not found"
            });
        }

        res.send({
            schedule, travelClass: selectedClass, coaches
        });

    } catch (error) {
        console.error("Error fetchung schedule options:", error);

        res.status(500).send({
            message: "Failed to fetch schedule options",
            error: error.message
        });

    }
}

module.exports = { storeSchedule, allSchedules, findSchedule, updateSchedule, deleteSchedule, getSchedulesByRoute, getScheduleOptions, getUpcomingSchedules }