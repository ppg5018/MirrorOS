// ── Speaking from the backend ────────────────────────────────
// Used for speech the backend starts by itself (briefing, reminders). Replies to
// spoken commands are played by wakeword.py. Items are spoken one at a time so a
// reminder that comes due during the briefing waits instead of talking over it.

const path = require('path')
const { spawn } = require('child_process')
const logger = require('./logger')

const SPEAK_SCRIPT = path.join(__dirname, 'voice/speak.py')
const MAX_SPEAK_MS = 2 * 60 * 1000   // a hung TTS call must not block the queue
const MAX_QUEUE    = 10

let tail    = Promise.resolve()
let pending = 0

function run(text) {
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn('python3', [SPEAK_SCRIPT, text], { stdio: 'inherit' })
    } catch (err) {
      logger.warn(`[speech] could not start speak.py: ${err.message}`)
      return resolve(false)
    }
    const timer = setTimeout(() => {
      logger.warn('[speech] speak.py took too long, stopping it')
      proc.kill('SIGKILL')
    }, MAX_SPEAK_MS)
    proc.on('close', (code) => { clearTimeout(timer); resolve(code === 0) })
    proc.on('error', (err) => {
      clearTimeout(timer)
      logger.warn(`[speech] speak.py unavailable: ${err.message}`)
      resolve(false)
    })
  })
}

// Resolves (never rejects) once the text has been spoken.
function speakText(text) {
  const clean = String(text || '').trim()
  if (!clean) return Promise.resolve(false)
  if (pending >= MAX_QUEUE) {
    logger.warn('[speech] queue full, dropping an announcement')
    return Promise.resolve(false)
  }
  pending++
  const job = tail.then(() => run(clean)).finally(() => { pending-- })
  tail = job
  return job
}

module.exports = { speakText }
