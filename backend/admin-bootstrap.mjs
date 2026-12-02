import { randomBytes } from 'node:crypto'
import { createStorage } from './database.mjs'

const dataDir = process.env.GAVEL_DATA_DIR || '/app/data'
const username = String(process.env.GAVEL_ADMIN_USERNAME || 'admin').trim()
const password = String(process.env.GAVEL_ADMIN_PASSWORD || randomBytes(18).toString('base64url'))
const displayName = String(process.env.GAVEL_ADMIN_DISPLAY_NAME || '超级管理员')
const storage = createStorage({ dataDir })

try {
  const admin = storage.bootstrapAdmin({ username, password, displayName })
  console.log(`管理员已创建：${admin.username}`)
  if (!process.env.GAVEL_ADMIN_PASSWORD) {
    console.log(`一次性初始密码：${password}`)
    console.log('请登录后立即更换密码，并清理终端记录。')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  storage.close()
}
