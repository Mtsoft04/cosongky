import { readFile } from 'node:fs/promises'
import { pool } from '../auth/config.mjs'

try {
  if (!pool) throw new Error('MISSING_DATABASE_URL')
  if (process.argv.includes('--init')) {
    await pool.query(await readFile(new URL('../auth/schema.sql', import.meta.url), 'utf8'))
    console.log('Đã khởi tạo bảng tài khoản Song Kỳ.')
  }
  await pool.query('SELECT 1')
  console.log('Kết nối PostgreSQL thành công.')
} catch (error) {
  console.error('Kiểm tra PostgreSQL thất bại.', error.code || error.message)
  process.exitCode = 1
} finally {
  await pool?.end()
}
