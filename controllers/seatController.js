const pick = require('../pick')
const FIELDS = ['code', 'coachId', 'travelClassId', 'status']
const Seat = require("../models/Seat")

let storeSeat = async (req,res) => {
    let seat = new Seat(pick(req.body, FIELDS))
    await seat.add()
    if (seat.id) {
        res.send('Seat saved successfully')
    } else {
        res.send('Unable to save seat')
    }
}

let updateSeat = async (req, res)=> {
    const {id} = req.params;
    let seat = await Seat.findByIdOrFail(id)
    seat.setProp(pick(req.body, FIELDS))
    res.send(await seat.update())
}

let deleteSeat = async (req, res) => {
    const{id} = req.params;
    res.send(await Seat.delete(id))
}

let findSeat = async (req, res) =>{
    const{id} =req.params;
    let seat = await Seat.findById(id)
    res.send(seat);
}

let allSeats = async (req, res) =>{
    let results = await Seat.find()
    res.send(results)
}

// Takes a seat out of service, or puts it back
let setSeatStatus = async (req, res) => {
    const { status } = req.body
    if (!['Available', 'Unavailable'].includes(status)) {
        return res.status(400).json({ message: 'Status must be Available or Unavailable' })
    }
    const seat = await Seat.findByIdOrFail(req.params.id)
    seat.status = status
    await seat.update()
    res.json({ message: 'Seat updated' })
}

module.exports = {setSeatStatus, storeSeat, allSeats, findSeat, updateSeat, deleteSeat}