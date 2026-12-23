const cron = require('node-cron')
const fetch = require('node-fetch')
const logger = require('./logger')
const { speakText } = require('./speech')
const { readUser } = require('./user-config')
const { nextCronTime } = require('./utils/next-cron')

const BASE = `http://localhost:${process.env.PORT || 3000}`

// The time picked in the setup wizard wins; BRIEFING_CRON in .env is for mirrors
// that never ran the wizard (e.g. "30 6 * * *" for 6:30am).
function briefingCron() {
  const m = /^(\d{2}):(\d{2})$/.exec(readUser().briefingTime || '')
  if (m) return `${Number(m[2])} ${Number(m[1])} * * *`
  return process.env.BRIEFING_CRON || '0 7 * * *'
}

let scheduledJob = null
let jobIo = null
let lastBriefingTime = null
let briefingInProgress = false

// ── Data aggregation ───────────────────────────────────────
async function getData() {
  const [weather, calendar, tasks, whatsapp] = await Promise.all([
    fetch(`${BASE}/api/weather`).then(r => r.json()).catch(() => ({ connected: false })),
    fetch(`${BASE}/api/calendar`).then(r => r.json()).catch(() => ({ events: [], connected: false })),
    fetch(`${BASE}/api/tasks`).then(r => r.json()).catch(() => ({ tasks: [], connected: false })),
    fetch(`${BASE}/api/whatsapp`).then(r => r.json()).catch(() => ({ unread: 0 }))
  ])
  return { weather, calendar, tasks, whatsapp }
}

// ── Fallback template (used when Claude API has no credits) ──
function buildFallbackText(data) {
  const { weather, calendar, tasks, whatsapp } = data
  const pending = (tasks.tasks || []).filter(t => !t.done).length
  const events  = (calendar.events || []).length
  const unread  = whatsapp.unread || 0
  const high    = (tasks.tasks || []).find(t => !t.done && t.priority === 'high')

  let text = 'Good morning! '
  if (typeof weather.temp === 'number') {
    text += `It's ${weather.temp}°C and ${weather.condition} in ${weather.city}. `
  } else {
    text += `I couldn't get the weather this morning. `
  }

  if (calendar.connected === false) {
    // Say nothing: "no events" would be a claim we can't back up.
  } else if (events > 0) {
    const first = calendar.events[0]
    text += `First up: ${first.title} at ${first.time}. `
  } else {
    text += `No events scheduled today. `
  }

  if (high) text += `High priority: ${high.text}. `
  else if (pending > 0) text += `${pending} task${pending !== 1 ? 's' : ''} on your list. `

  if (unread > 0) text += `You have ${unread} unread WhatsApp message${unread !== 1 ? 's' : ''}.`

  return text.trim()
}

// ── Claude-powered briefing with template fallback ─────────
async function buildBriefingText(data) {
  if (process.env.CLAUDE_API_KEY) {
    try {
      const { processQuery } = require('./ai/claude')
      const prompt =
        `Morning briefing data: ${JSON.stringify(data)}. ` +
        `Generate a warm, energetic spoken morning briefing in under 4 sentences. ` +
        `Mention the weather, the first calendar event, and any high-priority tasks. ` +
        `Leave out any section marked connected: false.`
      const result = await processQuery(prompt, null, { internal: true })
      if (result.reply) return result.reply
    } catch (err) {
      logger.warn(`[scheduler] Claude unavailable (${err.message}) — using template`)
    }
  }
  return buildFallbackText(data)
}

// ── Main trigger function (exported for manual + tool use) ──
async function triggerBriefing(io) {
  logger.info('[scheduler] Morning briefing triggered')

  try {
    const data = await getData()
    const text = await buildBriefingText(data)

    logger.info(`[scheduler] Briefing text: "${text}"`)

    // Push to mirror UI via socket
    if (io) {
      io.emit('ai-response', { text })
      io.emit('notification', { type: 'briefing', message: 'Morning briefing' })
    }

    // Speak aloud (server/speech.js → speak.py)
    await speakText(text)
    lastBriefingTime = Date.now()

    return { success: true, text }
  } catch (err) {
    logger.error(`[scheduler] Briefing failed: ${err.message}`)
    return { success: false, error: err.message }
  }
}

// ── PIR auto-trigger logic ─────────────────────────────────
function shouldAutoTrigger() {
  if (process.env.BRIEFING_PIR_TRIGGER === 'false') return false
  if (briefingInProgress) return false

  const now = new Date()
  const ist = new Date(now.getTime() + (5.5 * 60 * 60 * 1000))
  const hour = ist.getUTCHours()
  const min  = ist.getUTCMinutes()

  const startHour = parseInt(process.env.BRIEFING_WINDOW_START   || '6')
  const endHour   = parseInt(process.env.BRIEFING_WINDOW_END     || '9')
  const endMin    = parseInt(process.env.BRIEFING_WINDOW_END_MIN || '30')

  const afterStart = hour >= startHour
  const beforeEnd  = hour < endHour || (hour === endHour && min <= endMin)
  if (!afterStart || !beforeEnd) return false

  return !inCooldown()
}

// True while a recent briefing makes another one pointless.
function inCooldown() {
  const hours = parseFloat(process.env.BRIEFING_COOLDOWN_HOURS || '2')
  return !!lastBriefingTime && Date.now() - lastBriefingTime < hours * 60 * 60 * 1000
}

// The fixed daily time. Motion may already have triggered today's briefing a few
// minutes earlier, so it obeys the same cooldown.
async function triggerScheduledBriefing(io) {
  if (briefingInProgress || inCooldown()) {
    logger.info('[scheduler] Scheduled briefing skipped — one was just given')
    return { skipped: true }
  }
  briefingInProgress = true
  try {
    return await triggerBriefing(io)
  } finally {
    briefingInProgress = false
  }
}

async function triggerBriefingFromPIR(io) {
  if (!shouldAutoTrigger()) {
    logger.info('[scheduler] PIR motion — outside window or cooldown active, skipping briefing')
    return { skipped: true }
  }

  logger.info('[scheduler] PIR motion — morning window detected, triggering auto briefing')
  briefingInProgress = true

  const delay = parseInt(process.env.BRIEFING_PIR_DELAY_MS || '3000')
  await new Promise(r => setTimeout(r, delay))

  if (io) io.emit('briefing:starting', { source: 'pir', timestamp: new Date().toISOString() })

  try {
    const result = await triggerBriefing(io)
    if (io) io.emit('briefing:complete', { source: 'pir', text: result.text || '' })
    logger.info('[scheduler] Auto briefing complete. Next available after cooldown.')
    return result
  } finally {
    briefingInProgress = false
  }
}

function getBriefingStatus() {
  return {
    lastBriefingTime,
    briefingInProgress,
    cooldownActive: inCooldown(),
    pirTriggerEnabled: process.env.BRIEFING_PIR_TRIGGER !== 'false',
    windowStart:   parseInt(process.env.BRIEFING_WINDOW_START   || '6'),
    windowEnd:     parseInt(process.env.BRIEFING_WINDOW_END     || '9'),
    windowEndMin:  parseInt(process.env.BRIEFING_WINDOW_END_MIN || '30')
  }
}

// ISO time of the next fixed briefing, or null if the schedule can't be read.
function getNextBriefingTime() {
  const next = nextCronTime(briefingCron())
  return next ? next.toISOString() : null
}

function scheduleBriefing() {
  const expression = briefingCron()
  if (!cron.validate(expression)) {
    logger.error(`[scheduler] Bad briefing schedule "${expression}" — no fixed briefing`)
    return
  }
  scheduledJob = cron.schedule(expression, () => {
    triggerScheduledBriefing(jobIo)
      .catch(err => logger.error(`[scheduler] Scheduled briefing failed: ${err.message}`))
  }, { scheduled: true, timezone: 'Asia/Kolkata' })

  logger.info(`[scheduler] Morning briefing scheduled: "${expression}" (Asia/Kolkata)`)
  logger.info(`[scheduler] Next briefing: ${getNextBriefingTime()}`)
}

// Call after the briefing time changes. Does nothing before start().
function reschedule() {
  if (!scheduledJob) return
  scheduledJob.stop()
  scheduledJob = null
  scheduleBriefing()
}

// ── Start scheduler ────────────────────────────────────────
function start(io) {
  if (scheduledJob) return

  jobIo = io
  scheduleBriefing()

  // At local midnight, push a fresh habits view so the widget rolls over to the
  // new day (today's checkmarks reset while streaks carry over). Derived state
  // lives in the habits route — we just re-broadcast it.
  cron.schedule('0 0 * * *', async () => {
    try {
      const data = await fetch(`${BASE}/api/habits`).then(r => r.json())
      if (io) io.emit('habits-updated', data)
      logger.info('[scheduler] Habits rolled over to new day')
    } catch (err) {
      logger.warn(`[scheduler] Habit rollover failed: ${err.message}`)
    }
  }, { scheduled: true, timezone: 'Asia/Kolkata' })
}

function stop() {
  if (scheduledJob) {
    scheduledJob.stop()
    scheduledJob = null
    logger.info('[scheduler] Stopped')
  }
}

module.exports = {
  start, stop, reschedule, briefingCron,
  triggerBriefing, triggerScheduledBriefing, triggerBriefingFromPIR,
  getBriefingStatus, getNextBriefingTime
}
