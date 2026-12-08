import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import pg from 'pg'

let envFile = ''
try {
  envFile = readFileSync(new URL('../.env', import.meta.url), 'utf8')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const fileVariables = parseEnv(envFile)
const env = { ...fileVariables, ...process.env }
const legacyUrl = envFile.match(/^\s*URL_DATABASE:\s*(postgres(?:ql)?:\/\/[^\s]+)\s*$/m)?.[1]
const databaseUrl = env.DATABASE_URL || env.URL_DATABASE || legacyUrl
const port = Number(env.PORT || 3000)
const origin = new URL(env.APP_ORIGIN || `http://localhost:${port}`)
const smtpPort = Number(env.SMTP_PORT || 587)
const smtpFrom = env.MAIL_FROM || (env.SMTP_USER?.includes('@') ? env.SMTP_USER : '')
let smtpOptions = null

if (smtpFrom && env.SMTP_URL) {
  smtpOptions = { url: env.SMTP_URL }
} else if (smtpFrom && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS &&
  Number.isInteger(smtpPort) && smtpPort > 0 && smtpPort <= 65535) {
  smtpOptions = {
    host: env.SMTP_HOST,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
  }
}

if (smtpOptions) {
  Object.assign(smtpOptions, { requireTLS: true, connectionTimeout: 10000, socketTimeout: 15000 })
}

if (!['http:', 'https:'].includes(origin.protocol) || origin.href !== origin.origin + '/') {
  throw new Error('APP_ORIGIN phải là địa chỉ gốc HTTP(S) của ứng dụng.')
}
if (origin.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
  throw new Error('APP_ORIGIN cần HTTPS khi chạy ngoài máy local.')
}

let pool
if (databaseUrl) {
  const connection = new URL(databaseUrl)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname)
  const ssl = local && connection.searchParams.get('sslmode') === 'disable' ? false : { rejectUnauthorized: true }
  connection.searchParams.delete('sslmode')
  const enableChannelBinding = connection.searchParams.get('channel_binding') !== 'disable'
  connection.searchParams.delete('channel_binding')
  pool = new pg.Pool({
    connectionString: connection.toString(),
    ssl,
    enableChannelBinding,
    max: 5,
    connectionTimeoutMillis: 8000
  })
  pool.on('error', error => console.error('Kết nối cơ sở dữ liệu bị gián đoạn', error.code))
}

export { env, origin, pool, port, smtpFrom, smtpOptions }
