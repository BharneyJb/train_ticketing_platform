const pick = require('../pick')
const FIELDS = ['name', 'email', 'password']
const Admin = require("../models/Admin")
const bcrypt = require('bcrypt');

let storeAdmin = async (req, res) => {
    let admin = new Admin(pick(req.body, FIELDS))
    if (!admin.name || !admin.email || String(admin.password || '').length < 8) {
        return res.status(400).json({ message: 'Name, email and a password of 8 characters or more are required' })
    }
    admin.role = 'admin'
    admin.password = bcrypt.hashSync(admin.password, 10);
    await admin.add()
    if (admin.id) {
        res.send('Admin saved successfully')
    } else {
        res.send('Unable to save admin')
    }
}

let updateAdmin = async (req, res)=> {
    const {id} = req.params;
    let admin = await Admin.findByIdOrFail(id)
    admin.setProp(pick(req.body, FIELDS))
    if (req.body.password) admin.password = bcrypt.hashSync(req.body.password, 10)
    res.send(await admin.update())
}

let deleteAdmin = async(req, res) => {
    const{id} = req.params;
    res.send(await Admin.delete(id))

}

let findAdmin = async (req, res) => {
    const{id} = req.params;
    let admin = await Admin.findById(id)
    res.send(admin);
}

let allAdmins = async (req, res) =>{
    let results = await Admin.find()
    res.send(results)
}

module.exports = {storeAdmin, allAdmins, findAdmin, updateAdmin, deleteAdmin}