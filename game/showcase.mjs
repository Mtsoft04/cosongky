import { games } from './rules.mjs'
import { timeControls } from './time-controls.mjs'

const roster = [
  ['Tùng Vũ', 1936, 264], ['Linh Chi', 1868, 198], ['Lâm Hải', 1794, 152],
  ['Thiên An', 1723, 136], ['Minh Khang', 1657, 121], ['Hoài Phong', 1582, 96],
  ['Thanh Vy', 1515, 77], ['Nam Sơn', 1442, 63], ['Quang Mộc', 1368, 51],
  ['Nhật Hà', 1291, 38], ['Hữu Bách', 1188, 25], ['Diệu Lam', 1116, 14],
  ['Xuân Bách', 2018, 284], ['Ngọc Giang', 1895, 221], ['Khôi Nguyên', 1821, 167],
  ['Hải Yến', 1766, 149], ['Đức Phúc', 1692, 114], ['Thu An', 1622, 99],
  ['Hà Quang', 1541, 86], ['Trúc Nhã', 1486, 73], ['Đình Khôi', 1430, 64],
  ['Mai Phương', 1384, 57], ['Hoàng Vi', 1337, 48], ['Duy Khánh', 1273, 41],
  ['Phương Thảo', 1231, 33], ['Lê Tâm', 1194, 26], ['Gia Linh', 1142, 21],
  ['Bảo Minh', 1104, 18], ['Yến Nhi', 1071, 15], ['Tuấn Vinh', 1032, 12],
  ['Trường Giang', 1008, 8], ['An Nhiên', 981, 6]
].map(([name, rating, played], index) => ({ id: 'p-' + (index + 1), name, rating, played }))

const modes = Object.keys(games)
const seatsPerGame = 20
const originalSeats = 6
const originalGames = 5
const clockKeys = Object.keys(timeControls)
const rotationPhases = 6
const rotationMs = 90000
const slots = new Map(modes.flatMap((mode, group) => Array.from({ length: seatsPerGame }, (_, index) => {
  const original = index < originalSeats
  const number = group >= originalGames ? group * seatsPerGame + index + 1
    : original ? group * originalSeats + index + 1
      : originalGames * originalSeats + group * (seatsPerGame - originalSeats) + index - originalSeats + 1
  const code = 'FEE' + number.toString(16).toUpperCase().padStart(5, '0')
  const groupRoster = original ? roster.slice(0, 12) : roster.slice(12)
  return [code, {
    code, mode, index, timeControl: clockKeys[index % clockKeys.length],
    guest: groupRoster[(group * 3 + index * (original ? 2 : 1)) % groupRoster.length],
    partner: groupRoster[(group * 3 + index * (original ? 2 : 1) + 5) % groupRoster.length]
  }]
})))

export const showcaseLevel = 5
export const findShowcase = code => slots.get(code)
export const showcasesFor = mode => [...slots.values()].filter(slot => slot.mode === mode)

export function scheduledSeat(slot, now) {
  const cycle = Math.floor(now / rotationMs)
  const open = (cycle + slot.index) % rotationPhases < 3
  return {
    code: slot.code,
    mode: slot.mode,
    timeControl: slot.timeControl,
    host: slot.guest.name,
    guest: open ? null : slot.partner.name,
    status: open ? 'waiting' : 'playing',
    seat_status: open ? 'open' : 'occupied'
  }
}

export function showcasePosition(slot, now) {
  const cycle = Math.floor(now / rotationMs)
  const phase = (cycle + slot.index) % rotationPhases
  const started = (cycle - phase + 3) * rotationMs
  const interval = slot.timeControl === 'bullet' ? 3500 : 7000
  return { started, interval, ply: Math.floor(Math.max(0, now - started) / interval) }
}

export function showcasePresence(now) {
  const offset = Math.floor(now / 180000) % roster.length
  return Array.from({ length: 29 }, (_, i) => {
    const { id, name } = roster[(offset + i) % roster.length]
    return { id, name, canInvite: false }
  })
}

export function showcaseRanking(mode) {
  const suffix = modes.indexOf(mode)
  return roster.map(({ id, name, rating, played }, index) => ({
    id, name, rating: rating + (index % 3 - 1) * suffix * 7, played: played + suffix * 3
  }))
}

export function presentMatch(data) {
  const profile = data.showcase_profile
  if (!profile) return data
  const { showcase_profile, ...visible } = data
  return {
    ...visible,
    game_mode: 'casual',
    ai_level: null,
    players: { ...data.players, b: { id: profile.id, name: profile.name, side: 'b', platform: 'web' } }
  }
}
