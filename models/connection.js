const mysql = require('mysql2');
const { db } = require('../config');

module.exports = mysql.createPool({
    ...db,
    // DATE columns have no time zone. As a JavaScript Date they would become midnight
    // here, which in Nigeria is still the day before in the UTC time sent to the app.
    dateStrings: ['DATE'],
}).promise()
