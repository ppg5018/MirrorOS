/* ============================================
   MirrorOS — companion-live.js
   Real readings for the phone app: device status, workouts, memory.
   Fills every [data-live="…"] element (the page has a phone and a desktop copy
   of each card). Anything the mirror can't measure says so — no sample values.
   ============================================ */

;(function () {
  const TEAL = '#4AF0C4', BLUE = '#4A9CF0', AMBER = '#F0A84A', RED = '#F04A4A'

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }
  function fill(name, html) {
    document.querySelectorAll('[data-live="' + name + '"]').forEach(el => { el.innerHTML = html })
  }
  async function getJson(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return res.json()
  }
  const note = text => '<div style="font-size:12px; color:#888; padding:6px 0;">' + esc(text) + '</div>'
  const tile = (value, label, color) =>
    '<div style="background:#111; border-radius:10px; padding:12px; text-align:center;">' +
      '<div style="font-size:20px; color:' + color + '; font-weight:500;">' + esc(value) + '</div>' +
      '<div style="font-size:10px; color:#888; margin-top:4px;">' + esc(label) + '</div></div>'
  const row = (label, value, color) =>
    '<div style="display:flex; justify-content:space-between; gap:12px;">' +
      '<span style="color:#888; font-size:13px;">' + esc(label) + '</span>' +
      '<span style="color:' + (color || '#ccc') + '; font-size:13px; text-align:right;">' + esc(value) + '</span></div>'
  const grid = (cols, html) =>
    '<div style="display:grid; grid-template-columns:repeat(' + cols + ',1fr); gap:10px;">' + html + '</div>'
  const stack = html => '<div style="display:flex; flex-direction:column; gap:8px;">' + html + '</div>'
  const gb = bytes => (bytes / 1073741824).toFixed(1)

  // ── Status tab ──────────────────────────────────────────────
  function duration(seconds) {
    const d = Math.floor(seconds / 86400), h = Math.floor(seconds % 86400 / 3600), m = Math.floor(seconds % 3600 / 60)
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm'
  }
  function signalLabel(dbm) {
    return dbm >= -55 ? 'Excellent' : dbm >= -67 ? 'Good' : dbm >= -75 ? 'Fair' : 'Weak'
  }

  async function loadStatus() {
    let data, latency
    try {
      const t0 = performance.now()
      const ping = await fetch('/api/voice/history', { cache: 'no-store' })   // a cheap request to time
      latency = Math.round(performance.now() - t0)
      if (!ping.ok) throw new Error('HTTP ' + ping.status)
      data = await getJson('/api/status')
    } catch (e) {
      ;['system', 'network', 'storage', 'services'].forEach(n => fill(n, note('Couldn’t reach the mirror.')))
      return
    }
    const s = data.system || {}

    fill('system', grid(2,
      tile(s.uptimeSeconds != null ? duration(s.uptimeSeconds) : '—', 'RUNNING FOR', TEAL) +
      tile(s.cpuTempC != null ? s.cpuTempC + '°C' : '—', 'CPU TEMP', s.cpuTempC >= 75 ? RED : BLUE) +
      tile(s.memory ? gb(s.memory.usedBytes) + ' / ' + gb(s.memory.totalBytes) + ' GB' : '—', 'MEMORY USED', AMBER) +
      tile(s.version ? 'v' + s.version : '—', 'VERSION', '#fff')))
    fill('version', s.version ? 'MirrorOS v' + esc(s.version) : 'MirrorOS')

    const wifi = s.wifi || {}
    fill('network', stack(
      row('Wi-Fi', wifi.ssid || 'Not available') +
      row('Signal', wifi.signalDbm != null ? signalLabel(wifi.signalDbm) + ' (' + wifi.signalDbm + ' dBm)' : 'Not available') +
      row('IP address', s.ip || 'Not available') +
      row('Response time', latency + ' ms')))

    if (s.disk) {
      const pct = Math.round(s.disk.usedBytes / s.disk.totalBytes * 100)
      fill('storage',
        '<div style="margin-bottom:6px;">' + row('Used', gb(s.disk.usedBytes) + ' / ' + gb(s.disk.totalBytes) + ' GB', pct >= 90 ? RED : AMBER) + '</div>' +
        '<div class="progress-track" style="height:4px;"><div class="progress-fill" style="width:' + pct + '%; background:' + (pct >= 90 ? RED : AMBER) + ';"></div></div>')
    } else {
      fill('storage', note('Not available on this device.'))
    }

    const i = data.integrations || {}
    const service = (name, on, extra) =>
      '<div style="display:flex; justify-content:space-between; align-items:center; padding-bottom:8px; border-bottom:1px solid #1A1A1A;">' +
        '<span style="color:#ccc; font-size:13px;">' + esc(name) + '</span>' +
        '<div style="display:flex; align-items:center; gap:8px;">' +
          '<span style="font-size:11px; color:' + (on ? TEAL : '#888') + ';">' + (on ? 'Connected' : 'Not connected') + '</span>' + (extra || '') +
        '</div></div>'
    const reconnect = '<button onclick="reconnectGoogle(this)" style="background:#1a1a1a;border:1px solid #333;color:#aaa;font-size:10px;padding:3px 8px;border-radius:6px;cursor:pointer;">Reconnect</button>'
    const on = key => !!(i[key] && i[key].connected)
    fill('services', stack(
      service('Spotify', on('spotify')) +
      service('WhatsApp', on('whatsapp')) +
      service('Calendar', on('calendar')) +
      service('Google account', on('google'), reconnect) +
      service('Weather', on('weather')) +
      service('News', on('news'))))
    spotifyBadge(on('spotify'))
  }

  function spotifyBadge(connected) {
    fill('spotify-status',
      '<div style="width:6px; height:6px; border-radius:50%; background:' + (connected ? '#1DB954' : '#444') + ';"></div>' +
      '<span style="font-size:10px; color:' + (connected ? '#1DB954' : '#888') + ';">' + (connected ? 'Connected' : 'Not connected') + '</span>')
  }

  // ── Fitness tab ─────────────────────────────────────────────
  function dayLabel(value) {
    const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())
    const d = new Date(value)
    const ago = Math.round((midnight(new Date()) - midnight(d)) / 86400000)
    return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago < 7 ? ago + ' days ago'
         : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  }

  async function loadFitness() {
    let stats, week
    try {
      ;[stats, week] = await Promise.all([getJson('/api/fitness/stats'), getJson('/api/fitness/stats/weekly')])
    } catch (e) {
      ;['fit-today', 'fit-history'].forEach(n => fill(n, note('Couldn’t load your workouts.')))
      return
    }
    const today = week[week.length - 1] || { workouts: 0, minutes: 0, calories: 0 }
    fill('fit-today', grid(3,
      tile(today.workouts, today.workouts === 1 ? 'WORKOUT' : 'WORKOUTS', TEAL) +
      tile(today.minutes, 'MINUTES', BLUE) +
      tile(today.calories, 'KCAL (EST.)', AMBER)))

    if (!stats.totalWorkouts) {
      fill('fit-history', note('No workouts yet. Finish one on the mirror and it will show here.'))
      return
    }

    const most = Math.max(1, ...week.map(d => d.minutes))
    const bars = week.map((d, idx) => {
      const isToday = idx === week.length - 1
      const [y, m, dd] = d.date.split('-').map(Number)
      const name = new Date(y, m - 1, dd).toLocaleDateString('en-IN', { weekday: 'short' })
      const h = d.workouts ? Math.max(6, Math.round(d.minutes / most * 70)) : 2
      return '<div title="' + d.minutes + ' min" style="display:flex; flex-direction:column; align-items:center; flex:1;">' +
        '<div style="font-size:9px; color:#888; height:12px;">' + (d.workouts ? d.minutes : '') + '</div>' +
        '<div style="width:100%; height:' + h + 'px; background:' + (d.workouts ? TEAL : '#333') + '; border-radius:3px;"></div>' +
        '<div style="font-size:9px; color:' + (isToday ? TEAL : '#888') + '; margin-top:4px;">' + esc(name) + '</div></div>'
    }).join('')

    const recent = stats.recentSessions.slice(0, 5).map(s =>
      '<div style="display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-top:1px solid #1A1A1A;">' +
        '<div><div style="font-size:10px; color:#888;">' + esc(dayLabel(s.completedAt || s.startedAt)) + '</div>' +
        '<div style="font-size:12px; color:#fff; margin-top:1px;">' + esc(s.workoutName || 'Workout') + '</div></div>' +
        '<div style="text-align:right;"><div style="font-size:11px; color:#888;">' + Math.round((s.durationSeconds || 0) / 60) + ' min</div>' +
        '<div style="font-size:10px; color:' + AMBER + ';">' + Math.round(s.caloriesBurned || 0) + ' kcal</div></div></div>').join('')

    fill('fit-history',
      grid(4,
        tile(stats.streak, 'DAY STREAK', TEAL) +
        tile(stats.totalWorkouts, 'WORKOUTS', '#fff') +
        tile(stats.totalMinutes, 'MINUTES', BLUE) +
        tile(stats.totalCalories.toLocaleString('en-IN'), 'KCAL', AMBER)) +
      '<div style="background:#111; border-radius:10px; padding:12px; margin:10px 0;">' +
        '<div class="label-caps" style="margin-bottom:10px;">Last 7 days (minutes)</div>' +
        '<div style="display:flex; align-items:flex-end; justify-content:space-around; height:100px; gap:4px;">' + bars + '</div></div>' +
      recent)
  }

  // ── Start a workout ─────────────────────────────────────────
  const LEVEL = { beginner: TEAL, intermediate: AMBER, advanced: RED }
  let selectedWorkout = null

  async function loadWorkouts() {
    let list
    try {
      list = await getJson('/api/fitness/workouts')
    } catch (e) {
      return fill('workouts', note('Couldn’t load workouts.'))
    }
    if (!list.length) return fill('workouts', note('No workouts on the mirror yet.'))
    if (!list.some(w => w.id === selectedWorkout)) selectedWorkout = list[0].id
    fill('workouts', list.map(w =>
      '<button type="button" data-workout="' + esc(w.id) + '" style="width:140px; min-height:120px; background:#0F0F0F; border:1px solid #1A1A1A; border-radius:10px; padding:12px; display:flex; flex-direction:column; align-items:center; justify-content:center; flex-shrink:0; cursor:pointer; font-family:inherit;">' +
        '<span style="font-size:12px; color:#fff; font-weight:500;">' + esc(w.name) + '</span>' +
        '<span style="font-size:10px; color:#888; margin-top:4px;">' + (w.durationMinutes ? esc(w.durationMinutes) + ' min · ' : '') + esc(w.exerciseCount) + (w.exerciseCount === 1 ? ' exercise' : ' exercises') + '</span>' +
        '<span style="font-size:9px; color:' + (LEVEL[w.difficulty] || '#888') + '; margin-top:6px; text-transform:uppercase; letter-spacing:0.5px;">' + esc(w.difficulty) + '</span>' +
      '</button>').join(''))
    markSelected()
  }
  function markSelected() {
    document.querySelectorAll('[data-workout]').forEach(b => {
      const on = b.dataset.workout === selectedWorkout
      b.style.borderColor = on ? TEAL : '#1A1A1A'
      b.setAttribute('aria-pressed', on)
    })
  }

  document.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-workout]')
    if (card) { selectedWorkout = card.dataset.workout; return markSelected() }

    const btn = e.target.closest('[data-start-workout]')
    if (!btn || !selectedWorkout || btn.disabled) return
    btn.disabled = true
    btn.textContent = 'Starting…'
    let message = 'Started on the mirror'
    try {
      const res = await fetch('/api/fitness/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workoutId: selectedWorkout })
      })
      if (!res.ok) message = 'Couldn’t start it'
    } catch (err) {
      message = 'Couldn’t reach the mirror'
    }
    btn.textContent = message
    setTimeout(() => { btn.textContent = 'Start on Mirror'; btn.disabled = false }, 2500)
  })

  // ── Memory (what Mira still remembers of the conversation) ──
  async function loadMemory() {
    let history
    try {
      history = (await getJson('/api/voice/history')).history || []
    } catch (e) {
      return fill('memory', note('Couldn’t load the conversation.'))
    }
    if (!history.length) {
      fill('memory-count', 'Nothing remembered right now')
      return fill('memory', note('Your last 5 exchanges appear here. Mira forgets them after 10 quiet minutes.'))
    }
    fill('memory-count', Math.ceil(history.length / 2) + ' of 5 exchanges remembered')
    fill('memory', history.map(m => {
      const me = m.role === 'user'
      return '<div><div class="label-caps" style="margin-bottom:2px;' + (me ? ' text-align:right;' : '') + '">' + (me ? 'You' : 'Mira') + '</div>' +
        '<div class="chat-bubble ' + (me ? 'chat-user' : 'chat-mirror') + '">' + esc(m.content) + '</div></div>'
    }).join(''))
  }

  const socket = window._mirrorSocket
  if (socket) {
    socket.on('ai-response', () => setTimeout(loadMemory, 300))
    socket.on('fitness:complete', loadFitness)
  }

  window.companionLive = { loadStatus, loadFitness, loadWorkouts, loadMemory, spotifyBadge }
  loadMemory()
  loadStatus()
})()
