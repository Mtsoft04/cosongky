import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { createRules, games, otherSide, sideName } from './rules.mjs'

const roomColumns = `r.*, h.name AS host_name, g.name AS guest_name`
const roomPlayers = `FROM songky_rooms r
  JOIN songky_users h ON h.id = r.host_id LEFT JOIN songky_users g ON g.id = r.guest_id`
const validMode = mode => typeof mode === 'string' && Object.hasOwn(games, mode)
const validOpponent = opponent => opponent === 'human' || opponent === 'cpu'
const validUserId = id => typeof id === 'string' && /^[1-9][0-9]{0,18}$/.test(id)
  && BigInt(id) <= 9223372036854775807n
const positionKey = (board, turn) => board.join(',') + ':' + turn

function newGame(mode) {
  const board = createRules(mode).initialBoard()
  return { board, turn: 'r', moves: [], end: null, positions: { [positionKey(board, 'r')]: 1 } }
}

function move(game, rules, from, to, promotion) {
  const piece = game.board[from]
  const requiresPromotion = rules.needsPromotion(piece, to)
  if (piece?.[0] !== game.turn || !rules.legal(game.board, from).includes(to)
    || (requiresPromotion ? !['Q', 'R', 'B', 'N'].includes(promotion) : promotion !== undefined)) return false

  const revealed = piece.length > 3 ? piece[0] + 'x' + piece[3] : piece
  game.moves.push({ piece: revealed, from, to, capture: Boolean(game.board[to]), promotion })
  game.board[to] = requiresPromotion ? game.turn + 'c' + promotion : revealed
  game.board[from] = null
  game.turn = otherSide(game.turn)
  const key = positionKey(game.board, game.turn)
  game.positions[key] = (game.positions[key] || 0) + 1
  game.end = rules.result(game.board, game.turn, game.positions[key])
  return true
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
      turn, moves, end
    }
  }
}

async function getRoom(db, code, lock = false) {
  const { rows } = await db.query(
    `SELECT ${roomColumns} ${roomPlayers} WHERE r.code = $1 ${lock ? 'FOR UPDATE OF r' : ''}`, [code]
  )
  return rows[0]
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
    const { mode, opponent } = req.body || {}
    requireRoom(validMode(mode) && validOpponent(opponent), 400, 'Chọn trò chơi và đối thủ hợp lệ.')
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
        const { rowCount } = await db.query(
          `INSERT INTO songky_rooms (code, mode, host_id, opponent, game)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (code) DO NOTHING`, [code, mode, owner, opponent, game]
        )
        if (rowCount) return getRoom(db, code)
      }
      throw new RoomError(503, 'Chưa cấp được mã bàn. Vui lòng thử lại.')
    })
    res.status(201).json(roomState(room, req.player.id))
  })

  router.get('/rooms/:code', async (req, res) => {
    const room = await getRoom(pool, req.roomCode)
    requireRoom(room, 404, 'Không tìm thấy bàn chơi.')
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
      const untouched = !game.moves.length && !game.end

      switch (action) {
        case 'join':
          if (side) return room
          requireRoom(room.opponent === 'human' && !room.guest_id && untouched, 409, 'Bàn này không còn ghế trống.')
          room.guest_id = player
          await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          break
        case 'opponent':
          requireRoom(side === 'r', 403, 'Chỉ chủ bàn có thể đổi đối thủ.')
          requireRoom(untouched && !room.guest_id, 409, 'Chỉ đổi đối thủ trước khi ván bắt đầu và ghế Lam còn trống.')
          requireRoom(validOpponent(body.opponent), 400, 'Đối thủ không hợp lệ.')
          if (room.opponent === body.opponent) return room
          room.opponent = body.opponent
          if (room.opponent === 'cpu') {
            await db.query('DELETE FROM songky_room_invites WHERE room_code = $1', [room.code])
          }
          break
        case 'move': {
          requireRoom(side && side === game.turn && !game.end && (room.guest_id || room.opponent === 'cpu'),
            409, 'Chưa đến lượt bạn, bàn chưa đủ người hoặc ván đã kết thúc.')
          const { from, to, promotion, revision } = body
          requireRoom(revision === room.revision, 409, 'Bàn vừa thay đổi. Hãy thử lại với thế cờ mới.')
          requireRoom([from, to].every(square => Number.isInteger(square) && square >= 0 && square < 90),
            400, 'Tọa độ nước đi không hợp lệ.')
          const rules = createRules(mode)
          requireRoom(move(game, rules, from, to, promotion), 400, 'Nước đi không hợp lệ.')
          if (!game.end && room.opponent === 'cpu') {
            const response = rules.pick(game.board, game.turn, 1)
            if (response) {
              const [start, finish] = response
              move(game, rules, start, finish,
                rules.needsPromotion(game.board[start], finish) ? 'Q' : undefined)
            }
          }
          break
        }
        case 'resign':
          requireRoom(side && (room.guest_id || room.opponent === 'cpu') && !game.end, 409, 'Ván này không thể xin thua.')
          game.end = sideName[otherSide(side)] + ' thắng: đối phương xin thua.'
          break
        case 'rematch':
          requireRoom(side === 'r' && game.end, 409, 'Chủ bàn có thể bắt đầu ván mới sau khi ván kết thúc.')
          room.game = newGame(mode)
          break
        case 'leave':
          requireRoom(side === 'b', 403, 'Bạn không ngồi ở ghế Lam.')
          if (game.moves.length && !game.end) game.end = 'Đỏ thắng: đối phương đã rời bàn.'
          room.guest_id = null
          break
        case 'close':
          requireRoom(side === 'r', 403, 'Chỉ chủ bàn có thể đóng bàn.')
          room.closed_at = new Date()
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

      await db.query(
        `UPDATE songky_rooms SET guest_id = $2, opponent = $3, game = $4,
         closed_at = $5, revision = revision + 1, updated_at = now() WHERE code = $1`,
        [room.code, room.guest_id, room.opponent, room.game, room.closed_at]
      )
      return getRoom(db, room.code)
    })
    res.json(roomState(updated, player))
  })

  router.use((error, _req, res, next) => {
    if (!(error instanceof RoomError)) return next(error)
    res.status(error.status).json({ message: error.message })
  })

  return router
}
