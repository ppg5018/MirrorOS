// ── Which wake phrase is the mirror listening for? ───────────
// The voice loop (server/voice/wakeword.py) is a separate process, so both read
// the same file: config/wakeword.json. This module mirrors its resolution order
// so the dashboard and the setup wizard show the phrase that really works.
// Keep the two in step.

const fs   = require('fs')
const path = require('path')

const CONFIG = path.join(__dirname, '../config/wakeword.json')
const MODELS = path.join(__dirname, 'voice/wakewords')

// Models bundled with openWakeWord.
const BUILTIN = {
  hey_jarvis:  'Hey Jarvis',
  alexa:       'Alexa',
  hey_mycroft: 'Hey Mycroft',
  hey_rhasspy: 'Hey Rhasspy'
}
const DEFAULT = 'hey_jarvis'

function titleCase(s) {
  return s.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim()
}

function readConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'))
    return cfg && typeof cfg === 'object' ? cfg : {}
  } catch (e) {
    return {}
  }
}

// Custom models someone has trained and dropped into server/voice/wakewords/.
function customModels() {
  try {
    return fs.readdirSync(MODELS).filter(f => /^[\w.-]+\.(onnx|tflite)$/i.test(f))
  } catch (e) {
    return []
  }
}

// Every phrase that has a model behind it: [{ id, phrase }]
function options() {
  return [
    ...customModels().map(f => ({ id: 'file:' + f, phrase: titleCase(path.parse(f).name) })),
    ...Object.entries(BUILTIN).map(([id, phrase]) => ({ id, phrase }))
  ]
}

function active() {
  const cfg = readConfig()
  if (cfg.file && customModels().includes(cfg.file)) {
    return { id: 'file:' + cfg.file, phrase: cfg.name || titleCase(path.parse(cfg.file).name) }
  }
  const id = BUILTIN[cfg.builtin] ? cfg.builtin
           : BUILTIN[process.env.WAKE_MODEL] ? process.env.WAKE_MODEL
           : DEFAULT
  return { id, phrase: BUILTIN[id] }
}

// Save a choice. The voice loop notices the file change and reloads itself.
// Returns the active phrase, or null when the id has no model.
function select(id) {
  const choice = options().find(o => o.id === id)
  if (!choice) return null
  if (active().id === id && fs.existsSync(CONFIG)) return active()

  const cfg = { name: choice.phrase }
  if (id.startsWith('file:')) cfg.file = id.slice(5)
  else cfg.builtin = id
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true })
  // Write then rename, so the voice loop never reads a half-written file.
  fs.writeFileSync(CONFIG + '.tmp', JSON.stringify(cfg, null, 2))
  fs.renameSync(CONFIG + '.tmp', CONFIG)
  return active()
}

module.exports = { options, active, select }
