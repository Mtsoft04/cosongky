import { games } from './rules.mjs'
import { api, element, link, notice, poll, wirePresence } from './client.mjs'

const byId = id => document.getElementById(id)
const mode = new URLSearchParams(location.search).get('game')
const game = Object.hasOwn(games, mode) ? games[mode] : null
const feedback = byId('lobby-feedback')

byId('code-form').addEventListener('submit', event => {
  event.preventDefault()
  const code = byId('code-input').value.trim().toUpperCase()
  if (!/^[A-F0-9]{8}$/.test(code)) return notice(feedback, 'Mã bàn gồm 8 ký tự, từ 0–9 hoặc A–F.', true)
  location.assign('/room/' + code)
})

if (!game) {
  byId('game-list').replaceChildren(...Object.entries(games).map(([key, item]) => {
    const tile = link(undefined, '/lobby?game=' + key)
    tile.className = 'game-tile'
    const piece = element('span', item.symbol, 'game-tile-piece')
    const details = element('span')
    const arrow = element('span', '↗', 'game-tile-arrow')
    piece.setAttribute('aria-hidden', 'true')
    arrow.setAttribute('aria-hidden', 'true')
    details.append(element('span', item.name, 'game-tile-name'), element('span', item.detail, 'game-tile-detail'))
    tile.append(piece, details, arrow)
    return tile
  }))
} else {
  byId('breadcrumb-game').textContent = game.name
  byId('breadcrumb-game').hidden = false
  byId('lobby-title').textContent = game.name
  byId('lobby-detail').textContent = 'Chọn một bàn đang mở hoặc tạo bàn của bạn.'
  byId('game-list').hidden = true
  byId('room-list').hidden = false
  document.title = game.name + ' | Sảnh Song Kỳ'
  const states = { waiting: 'Chờ người chơi', playing: 'Đang chơi', finished: 'Đã kết thúc' }
  let lastRooms
  poll(async () => {
    const rows = byId('room-rows')
    try {
      const { rooms } = await api('/rooms?mode=' + mode)
      const fingerprint = JSON.stringify(rooms)
      if (fingerprint === lastRooms) return
      lastRooms = fingerprint
      const items = rooms.map(room => {
        const row = element('div', undefined, 'room-row')
        const detail = element('div')
        const players = room.host + ' · ' + (room.opponent === 'cpu' ? 'Máy' : room.guest || 'Ghế Lam còn trống')
        detail.append(element('div', 'Bàn ' + room.code, 'room-row-name'), element('div', players, 'room-row-meta'))
        const enter = link(room.side ? 'Về bàn' : room.status === 'waiting' ? 'Vào bàn' : 'Xem bàn', '/room/' + room.code)
        enter.setAttribute('aria-label', enter.textContent + ' ' + room.code)
        row.append(detail, element('span', states[room.status], 'room-pill'), enter)
        return row
      })
      rows.replaceChildren(...(items.length ? items : [element('p', 'Chưa có bàn nào trong trò chơi này.')]))
    } catch {
      if (lastRooms === undefined) rows.textContent = 'Chưa tải được danh sách bàn. Đang thử lại…'
    }
  }, 6000)
  byId('create-room').addEventListener('submit', async event => {
    event.preventDefault()
    const submit = event.submitter
    submit.disabled = true
    notice(feedback)
    try {
      const room = await api('/rooms', { mode, opponent: byId('room-opponent').value })
      location.assign('/room/' + room.code)
    } catch (error) {
      notice(feedback, error.message, true)
      submit.disabled = false
    }
  })
}

wirePresence({
  invitations: byId('invitation-list'),
  invitationSection: byId('invitation-section'),
  online: byId('online-list'),
  count: byId('online-count'),
  feedback
})
