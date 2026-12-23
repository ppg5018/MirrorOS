// ── Device pairing ───────────────────────────────────────────
// A phone gets the access key only after proving someone is standing in front of
// the mirror, in one of two ways:
//   • it types the 6-digit code shown on the mirror (GET/POST /pair)
//   • it scans the setup QR code, whose link carries a short-lived token
//
// The code goes only to screens on the mirror itself (loopback sockets, room
// 'kiosk'), never to other devices and never to the logs.

const crypto  = require('crypto')
const express = require('express')
const auth    = require('./middleware/auth')

const CODE_TTL     = 5 * 60 * 1000
const TOKEN_TTL    = 15 * 60 * 1000   // the setup screen asks for a new one every 5 min
const MAX_ATTEMPTS = 5
const LOCKOUT      = 60 * 1000        // after 5 wrong codes

const KIOSK_ROOM = 'kiosk'

let active      = null                // { code, expiresAt, attempts }
let lockedUntil = 0
let hideTimer   = null
const tokens    = new Map()           // setup-QR token → expiry

function showCode(io) {
  if (!active || Date.now() > active.expiresAt) {
    active = {
      code:      String(crypto.randomInt(0, 1000000)).padStart(6, '0'),
      expiresAt: Date.now() + CODE_TTL,
      attempts:  0
    }
  }
  if (io) io.to(KIOSK_ROOM).emit('pair:show', { code: active.code, expiresAt: active.expiresAt })
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => clearCode(io), active.expiresAt - Date.now())
  if (hideTimer.unref) hideTimer.unref()
}

function clearCode(io) {
  clearTimeout(hideTimer)
  active = null
  if (io) io.to(KIOSK_ROOM).emit('pair:hide')
}

// Returns 'ok' | 'wrong' | 'expired' | 'locked'
function checkCode(input, io) {
  if (Date.now() < lockedUntil) return 'locked'
  if (!active || Date.now() > active.expiresAt) return 'expired'

  const given = Buffer.from(String(input || '').replace(/\D/g, ''))
  const real  = Buffer.from(active.code)
  if (given.length === real.length && crypto.timingSafeEqual(given, real)) {
    clearCode(io)
    return 'ok'
  }
  if (++active.attempts >= MAX_ATTEMPTS) {
    lockedUntil = Date.now() + LOCKOUT
    clearCode(io)
    return 'locked'
  }
  return 'wrong'
}

// ── Setup QR token ─────────────────────────────────────────
function newSetupToken() {
  const now = Date.now()
  for (const [t, exp] of tokens) if (exp < now) tokens.delete(t)
  const token = crypto.randomBytes(16).toString('hex')
  tokens.set(token, now + TOKEN_TTL)
  return token
}

function isValidToken(token) {
  const exp = typeof token === 'string' ? tokens.get(token) : undefined
  return !!exp && exp > Date.now()
}

// Only ever redirect to a path on this mirror.
function safeNext(next) {
  if (typeof next !== 'string' || !/^\/(?![/\\])/.test(next) || /[\r\n\\]/.test(next)) return '/companion/'
  return next.startsWith('/pair') ? '/companion/' : next
}

function escapeHtml(v) {
  return String(v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function page(next, message = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mira — Pair this device</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#000;color:#fff;font-family:-apple-system,system-ui,sans-serif;padding:48px 24px;min-height:100vh;max-width:420px;margin:0 auto}
  h1{font-size:22px;font-weight:500;margin-bottom:10px}
  p{font-size:15px;color:#999;line-height:1.5;margin-bottom:28px}
  label{display:block;font-size:13px;color:#999;margin-bottom:8px}
  input{width:100%;background:#111;border:1px solid #333;color:#4af0c4;font-size:32px;letter-spacing:12px;text-align:center;padding:14px;outline:none}
  input:focus{border-color:#4af0c4}
  button{width:100%;margin-top:16px;padding:16px;border:none;background:#4af0c4;color:#000;font-size:16px;font-weight:600;cursor:pointer}
  .msg{color:#ff7a7a;font-size:14px;margin-top:16px;min-height:20px}
  a{color:#4af0c4}
</style>
</head>
<body>
<h1>Pair this device</h1>
<p>Your mirror is showing a 6-digit code. Enter it here once, and this device stays connected.</p>
<form method="POST" action="/pair">
  <input type="hidden" name="next" value="${escapeHtml(next)}">
  <label for="code">Code on the mirror</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" autofocus required>
  <button type="submit">Pair</button>
</form>
<div class="msg" role="alert">${escapeHtml(message)}</div>
<p style="margin-top:24px;font-size:13px">No code on the mirror? <a href="/pair?next=${encodeURIComponent(next)}">Show it again</a></p>
</body>
</html>`
}

const MESSAGES = {
  wrong:   'That code is not right. Check the mirror and try again.',
  expired: 'That code has expired. The mirror is showing a new one.',
  locked:  'Too many wrong codes. Wait a minute, then ask for a new one.'
}

// ── Routes (mounted before the auth guard) ─────────────────
const router = express.Router()

// Scanned setup QR: /setup?pair=<token>. Swap the token for the cookie and drop
// it from the address bar.
router.use((req, res, next) => {
  if (req.method !== 'GET' || !req.query.pair) return next()
  if (!isValidToken(req.query.pair)) return next()   // falls through to the guard → code page
  auth.setKeyCookie(res)
  res.redirect(safeNext(req.path))
})

router.get('/pair', (req, res) => {
  const next = safeNext(req.query.next)
  if (auth.isAuthorized(req)) return res.redirect(next)
  res.set('Cache-Control', 'no-store')
  if (Date.now() < lockedUntil) return res.status(429).send(page(next, MESSAGES.locked))
  showCode(req.app.get('io'))
  res.send(page(next))
})

router.post('/pair', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  const io     = req.app.get('io')
  const body   = req.body || {}
  const next   = safeNext(body.next)
  const result = checkCode(body.code, io)
  res.set('Cache-Control', 'no-store')

  if (result === 'ok') {
    console.log('[auth] new device paired')
    auth.setKeyCookie(res)
    return res.redirect(303, next)
  }
  if (result === 'expired') showCode(io)
  res.status(result === 'locked' ? 429 : 403).send(page(next, MESSAGES[result]))
})

module.exports = { router, newSetupToken, KIOSK_ROOM, safeNext }
