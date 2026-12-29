const pick = require('../pick')
const FIELDS = ['passengerType', 'travelClassId', 'amountId']
const Fare = require("../models/Fare.js")
const TravelClass = require("../models/TravelClass")

let storeFare = async (req, res) => {
    let fare = new Fare(pick(req.body, FIELDS))
    await fare.add()
    if (fare.id) {
        res.send('fare saved successfully')
    } else {
        res.send('Unable to save fare')
    }
}

let faresWithAmounts = async (req, res) => {
    let results = await Fare.findWithAmounts();
    res.send(results);
}

let updatePricing = async (req, res) => {
    const { travelClassId } = req.params;
    const { adultAmount, childAmount } = req.body;

    for (const amount of [adultAmount, childAmount]) {
        if (typeof amount !== 'number' || !(amount > 0)) {
            return res.status(400).json({ message: 'Adult and child amounts must be numbers above zero' });
        }
    }

    await TravelClass.findByIdOrFail(travelClassId);
    await Fare.setPricing(travelClassId, { Adult: adultAmount, Child: childAmount });
    res.json({ message: 'Pricing updated successfully' });
}

let updateFare = async (req, res) => {
    const { id } = req.params;
    let fare = await Fare.findByIdOrFail(id)
    fare.setProp(pick(req.body, FIELDS))
    res.send(await fare.update())
}


let deleteFare = async (req, res) => {
    const { id } = req.params;
    res.send(await Fare.delete(id))
}

let findFare = async (req, res) => {
    const { id } = req.params;
    let fare = await Fare.findById(id)
    res.send(fare);
}

let allFares = async (req, res) => {
    let results = await Fare.find()
    res.send(results)
}

module.exports = {
    storeFare,
    allFares,
    findFare,
    updateFare,
    deleteFare,
    faresWithAmounts,
    updatePricing
}