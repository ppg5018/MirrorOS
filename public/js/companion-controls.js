/* ============================================
   MirrorOS — companion-controls.js
   Phone app controls: the Spotify card, the workout builder and the slideshow
   settings. The page has a phone and a desktop copy of each card, so both are
   built here and kept in step.
   ============================================ */

;(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }
  const all = sel => [...document.querySelectorAll(sel)]
  async function request(url, method, body) {
    const res = await fetch(url, body === undefined ? { method: method || 'GET' } : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(data.error || 'HTTP ' + res.status), { code: data.code })
    return data
  }
  const icon = (paths, size) =>
    '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>'
  const ICONS = {
    search:  '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    prev:    '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" x2="5" y1="19" y2="5"/>',
    next:    '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
    play:    '<polygon points="5 3 19 12 5 21 5 3"/>',
    pause:   '<rect width="4" height="16" x="6" y="4"/><rect width="4" height="16" x="14" y="4"/>',
    shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>'
  }
  const FIELD = 'flex:1; min-width:0; background:#111; border:1px solid #2a2a2a; border-radius:999px; padding:10px 16px; color:#fff; font-size:13px; outline:none; font-family:inherit;'
  const PLAIN = 'background:none; border:none; cursor:pointer; padding:8px;'

  // ── Spotify ─────────────────────────────────────────────────
  let playing = false
  let shuffle = false

  all('[data-spotify-card]').forEach(card => {
    card.innerHTML =
      '<form data-sp="form" style="display:flex; gap:8px; align-items:center; margin-bottom:12px;">' +
        '<input data-sp="query" type="search" placeholder="Search Spotify…" aria-label="Search Spotify" style="' + FIELD + '">' +
        '<button type="submit" aria-label="Search" style="width:36px; height:36px; border-radius:50%; background:#1DB954; color:#000; border:none; display:flex; align-items:center; justify-content:center; flex-shrink:0;">' + icon(ICONS.search, 16) + '</button>' +
      '</form>' +
      '<div data-sp="results"></div>' +
      '<div style="background:#111; border-radius:10px; padding:12px;">' +
        '<div data-sp="title" style="font-size:13px; color:#fff; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Nothing playing</div>' +
        '<div data-sp="artist" style="font-size:11px; color:#888; min-height:16px; margin-bottom:10px;"></div>' +
        '<div class="progress-track" style="margin-bottom:10px;"><div data-sp="progress" class="progress-fill" style="width:0%;"></div></div>' +
        '<div style="display:flex; justify-content:center; gap:14px; align-items:center;">' +
          '<button type="button" data-sp="shuffle" aria-label="Shuffle" aria-pressed="false" style="' + PLAIN + ' color:#888;">' + icon(ICONS.shuffle, 16) + '</button>' +
          '<button type="button" data-sp="prev" aria-label="Previous song" style="' + PLAIN + ' color:#fff;">' + icon(ICONS.prev, 18) + '</button>' +
          '<button type="button" data-sp="toggle" aria-label="Play" style="background:#4AF0C4; color:#000; border:none; width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center;">' + icon(ICONS.play, 16) + '</button>' +
          '<button type="button" data-sp="next" aria-label="Next song" style="' + PLAIN + ' color:#fff;">' + icon(ICONS.next, 18) + '</button>' +
        '</div>' +
      '</div>' +
      '<label style="display:flex; align-items:center; gap:12px; margin-top:12px; font-size:11px; color:#888;">Volume' +
        '<input data-sp="volume" type="range" min="0" max="100" value="50" style="accent-color:#1DB954; flex:1;"></label>' +
      '<div data-sp="message" role="status" style="font-size:12px; color:#F0A84A; min-height:18px; margin-top:8px;"></div>'
  })

  let messageTimer = null
  function spotifyMessage(text) {
    all('[data-sp=message]').forEach(el => { el.textContent = text })
    clearTimeout(messageTimer)
    if (text) messageTimer = setTimeout(() => spotifyMessage(''), 6000)
  }
  async function spotify(task) {
    try {
      await task()
      spotifyMessage('')
      setTimeout(loadSpotify, 700)       // Spotify takes a moment to report the change
      return true
    } catch (e) {
      spotifyMessage(e.code === 'no_target_device'
        ? 'Mira’s speaker isn’t connected to Spotify.'
        : 'Spotify didn’t respond. Check that it is connected.')
      return false
    }
  }
  const control = (action, value) => spotify(() => request('/api/spotify/control', 'POST', { action, value }))

  async function loadSpotify() {
    let d
    try { d = await request('/api/spotify/now-playing') } catch (e) { d = {} }
    playing = !!d.playing
    all('[data-sp=title]').forEach(el => { el.textContent = d.title || 'Nothing playing' })
    all('[data-sp=artist]').forEach(el => { el.textContent = d.artist || '' })
    all('[data-sp=progress]').forEach(el => { el.style.width = (d.duration ? Math.round(d.progress / d.duration * 100) : 0) + '%' })
    all('[data-sp=toggle]').forEach(el => {
      el.innerHTML = icon(playing ? ICONS.pause : ICONS.play, 16)
      el.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    })
  }

  document.addEventListener('submit', async (e) => {
    if (!e.target.matches('[data-sp=form]')) return
    e.preventDefault()
    const query = e.target.querySelector('[data-sp=query]').value.trim()
    const box   = e.target.parentElement.querySelector('[data-sp=results]')
    if (!query) { box.innerHTML = ''; return }
    box.innerHTML = '<div style="font-size:12px; color:#888; padding:0 0 12px;">Searching…</div>'
    try {
      const songs = await request('/api/spotify/search?q=' + encodeURIComponent(query))
      box.innerHTML = songs.length
        ? '<div style="margin-bottom:12px;">' + songs.map(s =>
            '<button type="button" data-play="' + esc(s.uri) + '" style="display:block; width:100%; text-align:left; background:none; border:none; border-bottom:1px solid #1A1A1A; padding:10px 4px; font-family:inherit;">' +
            '<span style="display:block; font-size:13px; color:#fff;">' + esc(s.title) + '</span>' +
            '<span style="display:block; font-size:11px; color:#888;">' + esc(s.artist) + '</span></button>').join('') + '</div>'
        : '<div style="font-size:12px; color:#888; padding:0 0 12px;">No songs found.</div>'
    } catch (err) {
      box.innerHTML = ''
      spotifyMessage('Search didn’t work. Check that Spotify is connected.')
    }
  })

  document.addEventListener('click', async (e) => {
    const song = e.target.closest('[data-play]')
    if (song) {
      if (await spotify(() => request('/api/spotify/play', 'POST', { uri: song.dataset.play }))) {
        all('[data-sp=results]').forEach(el => { el.innerHTML = '' })
      }
      return
    }
    const btn = e.target.closest('button[data-sp]')
    if (!btn) return
    if (btn.dataset.sp === 'toggle')  control(playing ? 'pause' : 'resume')
    if (btn.dataset.sp === 'next')    control('next')
    if (btn.dataset.sp === 'prev')    control('prev')
    if (btn.dataset.sp === 'shuffle' && await control('shuffle', !shuffle)) {
      shuffle = !shuffle
      all('[data-sp=shuffle]').forEach(el => {
        el.style.color = shuffle ? '#4AF0C4' : '#888'
        el.setAttribute('aria-pressed', shuffle)
      })
    }
  })
  // 'change' fires once, when the slider is let go
  all('[data-sp=volume]').forEach(el => el.addEventListener('change', () => {
    all('[data-sp=volume]').forEach(other => { other.value = el.value })
    control('volume', Number(el.value))
  }))

  // Only poll while the card can be seen
  setInterval(() => {
    if (!document.hidden && all('[data-spotify-card]').some(c => c.offsetParent)) loadSpotify()
  }, 5000)
  loadSpotify()

  // ── Workout builder ─────────────────────────────────────────
  const SMALL = 'width:52px; background:#1A1A1A; border:1px solid #2a2a2a; border-radius:6px; padding:6px; font-size:12px; color:#fff; text-align:center; font-family:inherit;'
  let plan = []                    // [{ exerciseId, name, sets, reps }]

  all('[data-workout-builder]').forEach(card => {
    card.innerHTML =
      '<input data-wb="name" type="text" maxlength="60" placeholder="Workout name" aria-label="Workout name" style="' + FIELD + ' width:100%; border-radius:8px; margin-bottom:8px;">' +
      '<input data-wb="search" type="search" placeholder="Search 1,300+ exercises…" aria-label="Search exercises" style="' + FIELD + ' width:100%; margin-bottom:8px;">' +
      '<div data-wb="results"></div>' +
      '<div data-wb="plan"></div>' +
      '<button type="button" data-wb="save" style="width:100%; margin-top:10px; padding:10px; background:#4AF0C4; border:none; border-radius:999px; color:#000; font-size:12px; font-weight:500; font-family:inherit;">Save Workout</button>' +
      '<div data-wb="message" role="status" style="font-size:12px; min-height:18px; margin-top:8px;"></div>'
  })

  function builderMessage(text, ok) {
    all('[data-wb=message]').forEach(el => { el.textContent = text; el.style.color = ok ? '#4AF0C4' : '#F0A84A' })
  }
  function drawPlan() {
    all('[data-wb=plan]').forEach(box => {
      box.innerHTML = plan.map((x, i) =>
        '<div data-row="' + i + '" style="display:flex; align-items:center; gap:8px; padding:8px 0; border-top:1px solid #1A1A1A;">' +
          '<span style="flex:1; min-width:0; font-size:12px; color:#fff;">' + esc(x.name) + '</span>' +
          '<input data-field="sets" type="number" min="1" max="20" value="' + x.sets + '" aria-label="Sets of ' + esc(x.name) + '" style="' + SMALL + '">' +
          '<span style="font-size:11px; color:#888;">×</span>' +
          '<input data-field="reps" type="number" min="1" max="500" value="' + x.reps + '" aria-label="Reps of ' + esc(x.name) + '" style="' + SMALL + '">' +
          '<button type="button" data-remove aria-label="Remove ' + esc(x.name) + '" style="' + PLAIN + ' color:#F04A4A; font-size:16px; line-height:1;">×</button>' +
        '</div>').join('')
    })
  }

  let searchTimer = null
  let searchSeq   = 0
  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-wb=name]')) {
      all('[data-wb=name]').forEach(el => { if (el !== e.target) el.value = e.target.value })
    }
    const row = e.target.closest('[data-row]')
    if (row && e.target.dataset.field) {
      plan[Number(row.dataset.row)][e.target.dataset.field] = Number(e.target.value) || 1
    }
    if (!e.target.matches('[data-wb=search]')) return
    const query = e.target.value.trim()
    const box   = e.target.parentElement.querySelector('[data-wb=results]')
    clearTimeout(searchTimer)
    const seq = ++searchSeq
    if (query.length < 2) { box.innerHTML = ''; return }
    searchTimer = setTimeout(async () => {
      try {
        const found = await request('/api/fitness/exercises/search?limit=8&q=' + encodeURIComponent(query))
        if (seq !== searchSeq) return
        box.innerHTML = found.items.length
          ? found.items.map(x =>
              '<button type="button" data-add="' + esc(x.id) + '" data-name="' + esc(x.name) + '" style="display:flex; justify-content:space-between; align-items:center; gap:8px; width:100%; text-align:left; padding:10px 8px; margin-bottom:4px; background:#111; border:none; border-radius:8px; font-family:inherit;">' +
                '<span style="font-size:12px; color:#fff;">' + esc(x.name) + '</span>' +
                '<span style="font-size:11px; color:#888; flex-shrink:0;">' + esc(x.target || x.bodyPart || '') + ' <b style="color:#4AF0C4;">+</b></span></button>').join('')
          : '<div style="font-size:12px; color:#888; padding:4px 0 8px;">No matching exercises.</div>'
      } catch (err) {
        if (seq === searchSeq) box.innerHTML = '<div style="font-size:12px; color:#F0A84A; padding:4px 0 8px;">Search didn’t work.</div>'
      }
    }, 250)
  })

  document.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add]')
    if (add) {
      if (plan.length >= 40) return builderMessage('A workout can hold at most 40 exercises.')
      plan.push({ exerciseId: add.dataset.add, name: add.dataset.name, sets: 3, reps: 12 })
      builderMessage('')
      return drawPlan()
    }
    const remove = e.target.closest('[data-remove]')
    if (remove) {
      plan.splice(Number(remove.closest('[data-row]').dataset.row), 1)
      return drawPlan()
    }
    const save = e.target.closest('[data-wb=save]')
    if (!save || save.disabled) return
    const name = document.querySelector('[data-wb=name]').value.trim()
    if (!name) return builderMessage('Give the workout a name first.')
    if (!plan.length) return builderMessage('Add at least one exercise.')
    save.disabled = true
    try {
      await request('/api/fitness/workouts', 'POST', {
        name, exercises: plan.map(({ exerciseId, sets, reps }) => ({ exerciseId, sets, reps }))
      })
      plan = []
      drawPlan()
      all('[data-wb=name], [data-wb=search]').forEach(el => { el.value = '' })
      all('[data-wb=results]').forEach(el => { el.innerHTML = '' })
      builderMessage('Saved. You can start it above.', true)
    } catch (err) {
      builderMessage('Couldn’t save it. Try again.')
    }
    save.disabled = false
  })

  // ── Slideshow settings ──────────────────────────────────────
  let slideshow = {}
  function drawSlideshow() {
    all('[data-slideshow]').forEach(el => {
      const value = String(slideshow[el.dataset.slideshow])
      if ([...el.options].some(o => o.value === value)) el.value = value
    })
  }
  request('/api/photos/settings').then(s => { slideshow = s; drawSlideshow() }).catch(() => {})
  all('[data-slideshow]').forEach(el => el.addEventListener('change', async () => {
    const before = slideshow
    slideshow = { ...slideshow, [el.dataset.slideshow]: el.value }
    drawSlideshow()
    try { slideshow = (await request('/api/photos/settings', 'POST', slideshow)).settings }
    catch (e) { slideshow = before; drawSlideshow() }
  }))

  const socket = window._mirrorSocket
  if (socket) {
    socket.on('music-update', loadSpotify)
    socket.on('spotify-play', () => setTimeout(loadSpotify, 1000))
    socket.on('slideshow-settings', s => { slideshow = s; drawSlideshow() })
    socket.on('workouts-updated', () => window.companionLive && companionLive.loadWorkouts())
  }

  window.companionControls = { loadSpotify }
})()
