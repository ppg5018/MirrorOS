// ── MirrorOS API authentication ──────────────────────────────
// A single shared secret protects every /api/* route and the
// Socket.io handshake. The secret is presented in one of:
//   • X-API-Key header
//   • ?key= query param
//   • mirror_key cookie — set only after the device is paired (see pairing.js)
//   • Socket.io handshake auth/query { key }
//
// The key is NEVER sent to a device that hasn't proved it is in front of the
// mirror. It used to be set as a cookie on every response, including the 401
// itself, so anyone on the Wi-Fi could read it and get full access.
//
// Loopback requests (the Pi kiosk, wakeword.py, the scheduler, and the
// internal get()/post() helpers all hit http://localhost) are trusted so
// nothing on the device breaks. Everything else — including drive-by
// requests from a malicious website — must present the key. Restricted
// CORS + a SameSite cookie stop cross-site browsers from reading it.

const crypto = require('crypto')
const os     = require('os')
const fs     = require('fs')
const path   = require('path')

const KEY_FILE    = path.join(__dirname, '../../config/api-key')
const COOKIE_NAME = 'mirror_key'

// Keys written before pairing existed were handed to every device that opened
// the mirror, so they can't be trusted. New keys carry this prefix; an older
// file is replaced once, and each phone then has to pair.
const KEY_PREFIX = 'v2_'

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function loadOrCreateKey() {
  const fromEnv = (process.env.MIRROR_API_KEY || '').trim()
  if (fromEnv) return fromEnv

  try {
    if (fs.existsSync(KEY_FILE)) {
      const saved = fs.readFileSync(KEY_FILE, 'utf8').trim()
      if (saved.startsWith(KEY_PREFIX)) return saved
      if (saved) console.log('[auth] Replacing the old access key — paired devices must pair again')
    }
  } catch (e) { /* fall through and regenerate */ }

  const key = KEY_PREFIX + crypto.randomBytes(32).toString('hex')
  try {
    fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true })
    fs.writeFileSync(KEY_FILE, key, { mode: 0o600 })
    console.log('[auth] Generated API key → config/api-key')
  } catch (e) {
    console.error('[auth] Could not persist API key:', e.message)
  }
  return key
}

const API_KEY = loadOrCreateKey()

function parseCookies(header) {
  const out = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const raw = part.slice(idx + 1).trim()
    // A malformed cookie must not throw — it would turn every request into a 500.
    try { out[part.slice(0, idx).trim()] = decodeURIComponent(raw) } catch (e) { /* skip it */ }
  }
  return out
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return crypto.timingSafeEqual(ab, bb)
}

// The mirror itself: loopback, or its own LAN address (a kiosk opened at
// http://mira.local:3000 connects from there, not from 127.0.0.1). Another
// device can't complete a TCP connection from an address this machine owns.
function isLoopback(addr) {
  if (!addr) return false
  if (LOOPBACK.has(addr)) return true
  const plain = addr.replace(/^::ffff:/, '')
  return Object.values(os.networkInterfaces()).flat().some(i => i && i.address === plain)
}

// Remember a device that has just paired.
function setKeyCookie(res) {
  res.cookie(COOKIE_NAME, API_KEY, {
    httpOnly: true,               // no page script needs to read it
    sameSite: 'lax',
    maxAge: 365 * 24 * 60 * 60 * 1000
  })
}

function isAuthorized(req) {
  return isLoopback(req.socket && req.socket.remoteAddress) ||
         safeEqual(presentedKey(req), API_KEY)
}

function presentedKey(req) {
  return (
    req.get('x-api-key') ||
    (req.query && req.query.key) ||
    parseCookies(req.headers.cookie)[COOKIE_NAME] ||
    null
  )
}

// Guards everything the mirror serves: pages and uploaded photos as well as the
// API. People opening a page are sent to pair; everything else gets a 401.
function requireAuth(req, res, next) {
  if (isAuthorized(req)) return next()

  const wantsPage = req.method === 'GET' &&
    !req.path.startsWith('/api/') &&
    (req.get('accept') || '').includes('text/html')
  if (wantsPage) {
    return res.redirect('/pair?next=' + encodeURIComponent(req.originalUrl))
  }
  return res.status(401).json({ error: 'unauthorized' })
}

function socketAuth(socket, next) {
  if (isLoopback(socket.handshake.address)) return next()
  const cookies = parseCookies(socket.handshake.headers.cookie)
  const key =
    (socket.handshake.auth  && socket.handshake.auth.key) ||
    (socket.handshake.query && socket.handshake.query.key) ||
    cookies[COOKIE_NAME] ||
    null
  if (safeEqual(key, API_KEY)) return next()
  return next(new Error('unauthorized'))
}

// Allow same-origin / no-origin and private-LAN browsers; block the public web.
function isAllowedOrigin(origin) {
  if (!origin) return true // curl, native apps, same-origin server calls
  let host
  try { host = new URL(origin).hostname } catch (e) { return false }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true
  if (/^10\./.test(host)) return true
  if (/^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  return false
}

const corsOptions = {
  origin(origin, cb) { cb(null, isAllowedOrigin(origin)) },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']
}

module.exports = {
  API_KEY,
  COOKIE_NAME,
  setKeyCookie,
  isAuthorized,
  isLoopback,
  requireAuth,
  socketAuth,
  corsOptions,
  isAllowedOrigin
}
