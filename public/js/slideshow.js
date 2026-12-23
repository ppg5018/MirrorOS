/* ============================================
   MirrorOS — slideshow.js
   The photo gallery panel (#gallery-frame): rotates uploaded photos and
   follows voice commands and the phone app's slideshow settings.
   ============================================ */

class Slideshow {
  constructor() {
    this.photos   = []
    this.current  = 0
    this.timer    = null
    this.paused   = false
    this.settings = { interval: 10, transition: 'fade', order: 'random' }
  }

  async init() {
    this.frame = document.getElementById('gallery-frame')
    this.dots  = document.getElementById('gallery-dots')
    try {
      const saved = await fetch('/api/photos/settings').then(r => r.json())
      this.settings = { ...this.settings, ...saved }
    } catch (e) { /* defaults */ }
    await this.refresh()
  }

  async refresh() {
    try {
      const data = await fetch('/api/photos').then(r => r.json())
      this.photos = data.photos || []        // newest first
      this._sort()
      this._build()
      this._schedule()
    } catch (e) {
      console.warn('[Slideshow] Load failed:', e.message)
    }
  }

  next()   { this._show(this.current + 1); this._schedule() }
  prev()   { this._show(this.current - 1); this._schedule() }
  pause()  { this.paused = true;  this._schedule() }
  resume() { this.paused = false; this._schedule() }

  applySettings(s) {
    const reorder = s.order && s.order !== this.settings.order
    this.settings = { ...this.settings, ...s }
    if (reorder) return this.refresh()
    this._build()
    this._schedule()
  }

  _sort() {
    if (this.settings.order === 'random') {
      for (let i = this.photos.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[this.photos[i], this.photos[j]] = [this.photos[j], this.photos[i]]
      }
    } else if (this.settings.order === 'oldest') {
      this.photos.reverse()
    }
    this.current = 0
  }

  _build() {
    if (!this.frame) return
    this.frame.querySelectorAll('.gallery-slide, .gallery-empty').forEach(el => el.remove())
    if (this.dots) this.dots.innerHTML = ''
    const effect = ['slide', 'zoom'].includes(this.settings.transition) ? this.settings.transition : 'fade'
    this.frame.dataset.transition = effect

    if (!this.photos.length) {
      const empty = document.createElement('div')
      empty.className = 'gallery-empty'
      empty.innerHTML = '<span class="msr">add_photo_alternate</span><span>Add photos from the companion app</span>'
      this.frame.insertBefore(empty, this.frame.firstChild)
      return
    }
    // Two layers are enough: the Pi never has to hold every photo in memory.
    this.layers = [0, 1].map(() => {
      const el = document.createElement('div')
      el.className = 'gallery-slide'
      this.frame.insertBefore(el, this.frame.firstChild)
      return el
    })
    this.front = 1
    this._show(this.current)
  }

  _show(index) {
    const n = this.photos.length
    if (!n || !this.layers) return
    this.current = ((index % n) + n) % n
    this.front = 1 - this.front
    this.layers[this.front].style.backgroundImage = `url("${encodeURI(this.photos[this.current].url)}")`
    this.layers[this.front].classList.add('active')
    this.layers[1 - this.front].classList.remove('active')
    this._drawDots(n)
  }

  _drawDots(n) {
    if (!this.dots) return
    this.dots.innerHTML = ''
    if (n > 12) return                         // too many to read as dots
    for (let i = 0; i < n; i++) {
      const d = document.createElement('span')
      d.className = 'gallery-dot' + (i === this.current ? ' active' : '')
      d.addEventListener('click', () => { this._show(i); this._schedule() })
      this.dots.appendChild(d)
    }
  }

  _schedule() {
    clearInterval(this.timer)
    this.timer = null
    if (this.paused || this.photos.length < 2) return
    const seconds = Math.max(3, Number(this.settings.interval) || 10)
    this.timer = setInterval(() => this._show(this.current + 1), seconds * 1000)
  }
}

window.Slideshow = Slideshow
