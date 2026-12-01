import { createServer } from '../instant-auction/node_modules/vite/dist/node/index.js'
import { applyInstrumentToKnowledge } from '../gavel-server/real-reveal.mjs'
import REAL from '../gavel-server/real-game-data.mjs'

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

const knownDef = REAL.ITEMS[0]
const unknownDef = REAL.ITEMS[1]
const makeItems = () => [
  {
    uid: 'known-item',
    def: knownDef,
    x: 0,
    y: 0,
    knowledge: { quality: true, outline: true, category: true, full: true },
  },
  {
    uid: 'unknown-item',
    def: unknownDef,
    x: knownDef.w,
    y: 0,
    knowledge: { quality: false, outline: false, category: false, full: false },
  },
]

try {
  const { applyInstrument } = await server.ssrLoadModule('/src/services/revealEngine.ts')
  const instrument = REAL.INSTRUMENTS.find((entry) => entry.name === '微型鉴定仪器')

  const frontendResult = applyInstrument(makeItems(), instrument, () => 0.9)
  check(
    'single-player random instrument can hit an already-known item',
    frontendResult.message.includes(knownDef.name) && frontendResult.items[1].knowledge.full === false,
    frontendResult.message,
  )

  const serverResult = applyInstrumentToKnowledge(
    makeItems(),
    {},
    '微型鉴定仪器',
    () => 0.9,
  )
  check(
    'multiplayer random instrument can hit an already-known item',
    serverResult.message.includes(knownDef.name) && serverResult.knowledge['unknown-item']?.full !== true,
    serverResult.message,
  )

  const supremeInstrument = REAL.INSTRUMENTS.find((entry) => entry.name === '至尊鉴定仪器')
  const topDef = REAL.ITEMS.find((entry) => entry.quality === 'red_special')
  const lowerDef = REAL.ITEMS.find((entry) => entry.quality === 'red')
  const supremeItems = [
    {
      uid: 'supreme-top-partial',
      def: topDef,
      x: 0,
      y: 0,
      knowledge: { quality: true, outline: false, category: false, full: false },
    },
    {
      uid: 'supreme-lower-unknown',
      def: lowerDef,
      x: 1,
      y: 0,
      knowledge: { quality: false, outline: false, category: false, full: false },
    },
  ]
  const supremeFrontend = applyInstrument(supremeItems, supremeInstrument, () => 0)
  check(
    'single-player supreme appraisal skips partially known highest-quality item',
    supremeFrontend.items[0].knowledge.full === false && supremeFrontend.items[1].knowledge.full === true,
    supremeFrontend.message,
  )

  const supremeServer = applyInstrumentToKnowledge(
    supremeItems,
    {
      'supreme-top-partial': { quality: true, outline: false, category: false, full: false },
      'supreme-lower-unknown': { quality: false, outline: false, category: false, full: false },
    },
    '至尊鉴定仪器',
    () => 0,
  )
  check(
    'multiplayer supreme appraisal skips partially known highest-quality item',
    !supremeServer.knowledge['supreme-top-partial']?.full
      && supremeServer.knowledge['supreme-lower-unknown']?.full === true,
    supremeServer.message,
  )

  const supremeItemsCategoryOnly = [
    {
      uid: 'supreme-top-category-only',
      def: topDef,
      x: 0,
      y: 0,
      knowledge: { quality: false, outline: false, category: true, full: false },
    },
    {
      uid: 'supreme-lower-unknown-2',
      def: lowerDef,
      x: 1,
      y: 0,
      knowledge: { quality: false, outline: false, category: false, full: false },
    },
  ]
  const supremeCategoryFrontend = applyInstrument(supremeItemsCategoryOnly, supremeInstrument, () => 0)
  check(
    'single-player supreme appraisal treats category-only as still unknown',
    supremeCategoryFrontend.items[0].knowledge.full === true
      && supremeCategoryFrontend.items[1].knowledge.full === false,
    supremeCategoryFrontend.message,
  )

  const supremeCategoryServer = applyInstrumentToKnowledge(
    supremeItemsCategoryOnly,
    {
      'supreme-top-category-only': { quality: false, outline: false, category: true, full: false },
      'supreme-lower-unknown-2': { quality: false, outline: false, category: false, full: false },
    },
    '至尊鉴定仪器',
    () => 0,
  )
  check(
    'multiplayer supreme appraisal treats category-only as still unknown',
    supremeCategoryServer.knowledge['supreme-top-category-only']?.full === true
      && !supremeCategoryServer.knowledge['supreme-lower-unknown-2']?.full,
    supremeCategoryServer.message,
  )
} catch (error) {
  console.error('INSTRUMENT TARGETING ERROR:', error)
  process.exitCode = 1
} finally {
  await server.close()
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
