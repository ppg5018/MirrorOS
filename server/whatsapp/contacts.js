// ── WhatsApp names ───────────────────────────────────────────
// Baileys has no built-in contact store (sock.store never existed, which is why
// every sender used to show as a phone number). Names arrive as events:
//   • contacts.upsert / history sync → the name saved in the owner's phone.
//     WhatsApp sends these mostly once, when the mirror is linked, so they are
//     kept on disk.
//   • msg.pushName → the name the sender chose for themselves.
// The saved name wins, because that is what the owner says ("Mom").

const fs   = require('fs')
const path = require('path')

const STORE     = path.join(__dirname, '../../config/whatsapp-contacts.json')
const MAX_NAMES = 5000            // bound memory on the Pi

let saved = load()                // Map: id → name saved in the phone
let saveTimer = null

function load() {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(STORE, 'utf8'))))
  } catch (e) {
    return new Map()
  }
}

function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    fs.mkdir(path.dirname(STORE), { recursive: true }, () => {
      fs.writeFile(STORE, JSON.stringify(Object.fromEntries(saved)), { mode: 0o600 }, (err) => {
        if (err) console.error('[WhatsApp] could not save contact names:', err.message)
      })
    })
  }, 2000)                        // a sync delivers hundreds at once
  if (saveTimer.unref) saveTimer.unref()
}

// 9198…:12@s.whatsapp.net → 9198…@s.whatsapp.net (drop the device number)
function normalize(jid) {
  return String(jid || '').replace(/:\d+@/, '@')
}

function remember(contacts) {
  let changed = false
  for (const c of contacts || []) {
    if (!c || !c.id || !c.name) continue
    for (const id of [c.id, c.lid]) {
      if (!id) continue
      const key = normalize(id)
      if (saved.get(key) === c.name) continue
      saved.delete(key)
      saved.set(key, c.name)
      changed = true
    }
  }
  while (saved.size > MAX_NAMES) saved.delete(saved.keys().next().value)
  if (changed) scheduleSave()
}

// The other account may have been linked — names must not carry over.
function clear() {
  saved = new Map()
  scheduleSave()
}

function savedName(jid) {
  return saved.get(normalize(jid)) || null
}

// Phone number for display, or null for ids that aren't phone numbers (@lid).
function phoneNumber(jid) {
  const m = /^(\d+)@s\.whatsapp\.net$/.exec(normalize(jid))
  return m ? '+' + m[1] : null
}

module.exports = { remember, savedName, phoneNumber, clear }
