// Copies only the listed fields, so a request body can't set other columns
module.exports = (body = {}, fields) => Object.fromEntries(
    fields.filter(field => body[field] !== undefined).map(field => [field, body[field]])
)
