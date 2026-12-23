const jwt = require('jsonwebtoken');
const Customer = require('../models/Customer');

const customerLogin = async (req, res) => {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ message: 'Email and password are required' });
    }
    let customer = await Customer.customerLogin(email, password);
    if (customer) {
        const token = jwt.sign({ email: customer.email }, 'swiftrails', { expiresIn: '24h' });
        return res.json({
            message: 'Login successful',
            token,
            user: {
                id: customer.id,
                firstName: customer.firstName,
                surname: customer.surname,
                email: customer.email,
                phone: customer.phone || '',
                gender: customer.gender || '',
                dob: customer.dob || null,
                nin: customer.nin || '',
            }
        });
    }
    return res.status(401).json({ message: 'Invalid credentials' });
}

module.exports = { customerLogin }
