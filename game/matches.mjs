import { randomUUID } from 'node:crypto'
import { createRules, otherSide, square, X, Y } from './rules.mjs'
import { timeControls } from './time-controls.mjs'
import { gameSideName, variants } from './variants/catalog.mjs'
import { variantRules } from './variants/index.mjs'
import openings from './chess-openings.json' with { type: 'json' }

export const engineVersion = 'songky-rules-1'
export const gameClasses = {
  ch: ['chess', 'standard'], xq: ['xiangqi', 'standard'], up: ['xiangqi', 'dark'],
  song: ['songky', 'original'], sb: ['songky', 'balanced'],
  ...Object.fromEntries(Object.keys(variants).map(mode=>[mode,[mode,mode==='go'?'chinese-area':mode==='bao'?'kujifunza':'standard']]))
}
const sides = ['r', 'b']
const iso = now => new Date(now).toISOString()
const coordinate = index => square(index).toLowerCase()
const openingLimit = Math.max(...Object.keys(openings.lines).map(line => line.split(' ').length))

export function createMatch(room, timeKey = 'none', ranked = false) {
  const [game_type, variant] = gameClasses[room.mode]
  const control = timeControls[timeKey]
  return {
    match_id: randomUUID(),
    game_type, variant,
    game_mode: room.opponent === 'cpu' ? 'ai' : ranked ? 'ranked' : 'casual',
    time_control: { key: timeKey, ...control },
    initial_board: room.game.moves.length ? null : room.game.board.slice(),
    start_time: null,
    end_time: null,
    total_duration: null,
    turn_started_at: null,
    clock: control.main_ms === null ? null : Object.fromEntries(
      sides.map(side => [side, { main_ms: control.main_ms, periods: control.periods }])
    ),
    players: {},
    outcome: null,
    draw_offer: null,
    proposal: null,
    paused_at: null,
    events: [],
    engine_version: room.game.variant ? 'songky-variants-1' : engineVersion,
    ai_level: room.opponent === 'cpu' ? 1 : null,
    telemetry: {}
  }
}

export function hydrateMatch(room) {
  if (room.game.match) return room.game.match
  const match = createMatch(room)
  match.players = {
    r: { id: room.host_id, side: 'r', platform: null },
    ...(room.guest_id ? { b: { id: room.guest_id, side: 'b', platform: null } } : {})
  }
  if (room.opponent === 'cpu') match.players.b = { id: null, side: 'b', platform: 'engine' }
  if (room.game.end) {
    const label = room.game.end
    const winner = label.startsWith('Đỏ thắng') ? 'r' : label.startsWith('Lam thắng') ? 'b' : label.startsWith('Hòa') ? 'draw' : null
    const legacyReasons = [
      ['xin thua', 'resignation'], ['rời bàn', 'abandonment'], ['chiếu hết', 'checkmate'],
      ['bắt tướng', 'checkmate'], ['hết nước đi', 'stalemate'], ['lặp lại', 'threefold_repetition'], ['đồng ý', 'agreement']
    ]
    const reason = legacyReasons.find(([fragment]) => label.includes(fragment))?.[1] ?? 'legacy'
    match.outcome = { winner, reason, label }
  }
  room.game.match = match
  return match
}

async function ratings(db, ids, type, variant) {
  const { rows } = await db.query(
    `SELECT user_id, rating FROM songky_ratings
     WHERE user_id = ANY($1::bigint[]) AND game_type = $2 AND variant = $3`, [ids, type, variant]
  )
  return Object.fromEntries(rows.map(row => [row.user_id, row.rating]))
}

export async function startMatch(db, room, now) {
  const match = room.game.match
  if (match.start_time || room.game.moves.length || room.game.end) return
  match.start_time = iso(now)
  match.turn_started_at = now
  const ratingsAtStart = match.game_mode === 'ranked'
    ? await ratings(db, [room.host_id, room.guest_id], match.game_type, match.variant) : {}
  for (const [side, id] of Object.entries({ r: room.host_id, b: room.guest_id })) {
    match.players[side] = { id, side, platform: id ? 'web' : 'engine',
      rating_at_start: match.game_mode === 'ranked' ? ratingsAtStart[id] ?? 1200 : null }
  }
}

export function clockReading(match, side, now) {
  if (!match?.clock) return null
  const stored = match.clock[side]
  const config = match.time_control
  const elapsed = match.turn_started_at === null ? 0
    : Math.max(0, (match.paused_at ?? now) - match.turn_started_at)
  const charge = Math.max(0, elapsed - config.delay_ms)
  const main_ms = Math.max(0, stored.main_ms - charge)
  const overtime = Math.max(0, charge - stored.main_ms)
  if (!config.period_ms) return { main_ms, periods: 0, period_ms: 0, expired: charge >= stored.main_ms }
  if (charge < stored.main_ms) {
    return { main_ms, periods: stored.periods, period_ms: config.period_ms, expired: false }
  }
  const periods = Math.max(0, stored.periods - Math.floor(overtime / config.period_ms))
  return { main_ms, periods, period_ms: periods ? config.period_ms - overtime % config.period_ms : 0, expired: !periods }
}

function displayedClocks(match, next, now) {
  if (!match.clock) return null
  return Object.fromEntries(sides.map(side => {
    if (side === next && !match.end_time && match.turn_started_at !== null) {
      const { expired, ...reading } = clockReading(match, side, now)
      return [side, reading]
    }
    const stored = match.clock[side]
    return [side, { ...stored, period_ms: stored.periods ? (stored.period_ms ?? match.time_control.period_ms) : 0 }]
  }))
}

export function endMatch(game, winner, reason, label, now) {
  const match = game.match
  if (match.outcome) return
  if (match.clock && match.turn_started_at !== null) {
    const { expired, ...reading } = clockReading(match, game.turn, now)
    match.clock[game.turn] = reading
  }
  match.end_time = iso(now)
  match.total_duration = match.start_time ? Math.max(0, now - Date.parse(match.start_time)) : null
  match.turn_started_at = null
  match.outcome = { winner, reason, label }
  match.draw_offer = null
  match.proposal = null
  match.paused_at = null
  game.end = label
}

export function resolveTimeout(room, now) {
  const { game } = room
  if (game.end || game.match?.turn_started_at == null || game.match.paused_at != null
      || !clockReading(game.match, game.turn, now)?.expired) return false
  const winner = otherSide(game.turn)
  const { clock, time_control, turn_started_at } = game.match
  const stored = clock[game.turn]
  const deadline = turn_started_at + time_control.delay_ms + stored.main_ms + stored.periods * time_control.period_ms
  endMatch(game, winner, 'timeout', gameSideName(match.game_type,winner) + ' thắng: đối phương hết giờ.', deadline)
  return true
}

function fen(mode, game) {
  if (mode !== 'ch' && mode !== 'xq') return null
  const rules = createRules(mode)
  const ranks = []
  const xq = { g:'k', a:'a', e:'b', n:'n', r:'r', c:'c', p:'p' }
  for (let row = rules.NY - 1; row >= 0; row--) {
    let rank = '', empty = 0
    for (let x = 0; x < rules.NX; x++) {
      const piece = game.board[row * 9 + x]
      if (!piece) { empty++; continue }
      if (empty) rank += empty
      empty = 0
      const letter = mode === 'ch' ? piece[2] : xq[piece[2]]
      rank += piece[0] === 'r' ? letter.toUpperCase() : letter.toLowerCase()
    }
    ranks.push(rank + (empty || ''))
  }
  if (mode === 'ch' && game.halfmoves == null) return null
  return ranks.join('/') + ' ' + (game.turn === 'r' ? 'w' : 'b') + ' - - '
    + (game.halfmoves ?? 0) + ' ' + (Math.floor(game.moves.length / 2) + 1)
}

function boardRecord(mode, game) {
  if (game.variant) {
    const { seen, ...position } = game.variant
    return { board_state: JSON.stringify(position), board_state_format: 'songky-variant' }
  }
  const position = fen(mode, game)
  if (position) return { board_state: position, board_state_format: 'FEN' }
  const pieces = game.board.map(piece => piece?.length > 3 ? piece.slice(0, 3) + '?' : piece)
  return { board_state: game.turn + '|' + pieces.join(','), board_state_format: 'songky-grid' }
}

function notation(board, from, to, promotion, mode, rules) {
  const piece = board[from]
  const takes = Boolean(board[to])
  if (mode !== 'ch') return square(from) + (takes ? '×' : '–') + square(to) + (promotion ? '=' + promotion : '')
  if (piece[2] === 'P') {
    return (takes ? coordinate(from)[0] + 'x' : '') + coordinate(to) + (promotion ? '=' + promotion : '')
  }
  const other = board.flatMap((p, index) => p === piece && index !== from && rules.legal(board, index).includes(to) ? [index] : [])
  const disambiguation = !other.length ? '' : !other.some(index => X(from) === X(index)) ? coordinate(from)[0]
    : !other.some(index => Y(from) === Y(index)) ? coordinate(from)[1] : coordinate(from)
  return piece[2] + disambiguation + (takes ? 'x' : '') + coordinate(to)
}

function assessChessMove(board, side, from, to, promotion, rules) {
  function score(start, finish, promote) {
    const next = board.slice()
    next[finish] = promote ? side + 'c' + promote : next[start]
    next[start] = null
    return rules.evaluate(next, side)
  }
  const chosen = score(from, to, promotion)
  let best = chosen
  for (const [start, piece] of board.entries()) {
    if (piece?.[0] !== side) continue
    for (const finish of rules.legal(board, start)) {
      best = Math.max(best, score(start, finish, rules.needsPromotion(piece, finish) ? 'Q' : undefined))
    }
  }
  const loss = best - chosen
  const quality = loss === 0 ? 'best' : loss < 50 ? 'good' : loss < 100 ? 'inaccuracy' : loss < 200 ? 'mistake' : 'blunder'
  return { model: 'songky_static_one_ply', loss_cp: loss, quality }
}

function findChessOpening(moves) {
  let line = ''
  let known
  for (const move of moves.slice(0, openingLimit)) {
    if (move.notation_format !== 'SAN') break
    line += (line ? ' ' : '') + move.notation.replace(/[+#]/g, '')
    if (Object.hasOwn(openings.lines, line)) known = openings.lines[line]
  }
  return known || [null, null]
}

export function applyMatchMove(game, rules, mode, from, to, promotion, now, analyze = true) {
  const piece = game.board[from]
  const promotes = rules.needsPromotion(piece, to)
  if (piece?.[0] !== game.turn || !rules.legal(game.board, from).includes(to)
      || (promotes ? !['Q', 'R', 'B', 'N'].includes(promotion) : promotion !== undefined)) return false

  const match = game.match
  const side = game.turn
  const capture = Boolean(game.board[to])
  const notationBefore = notation(game.board, from, to, promotion, mode, rules)
  const analysis = mode === 'ch' && analyze ? assessChessMove(game.board, side, from, to, promotion, rules) : null
  const think = match.turn_started_at === null ? null : Math.max(0, now - match.turn_started_at)
  if (match.game_mode === 'casual') {
    game.undo = { board: game.board.slice(), clock: match.clock && structuredClone(match.clock), halfmoves: game.halfmoves }
  }
  if (match.proposal) {
    match.events.push({ type: match.proposal.type + '_expired_by_move', side, at: iso(now) })
    match.proposal = null
  }
  if (match.clock) {
    const reading = clockReading(match, side, now)
    if (reading.expired) return false
    match.clock[side] = { main_ms: reading.main_ms + match.time_control.increment_ms, periods: reading.periods }
  }
  if (match.draw_offer?.side === otherSide(side)) {
    match.events.push({ type:'draw_declined_by_move', side, at:iso(now) })
    match.draw_offer = null
  }

  const revealed = piece.length > 3 ? piece[0] + 'x' + piece[3] : piece
  game.board[to] = promotes ? side + 'c' + promotion : revealed
  game.board[from] = null
  game.turn = otherSide(side)
  const pawn = piece[2].toLowerCase() === 'p'
  if (game.halfmoves != null || capture || pawn) {
    game.halfmoves = capture || pawn ? 0 : game.halfmoves + 1
  }
  const positionKey = game.board.join(',') + ':' + game.turn
  game.positions[positionKey] = (game.positions[positionKey] || 0) + 1
  const result = rules.outcome(game.board, game.turn, game.positions[positionKey])
  const check = Boolean(rules.threat(game.board, game.turn))
  const entry = {
    piece: revealed, from, to, capture, promotion, side,
    ply: game.moves.length + 1, move_number: Math.floor(game.moves.length / 2) + 1,
    notation: notationBefore + (mode === 'ch' && check ? result?.reason === 'checkmate' ? '#' : '+' : ''),
    notation_format: mode === 'ch' ? 'SAN' : 'coordinates',
    move_think_time: think, played_at: iso(now), check,
    remaining_time: displayedClocks(match, null, now)
  }
  game.moves.push(entry)
  Object.assign(entry, boardRecord(mode, game))
  if (analysis) {
    entry.analysis = analysis
    entry.evaluation_score = { kind: 'material_position_cp', red: rules.evaluate(game.board, 'r') }
  }
  match.turn_started_at = now
  if (result) endMatch(game, result.winner, result.reason, result.label, now)
  return true
}

export function applyVariantMatchMove(game, mode, action, now) {
  if (!action || Array.isArray(action) || typeof action !== 'object') return false
  const result = variantRules(mode).apply(game.variant, action)
  if (!result) return false
  const match = game.match, side = game.turn
  const scoring = game.variant.phase === 'score'
  const reading = !scoring && match.clock && clockReading(match, side, now)
  if (reading?.expired) return false
  if (match.game_mode === 'casual') {
    game.undo = { variant: game.variant, board: game.board, clock: match.clock && structuredClone(match.clock) }
  }
  if (match.proposal) {
    match.events.push({ type: match.proposal.type + '_expired_by_move', side, at: iso(now) })
    match.proposal = null
  }
  if (match.draw_offer?.side === otherSide(side)) {
    match.events.push({ type:'draw_declined_by_move', side, at:iso(now) })
    match.draw_offer = null
  }
  if (reading) {
    match.clock[side] = { main_ms: reading.main_ms + match.time_control.increment_ms, periods: reading.periods }
  }
  const path = action.kind === 'path' && Array.isArray(action.path) ? action.path : null
  const origin = path ? path[0] : action.from
  const target = path ? path.at(-1) : action.to
  const from = Number.isInteger(origin) ? origin : null
  const to = Number.isInteger(target) ? target : null
  const piece = game.board[from]
  game.variant = result.state
  game.board = result.state.board
  game.turn = result.state.turn
  const think = match.turn_started_at === null ? null : Math.max(0, now-match.turn_started_at)
  game.moves.push({
    piece: typeof piece === 'string' ? piece : null, from, to, side, capture: Boolean(result.capture),
    promotion: result.promotion ?? null, check: Boolean(result.check),
    ply: game.moves.length+1, move_number: Math.floor(game.moves.length/2)+1,
    notation: result.note, notation_format:'coordinates', move_think_time:think,
    played_at:iso(now), remaining_time:displayedClocks(match,null,now),
    ...boardRecord(mode, game)
  })
  match.turn_started_at = game.variant.phase === 'score' || (scoring && result.outcome) ? null : now
  if (result.outcome) {
    const { winner, reason, label, scores } = result.outcome
    endMatch(game, winner, reason, label, now)
    if (scores) match.outcome.scores = scores
  }
  return true
}

export function takeBack(game, now) {
  const move = game.moves.pop()
  const previous = game.undo
  if (previous.variant) game.variant = previous.variant
  else {
    const current = game.board.join(',') + ':' + game.turn
    if (--game.positions[current] === 0) delete game.positions[current]
    game.halfmoves = previous.halfmoves
  }
  game.board = previous.board
  game.turn = move.side
  game.undo = null
  game.match.clock = previous.clock
  game.match.turn_started_at = game.variant?.phase === 'score' ? null : now
  game.match.draw_offer = null
  return move
}

export function publicMatch(game, now) {
  const match = game.match
  if (!match) return null
  const clock = displayedClocks(match, game.turn, now)
  return {
    match_id: match.match_id, game_mode: match.game_mode, time_control: match.time_control,
    start_time: match.start_time, outcome: match.outcome,
    clock, server_now: now, draw_offer: match.draw_offer, proposal: match.proposal ?? null,
    paused: match.paused_at != null, can_takeback: Boolean(game.undo),
    delay_remaining: match.turn_started_at == null ? 0
      : Math.max(0, match.time_control.delay_ms - ((match.paused_at ?? now) - match.turn_started_at))
  }
}

export function chessPgn(record) {
  if (record.game_type !== 'chess' || record.move_list.some(move => move.notation_format !== 'SAN')) return null
  const result = { r: '1-0', b: '0-1', draw: '1/2-1/2' }[record.winner] || '*'
  const tag = (name, value) => '[' + name + ' "' + value + '"]'
  const date = record.start_time ? record.start_time.slice(0, 10).replaceAll('-', '.') : '????.??.??'
  const header = [
    tag('Event', 'Song Ky'), tag('Site', 'Song Ky Online'), tag('Date', date), tag('Round', '-'),
    tag('White', record.players.r?.id ?? '?'), tag('Black', record.players.b?.name ?? record.players.b?.id ?? 'Song Ky AI'), tag('Result', result)
  ]
  const moves = record.move_list.map((move, index) => (index % 2 ? '' : Math.floor(index / 2) + 1 + '. ') + move.notation)
  return header.join('\n') + '\n\n' + [...moves, result].join(' ') + '\n'
}

export async function saveMatch(db, room) {
  const { game, code, mode } = room
  const match = game.match
  const outcome = match.outcome
  const red = match.players.r?.id || room.host_id
  const blue = match.players.b?.id || room.guest_id
  if (match.game_mode === 'ranked' && outcome && !match.rating_applied &&
      red && blue && outcome.winner !== null && outcome.reason !== 'cancelled') {
    const ids = [red, blue]
    await db.query('SELECT id FROM songky_users WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids])
    const previous = await ratings(db, ids, match.game_type, match.variant)
    const a = previous[red] ?? 1200
    const b = previous[blue] ?? 1200
    const score = { r:1, draw:0.5, b:0 }[outcome.winner]
    const change = Math.round(32 * (score - 1 / (1 + 10 ** ((b - a) / 400))))
    for (const [side, id, before, after] of [['r', red, a, a + change], ['b', blue, b, b - change]]) {
      Object.assign(match.players[side], { rating_before: before, rating_after: after })
      await db.query(
        `INSERT INTO songky_ratings (user_id, game_type, variant, rating) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, game_type, variant) DO UPDATE SET rating = EXCLUDED.rating`,
        [id, match.game_type, match.variant, after]
      )
    }
    match.rating_applied = true
  }
  if (!match.start_time && !game.moves.length && !outcome) return
  const [eco_code, opening_name] = mode === 'ch' ? findChessOpening(game.moves) : [null, null]
  const accuracy_percentage = mode === 'ch' ? Object.fromEntries(sides.map(side => {
    const moves = game.moves.filter(move => move.side === side && move.analysis)
    return [side, moves.length ? Math.round(10000 * moves.filter(move => move.analysis.loss_cp === 0).length / moves.length) / 100 : null]
  })) : null
  const request_counts = Object.fromEntries(sides.map(side => {
    const events = match.events.filter(event => event.side === side)
    return [side, { draw: events.filter(event => event.type === 'draw_offer').length,
      takeback: events.filter(event => event.type === 'takeback_request').length,
      pause: events.filter(event => event.type === 'pause_request').length }]
  }))
  const record = { ...match,
    ...boardRecord(mode, game),
    board: game.board,
    ply: game.moves.length,
    move_list: game.moves,
    profile_visibility: { r: game.profile_visibility?.r ?? room.host_visible ?? true,
      b: game.profile_visibility?.b ?? room.guest_visible ?? true },
    request_counts,
    pgn_available: mode === 'ch' && game.moves.every(move => move.notation_format === 'SAN'),
    opening_name, eco_code, accuracy_percentage,
    evaluation_score: game.moves.at(-1)?.evaluation_score ?? null,
    termination_reason: outcome?.reason ?? null, winner: outcome?.winner ?? null,
    notation_format: mode === 'ch' ? 'SAN' : 'coordinates'
  }
  await db.query(
    `INSERT INTO songky_matches (id, room_code, red_id, blue_id, started_at, ended_at, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO UPDATE SET blue_id = EXCLUDED.blue_id, ended_at = EXCLUDED.ended_at, data = EXCLUDED.data`,
    [match.match_id, code, red, blue, match.start_time, match.end_time, record]
  )
}
