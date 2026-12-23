// Creates a staff account from the command line. Needed for the first one, because
// POST /admin/admins only works for someone who is already signed in as staff.
//
//   ADMIN_PASSWORD='...' npm run create-admin -- "Full Name" name@example.com
require('dotenv').config();
const bcrypt = require('bcrypt');
const Admin = require('../models/Admin');
const connection = require('../models/connection');

const MIN_PASSWORD_LENGTH = 8;

const createAdmin = async () => {
    const [name, email] = process.argv.slice(2);
    const password = process.env.ADMIN_PASSWORD;

    if (!name || !email || !password) {
        throw new Error('Usage: ADMIN_PASSWORD=\'...\' npm run create-admin -- "Full Name" name@example.com');
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    if (await Admin.findByEmail(email)) {
        throw new Error(`${email} is already a staff account`);
    }

    await new Admin({ name, email, role: 'admin', password: bcrypt.hashSync(password, 10) }).add();
    console.log(`Staff account created for ${email}`);
};

createAdmin()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => connection.end());
