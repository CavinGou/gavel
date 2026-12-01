// 真实数据版单人竞拍状态机（Phase A）
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  AuctionState, BidTable, BoxState, ClueCard, PlacedItem, SettlementOutcome, VenueKey,
} from '../types-game'
import { generateBox, validateGeneratedBox } from '../services/boxGenerator'
import {
  applyCharacterSkillWithTrigger, applyClueToItems, applyInstrument, drawAuctioneerClue,
  resetCharacterSkillMemory,
} from '../services/revealEngine'
import {
  boxActualValue, buildSettlement, createBots, decideBotBid, resolveRound, validatePlayerBid,
} from '../services/realAuctionEngine'
import {
  GAME_RULES, REAL_VENUES, getCharacterByIndex, getInstrumentByName, getInstrumentGroupByName,
} from '../data/realConfig'
import { useRealPlayerStore } from './realPlayerStore'
import { isDarkRule } from '../services/darkRule'

function pricedItemsForReveal(items: PlacedItem[], doubling: BoxState['doubling']): PlacedItem[] {
  return items.map((item) => ({
    ...item,
    def: {
      ...item.def,
      price: (doubling.purple && item.def.quality === 'purple')
        || (doubling.gold && item.def.quality === 'gold')
        ? item.def.price * 2
        : item.def.price,
    },
  }))
}

function mergeKnowledgeFromReveal(source: PlacedItem[], revealed: PlacedItem[]): PlacedItem[] {
  const knowledgeByUid = new Map(revealed.map((item) => [item.uid, item.knowledge]))
  return source.map((item) => ({
    ...item,
    knowledge: knowledgeByUid.get(item.uid) ?? item.knowledge,
  }))
}

function previousPlayerBidWasHighest(state: AuctionState, roundNumber: number): boolean {
  if (roundNumber <= 1) return false
  const previous = state.rounds.find((record) => record.round === roundNumber - 1)
  const ownBid = previous?.bids?.player
  if (typeof ownBid !== 'number' || !Number.isFinite(ownBid) || ownBid < 0) return false
  const amounts = Object.values(previous?.bids ?? {})
    .filter((amount): amount is number => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0)
  return amounts.length > 0 && ownBid === Math.max(...amounts)
}

export interface BotView {
  id: string
  name: string
  bid: number | null
  active: boolean
  isPlayer?: boolean
}

export const useRealAuctionStore = defineStore('realAuction', () => {
  const state = ref<AuctionState | null>(null)
  const outcome = ref<SettlementOutcome | null>(null)
  const settled = ref(false)
  const error = ref('')
  const usedInstrumentThisRound = ref(false)
  const roundClue = ref<ClueCard | null>(null)

  const player = useRealPlayerStore()

  const box = computed<BoxState | null>(() => state.value?.box ?? null)
  const round = computed(() => state.value?.round ?? 0)
  const venue = computed(() => (state.value ? REAL_VENUES[state.value.venue] : null))
  const character = computed(() => (state.value ? getCharacterByIndex(state.value.characterIndex) : null))
  const instrumentGroup = computed(() => (state.value?.instrumentGroup ? getInstrumentGroupByName(state.value.instrumentGroup) : null))
  const availableInstruments = computed(() => state.value?.availableInstruments ?? [])
  const currentBids = computed<BidTable>(() => state.value?.currentBids ?? {})
  const playerBid = computed<number | null>(() => currentBids.value.player ?? null)
  const canAct = computed(() => Boolean(state.value && state.value.result === 'pending' && !settled.value))
  const isPlayerEligibleForOvertime = computed(() => Boolean(
    state.value && (state.value.overtimeEligible === null || state.value.overtimeEligible.includes('player')),
  ))
  const isOvertime = computed(() => round.value === GAME_RULES.overtimeRound)
  const darkBids = computed(() => isDarkRule(state.value?.box.specialRule))
  const highestBid = computed(() => {
    const amounts = Object.values(currentBids.value).filter((amount): amount is number => typeof amount === 'number' && amount > 0)
    return amounts.length ? Math.max(...amounts) : 0
  })
  const bidFloor = computed(() => {
    if (!state.value) return 0
    if (isOvertime.value) {
      const round5 = state.value.rounds.find((record) => record.round === 5)
      return Math.max(0, round5?.bids?.player ?? 0)
    }
    return 0
  })

  const seats = computed<BotView[]>(() => {
    if (!state.value) return []
    return [
      { id: 'player', name: state.value.playerName, bid: playerBid.value, active: true, isPlayer: true },
      ...state.value.bots.map((bot) => ({ id: bot.id, name: bot.name, bid: currentBids.value[bot.id] ?? null, active: bot.active })),
    ]
  })

  const totalCells = computed(() => state.value?.box.totalCells ?? 0)
  const realTotal = computed(() => (state.value ? boxActualValue(state.value.box) : 0))

  function log(message: string): void {
    state.value?.logs.push(message)
  }

  function resetState(): void {
    state.value = null
    outcome.value = null
    settled.value = false
    error.value = ''
    usedInstrumentThisRound.value = false
    roundClue.value = null
  }

  /** 开始新一局（入场费已由 VenueSelect 扣除） */
  function startGame(gameVenue: VenueKey, characterIndex: number, instrumentGroupName: string): boolean {
    resetCharacterSkillMemory()
    const generated = generateBox({ venue: gameVenue })
    const validation = validateGeneratedBox(generated)
    if (!validation.ok) {
      error.value = `箱子生成异常：${validation.errors.join('；')}`
      return false
    }
    const items: PlacedItem[] = generated.items.map((entry) => ({
      uid: entry.uid,
      def: entry.def,
      x: entry.x,
      y: entry.y,
      knowledge: { quality: false, outline: false, category: false, full: false },
    }))
    const boxState: BoxState = {
      venue: generated.venue,
      boxType: generated.boxType,
      rows: generated.rows,
      items,
      totalCells: generated.totalCells,
      realTotal: generated.realTotal,
      doubling: generated.doubling,
      specialRule: generated.specialRule,
      shining: generated.shining,
    }
    const config = REAL_VENUES[gameVenue]
    state.value = {
      venue: gameVenue,
      box: boxState,
      characterIndex,
      instrumentGroup: instrumentGroupName,
      availableInstruments: [...(getInstrumentGroupByName(instrumentGroupName)?.instruments ?? [])],
      usedInstruments: [],
      playerName: '你',
      bots: createBots(boxActualValue(boxState)),
      round: 1,
      currentBids: {},
      overtimeEligible: null,
      rounds: [],
      clues: [],
      logs: [],
      result: 'pending',
      winnerId: null,
      finalPrice: null,
      buyoutTriggered: false,
    }
    outcome.value = null
    settled.value = false
    error.value = ''
    log(`【${config.name}】${boxState.boxType}：共 ${boxState.items.length} 件藏品，占 ${boxState.totalCells} 格。`)
    const selectedCharacter = getCharacterByIndex(characterIndex)
    if (selectedCharacter) log(`你选择了角色「${selectedCharacter.name}」，技能「${selectedCharacter.skill}」。`)
    if (instrumentGroupName) log(`携带仪器组「${instrumentGroupName}」。`)
    if (boxState.doubling.purple) log('本局【紫翻倍】：所有紫色藏品价值 ×2。')
    if (boxState.doubling.gold) log('本局【金翻倍】：所有金色藏品价值 ×2。')
    if (boxState.shining) log('本局【闪耀之心】：所有 1x1 藏品化为珠宝类。')
    if (boxState.specialRule) log(`本局特殊规则：${boxState.specialRule}。`)
    beginRound(1)
    return true
  }

  function beginRound(roundNumber: number): void {
    if (!state.value) return
    state.value.round = roundNumber
    state.value.currentBids = {}
    state.value.rounds.push({ round: roundNumber, bids: {}, clue: null })
    usedInstrumentThisRound.value = false
    roundClue.value = null

    // 角色技能（每回合触发）
    const selectedCharacter = getCharacterByIndex(state.value.characterIndex)
    if (selectedCharacter) {
      let currentItems = state.value.box.items
      for (const skill of selectedCharacter.skills) {
        const result = applyCharacterSkillWithTrigger(
          pricedItemsForReveal(currentItems, state.value.box.doubling),
          skill,
          roundNumber,
          undefined,
          {
            previousBidWasHighest: previousPlayerBidWasHighest(state.value, roundNumber),
          },
        )
        if (result.triggered) {
          currentItems = mergeKnowledgeFromReveal(currentItems, result.items)
          if (result.message) log(result.message)
        }
      }
      state.value.box.items = currentItems
    }

    // 拍卖师情报：第 1、3 回合
    if (GAME_RULES.clueRounds.includes(roundNumber)) {
      const clue = drawAuctioneerClue(
        pricedItemsForReveal(state.value.box.items, state.value.box.doubling),
        roundNumber,
        state.value.venue,
        undefined,
        state.value.clues,
      )
      state.value.box.items = applyClueToItems(state.value.box.items, clue)
      roundClue.value = clue
      state.value.clues.push(clue)
      state.value.rounds[state.value.rounds.length - 1].clue = clue
      log(`【拍卖师情报】${clue.text}`)
    }

    if (roundNumber === GAME_RULES.overtimeRound) {
      log('第 6 回合加赛：仅第 5 回合并列者可出价，且不得低于各自第 5 回合出价；其余玩家观战。')
      if (!isPlayerEligibleForOvertime.value) {
        log('你未在第 5 回合并列领先，进入观战，机器人将完成加赛结算。')
        // 玩家无资格：直接让机器人出价并结算
        void resolveAfterBids({ player: null })
      }
    }
  }

  /** 玩家提交本回合出价 */
  function placePlayerBid(amount: number): boolean {
    if (!state.value || !canAct.value) return false
    if (isOvertime.value && !isPlayerEligibleForOvertime.value) {
      error.value = '第 6 回合加赛仅限第 5 回合并列领先者。'
      return false
    }
    const errorText = validatePlayerBid(state.value, amount)
    if (errorText) {
      error.value = errorText
      return false
    }
    error.value = ''
    state.value.currentBids.player = Math.round(amount)
    log(`你出价 ${Math.round(amount).toLocaleString('en-US')}。`)
    void resolveAfterBids({})
    return true
  }

  function playerPass(): void {
    if (!state.value || !canAct.value) return
    state.value.currentBids.player = null
    log('你选择了弃权。')
    void resolveAfterBids({})
  }

  function useInstrument(instrumentName: string): boolean {
    if (!state.value || !canAct.value) return false
    if (usedInstrumentThisRound.value) {
      error.value = '本回合已经使用过仪器，每回合只能使用一个。'
      return false
    }
    if (!state.value.availableInstruments.includes(instrumentName)) {
      error.value = '该仪器不在本局携带的仪器组中，或已经使用过。'
      return false
    }
    const instrument = getInstrumentByName(instrumentName)
    if (!instrument) {
      error.value = '未知仪器。'
      return false
    }
    const result = applyInstrument(
      pricedItemsForReveal(state.value.box.items, state.value.box.doubling),
      instrument,
    )
    state.value.box.items = mergeKnowledgeFromReveal(state.value.box.items, result.items)
    state.value.availableInstruments = state.value.availableInstruments.filter((name) => name !== instrumentName)
    state.value.usedInstruments.push(instrumentName)
    usedInstrumentThisRound.value = true
    log(result.message)
    return true
  }

  async function resolveAfterBids(overrides: { player?: number | null }): Promise<void> {
    if (!state.value || state.value.result !== 'pending') return
    const current = state.value
    if (overrides.player !== undefined) current.currentBids.player = overrides.player

    // 机器人出价
    for (const bot of current.bots) {
      if (!bot.active) continue
      let overtimeFloor: number | null = null
      if (current.round === GAME_RULES.overtimeRound) {
        if (!(current.overtimeEligible ?? []).includes(bot.id)) {
          current.currentBids[bot.id] = null
          continue
        }
        const round5 = current.rounds.find((record) => record.round === 5)
        overtimeFloor = round5?.bids?.[bot.id] ?? bot.lastBid ?? null
      }
      const bid = decideBotBid(bot, current.round, { overtimeFloor })
      current.currentBids[bot.id] = bid
      if (bid === null) bot.active = false
      else bot.lastBid = bid
    }

    const roundRecord = current.rounds[current.rounds.length - 1]
    if (roundRecord) roundRecord.bids = { ...current.currentBids }

    const resolution = resolveRound(current.round, current.currentBids, {
      overtimeEligible: current.overtimeEligible,
    })
    const dark = isDarkRule(current.box.specialRule)
    if (dark && resolution.kind === 'continue') {
      log(`第 ${current.round} 回合结束（天黑了：无法看到他人出价金额，仅显示出价名次）。`)
    } else if (dark && resolution.kind === 'overtime') {
      log('第 5 回合最高价出现并列（天黑了：金额不可见），进入第 6 回合加赛。')
    } else {
      log(resolution.message)
    }

    if (resolution.kind === 'continue') {
      beginRound(current.round + 1)
      return
    }

    if (resolution.kind === 'overtime') {
      current.overtimeEligible = resolution.overtimeEligible ?? null
      beginRound(GAME_RULES.overtimeRound)
      return
    }

    // 成交或流拍
    current.result = resolution.kind === 'void' ? 'void' : 'sold'
    current.winnerId = resolution.winnerId
    current.finalPrice = resolution.finalPrice
    current.buyoutTriggered = resolution.kind === 'buyout'
    const config = REAL_VENUES[current.venue]
    const botNames: Record<string, string> = {}
    for (const bot of current.bots) botNames[bot.id] = bot.name
    outcome.value = buildSettlement(current, {
      winnerId: current.winnerId,
      finalPrice: current.finalPrice,
      result: current.result === 'void' ? 'void' : 'sold',
      entryFee: config.entryFee,
      playerName: current.playerName,
      botNames,
    })
    log(
      current.result === 'void'
        ? '本场作废，无人获得藏品。'
        : `成交：${outcome.value.winnerName} 以 ${(current.finalPrice ?? 0).toLocaleString('en-US')} 获得全部藏品。`,
    )
  }

  /** 结算页确认：sellFlags 与 outcome.items 对齐 */
  function confirmSettlement(sellFlags: boolean[]): void {
    if (!outcome.value || settled.value) return
    player.settleAuction(outcome.value, sellFlags)
    settled.value = true
  }

  function clearError(): void {
    error.value = ''
  }

  return {
    state,
    outcome,
    settled,
    error,
    roundClue,
    box,
    round,
    venue,
    character,
    instrumentGroup,
    availableInstruments,
    usedInstrumentThisRound,
    currentBids,
    playerBid,
    canAct,
    isOvertime,
    isPlayerEligibleForOvertime,
    darkBids,
    highestBid,
    bidFloor,
    seats,
    totalCells,
    realTotal,
    startGame,
    placePlayerBid,
    playerPass,
    useInstrument,
    confirmSettlement,
    resetState,
    clearError,
  }
})
