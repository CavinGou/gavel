// 官方 UI 素材映射（自动生成，勿手改）
// 来源：NTE 官方资源（UI/Bid/MainBGImage、UI_Icon/AvatarImage、UI/Bid/ItemIcon），已转 1600/608/200/100 WebP。
// 生成脚本：.local/analysis/build_official_art.py
import realGameData from './realGameData'

export const HOME_BG_FILE = 'images/bg-main.webp'

export const VENUE_ART: Record<string, string> = {
  shell: 'images/venues/shell.webp',
  coral: 'images/venues/coral.webp',
  pearl: 'images/venues/pearl.webp',
}

export const CHARACTER_AVATAR_BY_NAME: Record<string, string> = {
  "九原": "images/characters/player_104.webp",
  "哈尼娅": "images/characters/player_020.webp",
  "哈索尔": "images/characters/player_012.webp",
  "埃德嘉": "images/characters/player_021.webp",
  "小吱": "images/characters/player_073.webp",
  "曳尔沐": "images/characters/200_Fashion_1090_0.webp",
  "浔": "images/characters/player_013.webp",
  "达芙蒂尔": "images/characters/player_005.webp",
  "阿德勒": "images/characters/player_015.webp",
  "黑羽": "images/characters/player_012heiyu.webp",
}

export const INSTRUMENT_ICON_BY_NAME: Record<string, string> = {
  "中型品鉴仪器": "images/instruments/Item_Rarity_3_100.webp",
  "中型尺寸仪器": "images/instruments/Item_OutLine_3_100.webp",
  "中型鉴定仪器": "images/instruments/Item_Inspection_3_100.webp",
  "九格均价仪器": "images/instruments/Item_GridAveragePrice_4_100.webp",
  "二格均价仪器": "images/instruments/Item_GridAveragePrice_2_100.webp",
  "六格均价仪器": "images/instruments/Item_GridAveragePrice_3_100.webp",
  "单格均价仪器": "images/instruments/Item_GridAveragePrice_1_100.webp",
  "古董品鉴仪器": "images/instruments/Item_KindInspection_1_100.webp",
  "大型品鉴仪器": "images/instruments/Item_Rarity_4_100.webp",
  "大型尺寸仪器": "images/instruments/Item_OutLine_4_100.webp",
  "大型鉴定仪器": "images/instruments/Item_Inspection_4_100.webp",
  "宝石品鉴仪器": "images/instruments/Item_KindInspection_2_100.webp",
  "小型品鉴仪器": "images/instruments/Item_Rarity_2_100.webp",
  "小型尺寸仪器": "images/instruments/Item_OutLine_2_100.webp",
  "小型鉴定仪器": "images/instruments/Item_Inspection_2_100.webp",
  "异象品鉴仪器": "images/instruments/Item_KindInspection_6_100.webp",
  "微型品鉴仪器": "images/instruments/Item_Rarity_1_100.webp",
  "微型尺寸仪器": "images/instruments/Item_OutLine_1_100.webp",
  "微型鉴定仪器": "images/instruments/Item_Inspection_1_100.webp",
  "日用品鉴仪器": "images/instruments/Item_KindInspection_5_100.webp",
  "特殊估值仪器": "images/instruments/Item_HugePrice_100.webp",
  "特殊品鉴仪器": "images/instruments/Item_HugeRarity_100.webp",
  "特殊尺寸仪器": "images/instruments/Item_HugeOutline_100.webp",
  "特殊鉴定仪器": "images/instruments/Item_HugeLook_100.webp",
  "科技品鉴仪器": "images/instruments/Item_KindInspection_3_100.webp",
  "紫品估值仪器": "images/instruments/Item_RarityAllPrice_3_100.webp",
  "紫品占格仪器": "images/instruments/Item_RarityGridNum_3_100.webp",
  "紫品均价仪器": "images/instruments/Item_RarityAveragePrice_3_100.webp",
  "紫品计数仪器": "images/instruments/Item_RarityNum_3_100.webp",
  "红品估值仪器": "images/instruments/Item_RarityAllPrice_5_100.webp",
  "红品占格仪器": "images/instruments/Item_RarityGridNum_5_100.webp",
  "红品均价仪器": "images/instruments/Item_RarityAveragePrice_5_100.webp",
  "红品计数仪器": "images/instruments/Item_RarityNum_5_100.webp",
  "绿品估值仪器": "images/instruments/Item_RarityAllPrice_1_100.webp",
  "绿品占格仪器": "images/instruments/Item_RarityGridNum_1_100.webp",
  "绿品均价仪器": "images/instruments/Item_RarityAveragePrice_1_100.webp",
  "绿品计数仪器": "images/instruments/Item_RarityNum_1_100.webp",
  "至尊鉴定仪器": "images/instruments/Item_BestInspection_100.webp",
  "蓝品估值仪器": "images/instruments/Item_RarityAllPrice_2_100.webp",
  "蓝品占格仪器": "images/instruments/Item_RarityGridNum_2_100.webp",
  "蓝品均价仪器": "images/instruments/Item_RarityAveragePrice_2_100.webp",
  "蓝品计数仪器": "images/instruments/Item_RarityNum_2_100.webp",
  "超级品鉴仪器": "images/instruments/Item_Rarity_5_100.webp",
  "超级尺寸仪器": "images/instruments/Item_OutLine_5_100.webp",
  "超级鉴定仪器": "images/instruments/Item_Inspection_5_100.webp",
  "金品估值仪器": "images/instruments/Item_RarityAllPrice_4_100.webp",
  "金品占格仪器": "images/instruments/Item_RarityGridNum_4_100.webp",
  "金品均价仪器": "images/instruments/Item_RarityAveragePrice_4_100.webp",
  "金品计数仪器": "images/instruments/Item_RarityNum_4_100.webp",
  "食品品鉴仪器": "images/instruments/Item_KindInspection_4_100.webp",
}

const ART_BASE = `${import.meta.env.BASE_URL}`

export function artUrl(file: string | null | undefined): string | null {
  if (!file) return null
  return file.startsWith('http') || file.startsWith('/') ? file : `${ART_BASE}${file}`
}

export function homeBgUrl(): string {
  return `${ART_BASE}${HOME_BG_FILE}`
}

export function venueArtUrl(venueId: string | null | undefined): string | null {
  if (!venueId) return null
  return artUrl(VENUE_ART[venueId] ?? null)
}

export function characterAvatarUrl(name: string | null | undefined): string | null {
  if (!name) return null
  const custom = realGameData.CHARACTERS.find((character) => character.name === name)?.portrait
  if (custom) return artUrl(custom)
  return artUrl(CHARACTER_AVATAR_BY_NAME[name] ?? CHARACTER_AVATAR_BY_NAME[name.trim()] ?? null)
}

export function instrumentIconUrlByName(name: string | null | undefined): string | null {
  if (!name) return null
  const custom = realGameData.INSTRUMENTS.find((instrument) => instrument.name === name)?.icon
  if (custom) return artUrl(custom)
  return artUrl(INSTRUMENT_ICON_BY_NAME[name] ?? INSTRUMENT_ICON_BY_NAME[name.trim()] ?? null)
}
