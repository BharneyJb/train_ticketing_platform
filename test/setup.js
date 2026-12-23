// Shared test setup: builds a throwaway database and serves the real routers.
//
// The database named by TEST_DB_NAME is DROPPED and recreated on every run, so
// its name must end in "_test". Never point it at real data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const database = process.env.TEST_DB_NAME || 'train_ticketing_test';
if (!/^\w+_test$/.test(database)) {
    throw new Error('TEST_DB_NAME must end in "_test" because the tests drop it');
}

process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || '3306';
process.env.DB_USER = process.env.TEST_DB_USER || 'root';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
process.env.DB_NAME = database;
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

// train_ticketing.sql selects the real database, so drop those lines and make
// sure none are left before running it.
const readSchema = () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'train_ticketing.sql'), 'utf8')
        .replace(/^\s*(CREATE DATABASE|USE)\b[^;]*;/gim, '');
    if (/\b(DATABASE|USE)\b/i.test(sql)) throw new Error('train_ticketing.sql still selects a database');
    return sql;
};

const createDatabase = async () => {
    const db = await mysql.createConnection({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        multipleStatements: true,
    });
    await db.query(`DROP DATABASE IF EXISTS ${database}; CREATE DATABASE ${database}; USE ${database}`);
    await db.query(readSchema());
    return db;
};

const startServer = async () => {
    const express = require('express');
    require('express-async-errors');
    const app = express();
    app.use(express.json());
    app.use('/admin', require('../routes/apiAdminRoute'));
    app.use(require('../routes/apiClientRoute'));
    app.use(require('../middleware/errorHandler'));
    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    const request = async (method, url, { token, body } = {}) => {
        const res = await fetch(base + url, {
            method,
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(5000),
        });
        const text = await res.text();
        let data = text;
        try { data = JSON.parse(text); } catch { /* plain text reply */ }
        return { status: res.status, data, text };
    };

    return { server, request };
};

module.exports = { createDatabase, startServer };
