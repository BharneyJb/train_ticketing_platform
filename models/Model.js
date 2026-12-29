const connection = require("./connection")
const pluralize = require('pluralize')


class Model {
    constructor(props = {}) {
        this.setProp(props)
    }


    setProp(props = {}) {

        for (const key in props) {
            this[key] = props[key]
        }
    }

    static get tableName() {
        // Tables are camelCase (bookedSeats), and names are case-sensitive on Linux
        const name = pluralize(this.name)
        return name.charAt(0).toLowerCase() + name.slice(1)
    }

    static async find() {
        let results = []
        let sql = `SELECT * FROM ${this.tableName}`
        const [rows] = await connection.query(sql)

        for (const row of rows) {
            results.push(new this(row))
        }
        return results
    }

    static async findById(id) {
        let sql = `SELECT * FROM ${this.tableName} WHERE id = ?`
        const [rows, fields] = await connection.execute(sql, [id])
        let row = rows[0] || null;
        if (row != null) {
            return new this(row)
        }
        return null
    }

    static async findByIdOrFail(id) {
        const record = await this.findById(id)
        if (!record) {
            const error = new Error(`${this.name} not found`)
            error.status = 404
            throw error
        }
        return record
    }

    static async delete(id) {
        let sql = `DELETE FROM ${this.tableName} WHERE id = ?`
        const [results, fields] = await connection.execute(sql, [id])
        return results.affectedRows > 0
    }

    // Property names become column names, so refuse anything that could carry SQL
    static assertColumns(keys) {
        if (!keys.length || !keys.every(key => /^\w+$/.test(key))) {
            const error = new Error('Invalid field name')
            error.status = 400
            throw error
        }
    }

    async add() {
        this.constructor.assertColumns(Object.keys(this))
        let columns = Object.keys(this).join(', ');
        let placeholders = '?'.repeat(Object.keys(this).length).split('').join(', ')

        let sql = `INSERT INTO ${this.constructor.tableName} (${columns}) VALUES (${placeholders}) `

        const [results, fields] = await connection.execute(sql, Object.values(this));
        if (results.insertId > 0) {
            this.id = results.insertId;
            return this;

        }
        return false;
    }

    async update() {
        let { id, createdAt, updatedAt, ...others } = this
        this.constructor.assertColumns(Object.keys(others))

        let sql = `UPDATE ${this.constructor.tableName} SET ${Object.keys(others).join(' = ?, ') + ' = ? '} WHERE id = ?`
        const [results, fields] = await connection.execute(sql, [...(Object.values(others)), id])
        return results.affectedRows > 0
    }

    async delete() {

        let sql = `DELETE FROM ${this.tableName} WHERE id = ? `

        const [results, fields] = await connection.execute(sql, [this.id])
        return results.affectedRows > 0
    }

}

module.exports = Model


