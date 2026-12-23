// When does a 5-field cron expression next match, in Indian time?
// Only what node-cron accepts and we use: numbers, *, lists, ranges and steps.

const IST_MS = 5.5 * 60 * 60 * 1000       // India has no daylight saving
const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]]

function parseField(field, [min, max]) {
  const out = new Set()
  for (const part of field.split(',')) {
    const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    if (!m) return null
    const from = m[1] === undefined ? min : Number(m[1])
    const to   = m[1] === undefined ? max : m[2] !== undefined ? Number(m[2]) : m[3] ? max : from
    const step = m[3] ? Number(m[3]) : 1
    if (from < min || to > max || step < 1) return null
    for (let v = from; v <= to; v += step) out.add(v)
  }
  return out
}

// → Date, or null when the expression can't be read or never matches within a year.
function nextCronTime(expression, now = new Date()) {
  const fields = String(expression).trim().split(/\s+/)
  if (fields.length !== 5) return null
  const [minutes, hours, days, months, weekdays] = fields.map((f, i) => parseField(f, RANGES[i]))
  if (![minutes, hours, days, months, weekdays].every(Boolean)) return null
  if (weekdays.has(7)) weekdays.add(0)

  // Work on a Date whose UTC fields read as Indian wall-clock time.
  const wall = new Date(now.getTime() + IST_MS)
  for (let d = 0; d <= 366; d++) {
    const day = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + d))
    if (!days.has(day.getUTCDate()) || !months.has(day.getUTCMonth() + 1) || !weekdays.has(day.getUTCDay())) continue
    for (const h of [...hours].sort((a, b) => a - b)) {
      for (const m of [...minutes].sort((a, b) => a - b)) {
        const at = day.getTime() + (h * 60 + m) * 60 * 1000 - IST_MS
        if (at > now.getTime()) return new Date(at)
      }
    }
  }
  return null
}

module.exports = { nextCronTime }
