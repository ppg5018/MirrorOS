// ── Real readings from the device ────────────────────────────
// For the phone app's Status tab. A reading that isn't available (on a Mac there
// is no CPU temperature file) is null, never a made-up number.

const fs   = require('fs')
const os   = require('os')
const { execFile } = require('child_process')
const { getLanIP } = require('./network')
const { version }  = require('../../package.json')

const CACHE_MS = 5000             // several phones may poll at once
let cache = null
let cacheAt = 0

function cpuTemp() {
  try {
    const raw = parseInt(fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8'), 10)
    return Number.isFinite(raw) ? Math.round(raw / 100) / 10 : null
  } catch (e) {
    return null
  }
}

// os.freemem() counts disk cache as used; MemAvailable is the honest figure.
function memory() {
  const total = os.totalmem()
  let available = os.freemem()
  try {
    const m = /^MemAvailable:\s+(\d+) kB/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'))
    if (m) available = parseInt(m[1], 10) * 1024
  } catch (e) { /* not Linux */ }
  return { usedBytes: total - available, totalBytes: total }
}

function disk() {
  try {
    const s = fs.statfsSync(__dirname)      // Node 18.15+
    return { usedBytes: (s.blocks - s.bfree) * s.bsize, totalBytes: s.blocks * s.bsize }
  } catch (e) {
    return null
  }
}

// Linux only: network name from iwgetid, signal strength from the kernel.
function wifi() {
  return new Promise((resolve) => {
    if (process.platform !== 'linux') return resolve(null)
    execFile('iwgetid', ['-r'], { timeout: 1500 }, (err, stdout) => {
      const ssid = err ? '' : String(stdout).trim()
      let signalDbm = null
      try {
        const m = /^\s*\w+:\s+\d+\s+[\d.]+\s+(-?\d+)/m.exec(fs.readFileSync('/proc/net/wireless', 'utf8'))
        if (m) signalDbm = parseInt(m[1], 10)
      } catch (e) { /* no Wi-Fi interface */ }
      resolve(ssid || signalDbm !== null ? { ssid: ssid || null, signalDbm } : null)
    })
  })
}

async function systemStatus() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache
  cache = {
    version,
    uptimeSeconds: Math.round(os.uptime()),
    cpuTempC:      cpuTemp(),
    memory:        memory(),
    disk:          disk(),
    ip:            getLanIP(),
    wifi:          await wifi()
  }
  cacheAt = Date.now()
  return cache
}

module.exports = { systemStatus }
