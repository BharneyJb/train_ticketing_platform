const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');

// The role keeps a customer token from being used as an admin token, and the
// other way round. The id, unlike the email, never changes or gets reused.
const signToken = (user, role, expiresIn) =>
    jwt.sign({ id: user.id, role }, jwtSecret, { algorithm: 'HS256', expiresIn });

// Returns the user's id, or throws if the token is not a valid one for this role
const verifyToken = (token, role) => {
    const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    if (payload.role !== role || !payload.id) throw new Error('Wrong kind of token');
    return payload.id;
};

module.exports = { signToken, verifyToken };
