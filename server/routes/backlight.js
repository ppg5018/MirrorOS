const express = require('express')
const router  = express.Router()
const { execFile } = require('child_process')
const path   = require('path')

const { percent } = require('../utils/percent')

const LED_SCRIPT = path.join(__dirname, '../../server/led/controller.py')

// Only these modes are ever passed to the LED script. Must match controller.py MODES.
const ALLOWED_MODES = new Set([
  'warm', 'cool', 'focus', 'night', 'party', 'music_sync', 'red', 'green', 'blue', 'off'
])

let currentMode       = 'warm'
let currentBrightness = 80

router.post('/', (req, res) => {
  const { brightness } = req.body || {}
  // "Set the light to 20%" names no colour — keep the current one.
  const mode = (req.body || {}).mode || (brightness != null ? currentMode : null)
  const io = req.app.get('io')

  if (!mode) return res.status(400).json({ error: 'mode required' })
  if (!ALLOWED_MODES.has(mode)) {
    return res.status(400).json({ error: 'invalid mode' })
  }

  currentMode = mode
  currentBrightness = percent(brightness, currentBrightness)
  const brt = currentBrightness

  // execFile with an argument array — no shell, so user input can never be
  // interpreted as a command. mode is whitelisted and brt is an integer.
  execFile('python3', [LED_SCRIPT, mode, String(brt)], (err, stdout) => {
    if (err) console.error('[backlight] LED error:', err.message)
    else if (stdout.trim()) console.log('[backlight]', stdout.trim())
  })

  console.log(`[backlight] mode=${mode}, brightness=${brt}`)
  if (io) io.emit('backlight-change', { mode, brightness: brt })

  res.json({ success: true, mode, brightness: brt })
})

router.get('/', (req, res) => {
  res.json({ mode: currentMode, brightness: currentBrightness })
})

module.exports = router
