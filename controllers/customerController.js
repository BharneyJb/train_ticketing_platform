const Customer = require("../models/Customer")
const bcrypt = require('bcrypt')

const PROFILE_FIELDS = ['firstName', 'surname', 'email', 'phone', 'gender', 'dob', 'nin', 'password']

let storeCustomer = async (req, res) => {
    // Model.add() uses property names as column names, so passing it the raw
    // body would let anyone who can reach /register inject SQL
    let customer = new Customer()
    for (const field of PROFILE_FIELDS) {
        if (req.body[field] !== undefined) customer[field] = req.body[field];
    }
    if (await Customer.findByEmail(customer.email)) {
        const message = 'That email is already in use';
        return res.status(409).json({ message, errors: { email: message } });
    }
    customer.password = bcrypt.hashSync(customer.password, 10);
    await customer.add()
    if (customer.id) {
        res.status(201).json({ message: 'Registration successful. Please log in.' })
    } else {
        res.status(500).json({ message: 'Unable to save customer' })
    }
}


let updateCustomer = async (req, res) => {
    // Staff name the customer in the address; a customer can only change their own
    let customer = req.admin ? await Customer.findByIdOrFail(req.params.id) : req.customer;
    // Copy only profile fields: a body containing "id" would update another customer
    const changes = {};
    for (const field of PROFILE_FIELDS) {
        if (req.body[field] !== undefined) changes[field] = req.body[field];
    }
    if (changes.email && changes.email !== customer.email) {
        const owner = await Customer.findByEmail(changes.email);
        if (owner && owner.id !== customer.id) {
            return res.status(409).json({ message: 'That email is already in use' });
        }
    }
    // A stolen token must not be enough to take over the account. Use password reset.
    delete changes.password;
    customer.setProp(changes);
    const updated = await customer.update();
    if (!updated) {
        return res.status(500).json({ message: 'Update failed' });
    }
    // Re-fetch updated customer so we return fresh data
    const fresh = await Customer.findByEmail(customer.email);
    return res.json({
        message: 'Profile updated successfully',
        user: {
            id: fresh.id,
            firstName: fresh.firstName,
            surname: fresh.surname,
            email: fresh.email,
            phone: fresh.phone || '',
            gender: fresh.gender || '',
            dob: fresh.dob || null,
            nin: fresh.nin || '',
        }
    });
}

let deleteCustomer = async (req, res) => {
    const { id } = req.params;
    res.send(await Customer.delete(id))
}

let findCustomer = async (req, res) => {
    const customer = req.admin ? await Customer.findByIdOrFail(req.params.id) : req.customer;
    res.json({
        id: customer.id,
        firstName: customer.firstName,
        surname: customer.surname,
        email: customer.email,
        phone: customer.phone || '',
        gender: customer.gender || '',
        dob: customer.dob || null,
        nin: customer.nin || '',
    });
}

let allCustomers = async (req, res) => {
    let results = await Customer.find()
    res.send(results)
}

module.exports = { storeCustomer, allCustomers, findCustomer, updateCustomer, deleteCustomer }
