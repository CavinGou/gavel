/**
 * 后端揭示引擎（阶段 C2：多人房间的 42 件仪器 + 10 个角色技能）
 * ==================================================================
 * 本文件由前端已验证实现 `instant-auction/src/services/revealEngine.ts` 移植而来，
 * 语义与前端保持一致（定向揭示 / 统计文字 / 鉴定=完整信息 / 无目标降级），
 * 但服务端 knowledge 与物品分离（每个座位一份 knowledge），因此接口改为：
 *
 *   createKnowledge(items) -> { [uid]: { quality, outline, full } }
 *   applyInstrumentToKnowledge(items, knowledge, instrumentName, rng?) -> { knowledge, message }
 *   applyCharacterSkillsForRound(items, knowledge, characterIndex, round, memory, rng?)
 *     -> { knowledge, memory, messages }
 *
 * 物品形如 `{ uid, def: { quality, price, w, h, cells, category, name? }, x?, y? }`
 * （`gavel-server/real-box.mjs` 生成、`server.mjs` 房间内保存的形状）。
 * knowledge / memory 都是纯对象，函数返回新对象、不修改入参；rng 可注入（测试复现）。
 *
 * 语义要点（与前端 revealEngine.ts 一致）：
 *   - 品鉴类展示品质、尺寸类展示轮廓、鉴定类展示完整信息（full 隐含 quality+outline）；
 *   - 统计类仪器只产文字（总数量/所占格数/平均价值/总价值，千分位），不改 knowledge；
 *   - 特殊估值仪器只显示价值文字；至尊鉴定优先「信息完全未知且品质最高」；
 *   - 无可用目标时返回「暂无可揭示目标」提示，knowledge 保持不变；
 *   - 角色技能按结构化「触发时机/回合/展示内容/展示对象/数量」执行，并保留：
 *       小吱「下午茶」第 3 回合复现首轮展示的 8 件（memory.afternoonTea）；
 *       黑羽「未卜先知」1/3/5 回合随机揭示 1 条命运启言（memory.fate 防同回合重复）；
 *       浔「时间长河」1~3 回合各展示 1 种未知类型的整类藏品轮廓。
 *
 * 数据来源：与前端 `realGameData.ts` 同源的 42 仪器 / 17 仪器组 / 10 角色结构化数据
 * （analysis/extracted/instruments.json、characters.json）。后端 `real-game-data.mjs`
 * 目前只包含物品/会场数据；若其中尚未包含 C2 数据，本模块会使用下面的同源兜底数据，
 * 并在模块加载时回填到 REAL_GAME_DATA（server.mjs 直接读取它的 CHARACTERS 等字段，
 * 因此无需改动 server.mjs 即可工作；一旦后端数据补齐，自动优先使用后端数据）。
 *
 * 依赖：零第三方依赖（Node >= 22，ESM）。
 *
 * 服务器用法：
 *   import {
 *     createKnowledge, applyInstrumentToKnowledge, applyCharacterSkillsForRound,
 *   } from './real-reveal.mjs'
 *   room.knowledge[seat.id] = createKnowledge(room.items)
 *   const r1 = applyInstrumentToKnowledge(room.items, room.knowledge[seat.id], name)
 *   room.knowledge[seat.id] = r1.knowledge            // 私有 reveal 消息发 r1.message
 *   const r2 = applyCharacterSkillsForRound(
 *     room.items, room.knowledge[seat.id], seat.characterIndex, round, seat.skillMemory,
 *   )
 *   room.knowledge[seat.id] = r2.knowledge
 *   seat.skillMemory = r2.memory
 *   for (const message of r2.messages) sendToSeat(seat.id, { type: 'reveal', kind: 'skill', message })
 */
import { REAL_GAME_DATA } from './real-game-data.mjs';

/* ------------------------------------------------------------------ */
/* 同源兜底数据（后端 real-game-data.mjs 尚未包含 C2 数据时使用）        */
/* ------------------------------------------------------------------ */

/** 42 件仪器（字段与 analysis/extracted/instruments.json 一致） */
const FALLBACK_INSTRUMENTS = [
    {
        "name": "微型品鉴仪器",
        "category": "品鉴",
        "display": "品质",
        "count": "2",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示2件藏品的品质。",
        "groups": [
            "初级泛用仪器组"
        ]
    },
    {
        "name": "微型尺寸仪器",
        "category": "尺寸",
        "display": "轮廓",
        "count": "4",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示4件藏品的轮廓。",
        "groups": [
            "初级泛用仪器组"
        ]
    },
    {
        "name": "微型鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "1",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示1件藏品。",
        "groups": [
            "初级泛用仪器组"
        ]
    },
    {
        "name": "绿品计数仪器",
        "category": "统计",
        "display": "总数量",
        "count": "—",
        "target": "绿色品质藏品",
        "stat": "count",
        "effect": "显示所有绿色品质藏品的总数量。",
        "groups": [
            "初级数据仪器组"
        ]
    },
    {
        "name": "绿品均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "绿色品质藏品",
        "stat": "avg",
        "effect": "显示所有绿色品质藏品的平均价值。",
        "groups": [
            "初级数据仪器组"
        ]
    },
    {
        "name": "绿品占格仪器",
        "category": "统计",
        "display": "所占格数",
        "count": "—",
        "target": "绿色品质藏品",
        "stat": "cells",
        "effect": "显示所有绿色品质藏品的所占格数。",
        "groups": [
            "初级数据仪器组"
        ]
    },
    {
        "name": "绿品估值仪器",
        "category": "统计",
        "display": "总价值",
        "count": "—",
        "target": "绿色品质藏品",
        "stat": "total",
        "effect": "显示所有绿色品质藏品的总价值。",
        "groups": [
            "初级数据仪器组"
        ]
    },
    {
        "name": "小型品鉴仪器",
        "category": "品鉴",
        "display": "品质",
        "count": "4",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示4件藏品的品质。",
        "groups": [
            "中级泛用仪器组",
            "中级价值仪器组",
            "中级数量仪器组"
        ]
    },
    {
        "name": "小型尺寸仪器",
        "category": "尺寸",
        "display": "轮廓",
        "count": "6",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示6件藏品的轮廓。",
        "groups": [
            "中级泛用仪器组",
            "中级价值仪器组",
            "中级数量仪器组"
        ]
    },
    {
        "name": "小型鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "2",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示2件藏品。",
        "groups": [
            "中级泛用仪器组",
            "中级价值仪器组",
            "中级数量仪器组"
        ]
    },
    {
        "name": "蓝品均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "蓝色品质藏品",
        "stat": "avg",
        "effect": "显示所有蓝色品质藏品的平均价值。",
        "groups": [
            "中级泛用仪器组"
        ]
    },
    {
        "name": "紫品估值仪器",
        "category": "统计",
        "display": "总价值",
        "count": "—",
        "target": "紫色品质藏品",
        "stat": "total",
        "effect": "显示所有紫色品质藏品的总价值。",
        "groups": [
            "中级价值仪器组"
        ]
    },
    {
        "name": "蓝品计数仪器",
        "category": "统计",
        "display": "总数量",
        "count": "—",
        "target": "蓝色品质藏品",
        "stat": "count",
        "effect": "显示所有蓝色品质藏品的总数量。",
        "groups": [
            "中级数量仪器组"
        ]
    },
    {
        "name": "古董品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "古董类藏品",
        "stat": "—",
        "effect": "随机展示3件古董类藏品的颜色品质。",
        "groups": [
            "古董仪器组"
        ]
    },
    {
        "name": "中型品鉴仪器",
        "category": "品鉴",
        "display": "品质",
        "count": "6",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示6件藏品的品质。",
        "groups": [
            "古董仪器组",
            "宝石仪器组",
            "异象仪器组",
            "日用仪器组",
            "科技仪器组",
            "食品仪器组",
            "进阶泛用仪器组"
        ]
    },
    {
        "name": "中型尺寸仪器",
        "category": "尺寸",
        "display": "轮廓",
        "count": "8",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示8件藏品的轮廓。",
        "groups": [
            "古董仪器组",
            "宝石仪器组",
            "异象仪器组",
            "日用仪器组",
            "科技仪器组",
            "食品仪器组",
            "进阶泛用仪器组"
        ]
    },
    {
        "name": "中型鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "3",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示3件藏品。",
        "groups": [
            "古董仪器组",
            "宝石仪器组",
            "异象仪器组",
            "日用仪器组",
            "科技仪器组",
            "食品仪器组",
            "进阶泛用仪器组"
        ]
    },
    {
        "name": "紫品均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "紫色品质藏品",
        "stat": "avg",
        "effect": "显示所有紫色品质藏品的平均价值。",
        "groups": [
            "古董仪器组",
            "宝石仪器组",
            "异象仪器组",
            "日用仪器组",
            "科技仪器组",
            "食品仪器组"
        ]
    },
    {
        "name": "宝石品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "宝石类藏品",
        "stat": "—",
        "effect": "随机展示3件宝石类藏品的颜色品质。",
        "groups": [
            "宝石仪器组"
        ]
    },
    {
        "name": "异象品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "异象残留物类藏品",
        "stat": "—",
        "effect": "随机展示3件异象残留物类藏品的颜色品质。",
        "groups": [
            "异象仪器组"
        ]
    },
    {
        "name": "日用品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "日用品类藏品",
        "stat": "—",
        "effect": "随机展示3件日用品类藏品的颜色品质。",
        "groups": [
            "日用仪器组"
        ]
    },
    {
        "name": "科技品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "科技类藏品",
        "stat": "—",
        "effect": "随机展示3件科技类藏品的颜色品质。",
        "groups": [
            "科技仪器组"
        ]
    },
    {
        "name": "食品品鉴仪器",
        "category": "品鉴",
        "display": "颜色品质",
        "count": "3",
        "target": "食品类藏品",
        "stat": "—",
        "effect": "随机展示3件食品类藏品的颜色品质。",
        "groups": [
            "食品仪器组"
        ]
    },
    {
        "name": "特殊尺寸仪器",
        "category": "特殊",
        "display": "轮廓",
        "count": "1",
        "target": "所占格数最多的藏品",
        "stat": "—",
        "effect": "随机展示所占格数最多的一件藏品的轮廓。",
        "groups": [
            "进阶泛用仪器组"
        ]
    },
    {
        "name": "紫品占格仪器",
        "category": "统计",
        "display": "所占格数",
        "count": "—",
        "target": "紫色品质藏品",
        "stat": "cells",
        "effect": "显示所有紫色品质藏品的所占格数。",
        "groups": [
            "进阶泛用仪器组"
        ]
    },
    {
        "name": "大型品鉴仪器",
        "category": "品鉴",
        "display": "品质",
        "count": "8",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示8件藏品的品质。",
        "groups": [
            "高级泛用仪器组",
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "大型尺寸仪器",
        "category": "尺寸",
        "display": "轮廓",
        "count": "10",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示10件藏品的轮廓。",
        "groups": [
            "高级泛用仪器组",
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "大型鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "5",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示5件藏品。",
        "groups": [
            "高级泛用仪器组",
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "金品估值仪器",
        "category": "统计",
        "display": "总价值",
        "count": "—",
        "target": "金色品质藏品",
        "stat": "total",
        "effect": "显示所有金色品质藏品的总价值。",
        "groups": [
            "高级泛用仪器组"
        ]
    },
    {
        "name": "金品占格仪器",
        "category": "统计",
        "display": "所占格数",
        "count": "—",
        "target": "金色品质藏品",
        "stat": "cells",
        "effect": "显示所有金色品质藏品的所占格数。",
        "groups": [
            "高级泛用仪器组"
        ]
    },
    {
        "name": "二格均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "二格藏品",
        "stat": "avg2",
        "effect": "显示二格藏品的平均价值。",
        "groups": [
            "高级泛用仪器组"
        ]
    },
    {
        "name": "紫品计数仪器",
        "category": "统计",
        "display": "总数量",
        "count": "—",
        "target": "紫色品质藏品",
        "stat": "count",
        "effect": "显示所有紫色品质藏品的总数量。",
        "groups": [
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "金品均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "金色品质藏品",
        "stat": "avg",
        "effect": "显示所有金色品质藏品的平均价值。",
        "groups": [
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "特殊品鉴仪器",
        "category": "特殊",
        "display": "品质",
        "count": "1",
        "target": "所占格数最多的藏品",
        "stat": "—",
        "effect": "随机展示所占格数最多的一件藏品的品质。",
        "groups": [
            "高级品鉴仪器组"
        ]
    },
    {
        "name": "特殊鉴定仪器",
        "category": "特殊",
        "display": "完整信息",
        "count": "1",
        "target": "所占格数最多的藏品",
        "stat": "—",
        "effect": "随机显示所占格数最多的一件藏品。",
        "groups": [
            "超级品鉴仪器组"
        ]
    },
    {
        "name": "超级品鉴仪器",
        "category": "品鉴",
        "display": "品质",
        "count": "10",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示10件藏品的品质。",
        "groups": [
            "超级品鉴仪器组",
            "超级估值仪器组",
            "至尊仪器组"
        ]
    },
    {
        "name": "超级尺寸仪器",
        "category": "尺寸",
        "display": "轮廓",
        "count": "12",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示12件藏品的轮廓。",
        "groups": [
            "超级品鉴仪器组",
            "超级估值仪器组",
            "至尊仪器组"
        ]
    },
    {
        "name": "超级鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "6",
        "target": "随机藏品",
        "stat": "—",
        "effect": "随机展示6件藏品。",
        "groups": [
            "超级品鉴仪器组",
            "超级估值仪器组",
            "至尊仪器组"
        ]
    },
    {
        "name": "金品计数仪器",
        "category": "统计",
        "display": "总数量",
        "count": "—",
        "target": "金色品质藏品",
        "stat": "count",
        "effect": "显示所有金色品质藏品的总数量。",
        "groups": [
            "超级品鉴仪器组",
            "超级估值仪器组"
        ]
    },
    {
        "name": "特殊估值仪器",
        "category": "特殊",
        "display": "价值",
        "count": "1",
        "target": "所占格数最多的藏品",
        "stat": "—",
        "effect": "随机显示所占格数最多的一件藏品的价值。",
        "groups": [
            "超级估值仪器组"
        ]
    },
    {
        "name": "至尊鉴定仪器",
        "category": "鉴定",
        "display": "完整信息",
        "count": "1",
        "target": "信息完全未知且品质最高的藏品",
        "stat": "—",
        "effect": "随机显示信息完全未知且品质最高的一件藏品。",
        "groups": [
            "至尊仪器组"
        ]
    },
    {
        "name": "九格均价仪器",
        "category": "统计",
        "display": "平均价值",
        "count": "—",
        "target": "九格藏品",
        "stat": "avg9",
        "effect": "显示九格藏品的平均价值。",
        "groups": [
            "至尊仪器组"
        ]
    }
];

/** 17 个仪器组 */
const FALLBACK_INSTRUMENT_GROUPS = [
    {
        "name": "初级泛用仪器组",
        "tier": "初级",
        "type": "泛用",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有，使用不花钱）",
        "count": 3,
        "instruments": [
            "微型品鉴仪器",
            "微型尺寸仪器",
            "微型鉴定仪器"
        ]
    },
    {
        "name": "初级数据仪器组",
        "tier": "初级",
        "type": "数据",
        "price": 2000,
        "priceNote": "",
        "count": 4,
        "instruments": [
            "绿品计数仪器",
            "绿品均价仪器",
            "绿品占格仪器",
            "绿品估值仪器"
        ]
    },
    {
        "name": "中级泛用仪器组",
        "tier": "中级",
        "type": "泛用",
        "price": 5000,
        "priceNote": "",
        "count": 4,
        "instruments": [
            "小型品鉴仪器",
            "小型尺寸仪器",
            "小型鉴定仪器",
            "蓝品均价仪器"
        ]
    },
    {
        "name": "中级价值仪器组",
        "tier": "中级",
        "type": "价值",
        "price": 5000,
        "priceNote": "",
        "count": 4,
        "instruments": [
            "小型品鉴仪器",
            "小型尺寸仪器",
            "小型鉴定仪器",
            "紫品估值仪器"
        ]
    },
    {
        "name": "中级数量仪器组",
        "tier": "中级",
        "type": "数量",
        "price": 5000,
        "priceNote": "",
        "count": 4,
        "instruments": [
            "小型品鉴仪器",
            "小型尺寸仪器",
            "小型鉴定仪器",
            "蓝品计数仪器"
        ]
    },
    {
        "name": "古董仪器组",
        "tier": "专类",
        "type": "古董",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "古董品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "宝石仪器组",
        "tier": "专类",
        "type": "宝石",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "宝石品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "异象仪器组",
        "tier": "专类",
        "type": "异象",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "异象品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "日用仪器组",
        "tier": "专类",
        "type": "日用",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "日用品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "科技仪器组",
        "tier": "专类",
        "type": "科技",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "科技品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "食品仪器组",
        "tier": "专类",
        "type": "食品",
        "price": 10000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "食品品鉴仪器",
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "紫品均价仪器"
        ]
    },
    {
        "name": "进阶泛用仪器组",
        "tier": "进阶",
        "type": "泛用",
        "price": 15000,
        "priceNote": "",
        "count": 5,
        "instruments": [
            "中型品鉴仪器",
            "中型尺寸仪器",
            "中型鉴定仪器",
            "特殊尺寸仪器",
            "紫品占格仪器"
        ]
    },
    {
        "name": "高级泛用仪器组",
        "tier": "高级",
        "type": "泛用",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有）；列表一页显示不全，共2张截图",
        "count": 6,
        "instruments": [
            "大型品鉴仪器",
            "大型尺寸仪器",
            "大型鉴定仪器",
            "金品估值仪器",
            "金品占格仪器",
            "二格均价仪器"
        ]
    },
    {
        "name": "高级品鉴仪器组",
        "tier": "高级",
        "type": "品鉴",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有）；列表一页显示不全，共2张截图",
        "count": 6,
        "instruments": [
            "大型品鉴仪器",
            "大型尺寸仪器",
            "大型鉴定仪器",
            "紫品计数仪器",
            "金品均价仪器",
            "特殊品鉴仪器"
        ]
    },
    {
        "name": "超级品鉴仪器组",
        "tier": "超级",
        "type": "品鉴",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有）",
        "count": 5,
        "instruments": [
            "特殊鉴定仪器",
            "超级品鉴仪器",
            "超级尺寸仪器",
            "超级鉴定仪器",
            "金品计数仪器"
        ]
    },
    {
        "name": "超级估值仪器组",
        "tier": "超级",
        "type": "估值",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有）",
        "count": 5,
        "instruments": [
            "特殊估值仪器",
            "超级品鉴仪器",
            "超级尺寸仪器",
            "超级鉴定仪器",
            "金品计数仪器"
        ]
    },
    {
        "name": "至尊仪器组",
        "tier": "至尊",
        "type": "至尊",
        "price": 0,
        "priceNote": "截图时剩余1，价格显示0（已拥有）",
        "count": 5,
        "instruments": [
            "至尊鉴定仪器",
            "超级品鉴仪器",
            "超级尺寸仪器",
            "超级鉴定仪器",
            "九格均价仪器"
        ]
    }
];

/** 角色结构化技能兜底数据（正式数据以 REAL_GAME_DATA.CHARACTERS 为准） */
const FALLBACK_CHARACTERS = [
    {
        "index": 1,
        "name": "阿德勒",
        "desc": "男性。深棕色长发扎成马尾，戴细框眼镜、眯眼微笑；红色衬衫外罩白色外套，肩背带状装备。橙色背景。",
        "line": "盲人未必盲目。",
        "skill": "无鹿",
        "effect": "第一回合展示所有白色品质藏品的轮廓；第二回合展示所有绿色品质藏品的轮廓；第三回合展示所有蓝色品质藏品的轮廓；第四回合展示所有紫色品质藏品的轮廓。",
        "skills": [
            {
                "skill": "无鹿",
                "timing": "指定回合",
                "rounds": "1",
                "display": "轮廓",
                "target": "所有白色品质藏品",
                "count": "全部",
                "note": ""
            },
            {
                "skill": "无鹿",
                "timing": "指定回合",
                "rounds": "2",
                "display": "轮廓",
                "target": "所有绿色品质藏品",
                "count": "全部",
                "note": ""
            },
            {
                "skill": "无鹿",
                "timing": "指定回合",
                "rounds": "3",
                "display": "轮廓",
                "target": "所有蓝色品质藏品",
                "count": "全部",
                "note": ""
            },
            {
                "skill": "无鹿",
                "timing": "指定回合",
                "rounds": "4",
                "display": "轮廓",
                "target": "所有紫色品质藏品",
                "count": "全部",
                "note": ""
            }
        ]
    },
    {
        "index": 2,
        "name": "哈尼娅",
        "desc": "女性。粉紫色长发，带绿色挑染，头顶兔耳状发饰和星形发夹；戴红色头戴式耳机，比“V”字手势；黑色外套。橙色背景。",
        "line": "抽卡99次，总会有好结果……的吧？",
        "skill": "抽牌！",
        "effect": "竞拍开始时，随机展示5件藏品的品质和轮廓。之后每回合展示2件信息完全未知藏品的品质。",
        "skills": [
            {
                "skill": "抽牌！",
                "timing": "竞拍开始",
                "rounds": "开始",
                "display": "品质+轮廓",
                "target": "随机藏品",
                "count": "5件",
                "note": ""
            },
            {
                "skill": "抽牌！",
                "timing": "每回合",
                "rounds": "开始后每回合（含第5回合）",
                "display": "品质",
                "target": "信息完全未知的藏品",
                "count": "2件",
                "note": "已确认：包括第五回合"
            }
        ]
    },
    {
        "index": 3,
        "name": "九原",
        "desc": "女性。灰白色长卷发，戴黑色大檐女巫帽（紫蓝色花饰），胸前紫蓝色蝴蝶结；面带微笑。橙色背景。",
        "line": "最重要的情报当然要优先看。",
        "skill": "玫约速递",
        "effect": "竞拍开始时，随机展示一件品质最高的藏品的轮廓。此后每回合展示一件随机藏品的品质与轮廓。",
        "skills": [
            {
                "skill": "玫约速递",
                "timing": "竞拍开始",
                "rounds": "开始",
                "display": "轮廓",
                "target": "品质最高的藏品（随机一件）",
                "count": "1件",
                "note": ""
            },
            {
                "skill": "玫约速递",
                "timing": "每回合",
                "rounds": "开始后每回合",
                "display": "品质+轮廓",
                "target": "随机藏品",
                "count": "1件",
                "note": ""
            }
        ]
    },
    {
        "index": 4,
        "name": "小吱",
        "desc": "女性。粉色卷发，头侧有羊角状卷发和白色护士帽/头饰，嘴边有泡泡糖；白色蕾丝服饰，带小老鼠图案。橙色背景。",
        "line": "咬一口金苹果。",
        "skill": "下午茶",
        "effect": "竞拍开始时，随机展示8件藏品的轮廓。在第三回合显示第一回合展示的8件藏品。",
        "skills": [
            {
                "skill": "下午茶",
                "timing": "竞拍开始",
                "rounds": "开始",
                "display": "轮廓",
                "target": "随机藏品",
                "count": "8件",
                "note": ""
            },
            {
                "skill": "下午茶",
                "timing": "指定回合",
                "rounds": "3",
                "display": "完整信息",
                "target": "第一回合（竞拍开始）展示的那8件藏品",
                "count": "8件",
                "note": "已确认：完全显示这些藏品，不只是轮廓或颜色"
            }
        ]
    },
    {
        "index": 5,
        "name": "哈索尔",
        "desc": "女性。银白色短发，黑色发带配黄色点缀，侧脸；黑白相间的机能风服饰。橙色背景。",
        "line": "谋定而后动。",
        "skill": "上膛",
        "effect": "第五回合开始时，展示全部藏品的品质。",
        "skills": [
            {
                "skill": "上膛",
                "timing": "指定回合",
                "rounds": "5（回合开始时）",
                "display": "品质",
                "target": "全部藏品",
                "count": "全部",
                "note": ""
            }
        ]
    },
    {
        "index": 6,
        "name": "埃德嘉",
        "desc": "少年。蓝色短发，戴深蓝贝雷帽（单手压帽檐），黑色露指手套；深蓝围巾、橙色领结，灰蓝色外套。橙色背景。",
        "line": "保守，也是一种策略。",
        "skill": "图书馆守则",
        "effect": "竞拍开始时，显示白色，绿色和蓝色品质藏品的品质和轮廓。",
        "skills": [
            {
                "skill": "图书馆守则",
                "timing": "竞拍开始",
                "rounds": "开始",
                "display": "品质+轮廓",
                "target": "所有白色、绿色、蓝色品质藏品",
                "count": "全部",
                "note": ""
            }
        ]
    },
    {
        "index": 7,
        "name": "达芙蒂尔",
        "desc": "女性。黑色短发带亮蓝色挑染，白色手套，手持带蓝色绳结的刀（刀鞘）；黑色服饰。橙色背景。",
        "line": "一眼观全局。",
        "skill": "千眼其一",
        "effect": "竞拍开始时，显示紫色，金色和红色品质藏品的总件数。",
        "skills": [
            {
                "skill": "千眼其一",
                "timing": "竞拍开始",
                "rounds": "开始",
                "display": "总件数",
                "target": "紫色、金色、红色品质藏品（三色合计）",
                "count": "—",
                "note": "对应拍卖师“紫金红总件数”那一类情报"
            }
        ]
    },
    {
        "index": 8,
        "name": "浔",
        "desc": "女性。深棕黑色长发，红色眼眸，和风黑红服饰，红色蛇形/带状装饰，背景有金色圆环与长柄物。",
        "line": "不要小看古董店老板的眼光。",
        "skill": "时间长河",
        "effect": "在第一到第三回合中，每回合展示1种未知的随机类型藏品的轮廓。在第五回合展示所有品质已知的藏品的轮廓。",
        "skills": [
            {
                "skill": "时间长河",
                "timing": "指定回合",
                "rounds": "1、2、3（每回合）",
                "display": "轮廓",
                "target": "1种未知的随机类型的藏品",
                "count": "1种类型",
                "note": "已确认：“类型”指古董/宝石等物品类型"
            },
            {
                "skill": "时间长河",
                "timing": "指定回合",
                "rounds": "5",
                "display": "轮廓",
                "target": "所有品质已知的藏品",
                "count": "全部",
                "note": ""
            }
        ]
    },
    {
        "index": 9,
        "name": "黑羽",
        "desc": "女性。黑色长发遮住左眼，金黄色瞳孔，肩披黑色羽毛，颈带铁链；整体偏暗，黄黑背景。",
        "line": "匿于阴影的珍宝，逃不过她的眼睛。",
        "skill": "未卜先知",
        "effect": "在第一，第三，第五回合中随机揭示一条命运的启言。\n命运的启言1：展示本局藏品的总件数\n命运的启言2：随机展示1件最高品质藏品的轮廓\n命运的启言3：随机显示3件藏品\n命运的启言4：随机展示6件藏品的品质\n命运的启言5：随机展示6件藏品的轮廓\n命运的启言6：展示本局随机一件最高品质藏品的价值\n命运的启言1-5概率均等，命运的启言6概率始终为15%。",
        "skills": [
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言1：总件数",
                "target": "本局全部藏品",
                "count": "—",
                "note": ""
            },
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言2：轮廓",
                "target": "最高品质藏品（随机）",
                "count": "1件",
                "note": ""
            },
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言3：完整信息",
                "target": "随机藏品",
                "count": "3件",
                "note": "已确认：完全显示这些藏品"
            },
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言4：品质",
                "target": "随机藏品",
                "count": "6件",
                "note": ""
            },
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言5：轮廓",
                "target": "随机藏品",
                "count": "6件",
                "note": ""
            },
            {
                "skill": "未卜先知",
                "timing": "指定回合",
                "rounds": "1、3、5 中每回合随机揭示其中一条",
                "display": "命运的启言6：价值",
                "target": "本局随机一件最高品质藏品",
                "count": "1件",
                "note": "价值=价格"
            }
        ]
    }
];

function pickList(primary, fallback) {
    return Array.isArray(primary) && primary.length > 0 ? primary : fallback;
}

/** 是否使用了本模块内置的 C2 兜底数据（后端数据模块尚未补齐） */
export const usingFallbackC2Data =
    !(Array.isArray(REAL_GAME_DATA.INSTRUMENTS) && REAL_GAME_DATA.INSTRUMENTS.length > 0) ||
    !(Array.isArray(REAL_GAME_DATA.CHARACTERS) && REAL_GAME_DATA.CHARACTERS.length > 0) ||
    !(Array.isArray(REAL_GAME_DATA.INSTRUMENT_GROUPS) && REAL_GAME_DATA.INSTRUMENT_GROUPS.length > 0);

export const INSTRUMENTS = pickList(REAL_GAME_DATA.INSTRUMENTS, FALLBACK_INSTRUMENTS);
export const INSTRUMENT_GROUPS = pickList(
    REAL_GAME_DATA.INSTRUMENT_GROUPS,
    FALLBACK_INSTRUMENT_GROUPS,
);
export const CHARACTERS = pickList(REAL_GAME_DATA.CHARACTERS, FALLBACK_CHARACTERS);

// 回填：server.mjs 直接读取 REAL_GAME_DATA.CHARACTERS / INSTRUMENT_GROUPS / INSTRUMENTS。
// 仅在缺失时回填，后端数据补齐后不会覆盖。
if (!Array.isArray(REAL_GAME_DATA.INSTRUMENTS) || REAL_GAME_DATA.INSTRUMENTS.length === 0) {
    REAL_GAME_DATA.INSTRUMENTS = INSTRUMENTS;
}
if (!Array.isArray(REAL_GAME_DATA.INSTRUMENT_GROUPS) || REAL_GAME_DATA.INSTRUMENT_GROUPS.length === 0) {
    REAL_GAME_DATA.INSTRUMENT_GROUPS = INSTRUMENT_GROUPS;
}
if (!Array.isArray(REAL_GAME_DATA.CHARACTERS) || REAL_GAME_DATA.CHARACTERS.length === 0) {
    REAL_GAME_DATA.CHARACTERS = CHARACTERS;
}

const INSTRUMENT_BY_NAME = new Map(INSTRUMENTS.map((instrument) => [instrument.name, instrument]));
const CHARACTER_BY_INDEX = new Map(CHARACTERS.map((character) => [character.index, character]));

/** 按名称取仪器（不存在返回 null） */
export function getInstrumentByName(name) {
    return INSTRUMENT_BY_NAME.get(String(name)) || null;
}

/** 按角色 index 取角色（不存在返回 null） */
export function getCharacterByIndex(index) {
    return CHARACTER_BY_INDEX.get(Number(index)) || null;
}

/* ------------------------------------------------------------------ */
/* 品质 / 数字 / 随机 基础设施                                          */
/* ------------------------------------------------------------------ */

const QUALITY_META = REAL_GAME_DATA.QUALITY_META;
const QUALITY_BY_KEY = new Map(QUALITY_META.map((meta) => [meta.key, meta]));
const ALL_QUALITIES = QUALITY_META.map((meta) => meta.key);

/** 品质中文标签（白色/绿色/.../特殊红色） */
export function getQualityLabel(quality) {
    return QUALITY_BY_KEY.get(quality)?.label ?? String(quality);
}

/** 品质档位（白色 0 → 特殊红色 6） */
export function getQualityOrder(quality) {
    return QUALITY_BY_KEY.get(quality)?.order ?? 0;
}

/** 千分位数字（官方文案使用，如 51,613） */
export function formatThousands(value) {
    const rounded = Math.round(Number(value) || 0);
    const sign = rounded < 0 ? '-' : '';
    return sign + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function rand(rng) {
    const value = typeof rng === 'function' ? rng() : Math.random();
    if (!Number.isFinite(value)) return Math.random();
    return Math.min(0.999999999, Math.max(0, value));
}

function randInt(rng, maxExclusive) {
    return Math.floor(rand(rng) * maxExclusive);
}

function pickOne(pool, rng) {
    if (!Array.isArray(pool) || pool.length === 0) return undefined;
    return pool[randInt(rng, pool.length)];
}

/** 复制后部分洗牌再取前 count 个（不修改入参；count >= 池大小时返回整池乱序） */
function pickSome(pool, count, rng) {
    if (!Array.isArray(pool) || pool.length === 0 || count <= 0) return [];
    if (pool.length <= count) return shuffled(pool, rng);
    return shuffled(pool, rng).slice(0, count);
}

function shuffled(list, rng) {
    const result = list.slice();
    for (let i = result.length - 1; i > 0; i -= 1) {
        const j = randInt(rng, i + 1);
        const tmp = result[i];
        result[i] = result[j];
        result[j] = tmp;
    }
    return result;
}

/* ------------------------------------------------------------------ */
/* 文案解析：品质 / 品类 / 数量 / 显示维度                              */
/* ------------------------------------------------------------------ */

/** 从文本解析单个品质（如「绿色品质藏品」→ green） */
export function parseQuality(text) {
    const value = String(text || '');
    if (!value) return null;
    if (value.includes('特殊红色')) return 'red_special';
    for (const meta of QUALITY_META) {
        if (meta.key === 'red_special') continue;
        if (value.includes(meta.label)) return meta.key;
    }
    return null;
}

/** 从文本解析多个品质（保持品质档位顺序） */
export function parseQualities(text) {
    const value = String(text || '');
    if (!value) return [];
    const found = [];
    if (value.includes('特殊红色')) found.push('red_special');
    for (const meta of QUALITY_META) {
        if (meta.key === 'red_special') continue;
        if (value.includes(meta.label)) found.push(meta.key);
    }
    return found;
}

function parseCategory(text) {
    const value = String(text || '');
    if (!value) return null;
    for (const category of REAL_GAME_DATA.CATEGORIES) {
        if (value.includes(category)) return category;
    }
    return null;
}

/** 从「二格/九格藏品」中解析所占格数 */
function parseCellSize(text) {
    const value = String(text || '');
    const cnDigits = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
    const cnMatch = value.match(/([一二三四五六七八九十])格/);
    if (cnMatch) return cnDigits[cnMatch[1]] ?? null;
    const numMatch = value.match(/(\d+)\s*格/);
    return numMatch ? Number(numMatch[1]) : null;
}

/** 归一化显示维度 → knowledge 变更种类；统计/价值类返回 null */
function normalizeKnowledgeDisplay(display) {
    const value = String(display || '').replace(/\s/g, '');
    if (!value) return null;
    if (value.includes('完整信息')) return 'full';
    if (value.includes('品质') && value.includes('轮廓')) return 'quality+outline';
    if (value.includes('轮廓')) return 'outline';
    if (value.includes('品质')) return 'quality';
    return null;
}

function displayPhrase(display) {
    const value = String(display || '').replace(/\s/g, '');
    if (value.includes('品质') && value.includes('轮廓')) return '品质和轮廓';
    if (value.includes('完整信息')) return '完整信息';
    if (value.includes('轮廓')) return '轮廓';
    if (value.includes('品质')) return '品质';
    return value;
}

/** 去掉目标描述里的括注，便于拼官方口吻句子 */
function cleanTarget(target) {
    return String(target || '')
        .replace(/（[^）]*）/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, '');
}

function stripPeriod(text) {
    return String(text || '').replace(/[。．.]\s*$/, '');
}

function extractNumbers(text) {
    return (String(text || '').match(/\d+/g) ?? []).map((value) => Number(value));
}

/* ------------------------------------------------------------------ */
/* knowledge 读写（纯对象，返回新对象、不修改入参）                      */
/* ------------------------------------------------------------------ */

function emptyState() {
    return { quality: false, outline: false, category: false, full: false };
}
/** 归一化单件状态：full 隐含 quality + outline + category */
function normalizeState(state) {
    if (!state || typeof state !== 'object') return emptyState();
    const full = Boolean(state.full);
    const normalized = {
        quality: full || Boolean(state.quality),
        outline: full || Boolean(state.outline),
        category: full || Boolean(state.category),
        full,
    };
    if (Number.isInteger(state.markerX) && Number.isInteger(state.markerY)) {
        normalized.markerX = state.markerX;
        normalized.markerY = state.markerY;
    }
    return normalized;
}

/** 新建整箱 knowledge（每个 uid 一份互不共享的初始状态） */
export function createKnowledge(items) {
    const knowledge = {};
    for (const item of Array.isArray(items) ? items : []) {
        knowledge[item.uid] = emptyState();
    }
    return knowledge;
}

/** 深拷贝并归一化 knowledge（返回新对象） */
export function cloneKnowledge(knowledge) {
    const result = {};
    for (const [uid, state] of Object.entries(knowledge || {})) {
        result[uid] = normalizeState(state);
    }
    return result;
}

/** 确保 knowledge 覆盖箱内全部 uid（缺失的按全隐藏补齐） */
export function ensureKnowledge(items, knowledge) {
    const result = cloneKnowledge(knowledge);
    for (const item of Array.isArray(items) ? items : []) {
        if (!result[item.uid]) result[item.uid] = emptyState();
    }
    return result;
}

/** 读取单件状态（缺失返回全 false 的新对象） */
export function getKnowledge(knowledge, uid) {
    return normalizeState(knowledge?.[uid]);
}

/** 信息完全未知：藏品箱不呈现类型，因此只看品质、轮廓和完整信息 */
export function isCompletelyUnknown(knowledge, uid) {
    const state = normalizeState(knowledge?.[uid]);
    return !state.quality && !state.outline && !state.full;
}

/** 是否仍未掌握某一类信息（full 隐含 quality/outline/category） */
export function lacksKnowledge(knowledge, uid, kind) {
    const state = normalizeState(knowledge?.[uid]);
    if (kind === 'full') return !state.full;
    if (kind === 'quality') return !state.quality && !state.full;
    if (kind === 'outline') return !state.outline && !state.full;
    if (kind === 'category') return !state.category && !state.full;
    if (kind === 'category+outline') return !(state.category && state.outline) && !state.full;
    return !state.full && (!state.quality || !state.outline);
}

function ensureQualityMarker(state, item, rng) {
    if (!item) return;
    const width = Math.max(1, item.def?.w || 1);
    const height = Math.max(1, item.def?.h || 1);
    const valid = Number.isInteger(state.markerX)
        && Number.isInteger(state.markerY)
        && state.markerX >= item.x
        && state.markerX < item.x + width
        && state.markerY >= item.y
        && state.markerY < item.y + height;
    if (!valid) {
        state.markerX = item.x + randInt(rng, width);
        state.markerY = item.y + randInt(rng, height);
    }
}

function revealState(state, kind, item, rng) {
    if (kind === 'full') {
        state.full = true;
        state.quality = true;
        state.outline = true;
        state.category = true;
        return;
    }
    if (kind === 'quality') {
        state.quality = true;
        ensureQualityMarker(state, item, rng);
    }
    else if (kind === 'outline') state.outline = true;
    else if (kind === 'category') state.category = true;
    else if (kind === 'category+outline') {
        state.category = true;
        state.outline = true;
    }
    else {
        state.quality = true;
        state.outline = true;
    }
}

/** 就地写入一批 uid（内部使用：knowledge 必须已是可写的克隆） */
function revealUidsInPlace(knowledge, uids, kind, items, rng) {
    const byUid = new Map((Array.isArray(items) ? items : []).map((item) => [item.uid, item]));
    for (const uid of uids) {
        const state = knowledge[uid];
        if (state) revealState(state, kind, byUid.get(uid), rng);
    }
    return knowledge;
}

/**
 * 把一批 uid 的某类信息公开给某个座位（返回新 knowledge，不修改入参）。
 * 供服务端消息 / 拍卖师情报 / 结算展示等复用。
 */
export function applyKnowledgeToUids(knowledge, uids, kind, items, rng) {
    return revealUidsInPlace(cloneKnowledge(knowledge), Array.isArray(uids) ? uids : [], kind, items, rng);
}

/* ------------------------------------------------------------------ */
/* 统计辅助（供统计类仪器 / 角色技能 / 服务端消息复用）                 */
/* ------------------------------------------------------------------ */

/** 指定品质的统计：件数 / 所占格数 / 总价值 / 平均价值（平均价值四舍五入） */
export function getColorStats(items, quality) {
    const matched = (Array.isArray(items) ? items : []).filter(
        (item) => item.def?.quality === quality,
    );
    const cells = matched.reduce((sum, item) => sum + (item.def.cells || 0), 0);
    const totalValue = matched.reduce((sum, item) => sum + (item.def.price || 0), 0);
    return {
        quality,
        label: getQualityLabel(quality),
        count: matched.length,
        cells,
        totalValue,
        avgValue: matched.length > 0 ? Math.round(totalValue / matched.length) : 0,
    };
}

/** 全部 7 种品质的统计 */
export function getAllColorStats(items) {
    return ALL_QUALITIES.map((quality) => getColorStats(items, quality));
}

/** 全箱统计：件数 / 总格数 / 总价值 / 平均价值 */
export function getTotalStats(items) {
    const list = Array.isArray(items) ? items : [];
    const cells = list.reduce((sum, item) => sum + (item.def.cells || 0), 0);
    const totalValue = list.reduce((sum, item) => sum + (item.def.price || 0), 0);
    return {
        count: list.length,
        cells,
        totalValue,
        avgValue: list.length > 0 ? Math.round(totalValue / list.length) : 0,
    };
}

/** 指定「所占格数」的藏品统计（二格/九格均价仪器用） */
export function getCellSizeStats(items, sizeCells) {
    return getTotalStats(
        (Array.isArray(items) ? items : []).filter((item) => item.def.cells === sizeCells),
    );
}

/** 各品类件数（6 品类，缺失补 0） */
export function getCountsByCategory(items) {
    const counts = {};
    for (const category of REAL_GAME_DATA.CATEGORIES) counts[category] = 0;
    for (const item of Array.isArray(items) ? items : []) {
        const category = item.def?.category;
        if (category in counts) counts[category] += 1;
    }
    return counts;
}

/** 各品类统计（件数/格数/总价值） */
export function getCategoryStats(items) {
    return REAL_GAME_DATA.CATEGORIES.map((category) => {
        const matched = (Array.isArray(items) ? items : []).filter(
            (item) => item.def?.category === category,
        );
        return {
            category,
            count: matched.length,
            cells: matched.reduce((sum, item) => sum + (item.def.cells || 0), 0),
            totalValue: matched.reduce((sum, item) => sum + (item.def.price || 0), 0),
        };
    });
}

/** 紫 + 金 + 红（含特殊红）件数 */
export function countPurpleGoldRed(items) {
    return (Array.isArray(items) ? items : []).filter((item) => {
        const quality = item.def?.quality;
        return quality === 'purple' || quality === 'gold' || quality === 'red' || quality === 'red_special';
    }).length;
}

/** 最高品质的藏品（可能多件并列） */
export function getHighestQualityItems(items) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return [];
    const maxOrder = Math.max(...list.map((item) => getQualityOrder(item.def.quality)));
    return list.filter((item) => getQualityOrder(item.def.quality) === maxOrder);
}

/** 所占格数最多的藏品（可能多件并列） */
export function getLargestCellItems(items) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return [];
    const maxCells = Math.max(...list.map((item) => item.def.cells || 0));
    return list.filter((item) => (item.def.cells || 0) === maxCells);
}

function qualityDistribution(items) {
    const counts = new Map();
    for (const item of items) {
        counts.set(item.def.quality, (counts.get(item.def.quality) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => getQualityOrder(a[0]) - getQualityOrder(b[0]))
        .map(([quality, count]) => `${getQualityLabel(quality)}×${count}`)
        .join('、');
}

function itemFullDetail(item) {
    return `${item.def.name}（${getQualityLabel(item.def.quality)}，${formatThousands(item.def.price)}）`;
}

/** 完整信息文案：最多列 3 件，其余用「等 N 件」收尾 */
function fullItemsDetail(items) {
    const head = items.slice(0, 3).map(itemFullDetail).join('、');
    return items.length > 3 ? `${head} 等 ${items.length} 件` : head;
}

/* ------------------------------------------------------------------ */
/* 一、42 件仪器                                                       */
/* ------------------------------------------------------------------ */

function isStatDisplay(display) {
    const value = String(display || '').replace(/\s/g, '');
    return (
        value.includes('总数量') ||
        value.includes('所占格数') ||
        value.includes('平均价值') ||
        value.includes('总价值')
    );
}

function deriveDisplay(instrument) {
    const declared = String(instrument.display || '').trim();
    if (declared) return declared;
    const effect = String(instrument.effect || '');
    if (effect.includes('完整信息')) return '完整信息';
    if (effect.includes('轮廓')) return '轮廓';
    if (effect.includes('品质')) return '品质';
    if (effect.includes('总价值')) return '总价值';
    if (effect.includes('平均价值')) return '平均价值';
    if (effect.includes('所占格数')) return '所占格数';
    if (effect.includes('总数量')) return '总数量';
    if (effect.includes('价值')) return '价值';
    return '品质';
}

function parseInstrumentCount(instrument) {
    const direct = Number.parseInt(String(instrument.count || '').replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const matched = String(instrument.effect || '').match(/(\d+)\s*件/);
    return matched ? Number(matched[1]) : 1;
}

function parseInstrumentTarget(text) {
    const value = String(text || '');
    if (value.includes('信息完全未知')) return { kind: 'highest-unknown' };
    if (value.includes('格数最多')) return { kind: 'largest-cells' };
    const category = parseCategory(value);
    if (category) return { kind: 'category', category };
    const qualities = parseQualities(value);
    if (qualities.length > 0) return { kind: 'quality', qualities };
    return { kind: 'all' };
}

function buildStatPlan(instrument) {
    const target = String(instrument.target || '');
    const display = deriveDisplay(instrument);
    const quality = parseQuality(target);
    const sizeCells = parseCellSize(target);
    const declaredStat = String(instrument.stat || '').trim();
    let stat;
    if (declaredStat === 'avg2' || declaredStat === 'avg9') stat = 'avg';
    else if (declaredStat === 'count' || declaredStat === 'cells' || declaredStat === 'total' || declaredStat === 'avg') stat = declaredStat;
    else if (display.includes('总数量')) stat = 'count';
    else if (display.includes('所占格数')) stat = 'cells';
    else if (display.includes('总价值')) stat = 'total';
    else stat = 'avg';
    return { kind: 'stat', stat, quality, sizeCells, effect: String(instrument.effect || '') };
}

function buildInstrumentPlan(instrument) {
    const display = deriveDisplay(instrument);
    const category = String(instrument.category || '').trim();
    if (category === '统计' || (category !== '特殊' && isStatDisplay(display))) {
        return buildStatPlan(instrument);
    }
    const knowledge = normalizeKnowledgeDisplay(display);
    const valueOnly =
        knowledge === null &&
        (display.includes('价值') || String(instrument.effect || '').includes('价值'));
    return {
        kind: 'reveal',
        knowledge: knowledge ?? (valueOnly ? 'value' : 'quality'),
        count: parseInstrumentCount(instrument),
        target: parseInstrumentTarget(instrument.target || instrument.effect || ''),
        effect: String(instrument.effect || ''),
    };
}

function instrumentPool(items, target, knowledge) {
    const list = Array.isArray(items) ? items : [];
    switch (target.kind) {
        case 'quality':
            return list.filter((item) => target.qualities.includes(item.def.quality));
        case 'category':
            return list.filter((item) => item.def.category === target.category);
        case 'largest-cells':
            return getLargestCellItems(list);
        case 'highest-unknown': {
            // 至尊鉴定：优先「信息完全未知」的藏品里品质最高者；若已无未知藏品则保持空池（降级提示）
            const unknown = list.filter((item) => isCompletelyUnknown(knowledge, item.uid));
            if (unknown.length === 0) return [];
            const maxOrder = Math.max(...unknown.map((item) => getQualityOrder(item.def.quality)));
            return unknown.filter((item) => getQualityOrder(item.def.quality) === maxOrder);
        }
        default:
            return list.slice();
    }
}

function statValueText(value, stat) {
    return stat === 'count' || stat === 'cells' ? String(value) : formatThousands(value);
}

function computeStat(items, plan) {
    let pool = Array.isArray(items) ? items : [];
    if (plan.quality) pool = pool.filter((item) => item.def.quality === plan.quality);
    if (plan.sizeCells) pool = pool.filter((item) => item.def.cells === plan.sizeCells);
    const totals = getTotalStats(pool);
    if (plan.stat === 'count') return totals.count;
    if (plan.stat === 'cells') return totals.cells;
    if (plan.stat === 'total') return totals.totalValue;
    return totals.avgValue;
}

/**
 * 执行一件仪器：按名称从 42 件仪器表取效果，更新某座位的 knowledge。
 * @returns {{ knowledge: object, message: string }}
 */
export function applyInstrumentToKnowledge(items, knowledge, instrumentName, rng) {
    const instrument = INSTRUMENT_BY_NAME.get(String(instrumentName));
    const working = ensureKnowledge(items, knowledge);
    if (!instrument) {
        return { knowledge: working, message: `【${String(instrumentName)}】未知仪器，无法使用。` };
    }
    const plan = buildInstrumentPlan(instrument);
    const effect = plan.effect || String(instrument.effect || '');
    const prefix = `【${instrument.name}】`;

    if (plan.kind === 'stat') {
        const value = computeStat(items, plan);
        return {
            knowledge: working,
            message: `${prefix}${stripPeriod(effect)}：${statValueText(value, plan.stat)}。`,
        };
    }

    const pool = instrumentPool(items, plan.target, working);

    if (plan.knowledge === 'value') {
        const chosen = pickSome(pool, plan.count, rng);
        if (chosen.length === 0) {
            return {
                knowledge: working,
                message: `${prefix}${effect} 暂无可展示目标：箱子内没有符合条件的藏品。`,
            };
        }
        return {
            knowledge: working,
            message: `${prefix}${effect} 价值：${chosen
                .map((item) => formatThousands(item.def.price))
                .join('、')}。`,
        };
    }

    // 描述没有“未知/未掌握”等限制时，允许从完整目标池抽取，即使信息已知。
    const chosen = pickSome(pool, plan.count, rng);
    if (chosen.length === 0) {
        return {
            knowledge: working,
            message: `${prefix}${effect} 暂无可揭示目标：相关藏品信息均已掌握。`,
        };
    }
    revealUidsInPlace(
        working,
        chosen.map((item) => item.uid),
        plan.knowledge,
        items,
        rng,
    );
    if (plan.target.kind === 'category') {
        revealUidsInPlace(
            working,
            chosen.map((item) => item.uid),
            'category',
            items,
            rng,
        );
    }
    let detail;
    if (plan.knowledge === 'quality') detail = `品质：${qualityDistribution(chosen)}。`;
    else if (plan.knowledge === 'outline') detail = `已标记 ${chosen.length} 件轮廓。`;
    else if (plan.knowledge === 'full') detail = `已鉴定：${fullItemsDetail(chosen)}。`;
    else detail = `品质：${qualityDistribution(chosen)}；已标记轮廓。`;
    return { knowledge: working, message: `${prefix}${effect} ${detail}` };
}

/* ------------------------------------------------------------------ */
/* 二、10 个角色技能                                                   */
/* ------------------------------------------------------------------ */

/** 技能是否在指定回合触发（依据结构化 rounds / timing 字段） */
function skillRoundMatches(skill, round, context = {}) {
    const rounds = String(skill.rounds || '').trim();
    const timing = String(skill.timing || '').trim();
    if (rounds.includes('上一回合') || timing.includes('上回合')) {
        const wasHighest = typeof context.previousBidWasHighest === 'boolean'
            ? context.previousBidWasHighest
            : Number(context.previousBidRank) === 1;
        return round >= 2 && round <= 5 && !wasHighest;
    }
    if (timing === '竞拍开始' || rounds === '开始') return round === 1;
    if (rounds.includes('随机揭示其中一条')) return round === 1 || round === 3 || round === 5;
    if (
        rounds.includes('含第5回合') ||
        rounds.includes('开始后每回合') ||
        rounds.includes('此后每回合')
    ) {
        return round >= 2 && round <= 5;
    }
    const numbers = extractNumbers(rounds);
    if (numbers.length > 0) return numbers.includes(round);
    if (rounds.includes('每回合')) return round >= 1 && round <= 5;
    if (timing === '每回合') return round >= 1 && round <= 5;
    return false;
}

/** 黑羽「未卜先知」的 6 条命运启言（从角色结构化数据取） */
function fateRows(skillName) {
    const holder =
        CHARACTERS.find((character) =>
            skillName ? character.skills.some((row) => row.skill === skillName) : character.name === '黑羽',
        ) ?? CHARACTERS.find((character) => character.name === '黑羽');
    if (!holder) return [];
    return holder.skills.filter((row) => String(row.display || '').startsWith('命运的启言'));
}

function pickFateRow(rows, rng) {
    if (!Array.isArray(rows) || rows.length === 0) return undefined
    const ordered = rows.slice().sort((left, right) => (
        (parseFateDisplay(left.display)?.index ?? 99) - (parseFateDisplay(right.display)?.index ?? 99)
    ))
    const fateSix = ordered.find((row) => parseFateDisplay(row.display)?.index === 6)
    const firstFive = ordered.filter((row) => {
        const index = parseFateDisplay(row.display)?.index
        return index !== undefined && index >= 1 && index <= 5
    })
    const roll = rand(rng)
    if (fateSix && roll < 0.15) return fateSix
    const pool = firstFive.length ? firstFive : ordered.filter((row) => row !== fateSix)
    if (pool.length === 0) return fateSix
    const scaled = Math.min(0.999999999, Math.max(0, (roll - 0.15) / 0.85))
    return pool[Math.floor(scaled * pool.length)]
}

function parseFateDisplay(display) {
    const matched = String(display || '').match(/^命运的启言\s*(\d+)\s*[：:]\s*(.*)$/);
    if (!matched) return null;
    return { index: Number(matched[1]), value: matched[2].trim() };
}

function parseSkillCount(count) {
    const text = String(count || '').trim();
    if (!text) return null;
    if (text.includes('全部')) return 'all';
    const matched = text.match(/(\d+)\s*(件|种)/);
    if (matched) return Number(matched[1]);
    return null;
}

function characterTargetPool(items, knowledge, target) {
    const list = Array.isArray(items) ? items : [];
    if (
        target.includes('全部藏品') ||
        target.includes('本局全部藏品') ||
        target.includes('本局藏品') ||
        target.includes('随机藏品')
    ) {
        return list.slice();
    }
    if (target.includes('信息完全未知')) {
        return list.filter(
            (item) =>
                !normalizeState(knowledge?.[item.uid]).quality &&
                !normalizeState(knowledge?.[item.uid]).outline &&
                !normalizeState(knowledge?.[item.uid]).full,
        );
    }
    if (target.includes('品质已知')) {
        return list.filter((item) => normalizeState(knowledge?.[item.uid]).quality);
    }
    // 真实数据结构里两种语序都存在：「品质最高的藏品」与「最高品质藏品」
    if (target.includes('品质最高') || target.includes('最高品质')) {
        return getHighestQualityItems(list);
    }
    const qualities = parseQualities(target);
    if (qualities.length > 0) return list.filter((item) => qualities.includes(item.def.quality));
    const category = parseCategory(target);
    if (category) return list.filter((item) => item.def.category === category);
    return list.slice();
}

function skillSentence(display, target, countSpec, rawCount) {
    const phrase = displayPhrase(display);
    const cleaned = cleanTarget(target);
    if (cleaned.includes('那8件藏品')) return `展示第一回合展示的那8件藏品的${phrase}`;
    if (cleaned.includes('1种未知的随机类型')) return `展示1种未知的随机类型的藏品的${phrase}`;
    const unit = String(rawCount || '').includes('种') ? '种' : '件';
    const countPhrase = countSpec === 'all' || countSpec === null ? '' : `${countSpec}${unit}`;
    return `展示${countPhrase}${cleaned}的${phrase}`;
}

function finishSkillMessage(prefix, fatePrefix, body, detail) {
    let message = `${prefix}${fatePrefix}${body}`;
    if (detail) message += /[。！？]$/.test(body) ? ` ${detail}` : `；${detail}`;
    if (!/[。！？]$/.test(message)) message += '。';
    return message;
}

function revealDetail(kind, chosen, quality) {
    if (kind === 'quality') return `品质：${qualityDistribution(chosen)}。`;
    if (kind === 'outline') return quality ? `已标记 ${chosen.length} 件${getQualityLabel(quality)}轮廓。` : `已标记 ${chosen.length} 件轮廓。`;
    if (kind === 'full') return `已确认：${fullItemsDetail(chosen)}。`;
    return `品质：${qualityDistribution(chosen)}；已标记轮廓。`;
}

function cloneMemory(memory) {
    return JSON.parse(JSON.stringify(memory || {}));
}

/** 合并其他竞拍者在一件藏品上分别掌握的信息维度。 */
function knownDimensionsFromOthers(otherKnowledge, selfSeatId, uid) {
    const merged = emptyState();
    for (const [seatId, seatKnowledge] of Object.entries(otherKnowledge || {})) {
        if (seatId === selfSeatId) continue;
        const state = normalizeState(seatKnowledge?.[uid]);
        merged.quality ||= state.quality;
        merged.outline ||= state.outline;
        merged.category ||= state.category;
        merged.full ||= state.full;
    }
    return merged;
}

/** 只取其他竞拍者知道、而当前座位仍缺失的信息维度。 */
function missingDimensionsFromOthers(selfState, otherState) {
    if (otherState.full && !selfState.full) {
        return { quality: false, outline: false, category: false, full: true };
    }
    return {
        quality: otherState.quality && !selfState.quality,
        outline: otherState.outline && !selfState.outline,
        category: otherState.category && !selfState.category,
        full: false,
    };
}

function hasKnownDimension(state) {
    return state.quality || state.outline || state.category || state.full;
}

/**
 * 执行角色技能的一行结构化技能（内部使用：就地修改 knowledge 克隆与 memory 克隆）。
 * @returns {{ knowledge: object, memory: object, message: string, triggered: boolean }}
 */
function runSkillRow(items, knowledge, skill, round, memory, rng, fatePicked, context = {}) {
    if (!skillRoundMatches(skill, round, context)) {
        return { knowledge, memory, message: '', triggered: false };
    }

    // 黑羽：1/3/5 回合从 6 条命运启言中随机揭示一条（由 memory.fate 保证同回合只触发一次）
    if (!fatePicked && String(skill.rounds || '').includes('随机揭示其中一条')) {
        const fateMap = memory.fate && typeof memory.fate === 'object' ? memory.fate : {};
        memory.fate = fateMap;
        const roundKey = String(round);
        if (fateMap[roundKey] !== undefined && fateMap[roundKey] !== null) {
            return { knowledge, memory, message: '', triggered: false };
        }
        const rows = fateRows(skill.skill);
        const chosenRow = pickFateRow(rows, rng);
        fateMap[roundKey] = chosenRow ? (parseFateDisplay(chosenRow.display)?.index ?? 1) : 0;
        if (chosenRow) return runSkillRow(items, knowledge, chosenRow, round, memory, rng, true, context);
    }

    const fate = parseFateDisplay(skill.display);
    const display = fate ? fate.value : String(skill.display || '');
    const fatePrefix = fate ? `命运的启言${fate.index}：` : '';
    const target = String(skill.target || '');
    const rawCount = String(skill.count || '');
    const countSpec = parseSkillCount(rawCount);
    const prefix = skill.skill ? `【${skill.skill}】` : '【角色技能】';

    // --- 纯文字情报：总件数 ---
    if (display.includes('总件数')) {
        const threeColor = target.includes('三色') || target.includes('紫色、金色和红色');
        const count = threeColor ? countPurpleGoldRed(items) : (Array.isArray(items) ? items.length : 0);
        return {
            knowledge,
            memory,
            message: finishSkillMessage(
                prefix,
                fatePrefix,
                `展示${cleanTarget(target)}的总件数：${count}`,
            ),
            triggered: true,
        };
    }

    // --- 纯文字情报：价值（命运的启言6） ---
    if (display.includes('价值')) {
        const pool = target.includes('最高品质') ? getHighestQualityItems(items) : (Array.isArray(items) ? items.slice() : []);
        const wanted = countSpec === 'all' || countSpec === null ? 1 : countSpec;
        const chosen = pickSome(pool, wanted, rng);
        if (chosen.length === 0) {
            return {
                knowledge,
                memory,
                message: finishSkillMessage(
                    prefix,
                    fatePrefix,
                    `展示${cleanTarget(target)}的价值；暂无可展示目标。`,
                ),
                triggered: true,
            };
        }
        return {
            knowledge,
            memory,
            message: finishSkillMessage(
                prefix,
                fatePrefix,
                `展示${cleanTarget(target)}的价值：${chosen
                    .map((item) => formatThousands(item.def.price))
                    .join('、')}`,
            ),
            triggered: true,
        };
    }

    const sentence = skillSentence(display, target, countSpec, rawCount);
    const list = Array.isArray(items) ? items : [];

    // --- 曳尔沐「场外来电」：按维度补全其他竞拍者已知、自身仍缺失的信息 ---
    if (skill.skill === '场外来电' || target.includes('其他竞拍者已知')) {
        const otherKnowledge = context.otherKnowledge && typeof context.otherKnowledge === 'object'
            ? context.otherKnowledge
            : {};
        const candidates = list.filter((item) => {
            const selfState = normalizeState(knowledge?.[item.uid]);
            const otherState = knownDimensionsFromOthers(
                otherKnowledge,
                context.selfSeatId,
                item.uid,
            );
            return hasKnownDimension(missingDimensionsFromOthers(selfState, otherState));
        });
        const chosen = pickSome(candidates, countSpec === 'all' || countSpec === null ? 1 : countSpec, rng);
        if (chosen.length === 0) {
            return {
                knowledge,
                memory,
                message: finishSkillMessage(
                    prefix,
                    fatePrefix,
                    sentence,
                    '暂无可展示目标：其他竞拍者还没有自身未知的藏品情报。',
                ),
                triggered: true,
            };
        }
        const revealByDimension = {
            quality: [],
            outline: [],
            category: [],
            full: [],
        };
        for (const item of chosen) {
            const selfState = normalizeState(knowledge?.[item.uid]);
            const otherState = knownDimensionsFromOthers(
                otherKnowledge,
                context.selfSeatId,
                item.uid,
            );
            const missing = missingDimensionsFromOthers(selfState, otherState);
            if (missing.full) {
                revealByDimension.full.push(item.uid);
                continue;
            }
            if (missing.quality) revealByDimension.quality.push(item.uid);
            if (missing.outline) revealByDimension.outline.push(item.uid);
            if (missing.category) revealByDimension.category.push(item.uid);
        }
        for (const [kind, uids] of Object.entries(revealByDimension)) {
            if (uids.length > 0) revealUidsInPlace(knowledge, uids, kind, list, rng);
        }
        return {
            knowledge,
            memory,
            message: `${prefix}${fatePrefix}已展示 ${chosen.length} 件其他竞拍者掌握的缺失情报。`,
            triggered: true,
        };
    }

    const kind = normalizeKnowledgeDisplay(display);
    if (!kind) return { knowledge, memory, message: '', triggered: true };

    // --- 小吱「下午茶」第三回合：展示第一回合展示过的那 8 件（完整信息） ---
    if (target.includes('那8件藏品')) {
        const afternoon = memory.afternoonTea && typeof memory.afternoonTea === 'object' ? memory.afternoonTea : null;
        const rememberedUids = new Set(Array.isArray(afternoon?.uids) ? afternoon.uids : []);
        let chosen = list.filter((item) => rememberedUids.has(item.uid));
        let degraded = false;
        if (chosen.length === 0) {
            degraded = true;
            chosen = pickSome(list, 8, rng);
        }
        if (chosen.length === 0) {
            return {
                knowledge,
                memory,
                message: finishSkillMessage(prefix, fatePrefix, sentence, '暂无可揭示目标。'),
                triggered: true,
            };
        }
        revealUidsInPlace(knowledge, chosen.map((item) => item.uid), 'full', list, rng);
        const detail = `已确认：${fullItemsDetail(chosen)}。${degraded ? '（未记录首轮展示，已改为随机展示 8 件）' : ''}`;
        return {
            knowledge,
            memory,
            message: finishSkillMessage(prefix, fatePrefix, sentence, detail),
            triggered: true,
        };
    }

    // --- 浔「时间长河」：展示 1 种未知的随机类型藏品的轮廓 ---
    if (target.includes('1种未知的随机类型')) {
        const candidatesByCategory = new Map();
        for (const item of list) {
            if (!lacksKnowledge(knowledge, item.uid, 'outline')) continue;
            const category = item.def.category;
            const group = candidatesByCategory.get(category) ?? [];
            group.push(item);
            candidatesByCategory.set(category, group);
        }
        const category = pickOne([...candidatesByCategory.keys()], rng);
        if (!category) {
            return {
                knowledge,
                memory,
                message: finishSkillMessage(
                    prefix,
                    fatePrefix,
                    sentence,
                    '暂无可揭示目标：已无信息未知的藏品类型。',
                ),
                triggered: true,
            };
        }
        const chosen = candidatesByCategory.get(category) ?? [];
        revealUidsInPlace(knowledge, chosen.map((item) => item.uid), 'category+outline', list, rng);
        return {
            knowledge,
            memory,
            message: finishSkillMessage(
                prefix,
                fatePrefix,
                sentence,
                `已标记 ${category}类 ${chosen.length} 件轮廓。`,
            ),
            triggered: true,
        };
    }

    // --- 常规：按目标范围 + 数量揭示品质/轮廓/完整信息 ---
    const pool = characterTargetPool(list, knowledge, target);
    if (pool.length === 0) {
        return {
            knowledge,
            memory,
            message: finishSkillMessage(
                prefix,
                fatePrefix,
                sentence,
                '暂无可揭示目标：箱子内没有符合条件的藏品。',
            ),
            triggered: true,
        };
    }

    // 只有描述明确写“信息完全未知”时，目标池才按 knowledge 过滤。
    // 其他随机/全部目标即使已经知道，也照常重新选，不做额外去重。
    const candidates = target.includes('信息完全未知')
        ? pool.filter((item) => lacksKnowledge(knowledge, item.uid, kind))
        : pool;
    if (candidates.length === 0) {
        return {
            knowledge,
            memory,
            message: finishSkillMessage(
                prefix,
                fatePrefix,
                sentence,
                '暂无可揭示目标：相关藏品信息均已掌握。',
            ),
            triggered: true,
        };
    }
    const chosen = countSpec === 'all'
        ? candidates
        : pickSome(candidates, countSpec === null ? 1 : countSpec, rng);

    // 小吱「下午茶」竞拍开始那 8 件：记入 memory，供第三回合复现
    if (kind === 'outline' && target.includes('随机藏品') && chosen.length > 0 && round === 1) {
        memory.afternoonTea = { uids: chosen.map((item) => item.uid) };
    }

    revealUidsInPlace(knowledge, chosen.map((item) => item.uid), kind, list, rng);
    const targetQualities = parseQualities(target);
    const targetQuality = targetQualities.length === 1 ? targetQualities[0] : null;
    if (kind === 'outline' && targetQuality) {
        for (const item of chosen) {
            const state = knowledge[item.uid];
            if (state) state.quality = true;
        }
    }
    return {
        knowledge,
        memory,
        message: finishSkillMessage(prefix, fatePrefix, sentence, revealDetail(kind, chosen, targetQuality)),
        triggered: true,
    };
}

/**
 * 执行某个角色在指定回合的全部技能。
 *
 * @param {Array} items           房间物品（[{uid, def, x, y}]）
 * @param {object} knowledge      该座位 knowledge（{ [uid]: {quality,outline,full} }）
 * @param {number} characterIndex 角色 index（1~10）
 * @param {number} round          当前回合（1~6）
 * @param {object} memory         该座位跨回合技能记忆（服务端保存；纯 JSON 对象）
 * @param {Function} [rng]        随机源（默认 Math.random，可注入 mulberry32 复现）
 * @param {object} [context]      额外条件（上回合名次、其他座位 knowledge、本人座位 id）
 * @returns {{ knowledge: object, memory: object, messages: string[] }}
 */
export function applyCharacterSkillsForRound(items, knowledge, characterIndex, round, memory, rng, context = {}) {
    const workingKnowledge = ensureKnowledge(items, knowledge);
    const workingMemory = cloneMemory(memory);
    const messages = [];
    const character = CHARACTER_BY_INDEX.get(Number(characterIndex));
    if (!character) {
        return { knowledge: workingKnowledge, memory: workingMemory, messages };
    }
    for (const skill of character.skills ?? []) {
        const result = runSkillRow(
            items,
            workingKnowledge,
            skill,
            round,
            workingMemory,
            rng,
            false,
            context,
        );
        if (result.message) messages.push(result.message);
    }
    return { knowledge: workingKnowledge, memory: workingMemory, messages };
}

export default {
    createKnowledge,
    applyInstrumentToKnowledge,
    applyCharacterSkillsForRound,
    applyKnowledgeToUids,
    getColorStats,
    getAllColorStats,
    getTotalStats,
    getCellSizeStats,
    getCountsByCategory,
    getCategoryStats,
    countPurpleGoldRed,
    getHighestQualityItems,
    getLargestCellItems,
    getKnowledge,
    lacksKnowledge,
    formatThousands,
    getQualityLabel,
    getQualityOrder,
    getInstrumentByName,
    getCharacterByIndex,
    INSTRUMENTS,
    INSTRUMENT_GROUPS,
    CHARACTERS,
};
