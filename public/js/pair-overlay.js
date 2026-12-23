/* ============================================
   MirrorOS — pair-overlay.js
   Shows the 6-digit code when a phone asks to pair. The server sends these
   events only to the mirror's own screen (see server/pairing.js).
   Needs `socket` and css/overlays.css.
   ============================================ */

;(function () {
  if (typeof socket === 'undefined') return
  let overlay = null
  let timer   = null

  function hide() {
    clearTimeout(timer)
    if (overlay) { overlay.remove(); overlay = null }
  }

  socket.on('pair:show', ({ code, expiresAt }) => {
    hide()
    overlay = document.createElement('div')
    overlay.className = 'pair-overlay'
    overlay.innerHTML =
      '<div class="pair-title">A device wants to connect</div>' +
      '<div class="pair-code"></div>' +
      '<div class="pair-hint">Enter this code on your phone. If this isn’t you, ignore it.</div>'
    overlay.querySelector('.pair-code').textContent = code.slice(0, 3) + ' ' + code.slice(3)
    document.body.appendChild(overlay)
    timer = setTimeout(hide, Math.max(0, expiresAt - Date.now()))
  })
  socket.on('pair:hide', hide)
  socket.on('disconnect', hide)
})()
