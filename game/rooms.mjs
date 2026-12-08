import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { createRules, games, otherSide, sideName } from './rules.mjs'
import { timeControls } from './time-controls.mjs'
import { applyMatchMove, chessPgn, createMatch, endMatch, hydrateMatch, publicMatch, resolveTimeout, saveMatch, startMatch, takeBack } from './matches.mjs'

const roomColumns = `r.*, h.name AS host_name, g.name AS guest_name, clock_timestamp() AS db_now`
const roomPlayers = `FROM songky_rooms r
  JOIN songky_users h ON h.id = r.host_id LEFT JOIN songky_users g ON g.id = r.guest_id`
const validMode = mode => typeof mode === 'string' && Object.hasOwn(games, mode)
const validOpponent = opponent => opponent === 'human' || opponent === 'cpu'
const validUserId = id => typeof id === 'string' && /^[1-9][0-9]{0,18}$/.test(id)
  && BigInt(id) <= 9223372036854775807n
const positionKey = (board, turn) => board.join(',') + ':' + turn
const serverTime = async db => Number((await db.query('SELECT clock_timestamp() AS time')).rows[0].time)

function newGame(mode) {
  const board = createRules(mode).initialBoard()
  return { board, turn: 'r', moves: [], end: null, halfmoves: 0, positions: { [positionKey(board, 'r')]: 1 } }
}

function roomSummary(room, userId) {
  return {
    code: room.code,
    mode: room.mode,
    opponent: room.opponent,
    host: room.host_name,
    guest: room.guest_name,
    isHost: room.host_id === userId,
    side: room.host_id === userId ? 'r' : room.guest_id === userId ? 'b' : null,
    status: room.game.end ? 'finished'
      : room.opponent === 'cpu' || room.guest_id ? 'playing' : 'waiting',
    closed: Boolean(room.closed_at)
  }
}

function roomState(room, userId) {
  const { board, turn, moves, end } = room.game
  return {
    ...roomSummary(room, userId),
    revision: room.revision,
    game: {
      board: board.map(piece => piece?.length > 3 ? piece.slice(0, 3) + '?' : piece),
      turn, end, match: publicMatch(room.game, Number(room.db_now)),
      moves: moves.map(({ piece, from, to, capture, promotion, notation, move_think_time }) =>
        ({ piece, from, to, capture, promotion, notation, move_think_time }))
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
    res.json({ online: online.rows, invites: invites.rows })
  })

  router.get('/rooms', async (req, res) => {
    const { mode } = req.query
    requireRoom(validMode(mode), 400, 'Trò chơi không hợp lệ.')
    const { rows } = await pool.query(
      `SELECT r.code, r.mode, r.host_id, r.guest_id, r.opponent, r.closed_at,
         h.name AS host_name, g.name AS guest_name, jsonb_build_object('end', r.game->>'end') AS game
       ${roomPlayers} WHERE r.mode = $1 AND r.closed_at IS NULL
       AND (r.updated_at > now() - interval '6 hours' OR $2 IN (r.host_id, r.guest_id))
       ORDER BY ($2 IN (r.host_id, COALESCE(r.guest_id, r.host_id))) DESC,
         (r.opponent = 'human' AND r.guest_id IS NULL AND r.game->>'end' IS NULL) DESC,
         r.updated_at DESC LIMIT 60`, [mode, req.player.id]
    )
    res.json({ rooms: rows.map(room => roomSummary(room, req.player.id)) })
  })

  router.post('/rooms', async (req, res) => {
    const { mode, opponent, timeControl = 'none', ranked = false } = req.body || {}
    requireRoom(validMode(mode) && validOpponent(opponent), 400, 'Chọn trò chơi và đối thủ hợp lệ.')
    requireRoom(typeof timeControl === 'string' && Object.hasOwn(timeControls, timeControl) && typeof ranked === 'boolean'
      && (!ranked || (opponent === 'human' && timeControl !== 'none')), 400, 'Đấu xếp hạng cần hai người và đồng hồ.')
    const room = await inTransaction(pool, async db => {
      const owner = req.player.id
      await db.query('SELECT id FROM songky_users WHERE id = $1 FOR UPDATE', [owner])
      const existing = await db.query(
        `SELECT count(*)::int AS total FROM songky_rooms
         WHERE host_id = $1 AND closed_at IS NULL AND updated_at > now() - interval '6 hours'`, [owner]
      )
      requireRoom(existing.rows[0].total < 12, 409, 'Bạn đã mở 12 bàn gần đây. Hãy đóng bớt một bàn để tạo mới.')
      const game = newGame(mode)
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = randomBytes(4).toString('hex').toUpperCase()
        const initial = { code, mode, host_id: owner, guest_id: null, opponent, game }
        game.match = createMatch(initial, timeControl, ranked)
        const now = await serverTime(db)
        if (opponent === 'cpu') await startMatch(db, initial, now)
        const { rowCount } = await db.query(
          `INSERT INTO songky_rooms (code, mode, host_id, opponent, game)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (code) DO NOTHING`, [code, mode, owner, opponent, game]
        )
        if (rowCount) { await saveMatch(db, initial); return getRoom(db, code) }
      }
      throw new RoomError(503, 'Chưa cấp được mã bàn. Vui lòng thử lại.')
    })
    res.status(201).json(roomState(room, req.player.id))
  })

  router.get('/matches', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id AS match_id, room_code, started_at, ended_at,
        data->>'game_type' AS game_type, data->>'variant' AS variant, data->>'game_mode' AS game_mode,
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
      'SELECT data FROM songky_matches WHERE id = $1 AND $2 IN (red_id, blue_id)', [id, req.player.id]
    )
    requireRoom(rows.length, 404, 'Không tìm thấy hồ sơ ván.')
    if (req.query.format === 'pgn') {
      const pgn = chessPgn(rows[0].data)
      requireRoom(pgn, 409, 'Chỉ xuất PGN khi ván cờ vua có đủ ký hiệu SAN.')
      return res.attachment(id + '.pgn').type('text/plain').send(pgn)
    }
    const { board, initial_board, telemetry, events, ...data } = rows[0].data
    const mask = pieces => pieces?.map(piece => piece?.length > 3 ? piece.slice(0, 3) + '?' : piece) ?? null
    const playerSide = data.players.r?.id === req.player.id ? 'r' : 'b'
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

  router.get('/rooms/:code', async (req, res) => {
    let room = await getRoom(pool, req.roomCode)
    requireRoom(room, 404, 'Không tìm thấy bàn chơi.')
    if (!room.game.match || resolveTimeout(room, Number(room.db_now))) {
      room = await inTransaction(pool, async db => {
        const locked = await getRoom(db, req.roomCode, true)
        requireRoom(locked, 404, 'Không tìm thấy bàn chơi.')
        const legacy = !locked.game.match
        hydrateMatch(locked)
        if (resolveTimeout(locked, await serverTime(db)) || legacy) return writeRoom(db, locked)
        return locked
      })
    }
    res.json(roomState(room, req.player.id))
  })

  router.post('/rooms/:code/:action', async (req, res) => {
    const action = req.params.action
    const player = req.player.id
    const body = req.body || {}
    const updated = await inTransaction(pool, async db => {
      const room = await getRoom(db, req.roomCode, true)
      requireRoom(room && !room.closed_at, 404, 'Bàn đã đóng hoặc không tồn tại.')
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
          await startMatch(db, room, now)
          await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          break
        case 'opponent':
          requireRoom(side === 'r', 403, 'Chỉ chủ bàn có thể đổi đối thủ.')
          requireRoom(match.game_mode !== 'ranked', 409, 'Bàn xếp hạng chỉ dành cho hai người chơi.')
          requireRoom(untouched && !room.guest_id, 409, 'Chỉ đổi đối thủ trước khi ván bắt đầu và ghế Lam còn trống.')
          requireRoom(validOpponent(body.opponent), 400, 'Đối thủ không hợp lệ.')
          if (room.opponent === body.opponent) return room
          if (match.start_time) {
            endMatch(game, null, 'cancelled', 'Ván đã hủy do đổi đối thủ.', now)
            await saveMatch(db, room)
          }
          room.opponent = body.opponent
          room.game = newGame(mode)
          room.game.match = createMatch(room, match.time_control.key)
          if (room.opponent === 'cpu') {
            await startMatch(db, room, now)
            await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          }
          break
        case 'move': {
          requireRoom(side && side === game.turn && !game.end && match.paused_at == null
            && (room.guest_id || room.opponent === 'cpu'),
            409, 'Chưa đến lượt bạn, bàn chưa đủ người hoặc ván đã kết thúc.')
          const { from, to, promotion, revision } = body
          requireRoom(revision === room.revision, 409, 'Bàn vừa thay đổi. Hãy thử lại với thế cờ mới.')
          requireRoom([from, to].every(square => Number.isInteger(square) && square >= 0 && square < 90),
            400, 'Tọa độ nước đi không hợp lệ.')
          const rules = createRules(mode)
          requireRoom(applyMatchMove(game, rules, mode, from, to, promotion, now), 400, 'Nước đi không hợp lệ.')
          if (!game.end && room.opponent === 'cpu') {
            const response = rules.pick(game.board, game.turn, 1)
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
        case 'resign':
          requireRoom(side && (room.guest_id || room.opponent === 'cpu') && !game.end, 409, 'Ván này không thể xin thua.')
          endMatch(game, otherSide(side), 'resignation', sideName[otherSide(side)] + ' thắng: đối phương xin thua.', now)
          break
        case 'rematch':
          requireRoom(side === 'r' && game.end, 409, 'Chủ bàn có thể bắt đầu ván mới sau khi ván kết thúc.')
          room.game = newGame(mode)
          room.game.match = createMatch(room, match.time_control.key, match.game_mode === 'ranked')
          if (room.guest_id || room.opponent === 'cpu') await startMatch(db, room, now)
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
            || (type === 'pause' && match.clock), 409, 'Yêu cầu không áp dụng cho ván này.')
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
          if (game.moves.length && !game.end) endMatch(game, 'r', 'abandonment', 'Đỏ thắng: đối phương đã rời bàn.', now)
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
              played ? 'Lam thắng: chủ bàn đã đóng bàn.' : 'Ván đã hủy trước nước đầu.', now)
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
