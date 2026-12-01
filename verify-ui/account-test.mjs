// 账号系统 WS 冒烟：注册 → 昵称修改 → 重新连接 token 恢复
const PORT = Number(process.env.PORT || 18002)
const URL_WS = process.env.WS_URL || `ws://127.0.0.1:${PORT}/gavel-ws`
const results = []
const check = (id, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`) }
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function connect(token = '') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL_WS)
    const messages = []
    ws.addEventListener('message', (event) => {
      try { messages.push(JSON.parse(String(event.data))) } catch { /* ignore */ }
    })
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'hello', playerId: `guest-${Date.now()}`, name: '测试', token: token || undefined }))
      resolve({ ws, messages })
    })
    ws.addEventListener('error', reject)
  })
}

async function main() {
  const username = `acct_${Date.now().toString(36)}`
  const password = 'secret123'
  let { ws, messages } = await connect()
  await delay(300)
  ws.send(JSON.stringify({ type: 'register_account', username, password, nickname: '初始昵称' }))
  for (let i = 0; i < 50 && !messages.some((m) => m.type === 'account'); i += 1) await delay(100)
  const account = messages.find((m) => m.type === 'account')?.account
  check('register returns account', Boolean(account?.token && account?.playerId), username)
  const firstPlayerId = account?.playerId
  ws.send(JSON.stringify({ type: 'rename_account', nickname: '新昵称' }))
  for (let i = 0; i < 50 && !messages.some((m) => m.type === 'account' && m.account?.nickname === '新昵称'); i += 1) await delay(100)
  check('rename updates account nickname', messages.some((m) => m.type === 'account' && m.account?.nickname === '新昵称'))
  const token = account?.token
  ws.close()
  await delay(200)

  const reopened = await connect(token)
  ws = reopened.ws
  messages = reopened.messages
  for (let i = 0; i < 50 && !messages.some((m) => m.type === 'welcome'); i += 1) await delay(100)
  const welcome = messages.find((m) => m.type === 'welcome')
  check('token restores account identity', welcome?.account?.nickname === '新昵称' && welcome?.playerId === firstPlayerId)
  ws.close()

  const wrong = await connect()
  wrong.ws.send(JSON.stringify({ type: 'login_account', username, password: 'wrong-pass' }))
  for (let i = 0; i < 50 && !wrong.messages.some((m) => m.type === 'error'); i += 1) await delay(100)
  check('wrong password rejected', wrong.messages.some((m) => m.type === 'error' && String(m.message).includes('密码')))
  wrong.ws.close()

  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`)
  if (results.some((ok) => !ok)) process.exitCode = 1
}

main().catch((error) => { console.error('ACCOUNT TEST ERROR:', error); process.exitCode = 1 })
