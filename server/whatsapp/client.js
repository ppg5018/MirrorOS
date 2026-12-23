// Polyfill Web Crypto for Node.js 18 (required by Baileys)
if (!globalThis.crypto) {
  globalThis.crypto = require('crypto').webcrypto
}

const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys')

const { Boom } = require('@hapi/boom')
const qrcode = require('qrcode-terminal')
const pino = require('pino')
const path = require('path')
const fs = require('fs')
const contacts = require('./contacts')

const AUTH_FOLDER = path.join(__dirname, '../../config/whatsapp-auth')

// Cap the number of tracked conversations so a busy account can't grow this
// map without bound on a 1GB Pi. Keeps the most-recently-active contacts.
const MAX_CONTACTS = 40

let messageStore = {}

// Evict the least-recently-active conversations beyond MAX_CONTACTS.
function pruneMessageStore() {
  const jids = Object.keys(messageStore)
  if (jids.length <= MAX_CONTACTS) return
  jids
    .sort((a, b) => (messageStore[b].lastTime || 0) - (messageStore[a].lastTime || 0))
    .slice(MAX_CONTACTS)
    .forEach(jid => { delete messageStore[jid] })
}
let sock = null
let isConnected = false
let io = null
let qrString = null

// Group titles, looked up once per group. The promise is cached so a burst of
// messages makes one request.
const groupNames = new Map()
const MAX_GROUPS = 100

async function groupName(jid) {
  if (!groupNames.has(jid)) {
    if (groupNames.size >= MAX_GROUPS) groupNames.delete(groupNames.keys().next().value)
    const lookup = sock.groupMetadata(jid).then(g => g.subject || null)
    lookup.catch(() => {})        // handled below; avoid an unhandled rejection
    groupNames.set(jid, lookup)
  }
  // Don't hold a message back for a slow lookup; the title is ready next time.
  const slow = new Promise(resolve => setTimeout(resolve, 3000, null))
  try {
    return await Promise.race([groupNames.get(jid), slow])
  } catch (e) {
    groupNames.delete(jid)        // try again on the next message
    return null
  }
}

function personName(jid, msg) {
  return contacts.savedName(jid) || msg.pushName || msg.verifiedBizName ||
         contacts.phoneNumber(jid) || 'Unknown sender'
}

async function connectWhatsApp(socketIO) {
  io = socketIO
  fs.mkdirSync(AUTH_FOLDER, { recursive: true })

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER)
  const { version } = await fetchLatestBaileysVersion()

  console.log('[WhatsApp] Connecting with Baileys v' + version.join('.'))

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    getMessage: async () => undefined,
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false
  })

  sock.ev.on('creds.update', saveCreds)

  // Names saved in the owner's phone
  sock.ev.on('contacts.upsert', list => contacts.remember(list))
  sock.ev.on('contacts.update', list => contacts.remember(list))
  sock.ev.on('messaging-history.set', ({ contacts: list }) => contacts.remember(list))

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      qrString = qr
      console.log('\n[WhatsApp] Scan this QR code:')
      qrcode.generate(qr, { small: true })
      if (io) io.emit('whatsapp:qr', { qr })
    }

    if (connection === 'close') {
      isConnected = false
      qrString = null
      const code = lastDisconnect?.error?.output?.statusCode
      const shouldReconnect = code !== DisconnectReason.loggedOut

      console.log('[WhatsApp] Disconnected. Code:', code, '| Error:', lastDisconnect?.error?.message || 'none')
      if (io) io.emit('whatsapp:status', { connected: false })

      if (shouldReconnect) {
        console.log('[WhatsApp] Reconnecting in 5s...')
        // connectWhatsApp is async — without .catch() a failed reconnect
        // becomes an unhandled rejection that can take the process down.
        setTimeout(() => {
          connectWhatsApp(io).catch(err => {
            console.error('[WhatsApp] Reconnect failed:', err && err.message)
          })
        }, 5000)
      } else {
        contacts.clear()
        messageStore = {}
        console.log('[WhatsApp] Logged out. Delete config/whatsapp-auth to reconnect.')
      }
    }

    if (connection === 'open') {
      isConnected = true
      qrString = null
      console.log('[WhatsApp] Connected successfully!')
      if (io) io.emit('whatsapp:status', { connected: true })
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return

    for (const msg of messages) {
      if (msg.key.fromMe) continue
      if (msg.key.remoteJid === 'status@broadcast') continue

      const jid = msg.key.remoteJid
      const isGroup = jid.endsWith('@g.us')

      // For a direct chat show the person; for a group, the group's title with
      // the sender in front of the message.
      const senderJid   = isGroup ? msg.key.participant : jid
      const sender      = personName(senderJid, msg)
      const contactName = isGroup ? (await groupName(jid)) || 'Group chat' : sender

      const body =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        msg.message?.videoMessage?.caption ||
        msg.message?.buttonsResponseMessage?.selectedDisplayText ||
        '[Media]'
      const text = isGroup ? `${sender}: ${body}` : body

      // Baileys may give a 64-bit Long here, which breaks sorting.
      const timestamp = Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000)

      if (!messageStore[jid]) {
        messageStore[jid] = {
          name: contactName,
          messages: [],
          unread: 0,
          isGroup,
          jid
        }
      }

      messageStore[jid].messages.push({
        text,
        timestamp,
        fromMe: false
      })

      if (messageStore[jid].messages.length > 10) {
        messageStore[jid].messages.shift()
      }

      messageStore[jid].unread++
      messageStore[jid].lastMessage = text
      messageStore[jid].lastTime = timestamp
      messageStore[jid].name = contactName
      messageStore[jid].pushName = isGroup ? null : (msg.pushName || null)

      pruneMessageStore()

      console.log(`[WhatsApp] New message (${isGroup ? 'group' : 'direct'})`)

      if (io) {
        io.emit('whatsapp:message', {
          id: jid,
          from: contactName,
          text: text.substring(0, 60),
          isGroup,
          timestamp
        })
      }
    }
  })

  return sock
}

function getMessages() {
  const chats = Object.values(messageStore)
    .filter(c => c.unread > 0)
    .sort((a, b) => (b.lastTime || 0) - (a.lastTime || 0))
    .slice(0, 8)

  return {
    unread: chats.reduce((sum, c) => sum + c.unread, 0),
    contacts: chats.map(c => ({
      id: c.jid,
      name: c.name,
      preview: c.lastMessage || '',
      count: c.unread,
      time: c.lastTime ? new Date(c.lastTime * 1000).toISOString() : null,
      isGroup: c.isGroup
    })),
    connected: isConnected,
    mock: false
  }
}

function getMessagesFromContact(contactName) {
  const q = String(contactName || '').toLowerCase().trim()
  if (!q) return null
  const digits = q.replace(/\D/g, '')

  // Newest chat first, exact name before partial, direct chats before groups.
  const chats = Object.values(messageStore)
    .sort((a, b) => (a.isGroup - b.isGroup) || ((b.lastTime || 0) - (a.lastTime || 0)))
  const names = c => [c.name, c.pushName].filter(Boolean).map(n => n.toLowerCase())
  const entry =
    chats.find(c => names(c).includes(q)) ||
    chats.find(c => names(c).some(n => n.includes(q))) ||
    (digits.length >= 6 ? chats.find(c => c.jid.split('@')[0].endsWith(digits)) : null)
  if (!entry) return null
  return {
    id: entry.jid,
    name: entry.name,
    messages: entry.messages.slice(-5),
    unread: entry.unread
  }
}

function markAsRead(jid) {
  if (!Object.prototype.hasOwnProperty.call(messageStore, jid)) return
  messageStore[jid].unread = 0
  if (io) io.emit('whatsapp:read', { id: jid })
}

function getConnectionStatus() { return isConnected }
function getQR() { return qrString }

async function sendMessage(jid, text) {
  if (!sock || !isConnected) throw new Error('WhatsApp not connected')
  await sock.sendMessage(jid, { text })
}

module.exports = {
  connectWhatsApp,
  getMessages,
  getMessagesFromContact,
  markAsRead,
  getConnectionStatus,
  getQR,
  sendMessage
}
