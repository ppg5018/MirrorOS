/* ============================================
   MirrorOS — viewport.js
   Fits a page's fixed-size canvas to the screen and rotates it.
   Shared by the dashboard and the workout page.

   The monitor is physically turned on its side while the Pi keeps outputting
   landscape (1920×1080), so pages are rotated in software to read upright.

   Rotation comes from ?rotate=90|-90|0 (remembered in localStorage so the
   kiosk keeps it across reloads and pages). 90 = content turned clockwise, for
   a monitor turned counter-clockwise; use -90 if it was turned the other way.
   0 = no rotation (rotated at the OS level already, or a dev browser).

   Scale + rotate are one transform on <body>. A transformed body is also the
   containing block for position:fixed overlays (alarm, pairing code…), so they
   turn together with the page. The page's CSS must give <body> the canvas size,
   position:absolute at 0,0 and transform-origin 0 0.
   ============================================ */

window.MiraViewport = (function () {
  const DEFAULT_ROTATION = 90
  const valid = v => v === 0 || v === 90 || v === -90

  function resolveRotation() {
    let fromUrl = null
    try { fromUrl = new URLSearchParams(location.search).get('rotate') } catch (_) {}
    if (fromUrl !== null && valid(Number(fromUrl))) {
      try { localStorage.setItem('mira_rotate', String(Number(fromUrl))) } catch (_) {}
      return Number(fromUrl)
    }
    let saved = null
    try { saved = localStorage.getItem('mira_rotate') } catch (_) {}
    if (saved !== null && valid(Number(saved))) return Number(saved)
    return DEFAULT_ROTATION
  }

  // canvasW × canvasH: the page's own size, before rotation.
  function fit(canvasW, canvasH, rotation) {
    const vw = window.innerWidth
    const vh = window.innerHeight
    // On-screen footprint of the canvas once rotated
    const boxW  = rotation !== 0 ? canvasH : canvasW
    const boxH  = rotation !== 0 ? canvasW : canvasH
    const scale = Math.min(vw / boxW, vh / boxH)
    const offX  = (vw - boxW * scale) / 2
    const offY  = (vh - boxH * scale) / 2

    // transform-origin is top-left; the translate puts the rotated canvas's
    // bounding box at (offX, offY).
    let t = `translate(${offX}px, ${offY}px) `
    if (rotation === 90)  t += `translateX(${canvasH * scale}px) rotate(90deg) `
    if (rotation === -90) t += `translateY(${canvasW * scale}px) rotate(-90deg) `
    t += `scale(${scale})`
    document.body.style.transform = t
  }

  return { rotation: resolveRotation(), fit }
})()
