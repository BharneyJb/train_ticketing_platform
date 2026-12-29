const pick = require('../pick')
const Schedule = require("../models/Schedule")
const Coach = require("../models/Coach");
const Fare = require("../models/Fare");
const TravelClass = require("../models/TravelClass");
const Seat = require("../models/Seat");

const SCHEDULE_FIELDS = ['name', 'distance', 'trainId', 'departureStation', 'stationId', 'departureTime', 'arrivalTime']

// The app sends times with a time zone, which MySQL only accepts as a Date
const scheduleFrom = body => {
    const fields = pick(body, SCHEDULE_FIELDS)
    for (const key of ['departureTime', 'arrivalTime']) fields[key] = new Date(fields[key])
    if (!fields.distance) fields.distance = null
    return fields
}

let storeSchedule = async (req, res) => {
    let schedule = new Schedule(scheduleFrom(req.body))
    await schedule.add()
    res.status(201).json({ message: 'Schedule saved', id: schedule.id })
}

let updateSchedule = async (req, res) => {
    const { id } = req.params;
    let schedule = await Schedule.findByIdOrFail(id)
    schedule.setProp(scheduleFrom(req.body))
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

let allSchedules = async (req, res, next) => {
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
                ${Seat.freeSeatsSql()} AS available_seats
            FROM schedules s
            LEFT JOIN stations from_st ON s.departureStation = from_st.id
            LEFT JOIN stations to_st   ON s.stationId        = to_st.id
            ORDER BY s.departureTime ASC
        `;

        const [rows] = await connection.query(sql);

        // Map to field names the Flutter app understands
        const schedules = rows.map(r => ({
            id: r.id,
            name: r.name,
            trainName: r.name,
            from: r.fromStationName || r.fromCity || String(r.departureStation || ''),
            to: r.toStationName || r.toCity || '',
            departureStation: r.fromStationName || String(r.departureStation || ''),
            stationId: r.stationId,
            trainId: r.trainId,
            departureTime: r.departureTime,
            arrivalTime: r.arrivalTime,
            available_seats: Number(r.available_seats),
            price: 0,
        }));

        res.send(schedules);
    } catch (error) {
        next(error)
    }
}

/**
 * GET /schedules/upcoming
 * Returns only bookable trains for today:
 *   - departureTime is today's date (server local)
 *   - departureTime is still in the future (not departed yet)
 *   - at least 1 seat is still free on that trip
 * This powers the "Upcoming Trains" fast-track list on the Home screen.
 */
let getUpcomingSchedules = async (req, res, next) => {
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
        from_st.name AS fromStationName,
        from_st.city AS fromCity,
        to_st.name AS toStationName,
        to_st.city AS toCity,
        ${Seat.freeSeatsSql()} AS available_seats
    FROM schedules s
    LEFT JOIN stations from_st
        ON s.departureStation = from_st.id
    LEFT JOIN stations to_st
        ON s.stationId = to_st.id
    WHERE s.departureTime > NOW()
    HAVING available_seats > 0
    ORDER BY s.departureTime ASC
`;

        const [rows] = await connection.query(sql);

        const schedules = rows.map(r => ({
            id: r.id,
            name: r.name,
            trainName: r.name,
            from: r.fromStationName || r.fromCity || String(r.departureStation || ''),
            to: r.toStationName || r.toCity || '',
            departureStation: r.fromStationName || String(r.departureStation || ''),
            stationId: r.stationId,
            trainId: r.trainId,
            departureTime: r.departureTime,
            arrivalTime: r.arrivalTime,
            available_seats: Number(r.available_seats),
            price: 0,
        }));

        res.send(schedules);
    } catch (error) {
        next(error)
    }
}

let getSchedulesByRoute = async (req, res, next) => {
    try {
        const { fromStationId, toStationId } = req.params;
        const { date } = req.query;

        const connection = require("../models/connection");

        let sql = `
            SELECT
                s.*,
                t.code AS trainName,
                t.code AS trainNumber,
                st1.name AS fromStation,
                st2.name AS toStation
            FROM schedules s
            JOIN trains t ON s.trainId = t.id
            JOIN stations st1 ON s.departureStation = st1.id
            JOIN stations st2 ON s.stationId = st2.id
            WHERE s.departureStation = ?
            AND s.stationId = ?
        `;

        const params = [fromStationId, toStationId];

        if (date) {
            sql += ` AND DATE(s.departureTime) = DATE(?)`;
            params.push(date);
        }

        sql += ` ORDER BY s.departureTime ASC`;

        const [rows] = await connection.query(sql, params);

        res.send({
            schedules: rows,
            count: rows.length
        });

    } catch (error) {
        next(error)
    }
}

let getScheduleOptions = async (req, res, next) => {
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
            coach.seats = await Seat.findByCoachForTrip(coach.id, schedule.id);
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
        next(error)
    }
}

module.exports = { storeSchedule, allSchedules, findSchedule, updateSchedule, deleteSchedule, getSchedulesByRoute, getScheduleOptions, getUpcomingSchedules }
