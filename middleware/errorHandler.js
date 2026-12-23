// Last middleware in app.js. Turns any error from a route into a JSON response.
module.exports = (err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
        return res.status(409).json({ message: 'This record is still used by other records' });
    }
    if (err.code === 'ER_NO_REFERENCED_ROW_2') {
        return res.status(400).json({ message: 'A linked record does not exist' });
    }

    const status = err.status || 500;
    if (status >= 500) console.error(`${req.method} ${req.path} failed:`, err);

    res.status(status).json({
        // Only errors given a status on purpose have a message meant for the user
        message: err.status ? err.message : 'Internal server error'
    });
};
