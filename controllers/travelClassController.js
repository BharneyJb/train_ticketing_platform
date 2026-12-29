const pick = require('../pick')
const FIELDS = ['name', 'description']
const TravelClass = require("../models/TravelClass")

let storeTravelClass = async (req, res) => {
    let travelClass = new TravelClass(pick(req.body, FIELDS))
    await travelClass.add()
    if (travelClass.id) {
        res.send('TravelClass saved')
    } else {
        res.send('Unable to save TravelClass')
    }
}

let updateTravelClass = async (req, res)=>{
    const {id} = req.params;

    let travelClass = await TravelClass.findByIdOrFail(id)
    travelClass.setProp(pick(req.body, FIELDS))
    res.send(await travelClass.update())
}

let deleteTravelClass = async (req, res) => {
    const{id} = req.params;    
    res.send(await TravelClass.delete(id))
}

let findTravelClass = async (req, res) => {
    const { id } = req.params;
    let travelClass= await TravelClass.findById(id)
    res.send(travelClass);
}

let allTravelClasses = async (req, res) => {
    let results = await TravelClass.find()
    res.send(results)
}


module.exports = {storeTravelClass, allTravelClasses, findTravelClass, updateTravelClass, deleteTravelClass}