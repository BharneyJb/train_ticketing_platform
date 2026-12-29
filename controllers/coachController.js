const pick = require('../pick')
const FIELDS = ['code', 'trainId', 'travelClassId']
const Coach = require("../models/Coach")

// A coach and its seats are made together, numbered A-1, A-2 and so on
let storeCoach = async (req, res) => {
    const { seatCount = 0 } = req.body
    if (!Number.isInteger(Number(seatCount)) || seatCount < 0 || seatCount > 100) {
        return res.status(422).json({ errors: { seatCount: 'Seats must be between 0 and 100' } })
    }
    const id = await Coach.createWithSeats(pick(req.body, FIELDS), Number(seatCount))
    res.status(201).json({ message: 'Coach saved successfully', id })
}

let updateCoach = async (req, res)=>{
    const {id} = req.params;
    let coach = await Coach.findByIdOrFail(id)
    coach.setProp(pick(req.body, FIELDS))
    res.send(await coach.update())
}

let deleteCoach = async (req, res) => {
    const{id} = req.params;    
    res.send(await Coach.deleteWithSeats(id))
}

let findCoach =  async (req, res)=>{
    const {id} = req.params;
    let coach = await Coach.findById(id)
    res.send(coach);
}

let allCoaches =  async (req, res)=>{
    res.send(await Coach.findAllWithDetails())
}

let coachSeats = async (req, res) => {
    await Coach.findByIdOrFail(req.params.id)
    res.send(await Coach.seats(req.params.id))
}

module.exports = {storeCoach, allCoaches, findCoach, updateCoach, deleteCoach, coachSeats}