// ── The owner's profile (config/user.json) ──────────────────
// Written by the setup wizard. Read on demand, so a change applies at once and
// survives a restart. Every reader gets {} when setup hasn't been done.

const fs   = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '../config/user.json')

function readUser() {
  try {
    const user = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    return user && typeof user === 'object' ? user : {}
  } catch (e) {
    return {}
  }
}

// The wizard's choice wins over .env, which only holds the factory default.
function city() {
  return String(readUser().city || process.env.OPENWEATHER_CITY || 'Pune').trim()
}

function weightKg() {
  const kg = Number(readUser().weightKg)
  return kg >= 30 && kg <= 250 ? kg : undefined
}

module.exports = { readUser, city, weightKg }
