const express = require('express')
const router = express.Router()
const fetch = require('node-fetch')
const { safeError } = require('../utils/safe-error')

let newsCache = { headlines: [], fetchedAt: 0 }
const CACHE_TTL = 15 * 60 * 1000 // 15 minutes

// Old headlines are served (marked stale) for a few hours when NewsAPI fails.
// Headlines are never invented: with nothing real to show the list is empty.
const STALE_MAX = 6 * 60 * 60 * 1000

router.get('/', async (req, res) => {
  const apiKey = process.env.NEWSAPI_KEY

  if (Date.now() - newsCache.fetchedAt < CACHE_TTL && newsCache.headlines.length > 0) {
    return res.json({ connected: true, headlines: newsCache.headlines, cached: true })
  }

  if (!apiKey) {
    console.log('[news] NEWSAPI_KEY not set')
    return res.json({ connected: false, reason: 'not_configured', headlines: [] })
  }

  try {
    const url = `https://newsapi.org/v2/top-headlines?country=in&pageSize=5&apiKey=${apiKey}`
    const response = await fetch(url)
    
    if (!response.ok) {
      throw new Error(`NewsAPI returned ${response.status}`)
    }

    const data = await response.json()
    
    if (data.articles && data.articles.length > 0) {
      const headlines = data.articles.map(a => {
        // Strip "- Source Name" suffix
        const rawTitle = a.title || ''
        const title = rawTitle.replace(/ - [^-]+$/, '').trim()
        const source = a.source.name || ''
        return { title, source }
      })

      newsCache = { headlines, fetchedAt: Date.now() }
      console.log('[news] fetched live headlines from NewsAPI')
      return res.json({ connected: true, headlines, cached: false })
    }

    throw new Error('No articles found in response')
  } catch (err) {
    console.error('[news] fetch failed:', safeError(err))
    if (newsCache.headlines.length && Date.now() - newsCache.fetchedAt < STALE_MAX) {
      return res.json({ connected: true, headlines: newsCache.headlines, cached: true, stale: true })
    }
    res.json({ connected: false, reason: 'error', headlines: [] })
  }
})

module.exports = router
