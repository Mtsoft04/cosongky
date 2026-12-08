import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { OAuth2Client } from 'google-auth-library'
import nodemailer from 'nodemailer'
import { env, origin, pool, port, smtpFrom, smtpOptions } from './auth/config.mjs'
import { createRoomRouter } from './game/rooms.mjs'
import { createProfileRouter } from './game/profile.mjs'

const app = express()
const root = fileURLToPath(new URL('.', import.meta.url))
const callbackUrl = new URL('/auth/google/callback', origin).href
const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
  ? new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, callbackUrl)
  : null
const mailer = smtpOptions ? nodemailer.createTransport(smtpOptions) : null
const deriveKey = promisify(scrypt)
const mint = () => randomBytes(32).toString('base64url')
const hash = (value, encoding = 'hex') => createHash('sha256').update(value).digest(encoding)
const validToken = value => typeof value === 'string' && /^[\w-]{43}$/.test(value)
const googleCookie = 'songky_google'
const sessionCookie = 'songky_session'
const cookie = { httpOnly: true, sameSite: 'lax', secure: origin.protocol === 'https:', path: '/' }
const sessionAge = 7 * 24 * 60 * 60 * 1000
const googleAge = 10 * 60 * 1000
const invalidLogin = 'Email hoặc mật khẩu không đúng, hoặc tài khoản chưa xác nhận.'
const fakePasswordHash = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const key = await deriveKey(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  return `${salt}:${key.toString('hex')}`
}

async function matches(password, storedHash) {
  const candidate = await passwordHash(password, storedHash.split(':')[0])
  return timingSafeEqual(Buffer.from(storedHash), Buffer.from(candidate))
}

function readCookie(req, name) {
  const pair = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(name + '='))
  const token = pair?.slice(name.length + 1)
  return validToken(token) ? token : null
}

function emailFrom(value) {
  if (typeof value !== 'string') return ''
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@,;<>()[\]":\\]+@[^\s@,;<>()[\]":\\]+\.[^\s@,;<>()[\]":\\]+$/.test(email)
    && email.split('@')[0].length <= 64 ? email : ''
}

const validPassword = password => typeof password === 'string' && password.length > 0 && password.length <= 128
const reply = (res, status, message) => res.status(status).json({ message })

function limit(max, duration) {
  const clients = new Map()
  setInterval(() => {
    const now = Date.now()
    for (const [address, record] of clients) {
      if (record.until <= now) clients.delete(address)
    }
  }, duration).unref()
  return (req, res, next) => {
    const address = req.ip
    const now = Date.now()
    let record = clients.get(address)
    if (!record || record.until <= now) {
      record = { count: 0, until: now + duration }
      clients.set(address, record)
    }
    if (++record.count > max) return reply(res, 429, 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.')
    next()
  }
}

async function currentUser(req) {
  const token = readCookie(req, sessionCookie)
  if (!token || !pool) return null
  const result = await pool.query(
    `SELECT u.id, u.email, u.name, (u.google_subject IS NOT NULL) AS "googleLinked",
       (u.avatar_jpeg IS NOT NULL) AS has_avatar, u.avatar_version
     FROM songky_users u JOIN songky_sessions s ON s.user_id = u.id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash(token)]
  )
  return result.rows[0] || null
}

async function startSession(req, res, userId) {
  const token = mint()
  const oldToken = readCookie(req, sessionCookie)
  await pool.query(
    `WITH old_session AS (DELETE FROM songky_sessions WHERE token_hash = $4)
     INSERT INTO songky_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
    [hash(token), userId, new Date(Date.now() + sessionAge), oldToken && hash(oldToken)]
  )
  res.cookie(sessionCookie, token, { ...cookie, maxAge: sessionAge })
}

async function saveRegistration(email, name, hashedPassword, token) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 47121))', [email])
    const result = await client.query(
      `INSERT INTO songky_registrations (token_hash, email, name, password_hash, expires_at)
       SELECT $1, $2, $3, $4, now() + interval '30 minutes'
       WHERE NOT EXISTS (SELECT FROM songky_users WHERE email = $2)
         AND NOT EXISTS (
           SELECT FROM songky_registrations WHERE email = $2
           AND created_at > now() - interval '1 minute'
         ) RETURNING token_hash`, [hash(token), email, name, hashedPassword]
    )
    await client.query('COMMIT')
    return result.rowCount === 1
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

app.disable('x-powered-by')
app.enable('case sensitive routing')
app.enable('strict routing')
if (env.TRUST_PROXY === '1') app.set('trust proxy', 1)
app.use((req, res, next) => {
  res.set({
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  })
  if (req.path !== '/play' && req.path !== '/index.html' && !req.path.startsWith('/room/')) {
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
  }
  if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) res.set('Cache-Control', 'no-store')
  next()
})
app.use('/api', (req, res, next) => {
  if (req.method !== 'POST') return next()
  if (req.get('origin') !== origin.origin || !req.is('application/json')) {
    return reply(res, 403, 'Yêu cầu không hợp lệ.')
  }
  next()
})
app.use('/api/profile/avatar', express.json({ limit: '160kb' }))
app.use('/api', express.json({ limit: '4kb' }))

app.get('/', (_req, res) => res.sendFile('auth/login.html', { root }))
app.get('/privacy', async (_req, res) => {
  const policy = await readFile(new URL('./auth/privacy.html', import.meta.url), 'utf8')
  res.type('html').send(policy)
})
async function showBoard(_req, res) {
  const game = await readFile(new URL('./index.html', import.meta.url), 'utf8')
  res.type('html').send(game)
}
async function requirePlayerPage(req, res, next) {
  if (!await currentUser(req)) return res.redirect('/')
  res.set('Cache-Control', 'no-store')
  next()
}
app.get(['/play', '/index.html'], showBoard)
app.get('/room/:code', requirePlayerPage, showBoard)
app.get('/lobby', requirePlayerPage, async (_req, res) => {
  const lobby = await readFile(new URL('./game/lobby.html', import.meta.url), 'utf8')
  res.type('html').send(lobby)
})
app.get('/profile', requirePlayerPage, async (_req, res) => {
  const profile = await readFile(new URL('./game/profile.html', import.meta.url), 'utf8')
  res.type('html').send(profile)
})
app.get('/assets/:file', (req, res) => {
  if (!['login.css', 'login.js', 'player.js'].includes(req.params.file)) return res.sendStatus(404)
  res.sendFile(req.params.file, { root: root + 'auth' })
})
app.get('/game/:file', (req, res) => {
  if (!['lobby.css', 'lobby.mjs', 'rules.mjs', 'client.mjs', 'time-controls.mjs', 'profile-ui.mjs', 'variant-board.mjs', 'variant-board.css'].includes(req.params.file)) return res.sendStatus(404)
  res.sendFile(req.params.file, { root: root + 'game' })
})
app.get('/game/variants/:file', (req, res) => {
  const files = ['catalog.mjs', 'index.mjs', 'stones.mjs', 'star.mjs', 'draughts.mjs', 'sowing.mjs', 'royal.mjs']
  if (!files.includes(req.params.file)) return res.sendStatus(404)
  res.sendFile(req.params.file, { root: root + 'game/variants' })
})
app.use('/api/game', createRoomRouter({ pool, currentUser }))
app.use('/api/profile', createProfileRouter({ pool, currentUser }))
app.get('/api/auth/status', async (req, res) => {
  const account = await currentUser(req)
  const user = account && { email: account.email, name: account.name, googleLinked: account.googleLinked,
    avatar: account.has_avatar ? '/api/profile/avatar?v=' + account.avatar_version : null }
  res.json({ user, google: Boolean(google && pool), registration: Boolean(mailer && pool) })
})
app.post('/api/auth/register', limit(8, 15 * 60 * 1000), async (req, res) => {
  if (!pool || !mailer) return reply(res, 503, 'Đăng ký qua email chưa được cấu hình.')
  const email = emailFrom(req.body?.email)
  const password = req.body?.password
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  if (!email || !validPassword(password) || password.length < 12 || !name || name.length > 60) {
    return reply(res, 400, 'Nhập tên, email hợp lệ và mật khẩu từ 12 đến 128 ký tự.')
  }

  const token = mint()
  if (await saveRegistration(email, name, await passwordHash(password), token)) {
    const link = new URL('/', origin)
    link.hash = 'xac-nhan=' + token
    try {
      const delivery = await mailer.sendMail({
        from: smtpFrom,
        to: email,
        subject: 'Xác nhận tài khoản Song Kỳ',
        text: [
          'Bạn vừa yêu cầu đăng ký tài khoản Song Kỳ.',
          `Tài khoản: ${email}`,
          '',
          'Mở liên kết sau và nhập mật khẩu đã đặt trên trang Song Kỳ để xác nhận:',
          link.href,
          '',
          'Liên kết có hiệu lực trong 30 phút. Nếu bạn không đăng ký, hãy bỏ qua email này.'
        ].join('\n')
      })
      if (!delivery.accepted?.length) throw new Error('SMTP_RECIPIENT_REJECTED')
    } catch (error) {
      console.error('SMTP không gửi được thư xác nhận', error.code || 'DELIVERY_FAILED')
      await pool.query('DELETE FROM songky_registrations WHERE token_hash = $1', [hash(token)])
      return reply(res, 503, 'Gửi thư xác nhận chưa thành công. Vui lòng thử đăng ký lại.')
    }
  }
  reply(res, 202, 'Hãy kiểm tra hộp thư đến và thư rác để tìm liên kết xác nhận. Nếu vừa yêu cầu gửi thư, hãy đợi ít nhất một phút trước khi thử lại.')
})

app.post('/api/auth/confirm', limit(12, 15 * 60 * 1000), async (req, res) => {
  if (!pool) return reply(res, 503, 'Cơ sở dữ liệu tài khoản chưa được cấu hình.')
  const { token, password } = req.body || {}
  const invalid = 'Liên kết hoặc mật khẩu không hợp lệ. Nếu liên kết đã hết hạn, hãy đăng ký lại.'
  if (!validToken(token) || !validPassword(password)) return reply(res, 400, invalid)
  const tokenHash = hash(token)
  const pending = await pool.query(
    'SELECT password_hash FROM songky_registrations WHERE token_hash = $1 AND expires_at > now()', [tokenHash]
  )
  if (!pending.rowCount || !await matches(password, pending.rows[0].password_hash)) return reply(res, 400, invalid)

  const result = await pool.query(
    `WITH confirmation AS (
       DELETE FROM songky_registrations WHERE token_hash = $1 AND expires_at > now()
       RETURNING email, name, password_hash
     )
     INSERT INTO songky_users (email, name, password_hash)
     SELECT email, name, password_hash FROM confirmation
     ON CONFLICT (email) DO NOTHING RETURNING id`, [tokenHash]
  )
  if (!result.rowCount) return reply(res, 400, invalid)
  reply(res, 200, 'Tài khoản đã được xác nhận. Bạn có thể đăng nhập ngay.')
})

app.post('/api/auth/login', limit(20, 15 * 60 * 1000), async (req, res) => {
  if (!pool) return reply(res, 503, 'Cơ sở dữ liệu tài khoản chưa được cấu hình.')
  const email = emailFrom(req.body?.email)
  const password = req.body?.password
  if (!email || !validPassword(password)) return reply(res, 401, invalidLogin)
  const result = await pool.query('SELECT id, password_hash FROM songky_users WHERE email = $1', [email])
  const user = result.rows[0]
  const verified = await matches(password, user?.password_hash || fakePasswordHash)
  if (!verified || !user?.password_hash) return reply(res, 401, invalidLogin)
  await startSession(req, res, user.id)
  res.sendStatus(204)
})

app.post('/api/auth/logout', async (req, res) => {
  const token = readCookie(req, sessionCookie)
  if (token && pool) await pool.query('DELETE FROM songky_sessions WHERE token_hash = $1', [hash(token)])
  res.clearCookie(sessionCookie, cookie)
  res.sendStatus(204)
})

app.get('/auth/google', limit(20, 15 * 60 * 1000), async (req, res) => {
  if (!google || !pool) return res.redirect('/?google=unavailable')
  const linking = req.query.link === '1'
  const session = linking ? readCookie(req, sessionCookie) : null
  if (linking && (!session || !await currentUser(req))) return res.redirect('/')
  const state = mint()
  const nonce = mint()
  const verifier = mint()
  await pool.query(
    `INSERT INTO songky_oauth_requests (state_hash, nonce, verifier, expires_at, session_hash)
     VALUES ($1, $2, $3, $4, $5)`,
    [hash(state), nonce, verifier, new Date(Date.now() + googleAge), session && hash(session)]
  )
  res.cookie(googleCookie, state, { ...cookie, maxAge: googleAge })
  res.redirect(google.generateAuthUrl({
    scope: ['openid', 'email', 'profile'],
    state,
    nonce,
    prompt: 'select_account',
    code_challenge: hash(verifier, 'base64url'),
    code_challenge_method: 'S256'
  }))
})

app.get('/auth/google/callback', async (req, res) => {
  const { state, code } = req.query
  const savedState = readCookie(req, googleCookie)
  if (!google || !pool || !savedState || state !== savedState) return res.redirect('/?google=failed')
  res.clearCookie(googleCookie, cookie)
  const result = await pool.query(
    `DELETE FROM songky_oauth_requests WHERE state_hash = $1 AND expires_at > now()
     RETURNING nonce, verifier, session_hash`,
    [hash(savedState)]
  )
  if (!result.rowCount) return res.redirect('/?google=failed')
  const { nonce, verifier, session_hash: initiatingSession } = result.rows[0]
  const failUrl = initiatingSession ? '/lobby?google=link-failed' : '/?google=failed'
  if (typeof code !== 'string') return res.redirect(failUrl)

  try {
    const { tokens } = await google.getToken({ code, codeVerifier: verifier })
    const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID })
    const profile = ticket.getPayload()
    const email = emailFrom(profile?.email)
    if (!profile?.sub || profile.nonce !== nonce || !email || !profile.email_verified) {
      return res.redirect(failUrl)
    }

    if (initiatingSession) {
      const session = readCookie(req, sessionCookie)
      if (!session || hash(session) !== initiatingSession) return res.redirect(failUrl)
      const linked = await pool.query(
        `UPDATE songky_users AS u SET google_subject = $2
         FROM songky_sessions AS s
         WHERE s.token_hash = $1 AND s.expires_at > now()
           AND u.id = s.user_id AND u.email = $3
           AND (u.google_subject IS NULL OR u.google_subject = $2)
         RETURNING u.id`, [initiatingSession, profile.sub, email]
      )
      return res.redirect(linked.rowCount ? '/lobby?google=linked' : failUrl)
    }

    let user = (await pool.query('SELECT id FROM songky_users WHERE google_subject = $1', [profile.sub])).rows[0]
    if (!user) {
      if (!email.endsWith('@gmail.com') && !profile.hd) return res.redirect('/?google=email')
      const name = profile.name?.trim().slice(0, 60) || email
      user = (await pool.query(
        `INSERT INTO songky_users (email, name, google_subject) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING RETURNING id`, [email, name, profile.sub]
      )).rows[0] || (await pool.query('SELECT id FROM songky_users WHERE google_subject = $1', [profile.sub])).rows[0]
      if (!user) return res.redirect('/?google=existing')
    }

    await startSession(req, res, user.id)
    res.redirect('/lobby')
  } catch (error) {
    console.error('Google OAuth không hoàn tất', error.code || 'OAUTH_FAILED')
    res.redirect(failUrl)
  }
})

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error.type === 'entity.parse.failed') return reply(res, 400, 'Dữ liệu gửi lên không hợp lệ.')
  if (error.type === 'entity.too.large') return reply(res, 413, 'Dữ liệu gửi lên quá lớn.')
  console.error('Yêu cầu tài khoản thất bại', error.code || error.name)
  reply(res, 503, 'Dịch vụ tài khoản đang gián đoạn. Vui lòng thử lại sau.')
})

if (pool) {
  const cleanExpired = async () => {
    try {
      await pool.query(`
        DELETE FROM songky_registrations WHERE expires_at <= now();
        DELETE FROM songky_sessions WHERE expires_at <= now();
        DELETE FROM songky_oauth_requests WHERE expires_at <= now()
      `)
    } catch (error) {
      console.error('Không dọn được dữ liệu tài khoản đã hết hạn', error.code || error.name)
    }
  }
  setInterval(cleanExpired, 60 * 60 * 1000).unref()
}

app.listen(port, error => {
  if (error) {
    console.error('Không khởi động được Song Kỳ', error.code)
    process.exitCode = 1
    return
  }
  console.log(`Song Kỳ đang chạy tại ${origin.origin}`)
})
