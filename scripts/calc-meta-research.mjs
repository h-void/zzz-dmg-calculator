#!/usr/bin/env node
/**
 * Reproducible ZZZ v3.4.1 Deep Meta Research Pipeline:
 *   - Topic A: v3.4 Potential Vision Boundaries (Vivian 1331 & Ju Fufu 1391 vs top peers across 0+0 / 0+1 / 1+1 / 2+1)
 *   - Topic B: 4 Archetypes (Attack / Anomaly / Rupture / Armorer) × Defense Tiers (477 / 953 / 1588 / Miasma-25% / Miasma-60%)
 *              × 0..6 Limited S-Gold Retention & Crossover Curves
 *
 * Usage:
 *   node scripts/calc-meta-research.mjs
 *   node scripts/calc-meta-research.mjs --dry-run
 *   node scripts/calc-meta-research.mjs --out-md docs/custom.md --out-json docs/reports/custom.json
 *
 * Default outputs:
 *   - docs/potential-and-archetype-analysis-v3.4.1.md
 *   - docs/reports/zzz-v3.4.1-meta-research.json
 */

import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, importRepoModule } from "./_loader.mjs";

function parseCliArgs(argv) {
  const opts = {
    outMd: path.join(REPO_ROOT, "docs", "potential-and-archetype-analysis-v3.4.1.md"),
    outJson: path.join(REPO_ROOT, "docs", "reports", "zzz-v3.4.1-meta-research.json"),
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--out-md" && argv[i + 1]) opts.outMd = path.resolve(REPO_ROOT, argv[++i]);
    else if (arg === "--out-json" && argv[i + 1]) opts.outJson = path.resolve(REPO_ROOT, argv[++i]);
    else if (arg === "--help" || arg === "-h") {
      console.log(`Usage: node scripts/calc-meta-research.mjs [options]
  --out-md <path>    Output Markdown path (default: docs/potential-and-archetype-analysis-v3.4.1.md)
  --out-json <path>  Output JSON path (default: docs/reports/zzz-v3.4.1-meta-research.json)
  --dry-run          Compute and print summary without writing files`);
      process.exit(0);
    }
  }
  return opts;
}

const CLI = parseCliArgs(process.argv.slice(2));

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const formMod = await importRepoModule("src/engine/formulas.ts");
const goldMod = await importRepoModule("src/engine/goldCost.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_WEPS, STAGE_BUFFS, NON_LIM_S_CHARS, NON_LIM_S_WEPS, deepClone } = store;
const {
  simulateTeamV2,
  autoOptimizeTeamDiscs,
  pickBestF2PWeaponForAgent,
  deduplicateSquadUniqueWeapons
} = simMod;
const { deduplicateSquadAuraSets, DEFAULT_MIASMA_DEF_BONUS } = formMod;
const { analyzeTeamGoldCost } = goldMod;
const { makeDefaultSlot, makeDefaultElemResMap } = appMod;

function round(v, d = 4) {
  const p = Math.pow(10, d);
  return Math.round((Number(v) || 0) * p) / p;
}

function fmtPct(v, dec = 1) {
  return `${((Number(v) || 0) * 100).toFixed(dec)}%`;
}

function fmtSignedPct(v, dec = 1) {
  const pct = (Number(v) || 0) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(dec)}%`;
}

function fmtInt(v) {
  return Math.round(Number(v) || 0).toLocaleString("en-US");
}

function makeEnv(overrides = {}) {
  const stageId = overrides.stageId || "none";
  const sb = deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none);
  return {
    metricMode: "dps",
    bangbooId: overrides.bangbooId ?? "b_snap",
    bangbooStar: overrides.bangbooStar ?? null,
    includeBangbooDmg: true,
    swapMode: "standard",
    swapConfig: swapMod.makeDefaultSwapConfig("standard"),
    timelineCoupled: false,
    timelineAnalysis: null,
    timelineCids: [],
    stageId,
    stageBuffs: sb,
    enemyDef: overrides.enemyDef ?? 953,
    enemyRes: overrides.enemyRes ?? 0,
    elemResMap: makeDefaultElemResMap(),
    stunMultBase: overrides.stunMultBase ?? 1.5,
    stunPhysicsMode: "physics",
    stunShare: null,
    dazeThreshold: overrides.dazeThreshold ?? 4200,
    stunDurationBase: overrides.stunDurationBase ?? 12.0,
    anomThresholdScale: overrides.anomThresholdScale ?? 1.0,
    disorderSec: overrides.disorderSec ?? 7.0,
    miasmaFactor: overrides.miasmaFactor ?? 1.0,
    miasmaUptime: overrides.miasmaUptime ?? 0,
    miasmaDefBonus: overrides.miasmaDefBonus ?? 0,
    miasmaDmgRed: overrides.miasmaDmgRed ?? 0,
    bossRoomMods: overrides.bossRoomMods ?? null,
    highAggro: false,
    rollBudget: 28,
    subRollCap: 18,
    potAwakening: overrides.potAwakening ?? true,
    er2pcCountsInit: true
  };
}

const triadSetCache = new Map();

/**
 * Helper: build a 3-slot team with explicit (cid, m, useSig, fourPc?) and apply
 * authentic aura set & unique weapon deduplication. Optimal 4pc+2pc sets are solved
 * once per unique 3-agent triad (at 0+1 baseline) and cached, while simulateTeamV2
 * still dynamically optimizes D4/D5/D6 mains & 28 substats for every tier/defense regime.
 */
function buildConfiguredSquad(specs, env) {
  const slots = specs.map((sp) => {
    const ch = CHAR_MAP[sp.cid];
    const sigW = SC_WEPS[ch.sig];
    const defaultRef = sigW.r === "S" ? (sigW.id === "14155" ? 5 : 1) : 5;
    const mVal = sp.m !== undefined ? sp.m : (ch.r === "A" ? 6 : 0);
    return makeDefaultSlot(sp.cid, mVal, sigW.id, defaultRef, sp.fourPc);
  });

  // Replace non-sig slots with best F2P/4★ weapon (avoiding colliding unique weapons)
  const usedWids = new Set(slots.map((s, idx) => (specs[idx].useSig === false ? null : s.wid)).filter(Boolean));
  for (let i = 0; i < specs.length; i++) {
    if (specs[i].useSig === false) {
      const ch = CHAR_MAP[specs[i].cid];
      const f2p = pickBestF2PWeaponForAgent(ch, SC_WEPS, usedWids);
      slots[i].wid = f2p.wid;
      slots[i].ref = f2p.ref;
      usedWids.add(f2p.wid);
    }
  }

  deduplicateSquadAuraSets(slots, CHAR_MAP);
  return deduplicateSquadUniqueWeapons(slots, CHAR_MAP, SC_WEPS);
}

// ============================================================================
// TOPIC A: v3.4 Potential Vision Deep Dive — Vivian (1331) & Ju Fufu (1391)
// ============================================================================
console.log("[1/2] Topic A: Evaluating v3.4 Potential Vision boundaries (Vivian 1331 & Ju Fufu 1391)...");

const INV_TIERS = [
  { id: "0+0", label: "0+0", m: 0, useSig: false },
  { id: "0+1", label: "0+1", m: 0, useSig: true },
  { id: "1+1", label: "1+1", m: 1, useSig: true },
  { id: "2+1", label: "2+1", m: 2, useSig: true }
];

// A1: Potential Vivian (1331) vs Nangong Yu (1511) / Yuzuha (1411) / Remielle (1581) / Burnice (1171)
const VIVIAN_MATCHUPS = [
  {
    carryCid: "1651",
    carryName: "卡芙卡",
    anchorCid: "1411",
    anchorName: "柚叶",
    bb: "b_pompom",
    rivals: [
      { cid: "1331", label: "薇薇安(潜能Lv.6)", potOn: true },
      { cid: "1331", label: "薇薇安(无潜能基线)", potOn: false },
      { cid: "1511", label: "南宫羽", potOn: true },
      { cid: "1581", label: "蕾米埃尔", potOn: true },
      { cid: "1171", label: "柏妮思(潜能Lv.6)", potOn: true }
    ]
  },
  {
    carryCid: "1541",
    carryName: "普罗米娅",
    anchorCid: "1411",
    anchorName: "柚叶",
    bb: "b_robin",
    rivals: [
      { cid: "1331", label: "薇薇安(潜能Lv.6)", potOn: true },
      { cid: "1331", label: "薇薇安(无潜能基线)", potOn: false },
      { cid: "1581", label: "蕾米埃尔", potOn: true },
      { cid: "1511", label: "南宫羽", potOn: true },
      { cid: "1561", label: "维琳娜", potOn: true }
    ]
  },
  {
    carryCid: "1261",
    carryName: "简",
    anchorCid: "1411",
    anchorName: "柚叶",
    bb: "b_revolver",
    rivals: [
      { cid: "1331", label: "薇薇安(潜能Lv.6)", potOn: true },
      { cid: "1331", label: "薇薇安(无潜能基线)", potOn: false },
      { cid: "1511", label: "南宫羽", potOn: true },
      { cid: "1171", label: "柏妮思(潜能Lv.6)", potOn: true },
      { cid: "1561", label: "维琳娜", potOn: true }
    ]
  },
  {
    carryCid: "1401",
    carryName: "爱丽丝",
    anchorCid: "1411",
    anchorName: "柚叶",
    bb: "b_esme",
    rivals: [
      { cid: "1331", label: "薇薇安(潜能Lv.6)", potOn: true },
      { cid: "1331", label: "薇薇安(无潜能基线)", potOn: false },
      { cid: "1511", label: "南宫羽", potOn: true },
      { cid: "1581", label: "蕾米埃尔", potOn: true },
      { cid: "1171", label: "柏妮思(潜能Lv.6)", potOn: true }
    ]
  }
];

const vivianRows = [];
for (const mu of VIVIAN_MATCHUPS) {
  const rowGroup = {
    carryCid: mu.carryCid,
    carryName: mu.carryName,
    anchorName: mu.anchorName,
    entries: []
  };
  let pot01Ref = 1;
  for (const riv of mu.rivals) {
    const tierResults = {};
    for (const tier of INV_TIERS) {
      const env = makeEnv({ bangbooId: mu.bb, potAwakening: riv.potOn });
      const specs = [
        { cid: mu.carryCid, m: 0, useSig: true },
        { cid: riv.cid, m: tier.m, useSig: tier.useSig },
        { cid: mu.anchorCid, m: 0, useSig: true }
      ];
      const optSlots = buildConfiguredSquad(specs, env);
      const sim = simulateTeamV2(optSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      tierResults[tier.id] = {
        teamDps: Math.round(sim.teamActualDps),
        rivalShare: round((sim.slotResults[1]?.weightedDmg || 0) / Math.max(1, sim.slotResults.reduce((a, b) => a + b.weightedDmg, 0)), 4)
      };
    }
    if (riv.cid === "1331" && riv.potOn) pot01Ref = Math.max(1, tierResults["0+1"].teamDps);
    rowGroup.entries.push({
      rivalCid: riv.cid,
      label: riv.label,
      potOn: riv.potOn,
      tiers: tierResults
    });
  }
  for (const e of rowGroup.entries) {
    e.relVsPotVivian01 = round(e.tiers["0+1"].teamDps / pot01Ref, 4);
  }
  const potE = rowGroup.entries.find((e) => e.rivalCid === "1331" && e.potOn);
  const noPotE = rowGroup.entries.find((e) => e.rivalCid === "1331" && !e.potOn);
  rowGroup.vivianPotUplift01 = potE && noPotE ? round(potE.tiers["0+1"].teamDps / Math.max(1, noPotE.tiers["0+1"].teamDps) - 1, 4) : 0;
  vivianRows.push(rowGroup);
}

// A2: Potential Ju Fufu (1391) vs Dialyn (1481) / Trigger (1361) / Roxy (1621) / Norma (1571)
const FUFU_MATCHUPS = [
  {
    carryCid: "1371",
    carryName: "仪玄",
    anchorCid: "1451",
    anchorName: "卢西娅",
    bb: "b_belion",
    rivals: [
      { cid: "1391", label: "橘福福(潜能Lv.6)", potOn: true },
      { cid: "1391", label: "橘福福(无潜能基线)", potOn: false },
      { cid: "1481", label: "琉音", potOn: true },
      { cid: "1361", label: "「扳机」", potOn: true },
      { cid: "1571", label: "诺姆", potOn: true }
    ]
  },
  {
    carryCid: "1601",
    carryName: "挽昼",
    anchorCid: "1661",
    anchorName: "知更鸟",
    anchorFourPc: "雪兔",
    carryFourPc: "星碑",
    rivalFourPc: "赤翼",
    bb: "b_sleepwalker",
    rivals: [
      { cid: "1391", label: "橘福福(潜能Lv.6)", potOn: true },
      { cid: "1391", label: "橘福福(无潜能基线)", potOn: false },
      { cid: "1621", label: "洛克茜", potOn: true },
      { cid: "1361", label: "「扳机」", potOn: true },
      { cid: "1571", label: "诺姆", potOn: true },
      { cid: "1481", label: "琉音", potOn: true }
    ]
  },
  {
    carryCid: "1431",
    carryName: "叶瞬光",
    anchorCid: "1491",
    anchorName: "千夏",
    bb: "b_sprout",
    rivals: [
      { cid: "1391", label: "橘福福(潜能Lv.6)", potOn: true },
      { cid: "1391", label: "橘福福(无潜能基线)", potOn: false },
      { cid: "1481", label: "琉音", potOn: true },
      { cid: "1361", label: "「扳机」", potOn: true },
      { cid: "1341", label: "照(双帷幕)", potOn: true }
    ]
  }
];

const fufuRows = [];
for (const mu of FUFU_MATCHUPS) {
  const rowGroup = {
    carryCid: mu.carryCid,
    carryName: mu.carryName,
    anchorName: mu.anchorName,
    entries: []
  };
  let pot01Ref = 1;
  for (const riv of mu.rivals) {
    const tierResults = {};
    for (const tier of INV_TIERS) {
      const env = makeEnv({ bangbooId: mu.bb, potAwakening: riv.potOn });
      const specs = [
        { cid: mu.carryCid, m: 0, useSig: true, fourPc: mu.carryFourPc },
        { cid: riv.cid, m: tier.m, useSig: tier.useSig, fourPc: CHAR_MAP[riv.cid].wt === "Stun" ? mu.rivalFourPc : undefined },
        { cid: mu.anchorCid, m: 0, useSig: true, fourPc: mu.anchorFourPc }
      ];
      const optSlots = buildConfiguredSquad(specs, env);
      const sim = simulateTeamV2(optSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      tierResults[tier.id] = {
        teamDps: Math.round(sim.teamActualDps),
        sShare: round(sim.slotResults[0]?.bd?.sShare || 0, 3),
        cycleSec: round(sim.cycleSec || 0, 2)
      };
    }
    if (riv.cid === "1391" && riv.potOn) pot01Ref = Math.max(1, tierResults["0+1"].teamDps);
    rowGroup.entries.push({
      rivalCid: riv.cid,
      label: riv.label,
      potOn: riv.potOn,
      tiers: tierResults
    });
  }
  for (const e of rowGroup.entries) {
    e.relVsPotFufu01 = round(e.tiers["0+1"].teamDps / pot01Ref, 4);
  }
  const potE = rowGroup.entries.find((e) => e.rivalCid === "1391" && e.potOn);
  const noPotE = rowGroup.entries.find((e) => e.rivalCid === "1391" && !e.potOn);
  rowGroup.fufuPotUplift01 = potE && noPotE ? round(potE.tiers["0+1"].teamDps / Math.max(1, noPotE.tiers["0+1"].teamDps) - 1, 4) : 0;
  fufuRows.push(rowGroup);
}

// ============================================================================
// TOPIC B: 4 Archetypes × 5 Defense/Miasma Tiers × 0..6 Limited S-Gold Panorama
// ============================================================================
console.log("[2/2] Topic B: Evaluating 4 Archetypes × 5 Defense Regimes (477/953/1588/Miasma25/Miasma60) × 0-6 Gold...");

const DEFENSE_REGIMES = [
  {
    id: "d477",
    label: "477 低防(v3.5.2预演)",
    envPatch: { enemyDef: 477, miasmaUptime: 0, miasmaDefBonus: 0, miasmaDmgRed: 0, miasmaFactor: 1.0 }
  },
  {
    id: "d953",
    label: "953 标防(基准)",
    envPatch: { enemyDef: 953, miasmaUptime: 0, miasmaDefBonus: 0, miasmaDmgRed: 0, miasmaFactor: 1.0 }
  },
  {
    id: "d1588",
    label: "1588 重甲",
    envPatch: { enemyDef: 1588, miasmaUptime: 0, miasmaDefBonus: 0, miasmaDmgRed: 0, miasmaFactor: 1.0 }
  },
  {
    id: "miasma25",
    label: "953+常规秽盾(-25%)",
    envPatch: { enemyDef: 953, miasmaUptime: 0.45, miasmaDefBonus: DEFAULT_MIASMA_DEF_BONUS, miasmaDmgRed: 0.25, miasmaFactor: 0.88 }
  },
  {
    id: "miasma60",
    label: "953+高压秽盾(-60%)",
    envPatch: { enemyDef: 953, miasmaUptime: 0.35, miasmaDefBonus: DEFAULT_MIASMA_DEF_BONUS, miasmaDmgRed: 0.60, miasmaFactor: 0.82 }
  }
];

const ARCHETYPE_SQUADS = [
  // Armorer (锋御)
  {
    id: "arm_sun_rox_rob",
    archetype: "锋御 Armorer",
    name: "【挽洛知】挽昼+洛克茜+知更鸟",
    bb: "b_sleepwalker",
    slots: [
      { cid: "1601", fourPc: "星碑" },
      { cid: "1621", fourPc: "赤翼" },
      { cid: "1661", fourPc: "雪兔" }
    ]
  },
  {
    id: "arm_sun_rin_rob",
    archetype: "锋御 Armorer",
    name: "【挽丽知】挽昼+丽娜+知更鸟",
    bb: "b_sleepwalker",
    slots: [
      { cid: "1601", fourPc: "星碑" },
      { cid: "1211", fourPc: "月光" },
      { cid: "1661", fourPc: "雪兔" }
    ]
  },
  {
    id: "arm_cla_rox_rob",
    archetype: "锋御 Armorer",
    name: "【克洛知】克拉蕾+洛克茜+知更鸟",
    bb: "b_ultrajake",
    slots: [
      { cid: "1611", fourPc: "荆棘" },
      { cid: "1621", fourPc: "赤翼" },
      { cid: "1661", fourPc: "雪兔" }
    ]
  },
  // Rupture (命破)
  {
    id: "rup_yix_dia_luc",
    archetype: "命破 Rupture",
    name: "【仪琉卢】仪玄+琉音+卢西娅",
    bb: "b_belion",
    slots: [{ cid: "1371" }, { cid: "1481" }, { cid: "1451" }]
  },
  {
    id: "rup_yix_fuf_luc",
    archetype: "命破 Rupture",
    name: "【仪橘卢】仪玄+橘福福+卢西娅",
    bb: "b_belion",
    slots: [{ cid: "1371" }, { cid: "1391" }, { cid: "1451" }]
  },
  {
    id: "rup_sbi_dia_luc",
    archetype: "命破 Rupture",
    name: "【星琉卢】星徽·比利+琉音+卢西娅",
    bb: "b_excaliboo",
    slots: [{ cid: "1531" }, { cid: "1481" }, { cid: "1451" }]
  },
  // Anomaly (异常)
  {
    id: "ano_rem_phx_vel",
    archetype: "异常 Anomaly",
    name: "【蕾菲维】蕾米埃尔+菲欧妮+维琳娜",
    bb: "b_ariel",
    slots: [{ cid: "1581" }, { cid: "1641" }, { cid: "1561" }]
  },
  {
    id: "ano_kaf_viv_rem",
    archetype: "异常 Anomaly",
    name: "【卡薇蕾】卡芙卡+薇薇安+蕾米埃尔",
    bb: "b_ariel",
    slots: [{ cid: "1651" }, { cid: "1331" }, { cid: "1581" }]
  },
  {
    id: "ano_pro_viv_yuz",
    archetype: "异常 Anomaly",
    name: "【普薇柚】普罗米娅+薇薇安+柚叶",
    bb: "b_robin",
    slots: [
      { cid: "1541", fourPc: "囚徒" },
      { cid: "1331", fourPc: "法厄同" },
      { cid: "1411", fourPc: "月光" }
    ]
  },
  // Attack (强攻)
  {
    id: "atk_ysg_dia_sun",
    archetype: "强攻 Attack",
    name: "【叶琉千】叶瞬光+琉音+千夏",
    bb: "b_sprout",
    slots: [{ cid: "1431" }, { cid: "1481" }, { cid: "1491" }]
  },
  {
    id: "atk_sev_rox_ast",
    archetype: "强攻 Attack",
    name: "【赛洛耀】赛维里安+洛克茜+耀嘉音",
    bb: "b_ultrajake",
    slots: [{ cid: "1631" }, { cid: "1621" }, { cid: "1311" }]
  },
  {
    id: "atk_pyr_ast_nic",
    archetype: "强攻 Attack",
    name: "【佩耀妮】佩洛伊斯+耀嘉音+妮可",
    bb: "b_snap",
    slots: [{ cid: "1551" }, { cid: "1311" }, { cid: "1031" }]
  }
];

/**
 * Generates realistic investment presets (0..6 limited S-gold) for a squad:
 * starts from all M0 + best F2P weapons, then greedily upgrades along natural priority:
 * carry sig -> carry M1/M2 -> mate1 sig -> mate2 sig -> mate1 M1 -> mate2 M1.
 */
function buildGoldTierLoadouts(sq, baseEnv) {
  const baseSpecs = sq.slots.map((s) => ({
    cid: s.cid,
    m: CHAR_MAP[s.cid].r === "A" ? 6 : 0,
    useSig: NON_LIM_S_WEPS.has(CHAR_MAP[s.cid].sig) || SC_WEPS[CHAR_MAP[s.cid].sig]?.r !== "S",
    fourPc: s.fourPc
  }));

  const stepOps = [
    (arr) => { arr[0].useSig = true; },
    (arr) => { arr[1].useSig = true; },
    (arr) => { arr[2].useSig = true; },
    (arr) => { if (CHAR_MAP[arr[0].cid].r === "S" && !NON_LIM_S_CHARS.has(arr[0].cid)) arr[0].m = Math.min(6, arr[0].m + 1); },
    (arr) => { if (CHAR_MAP[arr[0].cid].r === "S" && !NON_LIM_S_CHARS.has(arr[0].cid)) arr[0].m = Math.min(6, arr[0].m + 1); },
    (arr) => { if (CHAR_MAP[arr[1].cid].r === "S" && !NON_LIM_S_CHARS.has(arr[1].cid)) arr[1].m = Math.min(6, arr[1].m + 1); },
    (arr) => { if (CHAR_MAP[arr[2].cid].r === "S" && !NON_LIM_S_CHARS.has(arr[2].cid)) arr[2].m = Math.min(6, arr[2].m + 1); }
  ];

  const byGold = new Map();
  let cur = deepClone(baseSpecs);
  const recordIfBetter = (specArr) => {
    const optSlots = buildConfiguredSquad(specArr, baseEnv);
    const gold = analyzeTeamGoldCost(optSlots, CHAR_MAP, SC_WEPS).totalGold;
    if (gold > 6) return;
    const sim953 = simulateTeamV2(optSlots, baseEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const prev = byGold.get(gold);
    if (!prev || sim953.teamActualDps > prev.dps953) {
      const cfgTag = optSlots
        .map((sl) => {
          const ch = CHAR_MAP[sl.cid];
          const isSig = sl.wid === ch.sig;
          return `${sl.m}${isSig ? "+1" : "+0"}`;
        })
        .join("/");
      byGold.set(gold, { gold, cfgTag, optSlots, dps953: sim953.teamActualDps });
    }
  };

  recordIfBetter(cur);
  for (const op of stepOps) {
    const next = deepClone(cur);
    op(next);
    cur = next;
    recordIfBetter(cur);
  }
  return [...byGold.values()].sort((a, b) => a.gold - b.gold);
}

const archetypeDefRows = [];
const archetypeGoldCurveRows = [];

for (const sq of ARCHETYPE_SQUADS) {
  // Full 0+1 baseline across all 5 defense regimes
  const baseEnv953 = makeEnv({ bangbooId: sq.bb, ...DEFENSE_REGIMES[1].envPatch });
  const specs01 = sq.slots.map((s) => ({ cid: s.cid, m: CHAR_MAP[s.cid].r === "A" ? 6 : 0, useSig: true, fourPc: s.fourPc }));
  const optSlots01 = buildConfiguredSquad(specs01, baseEnv953);
  const gold01 = analyzeTeamGoldCost(optSlots01, CHAR_MAP, SC_WEPS).totalGold;
  const sim953 = simulateTeamV2(optSlots01, baseEnv953, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const ref953Dps = Math.max(1, sim953.teamActualDps);

  const perRegime = {};
  for (const reg of DEFENSE_REGIMES) {
    const rEnv = makeEnv({ bangbooId: sq.bb, ...reg.envPatch });
    const flexSlots = optSlots01.map((s) => ({ ...deepClone(s), discAuto: true, subAuto: true }));
    const rSim = simulateTeamV2(flexSlots, rEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    perRegime[reg.id] = {
      dps: Math.round(rSim.teamActualDps),
      ratioVs953: round(rSim.teamActualDps / ref953Dps, 4),
      d5: rSim.slotResults[0]?.st?.d5 || "-"
    };
  }

  archetypeDefRows.push({
    id: sq.id,
    archetype: sq.archetype,
    name: sq.name,
    goldAt01: gold01,
    perRegime
  });

  // 0..6 limited gold progression across 477 / 953 / 1588 / miasma25
  const loadouts = buildGoldTierLoadouts(sq, baseEnv953);
  const goldPoints = [];
  for (const lo of loadouts) {
    const pt = { gold: lo.gold, cfgTag: lo.cfgTag };
    for (const reg of DEFENSE_REGIMES) {
      const rEnv = makeEnv({ bangbooId: sq.bb, ...reg.envPatch });
      const flexSlots = lo.optSlots.map((s) => ({ ...deepClone(s), discAuto: true, subAuto: true }));
      const rSim = simulateTeamV2(flexSlots, rEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      pt[reg.id] = Math.round(rSim.teamActualDps);
    }
    goldPoints.push(pt);
  }

  archetypeGoldCurveRows.push({
    id: sq.id,
    archetype: sq.archetype,
    name: sq.name,
    points: goldPoints
  });
}

const payload = {
  version: "3.4.1",
  generatedAt: new Date().toISOString(),
  topicA: {
    vivianMatchups: vivianRows,
    fufuMatchups: fufuRows
  },
  topicB: {
    defenseRegimes: DEFENSE_REGIMES.map((r) => ({ id: r.id, label: r.label })),
    archetypeDefRows,
    archetypeGoldCurveRows
  }
};

if (CLI.dryRun) {
  console.log(`[DRY-RUN] Topic A: ${vivianRows.length} Vivian matchups + ${fufuRows.length} Ju Fufu matchups; Topic B: ${archetypeDefRows.length} flagship squads × ${DEFENSE_REGIMES.length} defense regimes. Skipping writes.`);
  process.exit(0);
}

// ============================================================================
// Write JSON + Comprehensive Markdown Report
// ============================================================================
fs.mkdirSync(path.dirname(CLI.outJson), { recursive: true });
fs.mkdirSync(path.dirname(CLI.outMd), { recursive: true });
fs.writeFileSync(CLI.outJson, JSON.stringify(payload, null, 2));

const md = [];
md.push("# 绝区零 v3.4.1 深度专题精算报告：潜能激发胜负边界 × 四大体系跨防御/低金抗压全景");
md.push("");
md.push("> 📐 **计算口径**：基于 v3.4.1 最新物理引擎（含橘福福潜能连携 `+10%` 独立终伤、同相位秽盾协方差、常规紊乱底色快照、团队唯一光环去重与 28 有效副词条自动配平）由 `node scripts/calc-meta-research.mjs` 自动生成。");
md.push("");

md.push("## 专题 A：v3.4 潜能激发深度精算（潜能薇薇安 & 潜能橘福福胜负边界）");
md.push("");
md.push("### A.1 潜能薇薇安 (1331) vs 南宫羽 / 蕾米埃尔 / 柏妮思 / 维琳娜（跨 0+0 ~ 2+1）");
md.push("");
for (const grp of vivianRows) {
  md.push(`#### ${grp.carryName} + [对比位] + ${grp.anchorName}（薇薇安潜能 Lv.6 0+1 净抬升：**${fmtSignedPct(grp.vivianPotUplift01)}**）`);
  md.push("");
  md.push("| 对比副C / 拐位 | 0+0 全队DPS | 0+1 全队DPS | 1+1 全队DPS | 2+1 全队DPS | 0+1 相对潜能薇薇安 | 0+1 自身输出占比 |");
  md.push("| :--- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const e of grp.entries) {
    md.push(
      `| **${e.label}** | ${fmtInt(e.tiers["0+0"].teamDps)} | **${fmtInt(e.tiers["0+1"].teamDps)}** | ${fmtInt(e.tiers["1+1"].teamDps)} | ${fmtInt(e.tiers["2+1"].teamDps)} | ${fmtPct(e.relVsPotVivian01)} | ${fmtPct(e.tiers["0+1"].rivalShare)} |`
    );
  }
  md.push("");
}

md.push("### A.2 潜能橘福福 (1391) vs 琉音 / 扳机 / 洛克茜 / 诺姆（含连携+10%/大招+25%独立终伤）");
md.push("");
for (const grp of fufuRows) {
  md.push(`#### ${grp.carryName} + [击破位] + ${grp.anchorName}（橘福福潜能 Lv.6 0+1 净抬升：**${fmtSignedPct(grp.fufuPotUplift01)}**）`);
  md.push("");
  md.push("| 对比击破位 | 0+0 全队DPS | 0+1 全队DPS | 1+1 全队DPS | 2+1 全队DPS | 0+1 相对潜能橘福福 | 0+1 失衡占比 / 周期 |");
  md.push("| :--- | ---: | ---: | ---: | ---: | ---: | :---: |");
  for (const e of grp.entries) {
    md.push(
      `| **${e.label}** | ${fmtInt(e.tiers["0+0"].teamDps)} | **${fmtInt(e.tiers["0+1"].teamDps)}** | ${fmtInt(e.tiers["1+1"].teamDps)} | ${fmtInt(e.tiers["2+1"].teamDps)} | ${fmtPct(e.relVsPotFufu01)} | ${fmtPct(e.tiers["0+1"].sShare, 0)} / ${e.tiers["0+1"].cycleSec}s |`
    );
  }
  md.push("");
}

md.push("## 专题 B：四大体系（锋御 × 命破 × 异常 × 强攻）跨防御档位与 0–6 金性价比全景");
md.push("");
md.push("### B.1 全 0+1 配置在 5 大防御/秽盾档位下的输出与保持率（以 953 标防 = 100%）");
md.push("");
md.push("> 说明：`477 低防` 对应 v3.5.2 绝境 Sanguine 低防首领预演；`953+秽盾` 按同相位协方差精确计算 `+80%防` 与 `-25%/-60%` 通用减伤。");
md.push("");
md.push("| 体系 | 代表阵容 | 0+1 限S金 | 477 低防(相对953) | 953 标防 DPS | 1588 重甲(相对953) | 953+常规秽盾(-25%) | 953+高压秽盾(-60%) | 重甲 5 号盘 |");
md.push("| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: | :---: |");
for (const r of archetypeDefRows) {
  md.push(
    `| ${r.archetype} | **${r.name}** | ${r.goldAt01}金 | ${fmtInt(r.perRegime.d477.dps)} (${fmtPct(r.perRegime.d477.ratioVs953)}) | **${fmtInt(r.perRegime.d953.dps)}** | ${fmtInt(r.perRegime.d1588.dps)} (${fmtPct(r.perRegime.d1588.ratioVs953)}) | ${fmtInt(r.perRegime.miasma25.dps)} (${fmtPct(r.perRegime.miasma25.ratioVs953)}) | ${fmtInt(r.perRegime.miasma60.dps)} (${fmtPct(r.perRegime.miasma60.ratioVs953)}) | ${r.perRegime.d1588.d5} |`
  );
}
md.push("");

md.push("### B.2 0–6 限定 S 金成长曲线（覆盖 477 低防 / 953 标防 / 1588 重甲 / 秽盾 4 档）");
md.push("");
md.push("| 体系 | 阵容 | 限定金数 | 槽位配置 (主/二/三) | 477 低防 DPS | 953 标防 DPS | 1588 重甲 DPS | 秽盾(-25%) DPS |");
md.push("| :--- | :--- | :---: | :---: | ---: | ---: | ---: | ---: |");
for (const sq of archetypeGoldCurveRows) {
  for (const pt of sq.points) {
    md.push(
      `| ${sq.archetype} | **${sq.name}** | **${pt.gold}金** | \`${pt.cfgTag}\` | ${fmtInt(pt.d477)} | **${fmtInt(pt.d953)}** | ${fmtInt(pt.d1588)} | ${fmtInt(pt.miasma25)} |`
    );
  }
}
md.push("");

fs.writeFileSync(CLI.outMd, md.join("\n"));
console.log(`Done! Generated:\n  - ${path.relative(REPO_ROOT, CLI.outMd)}\n  - ${path.relative(REPO_ROOT, CLI.outJson)}`);
