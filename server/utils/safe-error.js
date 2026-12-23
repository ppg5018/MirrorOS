// ── Errors that are safe to log or send to a client ──────────
// node-fetch puts the whole request URL in its error message, and our weather
// and news URLs carry the API key in the query string (an iCal link carries its
// secret in the path). Logging err.message as-is therefore wrote live keys to
// the PM2 logs. Always go through safeError() for errors from outside calls.

function safeError(err) {
  const msg = String((err && err.message) || err || 'unknown error')
  // Keep the host so the log still says which service failed; drop the rest.
  return msg.replace(/\b(https?:\/\/)(?:[^\s/@]*@)?([^\s/?#]+)[^\s]*/gi, '$1$2/…')
}

module.exports = { safeError }
