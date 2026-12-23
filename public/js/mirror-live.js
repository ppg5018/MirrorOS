/* ============================================
   MirrorOS — mirror-live.js
   For full-page modes other than the dashboard (the workout page): rings
   alarms and shows replies, reminders, announcements and voice status, which
   otherwise only exist on the dashboard.
   Load after `socket` and alarm-widget.js; needs css/overlays.css.
   ============================================ */

;(function () {
  if (typeof socket === 'undefined') return

  const toast = document.createElement('div')
  toast.className = 'live-toast'
  toast.setAttribute('role', 'status')
  document.body.appendChild(toast)
  let timer = null

  function show(text, ms) {
    clearTimeout(timer)
    toast.textContent = text
    toast.classList.add('visible')
    if (ms) timer = setTimeout(hide, ms)
  }
  function hide() {
    clearTimeout(timer)
    toast.classList.remove('visible')
  }
  // Long enough to read: ~15 characters a second, between 5 and 20 seconds.
  const readingTime = text => Math.min(20000, Math.max(5000, text.length * 65))

  // ── Alarms ──
  socket.on('alarm:ring', data => showAlarmRing(data))
  socket.on('alarm:stop', () => hideAlarmRing())

  // ── Replies, reminders, announcements ──
  socket.on('ai-response', ({ text, isAlarm }) => {
    if (text && !isAlarm) show(text, readingTime(text))   // the alarm has its own overlay
  })
  socket.on('announcement', ({ text }) => { if (text) show(text, readingTime(text)) })

  // ── Voice status ──
  let listening = false
  socket.on('voice-state', ({ state, text }) => {
    if (state === 'listening')       { listening = true;  show('Listening…', 15000) }
    else if (state === 'processing') { listening = true;  show(text ? '“' + text + '”' : 'Thinking…', 30000) }
    else if (state === 'responding') { listening = false }          // ai-response shows the words
    else if (state === 'idle' && listening) { listening = false; hide() }  // nothing was heard
  })
  socket.on('ai-response', () => { listening = false })

  // Reconnected after a server restart: pick up an alarm that is ringing.
  socket.on('connect', () => fetchAlarms())
})()
