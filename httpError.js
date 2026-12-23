// An error whose message is safe to show, with the HTTP status to send it with
module.exports = (status, message) => Object.assign(new Error(message), { status });
