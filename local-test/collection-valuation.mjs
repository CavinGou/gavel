import { createServer } from '../instant-auction/node_modules/vite/dist/node/index.js'

const root = new URL('../instant-auction/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
})

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

try {
  const {
    estimateCollectionItem,
    estimateCollectionValue,
    getQualityOnlyShapes,
  } = await server.ssrLoadModule('/src/services/collectionValuation.ts')
  const { realGameData } = await server.ssrLoadModule('/src/data/realGameData.ts')
  const noDoubling = { purple: false, gold: false }
  const minimumFor = (predicate, doubling = noDoubling) => Math.min(
    ...realGameData.ITEMS
      .filter(predicate)
      .map((item) => (doubling.purple && item.quality === 'purple') || (doubling.gold && item.quality === 'gold') ? item.price * 2 : item.price),
  )

  const fullItem = {
    uid: 'full',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    knowledge: { quality: true, outline: true, category: true, full: true },
    quality: 'purple',
    qualityLabel: '紫色',
    color: '#b58aff',
    name: '测试藏品',
    category: '古董',
    price: 12345,
  }
  check('full item uses exact revealed value', estimateCollectionItem(fullItem, noDoubling).value === 12345)

  const outlineItem = {
    ...fullItem,
    uid: 'outline',
    w: 2,
    h: 3,
    knowledge: { quality: false, outline: true, category: false, full: false },
    quality: null,
    category: null,
    name: null,
    price: null,
  }
  const outlineExpected = minimumFor((item) => item.w === 2 && item.h === 3)
  check('outline-only uses minimum matching shape price', estimateCollectionItem(outlineItem, noDoubling).value === outlineExpected, `${outlineExpected}`)

  const categoryItem = {
    ...outlineItem,
    uid: 'category',
    w: 1,
    h: 1,
    knowledge: { quality: false, outline: false, category: true, full: false },
    category: '科技',
  }
  const categoryExpected = minimumFor((item) => item.category === '科技')
  check('category-only uses minimum matching category price', estimateCollectionItem(categoryItem, noDoubling).value === categoryExpected, `${categoryExpected}`)

  const categoryOutlineItem = {
    ...categoryItem,
    uid: 'category-outline',
    w: 2,
    h: 2,
    knowledge: { quality: false, outline: true, category: true, full: false },
  }
  const categoryOutlineExpected = minimumFor((item) => item.category === '科技' && item.w === 2 && item.h === 2)
  check('category + outline intersects both dimensions', estimateCollectionItem(categoryOutlineItem, noDoubling).value === categoryOutlineExpected, `${categoryOutlineExpected}`)

  const qualityOutlineItem = {
    ...outlineItem,
    uid: 'quality-outline',
    w: 2,
    h: 2,
    knowledge: { quality: true, outline: true, category: false, full: false },
    quality: 'purple',
  }
  const doubling = { purple: true, gold: false }
  const qualityOutlineExpected = minimumFor((item) => item.quality === 'purple' && item.w === 2 && item.h === 2, doubling)
  check('quality + outline honors purple doubling', estimateCollectionItem(qualityOutlineItem, doubling).value === qualityOutlineExpected, `${qualityOutlineExpected}`)

  const qualityOnlyItem = {
    ...outlineItem,
    uid: 'quality-only',
    x: 0,
    y: 0,
    knowledge: { quality: true, outline: false, category: false, full: false },
    quality: 'red',
    markerX: 0,
    markerY: 0,
  }
  qualityOnlyItem.knowledge.markerX = 0
  qualityOnlyItem.knowledge.markerY = 0

  const blocker = (uid, x, y, w, h) => ({
    ...outlineItem,
    uid,
    x,
    y,
    w,
    h,
    knowledge: { quality: false, outline: true, category: false, full: false },
  })
  const board = [
    qualityOnlyItem,
    blocker('block-row', 0, 2, 10, 1),
    blocker('block-col', 2, 0, 1, 3),
  ]
  const qualityOnlyExpected = minimumFor(
    (item) => item.quality === 'red' && ['1x1', '1x2', '2x1', '2x2'].includes(`${item.w}x${item.h}`),
  )
  const qualityOnly = estimateCollectionItem(qualityOnlyItem, noDoubling, board, 3)
  check('quality-only uses every shape fitting its maximum free block', qualityOnly.value === qualityOnlyExpected, `${qualityOnlyExpected}`)

  const redA = {
    ...qualityOnlyItem,
    uid: 'red-a',
    x: 0,
    y: 0,
  }
  redA.knowledge = { quality: true, outline: false, category: false, full: false, markerX: 0, markerY: 0 }
  const redB = {
    ...qualityOnlyItem,
    uid: 'red-b',
    x: 1,
    y: 0,
  }
  redB.knowledge = { quality: true, outline: false, category: false, full: false, markerX: 1, markerY: 0 }
  const adjacentRedPair = [redA, redB]
  const shapesA5 = [...getQualityOnlyShapes(redA, adjacentRedPair, 5)]
  const shapesB5 = new Set(getQualityOnlyShapes(redB, adjacentRedPair, 5))
  check(
    'adjacent red A at row1 col1 allows every 1x1 through 1x5',
    shapesA5.length === 5 && [...Array(5)].every((_, index) => shapesA5.includes(`1x${index + 1}`)),
    JSON.stringify(shapesA5),
  )
  check(
    'adjacent red B at row1 col2 allows 1x5 and the full 9x5 block',
    shapesB5.size === 45 && shapesB5.has('1x5') && shapesB5.has('5x1') && shapesB5.has('9x5'),
    `count=${shapesB5.size}`,
  )
  const shapesA25 = new Set(getQualityOnlyShapes(redA, adjacentRedPair, 25))
  const shapesB25 = new Set(getQualityOnlyShapes(redB, adjacentRedPair, 25))
  check(
    'full 25-row box keeps 1x5 for both adjacent red markers',
    shapesA25.has('1x5') && shapesA25.has('1x25') && shapesB25.has('1x5') && shapesB25.has('9x25'),
    JSON.stringify({ a: shapesA25.size, b: shapesB25.size }),
  )

  const total = estimateCollectionValue([fullItem, outlineItem, categoryItem, categoryOutlineItem], noDoubling, 25)
  check('collection valuation sums item estimates', total === 12345 + outlineExpected + categoryExpected + categoryOutlineExpected, `${total}`)
} finally {
  await server.close()
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
