import { readFileSync } from 'node:fs'
import REAL_GAME_DATA from '../../backend/real-game-data.mjs'

function readDataTable(path) {
  const payload = JSON.parse(readFileSync(path, 'utf8'))
  return payload?.[0]?.Rows ?? {}
}

function normalize(text) {
  return String(text || '').replace(/\r\n/g, '\n').trim()
}

const characterRows = readDataTable('.local/analysis/nte/DT_BidKingCharacter.json')
const instrumentRows = readDataTable('.local/analysis/nte/DT_BidKingItem.json')

const officialCharacters = new Map()
for (const row of Object.values(characterRows)) {
  const name = normalize(row?.Name?.SourceString)
  const effect = normalize(row?.SkillDesc?.SourceString)
  if (name && effect) officialCharacters.set(name, effect)
}

const officialInstruments = new Map()
for (const row of Object.values(instrumentRows)) {
  const name = normalize(row?.ItemName?.SourceString ?? row?.ItemName)
  const effect = normalize(row?.ItemDesc?.SourceString ?? row?.ItemDesc)
  if (name && effect) officialInstruments.set(name, effect)
}

const characterMismatches = []
for (const character of REAL_GAME_DATA.CHARACTERS) {
  const official = officialCharacters.get(character.name)
  if (!official) characterMismatches.push(`${character.name}: 官方表缺少角色`)
  else if (normalize(character.effect) !== official) {
    characterMismatches.push(`${character.name}: 角色效果原文不一致`)
  }
}

const instrumentMismatches = []
for (const instrument of REAL_GAME_DATA.INSTRUMENTS) {
  const official = officialInstruments.get(instrument.name)
  if (!official) instrumentMismatches.push(`${instrument.name}: 官方表缺少仪器`)
  else if (normalize(instrument.effect) !== official) {
    instrumentMismatches.push(`${instrument.name}: 仪器效果原文不一致`)
  }
}

if (characterMismatches.length || instrumentMismatches.length) {
  throw new Error(JSON.stringify({ characterMismatches, instrumentMismatches }, null, 2))
}

console.log(
  `PASS | official effect parity: ${REAL_GAME_DATA.CHARACTERS.length} characters, `
  + `${REAL_GAME_DATA.INSTRUMENTS.length} instruments`,
)
