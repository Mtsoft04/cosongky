import { variantRules, pickVariant } from './variants/index.mjs'
import { gameSideName } from './variants/catalog.mjs'
import { randomBytes } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { Router } from 'express'
import { createRules, games, otherSide } from './rules.mjs'
import { timeControls } from './time-controls.mjs'
import { applyMatchMove, applyVariantMatchMove, chessPgn, createMatch, endMatch, gameClasses, hydrateMatch, publicMatch, resolveTimeout, saveMatch, startMatch, takeBack } from './matches.mjs'
import { findShowcase, presentMatch, scheduledSeat, showcaseLevel, showcasePosition, showcasePresence, showcaseRanking, showcasesFor } from './showcase.mjs'
import { serveAvatar } from './profile.mjs'
import { createMatchWord } from './match-word.mjs'

const roomProfiles = `h.name AS host_name, g.name AS guest_name, h.profile_visible AS host_visible, g.profile_visible AS guest_visible,
  h.profile_bio AS host_bio, g.profile_bio AS guest_bio, h.avatar_version AS host_avatar, g.avatar_version AS guest_avatar,
  h.avatar_jpeg IS NOT NULL AS host_photo, g.avatar_jpeg IS NOT NULL AS guest_photo`
const roomColumns = `r.*, ${roomProfiles}, clock_timestamp() AS db_now`
const roomPlayers = `FROM songky_rooms r
  JOIN songky_users h ON h.id = r.host_id LEFT JOIN songky_users g ON g.id = r.guest_id`
const validMode = mode => typeof mode === 'string' && Object.hasOwn(games, mode)
const validClock = key => typeof key === 'string' && Object.hasOwn(timeControls, key)
const validUserId = id => typeof id === 'string' && /^[1-9][0-9]{0,18}$/.test(id)
  && BigInt(id) <= 9223372036854775807n
const positionKey = (board, turn) => board.join(',') + ':' + turn
const serverTime = async db => Number((await db.query('SELECT clock_timestamp() AS time')).rows[0].time)

function newGame(mode, random) {
  const variant = variantRules(mode)?.initial()
  if (variant) return { board: variant.board, turn: variant.turn, variant, moves: [], end: null }
  const board = createRules(mode).initialBoard(random)
  return { board, turn: 'r', moves: [], end: null, halfmoves: 0, positions: { [positionKey(board, 'r')]: 1 } }
}

function displayPlayer(room, side, viewer) {
  const prefix = side === 'r' ? 'host' : 'guest'
  const id = room[prefix + '_id']
  const profile = side === 'b' ? room.game.match?.showcase_profile : null
  if (profile) return { name: profile.name, visible: true }
  if (!id) return { name: room.opponent === 'cpu' && side === 'b' ? 'Máy' : null, visible: true }
  const visible = room.game.profile_visibility?.[side] ?? room[prefix + '_visible'] ?? true
  if (!visible && id !== viewer) return { name: 'Kỳ thủ ' + gameSideName(room.mode,side), visible: false }
  return {
    name: room[prefix + '_name'], visible, bio: room[prefix + '_bio'] || '',
    avatar: room[prefix + '_photo'] ? '/api/game/rooms/' + room.code + '/avatar/' + side + '?v=' + room[prefix + '_avatar'] : null
  }
}

function roomSummary(room, userId) {
  const profile = room.game.match?.showcase_profile
  return {
    code: room.code,
    displayCode: room.showcase_code || room.code,
    mode: room.mode,
    timeControl: room.game.match?.time_control?.key ?? 'none',
    opponent: profile ? 'human' : room.opponent,
    ...(room.game.variant && room.opponent === 'cpu' ? { cpu_turn: room.game.turn === 'b' } : {}),
    host: displayPlayer(room, 'r', userId).name,
    guest: displayPlayer(room, 'b', userId).name,
    allowOffers: Boolean(room.guest_id),
    isHost: room.host_id === userId,
    side: room.host_id === userId ? 'r' : room.guest_id === userId ? 'b' : null,
    status: room.game.end ? 'finished'
      : room.opponent === 'cpu' || room.guest_id ? 'playing' : 'waiting',
    closed: Boolean(room.closed_at)
  }
}

function roomState(room, userId) {
  const { board, turn, moves, end, variant } = room.game
  const match = publicMatch(room.game, Number(room.db_now))
  if (match && room.game.match.showcase_profile) match.game_mode = 'casual'
  return {
    ...roomSummary(room, userId),
    revision: room.revision, players: { r: displayPlayer(room, 'r', userId), b: displayPlayer(room, 'b', userId) },
    rematchRequested: Boolean(room.game.rematch_requested),
    game: {
      board: board.map(piece => piece?.length > 3 ? piece.slice(0, 3) + '?' : piece),
      turn, end, match, variant,
      moves: moves.map(({ piece, from, to, side, capture, promotion, notation, move_think_time }) =>
        ({ piece, from, to, side, capture, promotion, notation, move_think_time }))
    }
  }
}

async function getRoom(db, code, lock = false) {
  const { rows } = await db.query(
    `SELECT ${roomColumns} ${roomPlayers} WHERE r.code = $1 ${lock ? 'FOR UPDATE OF r' : ''}`, [code]
  )
  return rows[0]
}

async function writeRoom(db, room) {
  await saveMatch(db, room)
  await db.query(
    `UPDATE songky_rooms SET guest_id = $2, opponent = $3, game = $4,
     closed_at = $5, revision = revision + 1, updated_at = now() WHERE code = $1`,
    [room.code, room.guest_id, room.opponent, room.game, room.closed_at]
  )
  return getRoom(db, room.code)
}

async function noteTelemetry(db, room, side, body, now) {
  const match = room.game.match
  if (!side || !match.players[side] || match.outcome) return
  const previous = match.telemetry[side] ?? { focus_lost_count: 0, latency: [], reconnection_events: [] }
  if (previous.recorded_at && now - previous.recorded_at < 5000) return
  if (Number.isInteger(body.focusLost) && body.focusLost > 0) {
    previous.focus_lost_count += Math.min(100, body.focusLost)
  }
  if (Number.isFinite(body.latency) && body.latency >= 0 && body.latency < 60000) {
    previous.latency = [...previous.latency, Math.round(body.latency)].slice(-60)
  }
  for (const type of (Array.isArray(body.connections) ? body.connections.slice(0, 10) : [])) {
    if (type === 'offline' || type === 'online') previous.reconnection_events.push({ type, received_at: new Date(now).toISOString() })
  }
  previous.reconnection_events = previous.reconnection_events.slice(-80)
  previous.recorded_at = now
  match.telemetry[side] = previous
  await db.query('UPDATE songky_rooms SET game = $2 WHERE code = $1', [room.code, room.game])
  await saveMatch(db, room)
}

class RoomError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function requireRoom(condition, status, message) {
  if (!condition) throw new RoomError(status, message)
}

async function inTransaction(pool, action) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await action(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function checkRoomLimit(db, owner) {
  await db.query('SELECT id FROM songky_users WHERE id = $1 FOR UPDATE', [owner])
  const existing = await db.query(
    `SELECT count(*)::int AS total FROM songky_rooms
     WHERE host_id = $1 AND closed_at IS NULL AND updated_at > now() - interval '6 hours'`, [owner]
  )
  requireRoom(existing.rows[0].total < 12, 409, 'Bạn đã mở 12 bàn gần đây. Hãy đóng bớt một bàn để tạo mới.')
}

async function openRoom(db, owner, { mode, opponent, timeControl, ranked, slot }) {
  await checkRoomLimit(db, owner)
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = randomBytes(4).toString('hex').toUpperCase()
    if (findShowcase(code)) continue
    const game = newGame(mode)
    const initial = { code, mode, host_id: owner, guest_id: null, opponent, game }
    game.match = createMatch(initial, timeControl, ranked)
    if (slot) {
      game.match.ai_level = showcaseLevel
      game.match.showcase_profile = { id: slot.guest.id, name: slot.guest.name }
    }
    if (opponent === 'cpu') await startMatch(db, initial, await serverTime(db))
    const { rowCount } = await db.query(
      `INSERT INTO songky_rooms (code, mode, host_id, opponent, game, showcase_code)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (code) DO NOTHING`, [code, mode, owner, opponent, game, slot?.code ?? null]
    )
    if (rowCount) {
      const created = await getRoom(db, code)
      await saveMatch(db, created)
      return created
    }
  }
  throw new RoomError(503, 'Chưa cấp được mã bàn. Vui lòng thử lại.')
}

function seatOccupied(room, now) {
  return room && !room.game.end && now - Number(room.updated_at) < 45 * 60 * 1000
}

function publishedSeat(slot, room, now) {
  if (!seatOccupied(room, now)) return scheduledSeat(slot, now)
  return {
    code: slot.code, mode: slot.mode, host: displayPlayer(room, 'r', null).name, guest: slot.guest.name,
    status: 'playing', seat_status: 'occupied',
    timeControl: room.game.match?.time_control?.key ?? 'none'
  }
}

const replays = new Map()

function captureFrame(game) {
  return { board: game.board.slice(), moves: game.moves.slice(), turn: game.turn, end: game.end,
    match: structuredClone(game.match), variant: game.variant }
}

function watchScheduledSeat(slot, now) {
  const summary = scheduledSeat(slot, now)
  if (summary.seat_status === 'open') return summary
  const { started, interval, ply } = showcasePosition(slot, now)
  let replay = replays.get(slot.code)
  if (replay?.started !== started) {
    let seed = (started ^ Number.parseInt(slot.code, 16)) >>> 0
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const game = newGame(slot.mode, random)
    game.match = createMatch({ mode: slot.mode, opponent: 'human', game }, slot.timeControl)
    game.match.start_time = new Date(started).toISOString()
    game.match.turn_started_at = started
    replay = { started, game, random, frames: [captureFrame(game)] }
    replays.set(slot.code, replay)
  }
  const rules = replay.game.variant ? null : createRules(slot.mode)
  while (replay.frames.length <= ply && !replay.game.end) {
    const game = replay.game
    const moveAt = started + replay.frames.length * interval
    if (resolveTimeout({ game }, moveAt)) {
      replay.frames.push(captureFrame(game))
      break
    }
    if (game.variant) {
      const action = pickVariant(slot.mode, game.variant, 1, replay.random)
      if (!action || !applyVariantMatchMove(game, slot.mode, action, moveAt)) break
      replay.frames.push(captureFrame(game))
      continue
    }
    const legal = game.board.flatMap((piece, from) =>
      piece?.[0] === game.turn ? rules.legal(game.board, from).map(to => [from, to]) : [])
    if (!legal.length) break
    const captures = legal.filter(([, to]) => game.board[to])
    const choices = captures.length && replay.random() < 0.64 ? captures : legal
    const [from, to] = choices[Math.floor(replay.random() * choices.length)]
    applyMatchMove(game, rules, slot.mode, from, to,
      rules.needsPromotion(game.board[from], to) ? 'Q' : undefined, moveAt, false)
    replay.frames.push(captureFrame(game))
  }
  const frame = replay.frames[Math.min(ply, replay.frames.length - 1)]
  const visible = roomState({
    code: slot.code, mode: slot.mode, opponent: 'human', host_id: slot.guest.id,
    guest_id: slot.partner.id, host_name: summary.host, guest_name: summary.guest,
    revision: started + Math.min(ply, replay.frames.length - 1), game: frame, db_now: new Date(now)
  }, null)
  visible.game.match.match_id = null
  visible.status = frame.end ? 'finished' : 'playing'
  visible.spectatorMessage = 'Bạn đang xem bàn. Có thể vào chơi khi có ghế trống.'
  return visible
}

function strongestReply(mode, game) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./engine-worker.mjs', import.meta.url), {
      workerData: { mode, board: game.board, side: game.turn, variant: game.variant, level: showcaseLevel }
    })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', code => reject(new Error('Engine worker exited with code ' + code)))
  })
}

async function playVariantCpu(db, room) {
  const { game, mode } = room
  for (let count=0; count<8 && game.turn==='b' && !game.end; count++) {
    const reply = await strongestReply(mode, game)
    if (!reply) break
    const now = await serverTime(db)
    if (resolveTimeout(room, now) || !applyVariantMatchMove(game, mode, reply, now)) break
  }
}

export function createRoomRouter({ pool, currentUser }) {
  const router = Router()

  router.use(async (req, res, next) => {
    req.player = await currentUser(req)
    if (!req.player) return res.status(401).json({ message: 'Bạn cần đăng nhập để vào sảnh chơi.' })
    next()
  })

  router.param('code', (req, res, next, value) => {
    const code = value.toUpperCase()
    if (!/^[A-F0-9]{8}$/.test(code)) return res.status(404).json({ message: 'Mã bàn không hợp lệ.' })
    req.roomCode = code
    next()
  })

  router.post('/presence', async (req, res) => {
    const player = req.player.id
    await pool.query(
      `INSERT INTO songky_presence (user_id) VALUES ($1) ON CONFLICT (user_id)
       DO UPDATE SET seen_at = now() WHERE songky_presence.seen_at < now() - interval '8 seconds'`, [player]
    )
    const [online, invites] = await Promise.all([
      pool.query(
        `SELECT u.id, u.name FROM songky_presence p JOIN songky_users u ON u.id = p.user_id
         WHERE p.seen_at > now() - interval '55 seconds' AND p.user_id <> $1
           AND EXISTS (SELECT FROM songky_sessions s WHERE s.user_id = u.id AND s.expires_at > now())
         ORDER BY u.name, u.id LIMIT 40`, [player]
      ),
      pool.query(
        `SELECT i.room_code AS code, r.mode, u.name AS sender
         FROM songky_room_invites i
         JOIN songky_rooms r ON r.code = i.room_code
         JOIN songky_users u ON u.id = i.sender_id
         WHERE i.recipient_id = $1 AND i.created_at > now() - interval '10 minutes'
           AND r.closed_at IS NULL AND r.guest_id IS NULL AND r.opponent = 'human'
         ORDER BY i.created_at DESC LIMIT 20`, [player]
      )
    ])
    res.json({ online: [...online.rows, ...showcasePresence(Date.now())], invites: invites.rows })
  })

  router.get('/leaderboard', async (req, res) => {
    const { mode = 'song' } = req.query
    requireRoom(validMode(mode), 400, 'Trò chơi không hợp lệ.')
    const [type, variant] = gameClasses[mode]
    const { rows: standings } = await pool.query(
      `WITH games AS (
        SELECT red_id, blue_id, data->'showcase_profile'->>'id' AS public_guest
        FROM songky_matches WHERE ended_at IS NOT NULL
         AND data->>'game_type' = $1 AND data->>'variant' = $2 AND CAST(data->>'ply' AS int) > 0
      ), counts AS (
        SELECT id, count(*)::int AS played FROM (
          SELECT red_id AS id FROM games UNION ALL SELECT blue_id FROM games
        ) participants WHERE id IS NOT NULL GROUP BY id
      ), public_counts AS (
        SELECT public_guest, count(*)::int AS played FROM games WHERE public_guest IS NOT NULL GROUP BY public_guest
      ), entries AS (
        SELECT u.id::text AS id, u.name, COALESCE(r.rating, 1200) AS rating, COALESCE(c.played, 0) AS played, false AS listed
        FROM songky_users u LEFT JOIN counts c ON c.id = u.id
        LEFT JOIN songky_ratings r ON r.user_id = u.id AND r.game_type = $1 AND r.variant = $2
        WHERE c.id IS NOT NULL OR r.user_id IS NOT NULL
        UNION ALL
        SELECT p.id, p.name, p.rating, p.played + COALESCE(c.played, 0), true
        FROM jsonb_to_recordset($3::jsonb) AS p(id text, name text, rating int, played int)
        LEFT JOIN public_counts c ON c.public_guest = p.id
      ), ranked AS (
        SELECT *, row_number() OVER (ORDER BY rating DESC, played DESC, name, id)::int AS rank FROM entries
      )
      SELECT id, name, rating, played, rank, id = $4 AS self
      FROM ranked WHERE rank <= 50 OR listed OR id = $4 ORDER BY rank`,
      [type, variant, JSON.stringify(showcaseRanking(mode)), req.player.id]
    )
    res.json({ standings })
  })

  router.get('/rooms', async (req, res) => {
    const { mode, time = 'all' } = req.query
    requireRoom(validMode(mode), 400, 'Trò chơi không hợp lệ.')
    requireRoom(time === 'all' || validClock(time), 400, 'Bộ lọc đồng hồ không hợp lệ.')
    const { rows } = await pool.query(
      `SELECT r.code, r.mode, r.host_id, r.guest_id, r.opponent, r.closed_at,
         ${roomProfiles}, jsonb_build_object('end', r.game->>'end', 'profile_visibility', r.game->'profile_visibility',
           'match', jsonb_build_object('time_control', r.game->'match'->'time_control')) AS game
       ${roomPlayers} WHERE r.mode = $1 AND r.closed_at IS NULL AND r.showcase_code IS NULL
       AND r.opponent = 'human'
       AND ($3::text IS NULL OR COALESCE(r.game->'match'->'time_control'->>'key', 'none') = $3)
       AND (r.updated_at > now() - interval '6 hours' OR $2 IN (r.host_id, r.guest_id))
       ORDER BY ($2 IN (r.host_id, COALESCE(r.guest_id, r.host_id))) DESC,
         (r.guest_id IS NULL AND r.game->>'end' IS NULL) DESC,
         r.updated_at DESC LIMIT 60`, [mode, req.player.id, time === 'all' ? null : time]
    )
    const { rows: sessions } = await pool.query(
      `SELECT r.showcase_code, r.updated_at, r.host_id, h.name AS host_name, h.profile_visible AS host_visible,
         jsonb_build_object('end', r.game->>'end', 'profile_visibility', r.game->'profile_visibility',
           'match', jsonb_build_object('time_control', r.game->'match'->'time_control')) AS game
       FROM songky_rooms r JOIN songky_users h ON h.id = r.host_id
       WHERE r.mode = $1 AND r.showcase_code IS NOT NULL AND r.closed_at IS NULL`, [mode]
    )
    const leases = new Map(sessions.map(row => [row.showcase_code, row]))
    const now = Date.now()
    const publicSeats = showcasesFor(mode).map(slot => {
      const current = leases.get(slot.code)
      const state = publishedSeat(slot, current, now)
      return seatOccupied(current, now) && current.host_id === req.player.id ? { ...state, side: 'r' } : state
    }).filter(seat => time === 'all' || seat.timeControl === time)
    res.json({ rooms: [...rows.map(room => roomSummary(room, req.player.id)), ...publicSeats] })
  })

  router.post('/rooms', async (req, res) => {
    const { mode, opponent = 'human', timeControl = 'none', ranked = false } = req.body || {}
    requireRoom(validMode(mode) && opponent === 'human', 400, 'Chọn loại cờ hợp lệ cho bàn online.')
    requireRoom(validClock(timeControl) && typeof ranked === 'boolean'
      && (!ranked || timeControl !== 'none'), 400, 'Đấu xếp hạng cần đồng hồ.')
    const room = await inTransaction(pool, db => openRoom(db, req.player.id, { mode, opponent: 'human', timeControl, ranked }))
    res.status(201).json(roomState(room, req.player.id))
  })

  async function existingSeat(db, slot, lock = false) {
    const { rows } = await db.query(
      `SELECT ${roomColumns} ${roomPlayers}
       WHERE r.showcase_code = $1 AND r.closed_at IS NULL ${lock ? 'FOR UPDATE OF r' : ''}`, [slot.code]
    )
    return rows[0]
  }

  async function occupySeat(req, slot) {
    return inTransaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 81931))', [slot.code])
      const current = await existingSeat(db, slot, true)
      const now = await serverTime(db)
      if (seatOccupied(current, now)) {
        if (current.host_id === req.player.id) return current
        throw new RoomError(409, 'Bàn đã có người chơi. Vui lòng đợi ván đấu kết thúc hoặc khi có ghế trống.')
      }
      requireRoom(scheduledSeat(slot, now).seat_status === 'open', 409,
        'Bàn đã có người chơi. Vui lòng đợi ván đấu kết thúc hoặc khi có ghế trống.')
      if (current) {
        if (!current.game.end) {
          endMatch(current.game, 'b', 'abandonment', gameSideName(slot.mode,'b')+' thắng: đối phương đã rời bàn.', now)
        }
        current.closed_at = new Date(now)
        await writeRoom(db, current)
      }
      return openRoom(db, req.player.id, { mode: slot.mode, opponent: 'cpu', timeControl: slot.timeControl, ranked: false, slot })
    })
  }

  router.get('/matches', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id AS match_id, room_code, started_at, ended_at,
        data->>'game_type' AS game_type, data->>'variant' AS variant, CASE WHEN data ? 'showcase_profile' THEN 'casual' ELSE data->>'game_mode' END AS game_mode,
        data->'outcome' AS outcome, data->'ply' AS ply, data->'total_duration' AS total_duration,
        data->'time_control'->>'label' AS clock_label,
        data->>'opening_name' AS opening_name, data->>'eco_code' AS eco_code,
        data->'pgn_available' AS pgn_available,
        CASE WHEN ended_at IS NOT NULL THEN data->'accuracy_percentage'->(CASE WHEN red_id = $1 THEN 'r' ELSE 'b' END) END AS accuracy,
        data->'players'->(CASE WHEN red_id = $1 THEN 'r' ELSE 'b' END)->'rating_before' AS rating_before,
        data->'players'->(CASE WHEN red_id = $1 THEN 'r' ELSE 'b' END)->'rating_after' AS rating_after
       FROM songky_matches WHERE $1 IN (red_id, blue_id)
       ORDER BY COALESCE(started_at, ended_at) DESC NULLS LAST, id DESC LIMIT 50`, [req.player.id]
    )
    res.json({ matches: rows })
  })

  router.get('/matches/:id', async (req, res) => {
    const id = req.params.id
    requireRoom(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id), 404, 'Không tìm thấy hồ sơ ván.')
    const { rows } = await pool.query(
      `SELECT m.data, m.room_code, m.red_id = $2 AS is_red, r.name AS red_name, b.name AS blue_name
       FROM songky_matches m LEFT JOIN songky_users r ON r.id = m.red_id LEFT JOIN songky_users b ON b.id = m.blue_id
       WHERE m.id = $1 AND $2 IN (m.red_id, m.blue_id)`, [id, req.player.id]
    )
    requireRoom(rows.length, 404, 'Không tìm thấy hồ sơ ván.')
    const record = presentMatch(rows[0].data)
    const own = rows[0].is_red ? 'r' : 'b'
    const other = otherSide(own)
    const names = { r: rows[0].red_name, b: record.players.b?.name || rows[0].blue_name || (record.ai_level != null ? 'Máy' : null) }
    if (record.profile_visibility?.[other] === false) {
      names[other] = 'Kỳ thủ ' + gameSideName(record.game_type,other)
      record.players[other] = { side: other, name: names[other] }
    }
    if (req.query.format === 'docx') {
      const file = await createMatchWord(record, { roomCode: rows[0].room_code, names })
      return res.attachment('Song-Ky-' + rows[0].room_code + '-' + id.slice(0, 8) + '.docx')
        .type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').send(file)
    }
    if (req.query.format === 'pgn') {
      const pgn = chessPgn(record)
      requireRoom(pgn, 409, 'Chỉ xuất PGN khi ván cờ vua có đủ ký hiệu SAN.')
      return res.attachment(id + '.pgn').type('text/plain').send(pgn)
    }
    const { board, initial_board, telemetry, events, ...data } = record
    const mask = pieces => pieces?.map(piece => piece?.length > 3 ? piece.slice(0, 3) + '?' : piece) ?? null
    const playerSide = own
    const samples = data.move_list.filter(move => move.side === playerSide && move.move_think_time != null)
      .map(move => move.move_think_time).sort((a, b) => a - b)
    const center = samples.length ? (samples[Math.floor(samples.length / 2)] + samples[Math.floor((samples.length - 1) / 2)]) / 2 : null
    const timing_distribution = samples.length >= 5 ? { samples: samples.length, median_ms: center,
      within_250ms_percent: Math.round(100 * samples.filter(ms => Math.abs(ms - center) <= 250).length / samples.length) } : null
    function withoutAnalysis({ analysis, evaluation_score, ...move }) { return move }
    const visibleEvents = data.outcome ? events : events.map(event => event.removed_move
      ? { ...event, removed_move: withoutAnalysis(event.removed_move) } : event)
    if (!data.outcome) {
      data.accuracy_percentage = null
      data.evaluation_score = null
      data.move_list = data.move_list.map(withoutAnalysis)
    }
    res.json({ ...data, board: mask(board), initial_board: mask(initial_board),
      events: visibleEvents, telemetry: telemetry[playerSide] ?? null, timing_distribution })
  })

  async function settleViewedRoom(room) {
    if (room.game.match && !resolveTimeout(room, Number(room.db_now))) return room
    return inTransaction(pool, async db => {
      const locked = await getRoom(db, room.code, true)
      requireRoom(locked, 404, 'Không tìm thấy bàn chơi.')
      const legacy = !locked.game.match
      hydrateMatch(locked)
      if (resolveTimeout(locked, await serverTime(db)) || legacy) return writeRoom(db, locked)
      return locked
    })
  }

  router.get('/rooms/:code', async (req, res) => {
    const room = await getRoom(pool, req.roomCode)
    if (!room) {
      const slot = findShowcase(req.roomCode)
      requireRoom(slot, 404, 'Không tìm thấy bàn chơi.')
      const active = await existingSeat(pool, slot)
      const now = Date.now()
      if (seatOccupied(active, now) && active.host_id === req.player.id) {
        return res.json({ redirect: '/room/' + active.code })
      }
      return res.json(seatOccupied(active, now)
        ? roomState(await settleViewedRoom(active), req.player.id) : watchScheduledSeat(slot, now))
    }
    res.json(roomState(await settleViewedRoom(room), req.player.id))
  })

  router.get('/rooms/:code/avatar/:side', async (req, res) => {
    const { side } = req.params
    if (side !== 'r' && side !== 'b') return res.sendStatus(404)
    const { rows: [player] } = await pool.query(
      `SELECT u.avatar_jpeg FROM songky_rooms r
       JOIN songky_users u ON u.id = CASE WHEN $2 = 'r' THEN r.host_id ELSE r.guest_id END
       WHERE r.code = $1 AND (u.id = $3 OR COALESCE((r.game->'profile_visibility'->>$2)::boolean, u.profile_visible))`,
      [req.roomCode, side, req.player.id]
    )
    return serveAvatar(res, player?.avatar_jpeg)
  })

  router.post('/rooms/:code/:action', async (req, res) => {
    const action = req.params.action
    const slot = findShowcase(req.roomCode)
    if (slot && !await getRoom(pool, req.roomCode)) {
      requireRoom(action === 'join', 404, 'Thao tác không áp dụng cho bàn này.')
      const room = await occupySeat(req, slot)
      return res.json({ redirect: '/room/' + room.code })
    }
    const player = req.player.id
    const body = req.body || {}
    const updated = await inTransaction(pool, async db => {
      const room = await getRoom(db, req.roomCode, true)
      requireRoom(room && !room.closed_at, 404, 'Bàn đã đóng hoặc không tồn tại.')
      requireRoom(!room.showcase_code || room.host_id === player, 409,
        'Bàn đã có người chơi. Vui lòng đợi ván đấu kết thúc hoặc khi có ghế trống.')
      const side = roomSummary(room, player).side
      const { game, mode } = room
      const match = hydrateMatch(room)
      const now = await serverTime(db)
      if (resolveTimeout(room, now)) return writeRoom(db, room)
      const untouched = !game.moves.length && !game.end

      switch (action) {
        case 'join':
          if (side) return room
          requireRoom(room.opponent === 'human' && !room.guest_id && untouched, 409, 'Bàn này không còn ghế trống.')
          room.guest_id = player
          room.guest_visible = (await db.query('SELECT profile_visible FROM songky_users WHERE id=$1', [player])).rows[0].profile_visible
          await startMatch(db, room, now)
          await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          break
        case 'move': {
          requireRoom(side && side === game.turn && !game.end && match.paused_at == null
            && (room.guest_id || room.opponent === 'cpu'),
            409, 'Chưa đến lượt bạn, bàn chưa đủ người hoặc ván đã kết thúc.')
          const { from, to, promotion, revision } = body
          requireRoom(revision === room.revision, 409, 'Bàn vừa thay đổi. Hãy thử lại với thế cờ mới.')
          if (game.variant) {
            requireRoom(applyVariantMatchMove(game, mode, body.action, now), 400, 'Nước đi không hợp lệ.')
            if (room.opponent === 'cpu') await playVariantCpu(db, room)
            break
          }
          requireRoom([from, to].every(square => Number.isInteger(square) && square >= 0 && square < 90),
            400, 'Tọa độ nước đi không hợp lệ.')
          const rules = createRules(mode)
          requireRoom(applyMatchMove(game, rules, mode, from, to, promotion, now), 400, 'Nước đi không hợp lệ.')
          if (!game.end && room.opponent === 'cpu') {
            const response = match.showcase_profile ? await strongestReply(mode, game) : rules.pick(game.board, game.turn, 1)
            if (response) {
              const [start, finish] = response
              const afterSearch = await serverTime(db)
              if (!resolveTimeout(room, afterSearch)) {
                applyMatchMove(game, rules, mode, start, finish,
                  rules.needsPromotion(game.board[start], finish) ? 'Q' : undefined, afterSearch)
              }
            }
          }
          break
        }
        case 'cpu-turn':
          requireRoom(side === 'r' && game.variant && room.opponent === 'cpu' && !game.end
            && match.paused_at == null && game.turn === 'b' && body.revision === room.revision, 409, 'Máy chưa đến lượt.')
          await playVariantCpu(db, room)
          break
        case 'resign':
          requireRoom(side && (room.guest_id || room.opponent === 'cpu') && !game.end, 409, 'Ván này không thể xin thua.')
          endMatch(game, otherSide(side), 'resignation', gameSideName(mode,otherSide(side)) + ' thắng: đối phương xin thua.', now)
          break
        case 'rematch':
          requireRoom(side === 'r' && game.end, 409, 'Chủ bàn có thể bắt đầu ván mới sau khi ván kết thúc.')
          room.game = newGame(mode)
          room.game.match = createMatch(room, match.time_control.key, match.game_mode === 'ranked')
          if (match.showcase_profile) {
            room.game.match.showcase_profile = match.showcase_profile
            room.game.match.ai_level = showcaseLevel
          }
          if (room.guest_id || room.opponent === 'cpu') await startMatch(db, room, now)
          break
        case 'rematch-request':
          requireRoom(side === 'b' && game.end, 409, 'Chỉ kỳ thủ Lam mới có thể gửi lời mời đấu lại.')
          if (game.rematch_requested) return room
          game.rematch_requested = true
          break
        case 'profile':
          requireRoom(side && typeof body.visible === 'boolean', 403, 'Chỉ người chơi có thể đổi chế độ hiển thị hồ sơ.')
          game.profile_visibility = { ...game.profile_visibility, [side]: body.visible }
          break
        case 'draw-offer':
          requireRoom(side && room.guest_id && !game.end && !match.draw_offer, 409, 'Chưa thể gửi lời đề nghị hòa.')
          requireRoom(!match.events.some(event => event.type === 'draw_offer' && event.side === side && event.ply === game.moves.length),
            409, 'Bạn đã đề nghị hòa ở nước hiện tại.')
          match.draw_offer = { side, ply: game.moves.length }
          match.events.push({ type: 'draw_offer', side, at: new Date(now).toISOString(), ply: game.moves.length })
          break
        case 'draw-answer':
          requireRoom(side && !game.end && match.draw_offer?.side && match.draw_offer.side !== side
            && typeof body.accept === 'boolean', 409, 'Không có lời đề nghị hòa cho bạn.')
          match.events.push({ type: body.accept ? 'draw_accepted' : 'draw_declined', side, at: new Date(now).toISOString() })
          if (body.accept) endMatch(game, 'draw', 'agreement', 'Hòa: hai bên đồng ý.', now)
          else match.draw_offer = null
          break
        case 'proposal': {
          const { type } = body
          requireRoom(side && room.guest_id && match.game_mode === 'casual' && !game.end
            && !match.proposal && match.paused_at == null, 409, 'Chưa thể gửi yêu cầu trong bàn này.')
          requireRoom((type === 'takeback' && game.undo && game.moves.at(-1)?.side === side)
            || (type === 'pause' && match.clock && game.variant?.phase !== 'score'), 409, 'Yêu cầu không áp dụng cho ván này.')
          requireRoom(!match.events.some(event => event.type === type + '_request' && event.side === side && event.ply === game.moves.length),
            409, 'Bạn đã gửi yêu cầu này ở nước hiện tại.')
          match.proposal = { type, side, ply: game.moves.length }
          match.events.push({ type: type + '_request', side, at: new Date(now).toISOString(), ply: game.moves.length })
          break
        }
        case 'proposal-answer': {
          const proposal = match.proposal
          requireRoom(side && !game.end && proposal && proposal.side !== side
            && typeof body.accept === 'boolean', 409, 'Không có yêu cầu để bạn trả lời.')
          const event = { type: proposal.type + (body.accept ? '_accepted' : '_declined'), side, at: new Date(now).toISOString() }
          if (body.accept && proposal.type === 'takeback') event.removed_move = takeBack(game, now)
          if (body.accept && proposal.type === 'pause') match.paused_at = now
          match.events.push(event)
          match.proposal = null
          break
        }
        case 'resume':
          requireRoom(side && !game.end && match.paused_at != null, 409, 'Ván này không tạm dừng.')
          match.turn_started_at += now - match.paused_at
          match.paused_at = null
          match.events.push({ type: 'resume', side, at: new Date(now).toISOString() })
          break
        case 'telemetry':
          await noteTelemetry(db, room, side, body, now)
          return room
        case 'leave':
          requireRoom(side === 'b', 403, 'Bạn không ngồi ở ghế Lam.')
          if (game.moves.length && !game.end) endMatch(game, 'r', 'abandonment', gameSideName(mode,'r')+' thắng: đối phương đã rời bàn.', now)
          else if (!game.end && match.start_time) {
            endMatch(game, null, 'cancelled', 'Ván đã hủy trước nước đầu.', now)
            await saveMatch(db, room)
            room.game = newGame(mode)
            room.game.match = createMatch(room, match.time_control.key, match.game_mode === 'ranked')
          }
          room.guest_id = null
          break
        case 'close':
          requireRoom(side === 'r', 403, 'Chỉ chủ bàn có thể đóng bàn.')
          if (!game.end && (match.start_time || game.moves.length)) {
            const played = Boolean(game.moves.length)
            endMatch(game, played ? 'b' : null, played ? 'abandonment' : 'cancelled',
              played ? gameSideName(mode,'b')+' thắng: chủ bàn đã đóng bàn.' : 'Ván đã hủy trước nước đầu.', now)
          }
          room.closed_at = new Date(now)
          await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          break
        case 'invite': {
          requireRoom(side === 'r' && untouched && !room.guest_id && room.opponent === 'human',
            409, 'Chỉ chủ bàn đấu người còn ghế trống mới có thể gửi lời mời.')
          const id = body.playerId
          requireRoom(validUserId(id) && id !== player, 400, 'Người nhận không hợp lệ.')
          const { rowCount } = await db.query(
            `INSERT INTO songky_room_invites (room_code, recipient_id, sender_id)
             SELECT $1, p.user_id, $3 FROM songky_presence p
             WHERE p.user_id = $2 AND p.seen_at > now() - interval '55 seconds'
               AND EXISTS (SELECT FROM songky_sessions s WHERE s.user_id = p.user_id AND s.expires_at > now())
             ON CONFLICT (room_code, recipient_id) DO UPDATE SET created_at = now()
             WHERE songky_room_invites.created_at <= now() - interval '30 seconds'`, [room.code, id, player]
          )
          requireRoom(rowCount, 409, 'Người chơi đã rời mạng hoặc vừa được mời.')
          return room
        }
        case 'dismiss':
          await db.query('DELETE FROM songky_room_invites WHERE room_code = $1 AND recipient_id = $2', [room.code, player])
          return room
        default:
          throw new RoomError(404, 'Thao tác không tồn tại.')
      }

      return writeRoom(db, room)
    })
    res.json(roomState(updated, player))
  })

  router.use((error, _req, res, next) => {
    if (!(error instanceof RoomError)) return next(error)
    res.status(error.status).json({ message: error.message })
  })

  return router
}
