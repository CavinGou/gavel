#!/usr/bin/env node
/**
 * 后端揭示引擎测试（阶段 C2：42 件仪器 + 10 个角色技能）
 * ==========================================================================
 * 运行（零依赖、无需 ws）：
 *   cd gavel-server && node real-reveal-test.mjs
 *
 * 覆盖：
 *   1) 数据契约：42 仪器 / 17 仪器组 / 9 角色；组内仪器名全部存在；REAL_GAME_DATA 回填；
 *   2) createKnowledge / knowledge 不变量（full 隐含 quality+outline）/ 纯对象不可变；
 *   3) 统计辅助：getColorStats / getTotalStats / getCellSizeStats / getCountsByCategory 等；
 *   4) 42 件仪器逐件执行：message、knowledge 变化符合展示内容、统计类只出文字且数值正确、
 *      定向品鉴只揭示目标品类、特殊估值只出价值文字、无目标降级、入参不被修改；
 *   5) 10 个角色：每回合消息数（独立 oracle 校验结构化技能触发回合）、各角色语义、
 *      小吱跨回合 memory、黑羽 1/3/5 随机启言（60 次覆盖 6 条）、浔整类轮廓；
 *   6) 边界：空箱、全掌握、未知仪器、未知角色、第 6 回合、knowledge 缺失条目。
 *
 * 失败时 exit code 非 0，并输出失败原因与覆盖矩阵。
 */
import { REAL_GAME_DATA } from './real-game-data.mjs';
import * as R from './real-reveal.mjs';

/* ------------------------------------------------------------------ */
/* 断言与结果收集                                                       */
/* ------------------------------------------------------------------ */

const results = [];
const coverage = {
    instruments: new Set(),
    characters: new Set(),
    skillRows: new Set(),
    facts: [],
};

function record(group, name, fn) {
    try {
        fn();
        results.push({ group, name, ok: true });
        console.log(`  ✅ [${group}] ${name}`);
    } catch (error) {
        results.push({ group, name, ok: false, error });
        console.log(`  ❌ [${group}] ${name}`);
        console.log(`     失败原因：${error instanceof Error ? error.message : String(error)}`);
    }
}

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

function eq(actual, expected, label) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${label}：期望 ${e}，实得 ${a}`);
}

function includes(haystack, needle, label) {
    assert(
        typeof haystack === 'string' && haystack.includes(needle),
        `${label}：期望包含「${needle}」，实得「${haystack}」`,
    );
}

function matches(text, regexp, label) {
    assert(regexp.test(String(text)), `${label}：期望匹配 ${regexp}，实得「${text}」`);
}

/* ------------------------------------------------------------------ */
/* 测试数据构造                                                        */
/* ------------------------------------------------------------------ */

const QUALITY_LABELS = {
    white: '白色',
    green: '绿色',
    blue: '蓝色',
    purple: '紫色',
    gold: '金色',
    red: '红色',
    red_special: '特殊红色',
};
const LABEL_TO_QUALITY = Object.fromEntries(
    Object.entries(QUALITY_LABELS).map(([key, label]) => [label, key]),
);
const QUALITY_ORDER = {
    white: 0,
    green: 1,
    blue: 2,
    purple: 3,
    gold: 4,
    red: 5,
    red_special: 6,
};
const CATEGORIES = ['古董', '宝石', '科技', '日用', '食品', '异象'];
const ALL_QUALITIES = Object.keys(QUALITY_ORDER);

let uidCounter = 0;
function makeItem(overrides = {}) {
    uidCounter += 1;
    const def = {
        id: `def-${uidCounter}`,
        name: `藏品${uidCounter}`,
        quality: 'purple',
        category: '古董',
        price: 1000,
        shape: '1x1',
        w: 1,
        h: 1,
        cells: 1,
        ...overrides,
    };
    return {
        uid: overrides.uid ?? `uid-${uidCounter}`,
        def,
        x: 0,
        y: 0,
    };
}

/** 24 件覆盖 7 品质、6 品类、1/2/3/4/9 格的测试箱 */
function richBox(prefix = 'r') {
    const cellCycle = [1, 2, 3, 4, 9, 2, 4, 9, 1, 3];
    const categoryCycle = CATEGORIES;
    return Array.from({ length: 24 }, (_, index) =>
        makeItem({
            uid: `${prefix}-${index}`,
            name: `${prefix}藏品${index + 1}`,
            category: categoryCycle[index % categoryCycle.length],
            quality: ALL_QUALITIES[index % ALL_QUALITIES.length],
            cells: cellCycle[index % cellCycle.length],
            price: 500 + (index + 1) * 1500,
        }),
    );
}

function mulberry32(seed) {
    let state = seed >>> 0;
    return function next() {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

const knowledgeSnapshot = (knowledge) => JSON.stringify(knowledge);
const countKnown = (knowledge, field) =>
    Object.values(knowledge ?? {}).filter((state) => state[field]).length;
const countFull = (knowledge) =>
    Object.values(knowledge ?? {}).filter((state) => state.full).length;

function assertFullInvariant(knowledge, label = 'knowledge') {
    for (const [uid, state] of Object.entries(knowledge ?? {})) {
        if (!state.full) continue;
        assert(
            state.quality && state.outline,
            `${label}：${uid} 的 full 未隐含 quality/outline`,
        );
    }
}

function assertAllUidsCovered(knowledge, items, label = 'knowledge') {
    for (const item of items) {
        assert(knowledge[item.uid], `${label}：缺少 uid ${item.uid}`);
    }
}

function countPurpleGoldRed(items) {
    return items.filter((item) =>
        ['purple', 'gold', 'red', 'red_special'].includes(item.def.quality),
    ).length;
}

/** 与引擎实现独立的技能回合解析（用于校验每个结构化技能行的触发回合） */
function rowRoundMatches(row, round) {
    const rounds = String(row.rounds || '').trim();
    const timing = String(row.timing || '').trim();
    if (timing === '竞拍开始' || rounds === '开始') return round === 1;
    if (rounds.includes('随机揭示其中一条')) return round === 1 || round === 3 || round === 5;
    if (rounds.includes('含第5回合') || rounds.includes('开始后每回合') || rounds.includes('此后每回合')) {
        return round >= 2 && round <= 5;
    }
    const numbers = (rounds.match(/\d+/g) ?? []).map(Number);
    if (numbers.length > 0) return numbers.includes(round);
    if (rounds.includes('每回合')) return round >= 1 && round <= 5;
    if (timing === '每回合') return round >= 1 && round <= 5;
    return false;
}

function expectedInstrumentKind(instrument) {
    if (instrument.category === '统计') return 'stat';
    const display = String(instrument.display || '');
    if (display.includes('完整信息')) return 'full';
    if (display.includes('轮廓')) return 'outline';
    if (display.includes('价值')) return 'value';
    if (display.includes('品质')) return 'quality';
    return 'unknown';
}

function expectedInstrumentCount(instrument) {
    const direct = Number.parseInt(String(instrument.count || '').replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const matched = String(instrument.effect || '').match(/(\d+)\s*件/);
    return matched ? Number(matched[1]) : 1;
}

function expectedStatText(instrument, items) {
    const target = String(instrument.target || '');
    let value;
    if (instrument.stat === 'avg2' || instrument.stat === 'avg9') {
        const sizeCells = instrument.stat === 'avg2' ? 2 : 9;
        value = R.getCellSizeStats(items, sizeCells).avgValue;
    } else {
        const qualityLabel = Object.keys(LABEL_TO_QUALITY).find((label) =>
            target.includes(label),
        );
        if (qualityLabel) {
            const stats = R.getColorStats(items, LABEL_TO_QUALITY[qualityLabel]);
            if (instrument.stat === 'count') value = stats.count;
            else if (instrument.stat === 'cells') value = stats.cells;
            else if (instrument.stat === 'total') value = stats.totalValue;
            else value = stats.avgValue;
        } else {
            const sizeCells = target.includes('二格') ? 2 : target.includes('九格') ? 9 : null;
            assert(sizeCells !== null, `无法解析统计目标：${target}`);
            const stats = R.getCellSizeStats(items, sizeCells);
            if (instrument.stat === 'count') value = stats.count;
            else if (instrument.stat === 'cells') value = stats.cells;
            else if (instrument.stat === 'total') value = stats.totalValue;
            else value = stats.avgValue;
        }
    }
    return instrument.stat === 'count' || instrument.stat === 'cells'
        ? String(value)
        : R.formatThousands(value);
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

function main() {
    console.log('后端揭示引擎测试（real-reveal.mjs）\n');

    /* ================= 1. 数据契约 ================= */
    console.log('== 1. 数据契约 ==');
    record('数据', '42 件仪器 / 17 个仪器组 / 10 个角色', () => {
        eq(R.INSTRUMENTS.length, 42, '仪器数');
        eq(R.INSTRUMENT_GROUPS.length, 17, '仪器组数');
        eq(R.CHARACTERS.length, 10, '角色数');
        eq(new Set(R.INSTRUMENTS.map((item) => item.name)).size, 42, '仪器名去重');
        eq(new Set(R.CHARACTERS.map((item) => item.index)).size, 10, '角色 index 去重');
        for (const instrument of R.INSTRUMENTS) {
            for (const field of ['name', 'category', 'display', 'count', 'target', 'stat', 'effect']) {
                assert(typeof instrument[field] === 'string', `仪器缺少字段 ${field}`);
            }
        }
        for (const character of R.CHARACTERS) {
            assert(Array.isArray(character.skills) && character.skills.length > 0, `${character.name} 缺少结构化技能`);
            for (const row of character.skills) {
                for (const field of ['timing', 'rounds', 'display', 'target', 'count']) {
                    assert(typeof row[field] === 'string', `${character.name} 技能行缺少 ${field}`);
                }
            }
        }
    });
    record('数据', '仪器组内仪器名全部存在；仪器 groups 指向真实仪器组', () => {
        const names = new Set(R.INSTRUMENTS.map((item) => item.name));
        const groupNames = new Set(R.INSTRUMENT_GROUPS.map((group) => group.name));
        for (const group of R.INSTRUMENT_GROUPS) {
            assert(Array.isArray(group.instruments) && group.instruments.length > 0, `${group.name} 无仪器`);
            for (const name of group.instruments) {
                assert(names.has(name), `仪器组 ${group.name} 引用了不存在的仪器 ${name}`);
            }
        }
        for (const instrument of R.INSTRUMENTS) {
            for (const group of instrument.groups ?? []) {
                assert(groupNames.has(group), `${instrument.name} 引用了不存在的仪器组 ${group}`);
            }
        }
    });
    record('数据', 'server.mjs 直接读取的 REAL_GAME_DATA.C2 字段可用（缺失时自动回填）', () => {
        eq(REAL_GAME_DATA.CHARACTERS.length, 10, 'REAL_GAME_DATA.CHARACTERS');
        eq(REAL_GAME_DATA.INSTRUMENTS.length, 42, 'REAL_GAME_DATA.INSTRUMENTS');
        eq(REAL_GAME_DATA.INSTRUMENT_GROUPS.length, 17, 'REAL_GAME_DATA.INSTRUMENT_GROUPS');
        eq(R.getInstrumentByName('微型品鉴仪器')?.name, '微型品鉴仪器', 'getInstrumentByName');
        eq(R.getCharacterByIndex(9)?.name, '黑羽', 'getCharacterByIndex');
        eq(R.getCharacterByIndex(10)?.name, '曳尔沐', 'getCharacterByIndex 新角色');
        eq(R.getInstrumentByName('不存在的仪器'), null, '未知仪器返回 null');
    });

    /* ================= 2. knowledge 契约 ================= */
    console.log('\n== 2. knowledge 契约 ==');
    record('knowledge', 'createKnowledge：覆盖全部 uid、初始全隐藏、对象互相独立', () => {
        const items = richBox('kn');
        const knowledge = R.createKnowledge(items);
        eq(Object.keys(knowledge).length, items.length, 'uid 数');
        for (const item of items) {
            eq(knowledge[item.uid], { quality: false, outline: false, category: false, full: false }, `${item.uid} 初始状态`);
        }
        knowledge[items[0].uid].quality = true;
        eq(knowledge[items[1].uid].quality, false, '状态对象应互相独立');
    });
        record('knowledge', 'applyKnowledgeToUids：full 隐含 quality+outline+category，返回新对象不改入参', () => {
        const items = richBox('kn-apply');
        const knowledge = R.createKnowledge(items);
        const before = knowledgeSnapshot(knowledge);
        const next = R.applyKnowledgeToUids(knowledge, [items[0].uid], 'full');
        eq(knowledgeSnapshot(knowledge), before, '入参不应被修改');
        assert(next !== knowledge, '应返回新对象');
        eq(next[items[0].uid], { quality: true, outline: true, category: true, full: true }, 'full 状态');
        assertFullInvariant(next, 'applyKnowledgeToUids');
        const nextSnapshot = knowledgeSnapshot(next);
        const next2 = R.applyKnowledgeToUids(next, [items[0].uid], 'quality');
        eq(knowledgeSnapshot(next), nextSnapshot, '上一版 knowledge 不应被后续修改');
        eq(next2[items[0].uid], { quality: true, outline: true, category: true, full: true }, '幂等');
    });
    record('knowledge', 'ensureKnowledge / getKnowledge / lacksKnowledge', () => {
        const items = richBox('kn-ensure');
        const partial = { [items[0].uid]: { quality: true } };
        const ensured = R.ensureKnowledge(items, partial);
        eq(Object.keys(ensured).length, items.length, '缺失 uid 自动补齐');
        eq(R.getKnowledge(ensured, items[0].uid), { quality: true, outline: false, category: false, full: false }, 'getKnowledge 归一化');
        eq(R.getKnowledge(ensured, 'missing-uid'), { quality: false, outline: false, category: false, full: false }, '缺失 uid 返回全隐藏');
        eq(R.lacksKnowledge(ensured, items[0].uid, 'outline'), true, '质量已知但轮廓未知');
        const full = R.applyKnowledgeToUids(partial, [items[0].uid], 'full');
        eq(R.lacksKnowledge(full, items[0].uid, 'quality'), false, 'full 后品质已知');
    });
    record('knowledge', '品质色块随机落在实际藏品块内且位置稳定', () => {
        const rng = mulberry32(20261105);
        const seen = new Set();
        for (let index = 0; index < 24; index += 1) {
            const item = makeItem({
                uid: `marker-${index}`,
                w: 3,
                h: 3,
                cells: 9,
            });
            item.x = 2;
            item.y = 4;
            const knowledge = R.createKnowledge([item]);
            const next = R.applyKnowledgeToUids(knowledge, [item.uid], 'quality', [item], rng);
            const state = next[item.uid];
            assert(state.markerX >= 2 && state.markerX <= 4, 'markerX 应在藏品块内');
            assert(state.markerY >= 4 && state.markerY <= 6, 'markerY 应在藏品块内');
            seen.add(`${state.markerX},${state.markerY}`);
            const stable = R.applyKnowledgeToUids(next, [item.uid], 'quality', [item], mulberry32(99));
            eq(stable[item.uid].markerX, state.markerX, '重复揭示不应重抽 X');
            eq(stable[item.uid].markerY, state.markerY, '重复揭示不应重抽 Y');
        }
        assert(seen.size > 1, '多次揭示应产生不同随机位置');
    });

    /* ================= 3. 统计辅助 ================= */
    console.log('\n== 3. 统计辅助 ==');
    record('统计', 'getColorStats / getAllColorStats', () => {
        const items = [
            makeItem({ quality: 'gold', cells: 2, price: 10000 }),
            makeItem({ quality: 'gold', cells: 3, price: 20000 }),
            makeItem({ quality: 'blue', cells: 1, price: 500 }),
        ];
        const stats = R.getColorStats(items, 'gold');
        eq([stats.count, stats.cells, stats.totalValue, stats.avgValue], [2, 5, 30000, 15000], 'gold 统计');
        eq(R.getColorStats(items, 'red').avgValue, 0, '空品质均价 0');
        eq(R.getAllColorStats(items).length, 7, '7 种品质');
    });
    record('统计', 'getTotalStats / getCellSizeStats / getCountsByCategory / getCategoryStats', () => {
        const items = [
            makeItem({ category: '古董', cells: 2, price: 100 }),
            makeItem({ category: '古董', cells: 3, price: 200 }),
            makeItem({ category: '宝石', cells: 1, price: 300 }),
        ];
        const totals = R.getTotalStats(items);
        eq([totals.count, totals.cells, totals.totalValue, totals.avgValue], [3, 6, 600, 200], '总计');
        eq(R.getCellSizeStats(items, 2).count, 1, '二格件数');
        eq(R.getCountsByCategory(items)['古董'], 2, '古董件数');
        eq(R.getCountsByCategory(items)['食品'], 0, '食品件数');
        const categoryStats = R.getCategoryStats(items);
        eq(categoryStats.length, 6, '6 品类');
        eq(categoryStats.find((row) => row.category === '古董').totalValue, 300, '古董总价值');
    });
    record('统计', 'countPurpleGoldRed / getHighestQualityItems / getLargestCellItems / formatThousands', () => {
        const items = [
            makeItem({ quality: 'blue', cells: 1 }),
            makeItem({ quality: 'red', cells: 9 }),
            makeItem({ quality: 'red_special', cells: 4 }),
        ];
        eq(R.countPurpleGoldRed(items), 2, '紫金红（含特殊红）');
        eq(R.getHighestQualityItems(items).length, 1, '最高品质件数');
        eq(R.getLargestCellItems(items)[0].def.cells, 9, '最大格数');
        eq(R.formatThousands(51613), '51,613', '千分位');
        eq(R.getQualityLabel('purple'), '紫色', '品质标签');
        eq(R.getQualityOrder('red_special'), 6, '品质档位');
    });

    /* ================= 4. 42 件仪器 ================= */
    console.log('\n== 4. 仪器（42 件逐件执行） ==');
    for (const instrument of R.INSTRUMENTS) {
        record('仪器', `${instrument.name}（${instrument.category}/${instrument.display}）`, () => {
            const items = richBox(`inst-${instrument.name}`);
            const knowledge = R.createKnowledge(items);
            const knowledgeBefore = knowledgeSnapshot(knowledge);
            const result = R.applyInstrumentToKnowledge(
                items,
                knowledge,
                instrument.name,
                mulberry32(20261103),
            );
            eq(knowledgeSnapshot(knowledge), knowledgeBefore, '不得修改入参 knowledge');
            assert(result.knowledge !== knowledge, '应返回新的 knowledge 对象');
            assertAllUidsCovered(result.knowledge, items);
            assertFullInvariant(result.knowledge, instrument.name);
            assert(typeof result.message === 'string' && result.message.length > 0, 'message 为空');
            includes(result.message, `【${instrument.name}】`, '文案应带仪器名前缀');
            includes(result.message, instrument.effect.replace(/。$/, ''), '文案应含效果原文');

            const kind = expectedInstrumentKind(instrument);
            if (kind === 'stat') {
                eq(
                    knowledgeSnapshot(result.knowledge),
                    knowledgeBefore,
                    '统计类仪器不得改 knowledge',
                );
                const expectedText = expectedStatText(instrument, items);
                includes(result.message, `：${expectedText}。`, '统计数值／千分位');
            } else if (kind === 'value') {
                eq(
                    knowledgeSnapshot(result.knowledge),
                    knowledgeBefore,
                    '特殊估值仪器只出文字，不改 knowledge',
                );
                matches(result.message, /价值：[\d,]+/, '特殊估值数值');
            } else {
                const count = expectedInstrumentCount(instrument);
                const before = {
                    quality: countKnown(knowledge, 'quality'),
                    outline: countKnown(knowledge, 'outline'),
                    full: countKnown(knowledge, 'full'),
                };
                const after = {
                    quality: countKnown(result.knowledge, 'quality'),
                    outline: countKnown(result.knowledge, 'outline'),
                    full: countKnown(result.knowledge, 'full'),
                };
                if (kind === 'full') eq(after.full - before.full, count, '完整信息揭示件数');
                if (kind === 'quality') eq(after.quality - before.quality, count, '品质揭示件数');
                if (kind === 'outline') eq(after.outline - before.outline, count, '轮廓揭示件数');

                // 定向品鉴仪器只揭示目标品类
                if (instrument.category === '品鉴' && String(instrument.target).includes('类藏品')) {
                    const categoryMatch = String(instrument.target).match(
                        /(古董|宝石|科技|日用|食品|异象)类藏品/,
                    );
                    if (categoryMatch) {
                        for (const item of items) {
                            if (!result.knowledge[item.uid].quality) continue;
                            eq(item.def.category, categoryMatch[1], '定向品鉴只应揭示目标品类');
                            eq(result.knowledge[item.uid].category, true, '定向品鉴应同时记录类型已知');
                        }
                    }
                }
            }
            coverage.instruments.add(instrument.name);
        });
    }
    record('仪器', '特殊鉴定仪器：完整信息落在所占格数最多的藏品上', () => {
        const items = richBox('inst-special-full');
        const largestUids = new Set(R.getLargestCellItems(items).map((item) => item.uid));
        const knowledge = R.createKnowledge(items);
        const result = R.applyInstrumentToKnowledge(items, knowledge, '特殊鉴定仪器');
        const fullItems = items.filter((item) => result.knowledge[item.uid].full);
        eq(fullItems.length, 1, '只鉴定 1 件');
        assert(largestUids.has(fullItems[0].uid), '鉴定对象应为最大格数藏品');
    });
    record('仪器', '至尊鉴定仪器：优先信息完全未知且品质最高的藏品', () => {
        const items = richBox('inst-supreme');
        const topUids = new Set(
            items.filter((item) => item.def.quality === 'red_special').map((item) => item.uid),
        );
        const prepared = R.applyKnowledgeToUids(R.createKnowledge(items), [...topUids], 'full');
        const result = R.applyInstrumentToKnowledge(items, prepared, '至尊鉴定仪器');
        const newlyFull = items.filter(
            (item) => result.knowledge[item.uid].full && !topUids.has(item.uid),
        );
        eq(newlyFull.length, 1, '应新鉴定 1 件');
        eq(newlyFull[0].def.quality, 'red', '退化为次高（red）品质');
        const allFull = R.applyKnowledgeToUids(
            prepared,
            items.map((item) => item.uid),
            'full',
        );
        const degraded = R.applyInstrumentToKnowledge(items, allFull, '至尊鉴定仪器');
        eq(knowledgeSnapshot(degraded.knowledge), knowledgeSnapshot(allFull), '无目标时 knowledge 不变');
        includes(degraded.message, '暂无可揭示目标', '无目标提示');
    });
    record('仪器', '至尊鉴定仪器：仅有品质/轮廓等部分信息时不能进入候选池', () => {
        const items = richBox('inst-supreme-partial');
        const topUids = items
            .filter((item) => item.def.quality === 'red_special')
            .map((item) => item.uid);
        const partial = R.applyKnowledgeToUids(R.createKnowledge(items), topUids, 'quality');
        const result = R.applyInstrumentToKnowledge(items, partial, '至尊鉴定仪器');
        const chosen = items.find(
            (item) => result.knowledge[item.uid].full && !topUids.includes(item.uid),
        );
        assert(Boolean(chosen), '应跳过仅揭示品质的最高品质藏品');
        eq(chosen.def.quality, 'red', '应选择下一档中完全未知的藏品');
        assert(
            topUids.every((uid) => !result.knowledge[uid].full),
            '仅有部分信息的最高品质藏品不应被鉴定',
        );
    });
    record('仪器', '至尊鉴定仪器：仅知道类型时仍视为信息完全未知', () => {
        const items = richBox('inst-supreme-category');
        const topUids = new Set(
            items
                .filter((item) => item.def.quality === 'red_special')
                .map((item) => item.uid),
        );
        const categoryOnly = R.applyKnowledgeToUids(
            R.createKnowledge(items),
            [...topUids],
            'category',
        );
        const result = R.applyInstrumentToKnowledge(items, categoryOnly, '至尊鉴定仪器');
        const chosen = items.find(
            (item) => result.knowledge[item.uid].full && topUids.has(item.uid),
        );
        assert(Boolean(chosen), '仅知道类型不应阻止最高品质藏品进入候选池');
        eq(chosen.def.quality, 'red_special', '应选择最高品质藏品');
    });
    record('仪器', '只有明确要求未知的仪器才排除已知目标', () => {
        const items = richBox('inst-known');
        const knowledge = R.applyKnowledgeToUids(
            R.createKnowledge(items),
            items.map((item) => item.uid),
            'full',
        );
        const before = knowledgeSnapshot(knowledge);
        for (const instrument of R.INSTRUMENTS.filter((row) => row.category !== '统计')) {
            const result = R.applyInstrumentToKnowledge(items, knowledge, instrument.name);
            eq(knowledgeSnapshot(knowledge), before, `${instrument.name} 不应改入参`);
            if (expectedInstrumentKind(instrument) === 'value') continue;
            if (instrument.name === '至尊鉴定仪器') {
                includes(result.message, '暂无可揭示目标', '至尊鉴定明确要求完全未知');
            } else {
                assert(!result.message.includes('暂无可揭示目标'), `${instrument.name} 应允许重复命中已知藏品`);
            }
        }
    });
    record('仪器', '未知仪器 / 空箱子不报错', () => {
        const items = richBox('inst-edge');
        const knowledge = R.createKnowledge(items);
        const unknown = R.applyInstrumentToKnowledge(items, knowledge, '不存在的仪器');
        includes(unknown.message, '未知仪器', '未知仪器提示');
        eq(knowledgeSnapshot(unknown.knowledge), knowledgeSnapshot(knowledge), '未知仪器不改 knowledge');
        const empty = R.applyInstrumentToKnowledge([], R.createKnowledge([]), '微型品鉴仪器');
        includes(empty.message, '暂无可揭示目标', '空箱子降级提示');
        const emptyStat = R.applyInstrumentToKnowledge([], R.createKnowledge([]), '金品计数仪器');
        includes(emptyStat.message, '：0。', '空箱子统计为 0');
    });

    /* ================= 5. 10 个角色 ================= */
    console.log('\n== 5. 角色（10 个角色 / 全部结构化技能行） ==');
    const allSkillRows = R.CHARACTERS.reduce((sum, character) => sum + character.skills.length, 0);
    const coveredRows = new Set();

    // 5.1 每回合消息数：独立 oracle 校验每个结构化技能行的触发回合
    for (const character of R.CHARACTERS) {
        record('角色', `${character.name}｜${character.skill}：1~6 回合消息数符合结构化触发回合`, () => {
            const items = richBox(`char-${character.index}`);
            let knowledge = R.createKnowledge(items);
            let memory = {};
            for (let round = 1; round <= 6; round += 1) {
                const knowledgeBefore = knowledgeSnapshot(knowledge);
                const memoryBefore = knowledgeSnapshot(memory);
                const result = R.applyCharacterSkillsForRound(
                    items,
                    knowledge,
                    character.index,
                    round,
                    memory,
                    mulberry32(1000 + character.index * 100 + round),
                    { previousBidRank: 1 },
                );
                eq(knowledgeSnapshot(knowledge), knowledgeBefore, '不得修改入参 knowledge');
                eq(knowledgeSnapshot(memory), memoryBefore, '不得修改入参 memory');
                assert(result.knowledge !== knowledge, '应返回新 knowledge');
                assert(typeof result.memory === 'object' && result.memory !== null, 'memory 应为对象');
                assert(Array.isArray(result.messages), 'messages 应为数组');
                assertAllUidsCovered(result.knowledge, items, `${character.name} 第 ${round} 回合`);
                assertFullInvariant(result.knowledge, `${character.name} 第 ${round} 回合`);
                for (const message of result.messages) {
                    assert(typeof message === 'string' && message.length > 0, '消息为空');
                }
                const triggeredRows = character.skills.filter((row) => rowRoundMatches(row, round));
                // 黑羽 6 条启言在同一回合共享 1 次随机揭示（memory.fate 去重）
                const expected = character.name === '黑羽'
                    ? (triggeredRows.length > 0 ? 1 : 0)
                    : triggeredRows.length;
                eq(result.messages.length, expected, `第 ${round} 回合消息数`);
                for (const row of triggeredRows) {
                    if (character.name === '黑羽') continue;
                    coveredRows.add(`${character.index}:${character.skills.indexOf(row)}`);
                }
                knowledge = result.knowledge;
                memory = result.memory;
            }
            coverage.characters.add(character.name);
        });
    }

    // 5.2 各角色语义
    record('角色', '阿德勒｜无鹿：1~4 回合分别展示白/绿/蓝/紫轮廓，第 5 回合不触发', () => {
        const character = R.getCharacterByIndex(1);
        const items = richBox('adler');
        let knowledge = R.createKnowledge(items);
        const expectations = [[1, 'white'], [2, 'green'], [3, 'blue'], [4, 'purple']];
        for (const [round, quality] of expectations) {
            const result = R.applyCharacterSkillsForRound(items, knowledge, 1, round, {}, mulberry32(round));
            eq(result.messages.length, 1, `第 ${round} 回合消息数`);
            includes(result.messages[0], '轮廓', `第 ${round} 回合文案`);
            for (const item of items) {
                if (item.def.quality !== quality) continue;
                eq(result.knowledge[item.uid].outline, true, `${quality} 应已掌握轮廓`);
            }
            knowledge = result.knowledge;
        }
        eq(
            R.applyCharacterSkillsForRound(items, knowledge, 1, 5, {}).messages.length,
            0,
            '第 5 回合不触发',
        );
        eq(character.name, '阿德勒', '角色 index 1');
    });
    record('角色', '哈尼娅｜抽牌！：开局 5 件品质+轮廓，之后第2~5回合各2件完全未知品质', () => {
        const items = richBox('haniya');
        const first = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 2, 1, {}, mulberry32(2));
        eq(first.messages.length, 1, '第 1 回合只触发开场技能');
        includes(first.messages[0], '5件', '开局件数');
        eq(countKnown(first.knowledge, 'quality'), 5, '开局品质件数 = 5');
        eq(countKnown(first.knowledge, 'outline'), 5, '开局轮廓件数 = 5');
        const second = R.applyCharacterSkillsForRound(items, first.knowledge, 2, 2, first.memory, mulberry32(3));
        eq(second.messages.length, 1, '第 2 回合触发每回合技能');
        includes(second.messages[0], '2件', '每回合件数');
        eq(countKnown(second.knowledge, 'quality'), 7, '第 2 回合再揭示 2 件品质');
        const fifth = R.applyCharacterSkillsForRound(items, second.knowledge, 2, 5, second.memory, mulberry32(4));
        eq(fifth.messages.length, 1, '第 5 回合仍触发每回合技能（含第5回合）');
        includes(fifth.messages[0], '2件', '每回合件数');
        eq(countKnown(fifth.knowledge, 'quality'), 9, '第 5 回合再揭示 2 件品质');
    });
    record('角色', '九原｜玫约速递：开局最高品质轮廓，此后每回合 1 件品质+轮廓', () => {
        const items = richBox('jiuyuan');
        const start = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 3, 1, {}, mulberry32(4));
        eq(start.messages.length, 1, '第 1 回合只触发开场技能');
        const outlined = items.filter((item) => start.knowledge[item.uid].outline);
        eq(outlined.length, 1, '开局只展示 1 件最高品质轮廓');
        const topQuality = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]));
        assert(
            outlined.some((item) => QUALITY_ORDER[item.def.quality] === topQuality),
            '开局应展示最高品质藏品的轮廓',
        );
        eq(countKnown(start.knowledge, 'quality'), 0, '第 1 回合不触发此后每回合技能');
        const next = R.applyCharacterSkillsForRound(items, start.knowledge, 3, 2, start.memory, mulberry32(5));
        eq(next.messages.length, 1, '第 2 回合 1 条');
        eq(countKnown(next.knowledge, 'quality'), 1, '第 2 回合展示 1 件品质');
        eq(countKnown(next.knowledge, 'outline'), 2, '第 2 回合再展示 1 件轮廓');
        eq(countKnown(next.knowledge, 'full'), 0, '品质+轮廓不等于完整信息');
    });
    record('角色', '小吱｜下午茶：开局 8 件轮廓，第 3 回合完整展示同一批 8 件（memory）', () => {
        const items = richBox('xiaozhi');
        const first = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 4, 1, {}, mulberry32(6));
        eq(first.messages.length, 1, '开局 1 条');
        includes(first.messages[0], '8件', '开局件数');
        const firstUids = items.filter((item) => first.knowledge[item.uid].outline).map((item) => item.uid);
        eq(firstUids.length, 8, '开局 8 件轮廓');
        eq(countFull(first.knowledge), 0, '开局不应完整展示');
        eq(first.memory.afternoonTea?.uids?.slice().sort(), firstUids.slice().sort(), 'memory 记录首轮 8 件');
        eq(JSON.parse(JSON.stringify(first.memory)), first.memory, 'memory 必须可 JSON 序列化');
        // 用 JSON 往返后的 memory（模拟服务端持久化/重连）继续第 3 回合
        const persistedMemory = JSON.parse(JSON.stringify(first.memory));
        const third = R.applyCharacterSkillsForRound(items, first.knowledge, 4, 3, persistedMemory, mulberry32(7));
        eq(third.messages.length, 1, '第 3 回合 1 条');
        includes(third.messages[0], '已确认', '第 3 回合完整展示');
        const fullUids = items.filter((item) => third.knowledge[item.uid].full).map((item) => item.uid).sort();
        eq(fullUids, firstUids.slice().sort(), '第 3 回合应完整展示开局同一批 8 件');
        assertFullInvariant(third.knowledge, '小吱第三回合');
    });
    record('角色', '小吱｜下午茶：未记录首轮目标时第 3 回合降级随机 8 件', () => {
        const items = richBox('xiaozhi-degrade');
        const third = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 4, 3, {}, mulberry32(8));
        eq(countFull(third.knowledge), 8, '降级后随机完整展示 8 件');
        includes(third.messages[0], '未记录首轮展示', '降级提示');
    });
    record('角色', '哈索尔｜上膛：仅第 5 回合展示全部藏品品质', () => {
        const items = richBox('hathor');
        const fourth = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 5, 4, {}, mulberry32(9));
        eq(fourth.messages.length, 0, '第 4 回合不触发');
        const fifth = R.applyCharacterSkillsForRound(items, fourth.knowledge, 5, 5, fourth.memory, mulberry32(10));
        eq(fifth.messages.length, 1, '第 5 回合触发');
        eq(countKnown(fifth.knowledge, 'quality'), items.length, '全部品质已知');
        includes(fifth.messages[0], '全部藏品', '文案');
    });
    record('角色', '埃德嘉｜图书馆守则：竞拍开始展示白/绿/蓝的品质和轮廓', () => {
        const items = richBox('edgar');
        const result = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 6, 1, {}, mulberry32(11));
        eq(result.messages.length, 1, '第 1 回合触发');
        for (const item of items) {
            const shouldKnow = ['white', 'green', 'blue'].includes(item.def.quality);
            eq(
                [result.knowledge[item.uid].quality, result.knowledge[item.uid].outline],
                [shouldKnow, shouldKnow],
                `${item.def.quality} 品质/轮廓`,
            );
        }
        includes(result.messages[0], '品质和轮廓', '文案');
        eq(
            R.applyCharacterSkillsForRound(items, result.knowledge, 6, 2, result.memory).messages.length,
            0,
            '第 2 回合不触发',
        );
    });
    record('角色', '达芙蒂尔｜千眼其一：竞拍开始只显示紫/金/红总件数（不改 knowledge）', () => {
        const items = richBox('daphne');
        const knowledge = R.createKnowledge(items);
        const before = knowledgeSnapshot(knowledge);
        const result = R.applyCharacterSkillsForRound(items, knowledge, 7, 1, {}, mulberry32(12));
        eq(knowledgeSnapshot(result.knowledge), before, '不改 knowledge');
        eq(result.messages.length, 1, '第 1 回合触发');
        matches(result.messages[0], /总件数：\d+。/, '总件数文案');
        includes(result.messages[0], `总件数：${countPurpleGoldRed(items)}。`, '紫金红总件数');
    });
    record('角色', '浔｜时间长河：1~3 回合各 1 种未知类型整类轮廓，第 5 回合品质已知者轮廓', () => {
        const items = richBox('xun');
        let knowledge = R.createKnowledge(items);
        let memory = {};
        const seenCategories = new Set();
        for (const round of [1, 2, 3]) {
            const beforeOutlined = new Set(
                items.filter((item) => knowledge[item.uid].outline).map((item) => item.uid),
            );
            const result = R.applyCharacterSkillsForRound(
                items, knowledge, 8, round, memory, mulberry32(20 + round),
            );
            eq(result.messages.length, 1, `第 ${round} 回合触发`);
            includes(result.messages[0], '1种', '1 种类型文案');
            const newly = items.filter(
                (item) => result.knowledge[item.uid].outline && !beforeOutlined.has(item.uid),
            );
            assert(newly.length > 0, `第 ${round} 回合应揭示轮廓`);
            const categories = new Set(newly.map((item) => item.def.category));
            eq(categories.size, 1, `第 ${round} 回合只揭示 1 种类型`);
            for (const item of newly) {
                eq(result.knowledge[item.uid].category, true, `第 ${round} 回合类型已知`);
            }
            seenCategories.add([...categories][0]);
            knowledge = result.knowledge;
            memory = result.memory;
        }
        eq(seenCategories.size, 3, '1~3 回合共 3 种不同类型');
        eq(
            R.applyCharacterSkillsForRound(items, knowledge, 8, 4, memory).messages.length,
            0,
            '第 4 回合不触发',
        );
        // 制造「品质已知且轮廓未知」的藏品后走第 5 回合
        const pending = items.filter((item) => !knowledge[item.uid].outline).slice(0, 6);
        assert(pending.length > 0, '应仍有未掌握轮廓的藏品');
        const withQuality = R.applyKnowledgeToUids(
            knowledge,
            pending.map((item) => item.uid),
            'quality',
        );
        const fifth = R.applyCharacterSkillsForRound(items, withQuality, 8, 5, memory, mulberry32(29));
        eq(fifth.messages.length, 1, '第 5 回合触发');
        for (const item of items) {
            if (fifth.knowledge[item.uid].quality) {
                eq(fifth.knowledge[item.uid].outline, true, '品质已知藏品应展示轮廓');
            }
        }
        includes(fifth.messages[0], '已标记', '第 5 回合文案');
    });
    record('角色', '黑羽｜未卜先知：1/3/5 回合随机揭示 6 条命运启言之一（每回合仅 1 条）', () => {
        const seenFates = new Set();
        const rng = mulberry32(20261111);
        for (let attempt = 0; attempt < 60; attempt += 1) {
            const items = richBox(`heiyu-${attempt}`);
            const knowledge = R.createKnowledge(items);
            const before = knowledgeSnapshot(knowledge);
            const round = [1, 3, 5][attempt % 3];
            const result = R.applyCharacterSkillsForRound(items, knowledge, 9, round, {}, rng);
            eq(result.messages.length, 1, `第 ${round} 回合只应揭示 1 条启言`);
            matches(result.messages[0], /【未卜先知】命运的启言[1-6]：/, '启言文案');
            const index = Number(result.messages[0].match(/命运的启言(\d+)/)[1]);
            const qualityDelta = countKnown(result.knowledge, 'quality') - countKnown(knowledge, 'quality');
            const outlineDelta = countKnown(result.knowledge, 'outline') - countKnown(knowledge, 'outline');
            const fullDelta = countFull(result.knowledge) - countFull(knowledge);
            if (index === 1) {
                includes(result.messages[0], `总件数：${items.length}`, '启言1 总件数');
                eq(knowledgeSnapshot(result.knowledge), before, '启言1 不改 knowledge');
            } else if (index === 2) {
                eq(outlineDelta, 1, '启言2 展示 1 件轮廓');
                const top = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]));
                const revealed = items.find(
                    (item) => result.knowledge[item.uid].outline && !knowledge[item.uid].outline,
                );
                eq(QUALITY_ORDER[revealed.def.quality], top, '启言2 最高品质');
            } else if (index === 3) {
                eq(fullDelta, 3, '启言3 完整展示 3 件');
            } else if (index === 4) {
                eq(qualityDelta, 6, '启言4 展示 6 件品质');
            } else if (index === 5) {
                eq(outlineDelta, 6, '启言5 展示 6 件轮廓');
            } else {
                matches(result.messages[0], /价值：[\d,]+/, '启言6 价值');
                eq(knowledgeSnapshot(result.knowledge), before, '启言6 不改 knowledge');
            }
            assertFullInvariant(result.knowledge, '黑羽启言');
            seenFates.add(index);
            const rowIndex = R.CHARACTERS.find((character) => character.index === 9).skills.findIndex(
                (row) => String(row.display || '').startsWith(`命运的启言${index}`),
            );
            coveredRows.add(`9:${rowIndex}`);
        }
        eq([...seenFates].sort(), [1, 2, 3, 4, 5, 6], '60 次抽取应覆盖全部 6 条启言');
        for (const round of [2, 4]) {
            const items = richBox(`heiyu-${round}`);
            eq(
                R.applyCharacterSkillsForRound(
                    items, R.createKnowledge(items), 9, round, {}, mulberry32(31),
                ).messages.length,
                0,
                `第 ${round} 回合不应触发`,
            );
        }
    });
    record('角色', '黑羽｜启言2不去重且官方概率为启言6固定15%', () => {
        const items = richBox('heiyu-fate2-known');
        const topOrder = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]));
        const topUids = items
            .filter((item) => QUALITY_ORDER[item.def.quality] === topOrder)
            .map((item) => item.uid);
        const knownOutlines = R.applyKnowledgeToUids(
            R.createKnowledge(items),
            topUids,
            'outline',
        );
        let first = true;
        const fate2Rng = () => {
            if (first) {
                first = false;
                return 0.32;
            }
            return 0.5;
        };
        const fate2 = R.applyCharacterSkillsForRound(
            items,
            knownOutlines,
            9,
            1,
            {},
            fate2Rng,
        );
        eq(fate2.messages.length, 1, '启言2仍应触发');
        includes(fate2.messages[0], '命运的启言2', '应抽到启言2');
        assert(!fate2.messages[0].includes('暂无可揭示目标'), '最高品质轮廓已知也必须照常抽取');

        const rollFate = (roll) => {
            let firstRoll = true;
            return () => {
                if (firstRoll) {
                    firstRoll = false;
                    return roll;
                }
                return 0.5;
            };
        };
        const fate6 = R.applyCharacterSkillsForRound(
            items, R.createKnowledge(items), 9, 1, {}, rollFate(0.149),
        );
        includes(fate6.messages[0], '命运的启言6', '0~15% 区间应命中启言6');
        const fate1 = R.applyCharacterSkillsForRound(
            items, R.createKnowledge(items), 9, 1, {}, rollFate(0.151),
        );
        includes(fate1.messages[0], '命运的启言1', '15% 之后应进入启言1-5等概率区间');
    });
    record('角色', '曳尔沐｜神秘来电：弃权也触发场外来电，并按缺失维度补情报', () => {
        const items = richBox('yeermu');
        const knowledge = R.createKnowledge(items);
        const otherKnowledge = { self: R.createKnowledge(items), other: R.createKnowledge(items) };
        for (const item of items) {
            otherKnowledge.other[item.uid].full = true;
        }
        const normal = R.applyCharacterSkillsForRound(
            items,
            knowledge,
            10,
            1,
            {},
            mulberry32(211),
            { previousBidRank: 1, previousBidWasHighest: true, otherKnowledge, selfSeatId: 'self' },
        );
        eq(normal.messages.length, 1, '最高价时只触发主技能');
        includes(normal.messages[0], '【神秘来电】', '主技能文案');
        eq(countKnown(normal.knowledge, 'outline') - countKnown(knowledge, 'outline'), 4, '主技能揭示 4 件轮廓');

        const highest = R.applyCharacterSkillsForRound(
            items,
            normal.knowledge,
            10,
            2,
            {},
            mulberry32(212),
            { previousBidRank: 1, previousBidWasHighest: true, otherKnowledge, selfSeatId: 'self' },
        );
        eq(highest.messages.length, 1, '上回合最高价时不应触发场外来电');
        assert(highest.messages.every((message) => !message.includes('【场外来电】')), '最高价不得出现场外来电');

        const rank2 = R.applyCharacterSkillsForRound(
            items,
            normal.knowledge,
            10,
            2,
            {},
            mulberry32(213),
            { previousBidRank: 2, otherKnowledge, selfSeatId: 'self' },
        );
        eq(rank2.messages.length, 2, '上回合名次第 2 时应触发场外来电');
        assert(rank2.messages.some((message) => message.includes('【场外来电】')), '场外来电文案');
        eq(countFull(rank2.knowledge) - countFull(normal.knowledge), 3, '场外来电展示 3 件完整信息');

        const passed = R.applyCharacterSkillsForRound(
            items,
            normal.knowledge,
            10,
            2,
            {},
            mulberry32(214),
            {
                previousBidRank: null,
                previousBidWasHighest: false,
                otherKnowledge,
                selfSeatId: 'self',
            },
        );
        eq(passed.messages.length, 2, '上回合明确弃权应视为非最高并触发场外来电');
        assert(passed.messages.some((message) => message.includes('【场外来电】')), '弃权场外来电文案');

        const partialItems = richBox('yeermu-partial').slice(0, 4);
        const partialSelf = R.createKnowledge(partialItems);
        const partialOther = R.createKnowledge(partialItems);
        for (const item of partialItems) partialSelf[item.uid].quality = true;
        partialOther[partialItems[0].uid].outline = true;
        partialOther[partialItems[1].uid].quality = true;
        partialOther[partialItems[2].uid].full = true;
        partialOther[partialItems[3].uid].category = true;
        const partial = R.applyCharacterSkillsForRound(
            partialItems,
            partialSelf,
            10,
            2,
            {},
            mulberry32(215),
            {
                previousBidWasHighest: false,
                otherKnowledge: { self: partialSelf, other: partialOther },
                selfSeatId: 'self',
            },
        );
        const [outlineOnly, duplicateOnly, fullKnown, categoryOnly] = partialItems.map(
            (item) => partial.knowledge[item.uid],
        );
        eq(
            {
                quality: outlineOnly.quality,
                outline: outlineOnly.outline,
                category: outlineOnly.category,
                full: outlineOnly.full,
            },
            { quality: true, outline: true, category: false, full: false },
            '自身已知品质、他人只知道轮廓时只补轮廓',
        );
        eq(
            {
                outline: duplicateOnly.outline,
                category: duplicateOnly.category,
                full: duplicateOnly.full,
            },
            { outline: false, category: false, full: false },
            '他人情报与自身已知维度重复时不得入选',
        );
        eq(fullKnown.full, true, '他人掌握完整信息时应完整揭示');
        eq(
            {
                quality: categoryOnly.quality,
                outline: categoryOnly.outline,
                category: categoryOnly.category,
                full: categoryOnly.full,
            },
            { quality: true, outline: false, category: true, full: false },
            '他人只知道类型时只补类型',
        );
        coveredRows.add('10:0');
        coveredRows.add('10:1');
    });
    record('角色', '第 6 回合：所有角色技能均不触发', () => {
        for (const character of R.CHARACTERS) {
            const items = richBox(`round6-${character.index}`);
            const result = R.applyCharacterSkillsForRound(
                items, R.createKnowledge(items), character.index, 6, {}, mulberry32(40),
            );
            eq(result.messages.length, 0, `${character.name} 第 6 回合不应触发`);
        }
    });

    /* ================= 6. 综合边界 ================= */
    console.log('\n== 6. 综合边界 ==');
    record('边界', '空箱子：仪器 / 角色不报错且返回合法结构', () => {
        const empty = [];
        const knowledge = R.createKnowledge(empty);
        eq(knowledge, {}, '空箱 knowledge');
        const inst = R.applyInstrumentToKnowledge(empty, knowledge, '微型品鉴仪器');
        assert(typeof inst.message === 'string' && inst.message.length > 0, '空箱仪器 message');
        const char = R.applyCharacterSkillsForRound(empty, knowledge, 1, 1, {});
        assert(Array.isArray(char.messages), '空箱角色 messages');
        eq(typeof char.knowledge, 'object', '空箱角色 knowledge');
    });
    record('边界', 'knowledge 缺失条目：返回结果自动补齐覆盖箱内全部 uid', () => {
        const items = richBox('edge-ensure');
        const result = R.applyInstrumentToKnowledge(items, {}, '微型品鉴仪器');
        eq(Object.keys(result.knowledge).length, items.length, '补齐全部 uid');
        eq(countKnown(result.knowledge, 'quality'), 2, '揭示 2 件品质');
        const characterResult = R.applyCharacterSkillsForRound(items, {}, 1, 1, {});
        assertAllUidsCovered(characterResult.knowledge, items, '角色补齐');
    });
    record('边界', '未知角色 index：不报错且不改 knowledge', () => {
        const items = richBox('edge-char');
        const knowledge = R.createKnowledge(items);
        const before = knowledgeSnapshot(knowledge);
        const result = R.applyCharacterSkillsForRound(items, knowledge, 999, 1, {});
        eq(result.messages, [], '无消息');
        eq(knowledgeSnapshot(result.knowledge), before, '不改 knowledge');
        eq(result.memory, {}, 'memory 保持空对象');
    });
    record('边界', '角色技能跨回合 memory 可序列化且不影响其他角色', () => {
        const items = richBox('edge-memory');
        const first = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 4, 1, {}, mulberry32(50));
        const serialized = JSON.stringify(first.memory);
        const memory = JSON.parse(serialized);
        const third = R.applyCharacterSkillsForRound(items, first.knowledge, 4, 3, memory, mulberry32(51));
        eq(countFull(third.knowledge), 8, 'JSON 往返后仍能复现首轮 8 件');
        const other = R.applyCharacterSkillsForRound(items, R.createKnowledge(items), 1, 1, first.memory);
        eq(other.messages.length, 1, '其他角色使用该 memory 不受影响');
    });

    /* ================= 覆盖矩阵与结果 ================= */
    const failed = results.filter((row) => !row.ok);
    console.log('\n============================== 覆盖矩阵 ==============================');
    console.log(`仪器：${coverage.instruments.size}/${R.INSTRUMENTS.length} 件`);
    console.log(
        `角色：${coverage.characters.size}/${R.CHARACTERS.length} 个（${[...coverage.characters].join('、')}）`,
    );
    console.log(`结构化技能行：${coveredRows.size}/${allSkillRows} 行`);
    console.log(`用例：${results.length - failed.length}/${results.length} 通过`);
    console.log('======================================================================');
    if (failed.length > 0) {
        console.log('\n失败用例：');
        for (const row of failed) {
            console.log(`  - [${row.group}] ${row.name}`);
            console.log(`    ${row.error instanceof Error ? row.error.message : String(row.error)}`);
        }
        process.exitCode = 1;
    } else if (coveredRows.size !== allSkillRows) {
        console.log(`\n覆盖不全：结构化技能行 ${coveredRows.size}/${allSkillRows} 未全部覆盖 ❌`);
        process.exitCode = 1;
    } else {
        console.log('\n全部用例通过 ✅');
    }
}

try {
    main();
} catch (error) {
    console.error('\n测试运行失败：', error);
    process.exitCode = 1;
}
