const express = require('express')
const fs      = require('fs')
const path    = require('path')
const router  = express.Router()
const { google } = require('googleapis')
const { getAuthClient } = require('../google-auth')
const { safeError } = require('../utils/safe-error')

// ── Local list ───────────────────────────────────────────────
// Used only when no Google account is linked. It starts empty (never with sample
// tasks) and is saved to disk so it survives a restart.
const STORE = path.join(__dirname, '../../data/tasks.json')

let localTasks = loadLocal()

function loadLocal() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

function saveLocal() {
  try {
    fs.mkdirSync(path.dirname(STORE), { recursive: true })
    fs.writeFileSync(STORE, JSON.stringify(localTasks, null, 2))
  } catch (e) {
    console.error('[tasks] save failed:', e.message)
  }
}

// Push the fresh list to open screens. Best effort: the change itself has already
// been saved, so a failure here must not be reported as a failed change.
async function pushGoogleTasks(io, tasksApi, listId, showCompleted) {
  if (!io) return
  try {
    const updated = await tasksApi.tasks.list({
      tasklist: listId, showCompleted, showDeleted: false, maxResults: 20
    })
    const tasks = (updated.data.items || []).map(t => ({
      id: t.id, text: t.title, done: t.status === 'completed', priority: parsePriority(t.notes)
    }))
    io.emit('tasks-updated', { tasks })
  } catch (err) {
    console.error('[tasks] refresh after change failed:', safeError(err))
  }
}

// Google is linked but the call failed. Don't fall back to the local list: the
// change would look saved and then never reach the user's real task list.
function googleFailed(res, action, err) {
  console.error(`[tasks] ${action} via Google failed:`, safeError(err))
  res.status(502).json({
    error: 'Google Tasks could not be reached. If this keeps happening, reconnect Google in setup.',
    code:  'google_tasks_failed'
  })
}

// Map Google Tasks priority notes → our priority levels
function parsePriority(notes) {
  if (!notes) return 'normal'
  const n = notes.toLowerCase()
  if (n.includes('high'))   return 'high'
  if (n.includes('medium')) return 'medium'
  if (n.includes('low'))    return 'low'
  return 'normal'
}

const CACHE_MS = 2 * 60 * 1000  // 2 minutes
let cache = null, cacheAt = 0

// GET /api/tasks
router.get('/', async (req, res) => {
  if (cache && Date.now() - cacheAt < CACHE_MS) return res.json(cache)

  const auth = getAuthClient()
  if (!auth) return res.json({ tasks: localTasks, source: 'local', connected: true })

  try {
    const tasksApi = google.tasks({ version: 'v1', auth })

    // Get first task list
    const listsRes = await tasksApi.tasklists.list({ maxResults: 1 })
    const lists    = listsRes.data.items || []
    if (!lists.length) return res.json({ tasks: [], source: 'google', connected: true })

    const listId   = lists[0].id
    const taskRes  = await tasksApi.tasks.list({
      tasklist: listId,
      showCompleted: true,
      showDeleted: false,
      maxResults: 20
    })

    const tasks = (taskRes.data.items || []).map(t => ({
      id:       t.id,
      text:     t.title,
      done:     t.status === 'completed',
      priority: parsePriority(t.notes),
      due:      t.due || null
    }))

    cache = { tasks, source: 'google', connected: true }
    cacheAt = Date.now()
    res.json(cache)

  } catch (err) {
    console.error('[tasks] API error:', safeError(err))
    res.json({ tasks: [], source: 'google', connected: false, reason: 'error' })
  }
})

// POST /api/tasks — add a task (Google Tasks if connected, local otherwise)
router.post('/', async (req, res) => {
  const { task, priority = 'normal' } = req.body

  if (!task || typeof task !== 'string' || !task.trim()) {
    return res.status(400).json({ error: 'task text is required' })
  }

  const auth = getAuthClient()

  if (auth) {
    try {
      const tasksApi = google.tasks({ version: 'v1', auth })

      const listsRes = await tasksApi.tasklists.list({ maxResults: 1 })
      const lists    = listsRes.data.items || []
      if (!lists.length) throw new Error('No task list found')

      const listId = lists[0].id
      const created = await tasksApi.tasks.insert({
        tasklist: listId,
        requestBody: {
          title: task.trim(),
          notes: `priority:${priority}`
        }
      })

      // Bust cache so next GET returns fresh data
      cache = null

      const newTask = { id: created.data.id, text: task.trim(), done: false, priority }
      await pushGoogleTasks(req.app.get('io'), tasksApi, listId, false)

      res.status(201).json({ task: newTask, source: 'google' })
      return
    } catch (err) {
      return googleFailed(res, 'add', err)
    }
  }

  // No Google account linked — local list
  const newTask = {
    id:       Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    text:     task.trim(),
    done:     false,
    priority: ['high', 'medium', 'low', 'normal'].includes(priority) ? priority : 'normal'
  }
  localTasks.push(newTask)
  saveLocal()

  const io = req.app.get('io')
  if (io) io.emit('tasks-updated', { tasks: localTasks })

  res.status(201).json({ task: newTask, tasks: localTasks, source: 'local' })
})

// DELETE /api/tasks — remove a task by text match
router.delete('/', async (req, res) => {
  const { text } = req.body
  if (!text) return res.status(400).json({ error: 'text is required' })

  const auth = getAuthClient()

  if (auth) {
    try {
      const tasksApi = google.tasks({ version: 'v1', auth })
      const listsRes = await tasksApi.tasklists.list({ maxResults: 1 })
      const lists    = listsRes.data.items || []
      if (!lists.length) throw new Error('No task list found')

      const listId  = lists[0].id
      const taskRes = await tasksApi.tasks.list({ tasklist: listId, showCompleted: false, maxResults: 20 })
      const match   = (taskRes.data.items || []).find(t =>
        t.title.toLowerCase().includes(text.toLowerCase())
      )

      if (!match) return res.status(404).json({ error: 'Task not found' })

      await tasksApi.tasks.delete({ tasklist: listId, task: match.id })
      cache = null

      await pushGoogleTasks(req.app.get('io'), tasksApi, listId, false)

      return res.json({ success: true, deleted: match.title, source: 'google' })
    } catch (err) {
      return googleFailed(res, 'delete', err)
    }
  }

  // No Google account linked — local list
  const idx = localTasks.findIndex(t => t.text.toLowerCase().includes(text.toLowerCase()))
  if (idx === -1) return res.status(404).json({ error: 'Task not found' })

  const deleted = localTasks.splice(idx, 1)[0]
  saveLocal()
  const io = req.app.get('io')
  if (io) io.emit('tasks-updated', { tasks: localTasks })

  res.json({ success: true, deleted: deleted.text, source: 'local' })
})

// PATCH /api/tasks — mark a task as done (keeps it visible with strikethrough)
router.patch('/', async (req, res) => {
  const { text } = req.body
  if (!text) return res.status(400).json({ error: 'text is required' })

  const auth = getAuthClient()

  if (auth) {
    try {
      const tasksApi = google.tasks({ version: 'v1', auth })
      const listsRes = await tasksApi.tasklists.list({ maxResults: 1 })
      const lists    = listsRes.data.items || []
      if (!lists.length) throw new Error('No task list found')

      const listId  = lists[0].id
      const taskRes = await tasksApi.tasks.list({ tasklist: listId, showCompleted: false, maxResults: 20 })
      const match   = (taskRes.data.items || []).find(t =>
        t.title.toLowerCase().includes(text.toLowerCase())
      )

      if (!match) return res.status(404).json({ error: 'Task not found' })

      await tasksApi.tasks.patch({
        tasklist: listId, task: match.id,
        requestBody: { status: 'completed' }
      })
      cache = null

      await pushGoogleTasks(req.app.get('io'), tasksApi, listId, true)

      return res.json({ success: true, completed: match.title, source: 'google' })
    } catch (err) {
      return googleFailed(res, 'complete', err)
    }
  }

  // No Google account linked — local list
  const task = localTasks.find(t => t.text.toLowerCase().includes(text.toLowerCase()))
  if (!task) return res.status(404).json({ error: 'Task not found' })

  task.done = true
  saveLocal()
  const io = req.app.get('io')
  if (io) io.emit('tasks-updated', { tasks: localTasks })

  res.json({ success: true, completed: task.text, source: 'local' })
})

module.exports = router
