const mysql = require('mysql2');
const { db } = require('../config');

module.exports = mysql.createPool(db).promise()
