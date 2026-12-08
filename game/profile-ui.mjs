import { games } from './rules.mjs'
import { api, notice } from './client.mjs'

const get = id => document.getElementById(id)
const feedback = get('profile-feedback')
const menu = get('profile-game')
for (const [id, game] of Object.entries(games)) menu.add(new Option(game.name, id))
let profile
let requestNumber = 0

async function profileRequest(path = '', data) {
  const response = await fetch('/api/profile' + path, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  })
  if (response.status === 401) location.replace('/')
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || 'Không cập nhật được hồ sơ.')
  return result
}

function showAvatar() {
  const image = get('profile-image')
  const initial = get('profile-initial')
  initial.textContent = Array.from(profile.name.trim())[0]?.toLocaleUpperCase('vi') || '棋'
  initial.hidden = profile.avatar
  image.hidden = !profile.avatar
  get('profile-remove').hidden = !profile.avatar
  if (profile.avatar) image.src = '/api/profile/avatar?v=' + profile.version
  else image.removeAttribute('src')
}

async function showRank() {
  const request = ++requestNumber
  try {
    const { standings } = await api('/leaderboard?mode=' + menu.value)
    if (request !== requestNumber) return
    const self = standings.find(entry => entry.self)
    get('profile-rank').textContent = self ? '#' + self.rank : 'Chưa xếp hạng'
    get('profile-rating').textContent = String(self?.rating ?? 1200)
    get('profile-played').textContent = String(self?.played ?? 0)
  } catch (error) {
    if (request === requestNumber) notice(feedback, error.message, true)
  }
}

async function load() {
  try {
    profile = await profileRequest()
    get('profile-name').value = profile.name
    get('profile-email').value = profile.email
    get('profile-bio').value = profile.bio
    get('profile-visible').checked = profile.visible
    showAvatar()
  } catch (error) {
    notice(feedback, error.message, true)
  }
}

get('profile-form').addEventListener('submit', async event => {
  event.preventDefault()
  const submit = event.submitter
  submit.disabled = true
  try {
    const data = { name: get('profile-name').value, bio: get('profile-bio').value, visible: get('profile-visible').checked }
    const result = await profileRequest('', data)
    if (profile) { profile.name = data.name.trim(); showAvatar() }
    get('player-name').textContent = data.name.trim()
    notice(feedback, result.message)
  } catch (error) {
    notice(feedback, error.message, true)
  } finally {
    submit.disabled = false
  }
})

async function setAvatar(image) {
  try {
    const result = await profileRequest('/avatar', { image })
    if (profile) { Object.assign(profile, result); showAvatar() }
    notice(feedback, image ? 'Đã đổi ảnh đại diện.' : 'Đã xóa ảnh đại diện.')
  } catch (error) {
    notice(feedback, error.message, true)
  }
}

get('profile-file').addEventListener('change', async event => {
  const input = event.target
  const file = input.files[0]
  if (!file) return
  input.disabled = true
  let bitmap
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('Chọn ảnh nhỏ hơn 8 MB.')
    bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const size = Math.min(bitmap.width, bitmap.height)
    canvas.width = canvas.height = 320
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 320, 320)
    context.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 320, 320)
    await setAvatar(canvas.toDataURL('image/jpeg', 0.79).split(',')[1])
  } catch (error) {
    notice(feedback, error.message || 'Không đọc được ảnh.', true)
  } finally {
    bitmap?.close()
    input.disabled = false
    input.value = ''
  }
})
get('profile-remove').onclick = () => setAvatar(null)
menu.addEventListener('change', showRank)
void load()
void showRank()
