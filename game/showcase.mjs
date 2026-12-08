import { games } from './rules.mjs'

const roster = [
  ['Tùng Vũ', 1936, 264], ['Linh Chi', 1868, 198], ['Lâm Hải', 1794, 152],
  ['Thiên An', 1723, 136], ['Minh Khang', 1657, 121], ['Hoài Phong', 1582, 96],
  ['Thanh Vy', 1515, 77], ['Nam Sơn', 1442, 63], ['Quang Mộc', 1368, 51],
  ['Nhật Hà', 1291, 38], ['Hữu Bách', 1188, 25], ['Diệu Lam', 1116, 14]
].map(([name, rating, played], index) => ({ id: 'p-' + (index + 1), name, rating, played }))

const modes = Object.keys(games)
const seatsPerGame = 6
const rotationMs = 90000
const slots = new Map(modes.flatMap((mode, group) => Array.from({ length: seatsPerGame }, (_, index) => {
  const code = 'FEE' + (group * seatsPerGame + index + 1).toString(16).toUpperCase().padStart(5, '0')
  return [code, {
    code, mode, index, guest: roster[(group * 3 + index * 2) % roster.length],
    partner: roster[(group * 3 + index * 2 + 5) % roster.length]
  }]
})))

export const showcaseLevel = 5
export const findShowcase = code => slots.get(code)
export const showcasesFor = mode => [...slots.values()].filter(slot => slot.mode === mode)

export function scheduledSeat(slot, now) {
  const cycle = Math.floor(now / rotationMs)
  const open = (cycle + slot.index) % seatsPerGame < 3
  return {
    code: slot.code,
    mode: slot.mode,
    host: slot.guest.name,
    guest: open ? null : slot.partner.name,
    status: open ? 'waiting' : 'playing',
    seat_status: open ? 'open' : 'occupied'
  }
}

export function showcasePosition(slot, now) {
  const cycle = Math.floor(now / rotationMs)
  const phase = (cycle + slot.index) % seatsPerGame
  const started = (cycle - phase + 3) * rotationMs
  return { started, ply: Math.floor(Math.max(0, now - started) / 7000) }
}

export function showcasePresence(now) {
  const offset = Math.floor(now / 180000) % roster.length
  return Array.from({ length: 9 }, (_, i) => {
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
