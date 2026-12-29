require('dotenv').config();
const express = require('express')
require('express-async-errors'); // passes errors thrown in async handlers to errorHandler
const app = express()
const apiClientRoute = require('./routes/apiClientRoute');
const apiAdminRoute = require('./routes/apiAdminRoute');
const errorHandler = require('./middleware/errorHandler');

// Behind a host's proxy, this makes req.ip the caller's address, which the rate limit uses
app.set('trust proxy', 1)

// Phone apps don't need CORS. Set CORS_ORIGIN only if a website has to call this server.
app.use((req, res, next) => {
    if (process.env.CORS_ORIGIN) {
        res.header('Access-Control-Allow-Origin', process.env.CORS_ORIGIN);
        res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
    }
    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }
    next();
});

app.use(express.json()); // Add JSON body parser
app.use(express.urlencoded({ extended: true }));

app.use("/admin", apiAdminRoute);
app.use(apiClientRoute);
app.use(errorHandler);

const port = 3000
require('./models/migrate')()
    .catch(error => console.error('Could not update the database:', error))
    .finally(() => app.listen(port, '0.0.0.0', () => console.log(`server is listening on port ${port}`)))
