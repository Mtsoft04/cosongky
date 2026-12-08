import { games } from './rules.mjs'
import { api, element, link, notice, poll, wirePresence } from './client.mjs'
import { timeControls } from './time-controls.mjs'

const byId = id => document.getElementById(id)
const mode = new URLSearchParams(location.search).get('game')
const game = Object.hasOwn(games, mode) ? games[mode] : null
const feedback = byId('lobby-feedback')
const rankingSelect = byId('leaderboard-mode')
for (const [key, item] of Object.entries(games)) rankingSelect.add(new Option(item.name, key))
rankingSelect.value = game ? mode : 'song'
let rankRequest = 0
let lastRanking

async function showRanking() {
  const requested = ++rankRequest
  const selected = rankingSelect.value
  const status = byId('leaderboard-status')
  try {
    const { standings } = await api('/leaderboard?mode=' + selected)
    if (requested !== rankRequest) return
    const fingerprint = JSON.stringify(standings)
    status.hidden = true
    if (fingerprint === lastRanking) return
    lastRanking = fingerprint
    byId('leaderboard-rows').replaceChildren(...standings.map(entry => {
      const row = element('tr')
      if (entry.self) row.className = 'leaderboard-self'
      const name = element('th', entry.name)
      name.scope = 'row'
      if (entry.self) name.append(element('span', ' (bạn)', 'leaderboard-you'))
      row.append(element('td', String(entry.rank)), name, element('td', String(entry.rating)), element('td', String(entry.played)))
      return row
    }))
  } catch {
    if (requested !== rankRequest) return
    status.textContent = 'Chưa tải được bảng xếp hạng. Đang thử lại…'
    status.hidden = false
  }
}
rankingSelect.addEventListener('change', showRanking)
poll(showRanking, 15000)

byId('code-form').addEventListener('submit', event => {
  event.preventDefault()
  const code = byId('code-input').value.trim().toUpperCase()
  if (!/^[A-F0-9]{8}$/.test(code)) return notice(feedback, 'Mã bàn gồm 8 ký tự, từ 0–9 hoặc A–F.', true)
  location.assign('/room/' + code)
})

if (!game) {
  const groups = new Map()
  const groupNames = { classic:'Song Kỳ và cờ phổ biến', royal:'Cờ tướng các nước', stones:'Cờ chiếm đất và nối điểm',
    jumping:'Cờ đam và cờ nhảy', sowing:'Cờ gieo hạt' }
  for (const [key, item] of Object.entries(games)) {
    const family = ['draughts','star'].includes(item.family) ? 'jumping' : item.family || 'classic'
    if (!groups.has(family)) {
      const title = element('h3', groupNames[family], 'game-group-title')
      const tiles = element('div', undefined, 'game-list')
      groups.set(family, tiles)
      byId('game-list').append(title, tiles)
    }
    const tile = link(undefined, '/lobby?game=' + key)
    tile.className = 'game-tile'
    const piece = element('span', item.symbol, 'game-tile-piece')
    const details = element('span')
    const arrow = element('span', '↗', 'game-tile-arrow')
    piece.setAttribute('aria-hidden', 'true')
    arrow.setAttribute('aria-hidden', 'true')
    details.append(element('span', item.name, 'game-tile-name'), element('span', item.detail, 'game-tile-detail'))
    tile.append(piece, details, arrow)
    groups.get(family).append(tile)
  }
} else {
  byId('breadcrumb-game').textContent = game.name
  byId('breadcrumb-game').hidden = false
  byId('lobby-title').textContent = game.name
  byId('lobby-detail').textContent = 'Chọn một bàn theo đồng hồ hoặc tạo bàn chơi mới.'
  if (game.family) byId('lobby-detail').after(link('Tập luyện '+game.name, '/play?game='+mode))
  byId('game-list').hidden = true
  byId('room-list').hidden = false
  const control = byId('room-time')
  const filter = byId('room-filter')
  const ranked = byId('room-ranked')
  for (const [key, option] of Object.entries(timeControls)) {
    control.add(new Option(option.label, key))
    filter.add(new Option(option.label, key))
  }
  const initial = new URLSearchParams(location.search).get('time')
  if (Object.hasOwn(timeControls, initial)) filter.value = control.value = initial
  function syncRanked() {
    ranked.disabled = control.value === 'none'
    if (ranked.disabled) ranked.checked = false
  }
  syncRanked()
  control.addEventListener('change', syncRanked)
  document.title = game.name + ' | Sảnh Song Kỳ'
  const states = { waiting: 'Chờ người chơi', playing: 'Đang chơi', finished: 'Đã kết thúc' }
  let lastRooms
  let requestNumber = 0
  async function loadRooms() {
    const rows = byId('room-rows')
    const request = ++requestNumber
    try {
      const { rooms } = await api('/rooms?mode=' + mode + '&time=' + filter.value)
      if (request !== requestNumber) return
      const fingerprint = JSON.stringify(rooms)
      if (fingerprint === lastRooms) return
      lastRooms = fingerprint
      const items = rooms.map(room => {
        const row = element('div', undefined, 'room-row')
        const detail = element('div')
        const players = room.seat_status === 'open' ? 'Ghế Đỏ còn trống · ' + room.host
          : room.host + ' · ' + (room.guest || 'Ghế Lam còn trống')
        detail.append(element('div', 'Bàn ' + room.code, 'room-row-name'), element('div', players, 'room-row-meta'),
          element('span', timeControls[room.timeControl]?.label ?? timeControls.none.label, 'room-row-clock'))
        const enter = link(room.side ? 'Về bàn' : room.status === 'waiting' ? 'Vào bàn' : 'Xem bàn', '/room/' + room.code)
        enter.setAttribute('aria-label', enter.textContent + ' ' + room.code)
        row.append(detail, element('span', states[room.status], 'room-pill'), enter)
        return row
      })
      rows.replaceChildren(...(items.length ? items : [element('p', 'Chưa có bàn phù hợp với bộ lọc đồng hồ.')]))
    } catch {
      if (request === requestNumber && lastRooms === undefined) rows.textContent = 'Chưa tải được danh sách bàn. Đang thử lại…'
    }
  }
  filter.addEventListener('change', () => {
    const url = new URL(location.href)
    if (filter.value === 'all') url.searchParams.delete('time')
    else url.searchParams.set('time', filter.value)
    history.replaceState(null, '', url)
    lastRooms = undefined
    byId('room-rows').textContent = 'Đang tải danh sách bàn…'
    void loadRooms()
  })
  poll(loadRooms, 6000)
  byId('create-room').addEventListener('submit', async event => {
    event.preventDefault()
    const submit = event.submitter
    submit.disabled = true
    notice(feedback)
    try {
      const room = await api('/rooms', { mode, timeControl: control.value, ranked: ranked.checked })
      location.assign('/room/' + room.code)
    } catch (error) {
      notice(feedback, error.message, true)
      submit.disabled = false
    }
  })
}

byId('match-history').addEventListener('toggle', async event => {
  if (!event.target.open) return
  const history = byId('match-history-list')
  history.textContent = 'Đang tải hồ sơ…'
  try {
    const { matches } = await api('/matches')
    history.replaceChildren(...(matches.length ? matches.map(match => {
      const row = element('div', undefined, 'match-history-row')
      const duration = match.total_duration == null ? null : Math.floor(match.total_duration / 1000)
      row.append(element('strong', 'Bàn ' + match.room_code),
        element('span', (match.outcome?.label || 'Đang chơi hoặc kết quả cũ') + ' · ' + match.ply + ' lượt'),
        link('Tải hồ sơ Word', '/api/game/matches/' + match.match_id + '?format=docx'))
      if (match.clock_label) row.append(element('span', match.clock_label + (duration == null ? ''
        : ' · ' + Math.floor(duration / 60) + ' phút ' + (duration % 60) + ' giây'), 'room-row-meta'))
      if (match.opening_name) row.append(element('span', match.eco_code + ' · ' + match.opening_name, 'room-row-meta'))
      if (match.rating_after != null) row.append(element('span', 'Elo ' + match.rating_before + ' → ' + match.rating_after, 'room-row-meta'))
      if (match.accuracy != null) row.append(element('span', 'Khớp engine một nước: ' + match.accuracy + '%', 'room-row-meta'))
      if (match.pgn_available) row.append(link('PGN', '/api/game/matches/' + match.match_id + '?format=pgn'))
      return row
    }) : [element('p', 'Chưa có hồ sơ ván đấu.')]))
  } catch (error) {
    history.textContent = error.message
  }
})

wirePresence({
  invitations: byId('invitation-list'),
  invitationSection: byId('invitation-section'),
  online: byId('online-list'),
  count: byId('online-count'),
  feedback
})
