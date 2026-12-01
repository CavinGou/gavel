// Post-restart persistence check against production: same playerId -> profile.history intact.
const WS = 'wss://maibot.cavingou.top/gavel-ws'
const targets = [
  { playerId: 'e2e2-f972d7ccb3d3', name: 'E2E2-房主甲', expect: ['st-EHLQDQ-1793618830258', 'st-VEJHRG-1793618819839'] },
  { playerId: 'e2e2-ed8e09bae11c', name: 'E2E2-买家乙', expect: ['st-EHLQDQ-1793618830258', 'st-VEJHRG-1793618819839'] },
]

function probe({ playerId, name, expect }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS)
    const messages = []
    const timer = setTimeout(() => { ws.close(); reject(new Error(`timeout for ${playerId}`)) }, 12000)
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('ws error')) })
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      messages.push(msg)
      if (msg.type === 'profile') {
        clearTimeout(timer)
        const profile = msg.profile
        const ids = (profile.history || []).map((r) => r.settlementId)
        const ok = expect.every((id) => ids.includes(id)) && profile.stats.games >= 2 && profile.playerId === playerId
        ws.close()
        resolve({ playerId, name, ok, stats: profile.stats, historyIds: ids, historyCount: ids.length })
      }
    })
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', playerId, name })))
  })
}

const results = []
for (const target of targets) results.push(await probe(target))
console.log(JSON.stringify(results, null, 1))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} profiles survived restart`)
if (failed.length) process.exitCode = 1
