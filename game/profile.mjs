import { Router } from 'express'

const maxAvatarBytes = 110 * 1024

export function serveAvatar(res, bytes) {
  if (!bytes) return res.sendStatus(404)
  return res.type('image/jpeg').send(bytes)
}

export function createProfileRouter({ pool, currentUser }) {
  const router = Router()
  router.use(async (req, res, next) => {
    req.player = await currentUser(req)
    if (!req.player) return res.status(401).json({ message: 'Bạn cần đăng nhập để mở hồ sơ kỳ thủ.' })
    next()
  })
  router.get('/', async (req, res) => {
    const { rows: [profile] } = await pool.query(
      `SELECT name, email, profile_bio AS bio, profile_visible AS visible,
         avatar_jpeg IS NOT NULL AS avatar, avatar_version AS version
       FROM songky_users WHERE id = $1`, [req.player.id]
    )
    const { rows: [stats] } = await pool.query(
      `SELECT count(*)::int AS completed FROM songky_matches
       WHERE ended_at IS NOT NULL AND CAST(data->>'ply' AS int) > 0 AND $1 IN (red_id, blue_id)`,
      [req.player.id]
    )
    res.json({ ...profile, completed: stats.completed })
  })
  router.post('/', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : null
    const visible = req.body?.visible
    if (!name || name.length > 60 || bio === null || bio.length > 280 || typeof visible !== 'boolean') {
      return res.status(400).json({ message: 'Tên kỳ thủ từ 1 đến 60 ký tự và giới thiệu tối đa 280 ký tự.' })
    }
    await pool.query('UPDATE songky_users SET name=$2, profile_bio=$3, profile_visible=$4 WHERE id=$1',
      [req.player.id, name, bio, visible])
    res.json({ message: 'Đã lưu hồ sơ kỳ thủ.' })
  })
  router.get('/avatar', async (req, res) => {
    const { rows: [profile] } = await pool.query('SELECT avatar_jpeg FROM songky_users WHERE id=$1', [req.player.id])
    return serveAvatar(res, profile?.avatar_jpeg)
  })
  router.post('/avatar', async (req, res) => {
    const value = req.body?.image
    let bytes = null
    if (value !== null) {
      if (typeof value !== 'string' || value.length > 150500 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
        return res.status(400).json({ message: 'Ảnh đại diện phải là ảnh JPEG nhỏ hơn 110 KB.' })
      }
      bytes = Buffer.from(value, 'base64')
      if (bytes.length < 4 || bytes.length > maxAvatarBytes || bytes[0] !== 255 || bytes[1] !== 216
          || bytes[2] !== 255 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
        return res.status(400).json({ message: 'Không đọc được ảnh đại diện JPEG.' })
      }
    }
    const { rows: [updated] } = await pool.query(
      `UPDATE songky_users SET avatar_jpeg=$2, avatar_version=avatar_version+1
       WHERE id=$1 RETURNING avatar_version AS version`, [req.player.id, bytes]
    )
    res.json({ avatar: Boolean(bytes), version: updated.version })
  })
  return router
}
