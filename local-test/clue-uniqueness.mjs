import { createServer } from '../instant-auction/node_modules/vite/dist/node/index.js'

const root = new URL('../instant-auction/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
})

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

try {
  const { drawAuctioneerClue, applyClueToItems } = await server.ssrLoadModule('/src/services/revealEngine.ts')
  const { realGameData } = await server.ssrLoadModule('/src/data/realGameData.ts')

  let duplicateType = null
  let duplicateText = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const items = realGameData.ITEMS.slice(0, 30).map((def, index) => ({
      uid: `clue-test-${attempt}-${index}`,
      def,
      x: index % 10,
      y: Math.floor(index / 10),
      knowledge: { quality: false, outline: false, category: false, full: false },
    }))
    const first = drawAuctioneerClue(items, 1, 'shell', Math.random, [])
    const afterFirst = applyClueToItems(items, first)
    const second = drawAuctioneerClue(afterFirst, 3, 'shell', Math.random, [first])
    if (second.type === first.type) duplicateType = { first, second }
    if (second.text === first.text) duplicateText = { first, second }
  }

  check('auctioneer clue types are unique within one game', duplicateType === null, JSON.stringify(duplicateType))
  check('auctioneer clue text is unique within one game', duplicateText === null, JSON.stringify(duplicateText))
} catch (error) {
  console.error('CLUE UNIQUENESS ERROR:', error)
  process.exitCode = 1
} finally {
  await server.close()
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
