import REAL_GAME_DATA from '../gavel-server/real-game-data.mjs'

REAL_GAME_DATA.ITEMS.push({
  id: 'item-new-custom-test',
  name: '自定义测试藏品',
  quality: 'white',
  category: '异象',
  price: 69,
  w: 5,
  h: 5,
  cells: 25,
  shape: '5x5',
  enabled: true,
})

const { generateRealBox, validateRealBox } = await import('../gavel-server/real-box.mjs')

function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

let customBoxes = 0
const totalBoxes = 500
for (let seed = 1; seed <= totalBoxes; seed += 1) {
  const box = generateRealBox({ venue: 'shell', rng: seededRandom(seed) })
  const validation = validateRealBox(box)
  if (!validation.ok) throw new Error(`box validation failed for seed ${seed}: ${validation.errors.join('; ')}`)
  if (box.items.some((item) => item.def.id === 'item-new-custom-test')) customBoxes += 1
}

if (customBoxes === 0 || customBoxes === totalBoxes) {
  throw new Error(`custom item weighting invalid: ${customBoxes}/${totalBoxes}`)
}

console.log(`PASS | custom item appears naturally in ${customBoxes}/${totalBoxes} generated boxes`)
