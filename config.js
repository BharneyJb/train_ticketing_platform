// Settings that must come from the environment. See .env.example.
const MIN_SECRET_LENGTH = 32;

const required = name => {
    const value = process.env[name];
    if (value === undefined) {
        throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
    }
    return value;
};

const jwtSecret = required('JWT_SECRET');
// This also rejects the old key, which is public in the git history
if (jwtSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be a random value of at least ${MIN_SECRET_LENGTH} characters. See .env.example.`);
}

module.exports = {
    jwtSecret,
    db: {
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT) || 3306,
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: required('DB_NAME'),
    },
};
