// 展柜 15×8 摆放 + 仅红色入展 + 特殊红区分 的单测
import { createPinia, setActivePinia } from 'pinia'
import { useRealPlayerStore } from '../src/stores/realPlayerStore'
import { EXHIBITION_COLS, EXHIBITION_ROWS } from '../src/data/realConfig'
import type { OwnedItem } from '../src/types-save'
import type { SettlementOutcome } from '../src/types-game'

const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { memory.set(key, value) },
  removeItem: (key: string) => { memory.delete(key) },
  clear: () => memory.clear(),
  key: (index: number) => [...memory.keys()][index] ?? null,
  get length() { return memory.size },
} as Storage

const results: Array<{ id: string; ok: boolean; detail?: string }> = []
function check(id: string, ok: boolean, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

setActivePinia(createPinia())
const player = useRealPlayerStore()

function makeItem(uidValue: string, quality: OwnedItem['quality'], w = 1, h = 1): OwnedItem {
  return {
    uid: uidValue,
    itemId: uidValue,
    name: `${quality}-${uidValue}`,
    quality,
    category: '古董',
    price: 1_000_000,
    shape: `${w}x${h}`,
    w,
    h,
    cells: w * h,
    obtainedAt: Date.now(),
    source: 'single',
  }
}

const red2 = makeItem('red-2x2', 'red', 2, 2)
const red1 = makeItem('red-1x1', 'red', 1, 1)
const special = makeItem('special-1x1', 'red_special', 1, 1)
const gold = makeItem('gold-1x1', 'gold', 1, 1)
player.data.player.inventory = [red2, red1, special, gold]

check('case size constants = 15x8', EXHIBITION_COLS === 15 && EXHIBITION_ROWS === 8)
check('non-red cannot auto exhibit', player.exhibitItem('gold-1x1').ok === false, player.exhibitItem('gold-1x1').message)
check('non-red cannot be placed at coords', player.exhibitItemAt('gold-1x1', 0, 0).ok === false)

const auto = player.exhibitItem('red-2x2')
check('red auto exhibit ok', auto.ok === true, auto.message)
check('red auto position assigned', typeof player.exhibition[0]?.x === 'number' && typeof player.exhibition[0]?.y === 'number', JSON.stringify(player.exhibition[0]))
check('out of bounds rejected', player.exhibitItemAt('red-1x1', EXHIBITION_COLS, 0).ok === false)
check('overlap rejected', player.exhibitItemAt('red-1x1', 0, 0).ok === false)
const placed = player.exhibitItemAt('red-1x1', 5, 5)
check('red placed at free coords', placed.ok === true && player.exhibition.some((item) => item.uid === 'red-1x1' && item.x === 5 && item.y === 5), placed.message)
check('move within case ok', player.moveExhibitionItem('red-1x1', 6, 5).ok === true)
check('move overlap rejected', player.moveExhibitionItem('red-1x1', 0, 0).ok === false)

const specialPlaced = player.exhibitItemAt('special-1x1', 10, 0)
check('special red can be placed', specialPlaced.ok === true, specialPlaced.message)
check('special red quality retained', player.exhibition.find((item) => item.uid === 'special-1x1')?.quality === 'red_special')

player.takeFromExhibition('red-1x1')
const returned = player.inventory.find((item) => item.uid === 'red-1x1')
check('take back clears coords', Boolean(returned) && returned?.x === undefined && returned?.y === undefined)

// 结算：红色入展柜、非红色入库存
const outcome = {
  venue: 'shell',
  box: {
    venue: 'shell', boxType: '测试箱', rows: 5, items: [],
    totalCells: 10, realTotal: 9_000_000, doubling: { purple: false, gold: false },
    specialRule: null, shining: false,
  },
  items: [
    { uid: 'box-red', def: { id: 'ir', name: '结算红', quality: 'red', category: '古董', price: 3_000_000, shape: '1x1', w: 1, h: 1, cells: 1 }, x: 0, y: 0, knowledge: { quality: true, outline: true, full: true } },
    { uid: 'box-gold', def: { id: 'ig', name: '结算金', quality: 'gold', category: '古董', price: 2_000_000, shape: '1x1', w: 1, h: 1, cells: 1 }, x: 1, y: 0, knowledge: { quality: true, outline: true, full: true } },
    { uid: 'box-special', def: { id: 'is', name: '结算特殊红', quality: 'red_special', category: '古董', price: 4_000_000, shape: '1x1', w: 1, h: 1, cells: 1 }, x: 2, y: 0, knowledge: { quality: true, outline: true, full: true } },
  ],
  result: 'sold',
  winnerIsPlayer: true,
  finalPrice: 5_000_000,
  realTotal: 9_000_000,
  playerProfit: 4_000_000,
  dividend: 0,
  entryFee: 0,
  winnerName: '你',
  finalPriceValue: 5_000_000,
} as unknown as SettlementOutcome

player.settleAuction(outcome, [false, false, false])
const redInCase = player.exhibition.find((item) => item.name === '结算红')
const specialInCase = player.exhibition.find((item) => item.name === '结算特殊红')
const goldInInventory = player.inventory.find((item) => item.name === '结算金')
check('settlement: red -> display case with coords', Boolean(redInCase) && typeof redInCase?.x === 'number')
check('settlement: special red -> display case with coords', Boolean(specialInCase) && typeof specialInCase?.x === 'number')
check('settlement: non-red -> inventory', Boolean(goldInInventory))

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
