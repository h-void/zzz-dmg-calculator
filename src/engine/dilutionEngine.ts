// ============================================================================
// ZZZ v3.4 Multiplier Dilution, Marginal Returns, Disc [5] & Cross-Env/Boss Engine
// ============================================================================

import { CHAR_MAP, SC_WEPS, STAGE_BUFFS, deepClone } from "../data/store";
import { ALL_ELEMENTS, DISC_MAIN_ZH, calcBaseStatLvMult } from "./constants";
import {
  DEFAULT_MIASMA_DEF_BONUS,
  DEFAULT_MIASMA_DMG_RED,
  calcDefMult,
  calcMiasmaAwareDefMult,
  calcMiasmaDmgTakenMult,
  calcSheerForce,
  resolveMiasmaParams
} from "./formulas";
import { simulateTeamV2 } from "./simulator";
import { makeDefaultSwapConfig } from "./swapTimeline";
import type { AgentDef, ElementCode, EnvConfig, SlotConfig, WEngineDef } from "../types";

export interface BossArchetypeDef {
  id: string;
  shortName: string;
  label: string;
  specText: string;
  buildOverrides: (carryElem: ElementCode | string) => Partial<EnvConfig>;
}

export interface StageShortMeta {
  id: string;
  shortName: string;
  tag: string;
}

export interface MarginalBuffRow {
  key: string;
  label: string;
  unitLabel: string;
  selfGain: number;
  teamGain: number;
  status: "anti" | "high" | "normal" | "heavy" | "zero";
  statusLabel: string;
}

export interface Disc5ShowdownItem {
  main: string;
  label: string;
  selfDmg: number;
  teamDps: number;
  relPct: number; // relative to best (0 for winner, negative for others)
  isBest: boolean;
  isCurrent: boolean;
}

export interface StageEnvPreviewRow {
  stageId: string;
  shortName: string;
  tag: string;
  teamDps: number;
  gainVsNone: number;
  bestD5: string;
  bestD5Zh: string;
  d5Shifted: boolean;
  isCurrent: boolean;
}

export interface BossPreviewRow {
  bossId: string;
  shortName: string;
  specText: string;
  teamDps: number;
  retention: number; // relative to standard 953 DEF / 0% RES boss (1.0 = 100%)
  sShare: number;
  bestD5: string;
  bestD5Zh: string;
  d5Shifted: boolean;
}

export interface TeamDilutionAnalysis {
  slotIdx: number;
  cid: string;
  agentName: string;
  wt: string;
  baseExpand: number;
  defShred: number;
  totalPen: number;
  enemyDef: number;
  currentDmgM: number;
  pen24BreakEvenDmgBonus: number | null; // null = never (e.g. Rupture or 100% shred)
  marginals: MarginalBuffRow[];
  disc5: {
    items: Disc5ShowdownItem[];
    bestMain: string;
    bestLabel: string;
    runnerUpLabel: string;
    leadGap: number;
    currentMain: string;
    useTeamMetric: boolean;
  };
  stages: StageEnvPreviewRow[];
  bosses: BossPreviewRow[];
  headlineDiag: string;
}

export function makeZeroElemResMap(fillVal = 0): Record<string, number> {
  const map: Record<string, number> = {};
  for (const el of ALL_ELEMENTS) {
    map[el.eb] = fillVal;
  }
  return map;
}

export const STAGE_SHORT_META: StageShortMeta[] = [
  { id: "none", shortName: "无天气基准", tag: "纯面板基准" },
  { id: "da_34_armorer", shortName: "危局·淬火", tag: "锋御+7.5%防/+10%锐暴 · 火锋御+35%伤" },
  { id: "da_34_encircle", shortName: "危局·环缭", tag: "异常+15%攻/+35%紊乱/+20%异放 · 冰/以太+30%" },
  { id: "da_34_blazing", shortName: "危局·炽灭", tag: "火+20%伤/+10%积蓄 · 异常暴击全队异常+20%" },
  { id: "shiyu_333_r2", shortName: "式舆·炎霆", tag: "锋御+15%防/+15%锐化 · 火电无视10%抗" },
  { id: "da_veil", shortName: "帷幕/命破", tag: "+25%伤/+35%暴伤/+20%贯穿/+20%易伤" },
  { id: "tower_high", shortName: "鏖战高塔", tag: "无Buff · 红光安全轴" }
];

const CLEAN_NO_MIASMA_FIELDS: Partial<EnvConfig> = {
  miasmaFactor: 1.0,
  miasmaUptime: 0,
  miasmaDefBonus: 0,
  miasmaDmgRed: 0,
  bossRoomMods: null
};

export const BOSS_ARCHETYPES: BossArchetypeDef[] = [
  {
    id: "b1_std",
    shortName: "B1 标准首领",
    label: "B1 标准首领(953防/0抗)",
    specText: "953防 · 0%抗 · 4200韧 · 12s失衡",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 953,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 1.5,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      highAggro: false
    })
  },
  {
    id: "b2_weak",
    shortName: "B2 顺弱点首领",
    label: "B2 顺弱点首领(-20%抗)",
    specText: "953防 · 主C属性-20%弱抗(含失衡/积蓄×1.20)",
    buildOverrides: (carryElem) => {
      const m = makeZeroElemResMap(0);
      m[carryElem] = -0.20;
      return {
        ...CLEAN_NO_MIASMA_FIELDS,
        enemyDef: 953,
        enemyRes: 0,
        elemResMap: m,
        stunMultBase: 1.5,
        dazeThreshold: 4200,
        stunDurationBase: 12.0,
        anomThresholdScale: 1.0,
        disorderSec: 7.0,
        highAggro: false
      };
    }
  },
  {
    id: "b3_res",
    shortName: "B3 逆属性高压",
    label: "B3 逆属性高压(+20%全抗)",
    specText: "953防 · 全属性+20%高抗(含失衡/积蓄×0.80)",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 953,
      enemyRes: 0.20,
      elemResMap: makeZeroElemResMap(0.20),
      stunMultBase: 1.5,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      highAggro: false
    })
  },
  {
    id: "b4_highdef",
    shortName: "B4 重甲超高防",
    label: "B4 重甲超高防(1588防)",
    specText: "1588超高防御 · 0%抗",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 1588,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 1.5,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      highAggro: false
    })
  },
  {
    id: "b5_fragile",
    shortName: "B5 脆皮高易伤",
    label: "B5 脆皮高易伤(600防/200%易伤)",
    specText: "600低防 · 200%失衡易伤",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 600,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 2.0,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      highAggro: false
    })
  },
  {
    id: "b6_aggro",
    shortName: "B6 疯狗短失衡",
    label: "B6 疯狗短失衡(5800韧/8s/红光)",
    specText: "5800高韧 · 8s短失衡 · 红光高压",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 953,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 1.5,
      dazeThreshold: 5800,
      stunDurationBase: 8.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      highAggro: true
    })
  },
  {
    id: "b7_miasma",
    shortName: "B7 秽盾首领",
    label: "B7 秽盾首领(953防/+80%秽盾防/-25%减伤)",
    specText: "953基础防 · 秽盾+80%防(命破无视) · -25%通用减伤(全职业生效)",
    buildOverrides: () => ({
      enemyDef: 953,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 1.5,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.0,
      disorderSec: 7.0,
      miasmaFactor: 1.0 - DEFAULT_MIASMA_DMG_RED,
      miasmaUptime: 1.0,
      miasmaDefBonus: DEFAULT_MIASMA_DEF_BONUS,
      miasmaDmgRed: DEFAULT_MIASMA_DMG_RED,
      bossRoomMods: null,
      highAggro: false
    })
  },
  {
    id: "b8_anomres",
    shortName: "B8 防异常首领",
    label: "B8 防异常首领(1.4x积蓄条/5s紊乱)",
    specText: "1.4×高积蓄阈值 · 5s剩余紊乱",
    buildOverrides: () => ({
      ...CLEAN_NO_MIASMA_FIELDS,
      enemyDef: 953,
      enemyRes: 0,
      elemResMap: makeZeroElemResMap(0),
      stunMultBase: 1.5,
      dazeThreshold: 4200,
      stunDurationBase: 12.0,
      anomThresholdScale: 1.40,
      disorderSec: 5.0,
      highAggro: false
    })
  }
];

/**
 * Single-source DEF multiplier delegating directly to `formulas.ts:calcDefMult`.
 * Allows `enemyDef = 0` cleanly and supports additive Miasma `+defBonusPct`.
 */
export function exactDefMult(
  enemyDef: number,
  shred: number,
  pen: number,
  penFlat = 0,
  agentLv = 60,
  defBonusPct = 0
): number {
  return calcDefMult({
    enemyDef,
    defShred: shred,
    penRatio: pen,
    penFlat,
    agentLv,
    defBonusPct
  });
}

/**
 * Shared white-base value helper (used by both dilutionEngine.ts and scripts/calc-dilution.mjs).
 */
export function getWhiteBaseVal(ch: AgentDef, w?: WEngineDef | null, agentLv = 60, wepLv = 60): number {
  const aScale = calcBaseStatLvMult(agentLv);
  const wScale = calcBaseStatLvMult(wepLv);
  if (ch.wt === "Rupture") {
    return calcSheerForce(ch.hp * aScale, ch.atk * aScale + (w?.batk || 0) * wScale, 0);
  }
  if (ch.wt === "Armorer") {
    return ch.def * aScale + (w?.bdef || 0) * wScale;
  }
  return ch.atk * aScale + (w?.batk || 0) * wScale;
}

export function lockSolvedSlotsForMarginal(slots: Array<SlotConfig | null>, simRes: any): Array<SlotConfig | null> {
  return slots.map((s, idx) => {
    if (!s || !s.cid) return null;
    const sr = simRes?.slotResults?.find((r: any) => r.slotIdx === idx);
    const copy: SlotConfig = deepClone(s);
    if (!copy.slotExtra) copy.slotExtra = {};
    if (sr && (copy.buildMode || "auto") === "auto") {
      copy.discAuto = false;
      copy.d4 = s.discAuto === false && s.d4 ? s.d4 : sr.st?.d4 || "CR";
      copy.d5 = s.discAuto === false && s.d5 ? s.d5 : sr.st?.d5 || "ELEM";
      copy.d6 = s.discAuto === false && s.d6 ? s.d6 : sr.st?.d6 || "ATK%";
      copy.subAuto = false;
      copy.sub = deepClone(s.subAuto === false && s.sub ? s.sub : sr.bestSub || {});
    }
    return copy;
  });
}

function getTeamMetricValue(sim: any, env: EnvConfig): number {
  if (!sim) return 0;
  return env?.metricMode === "dpr"
    ? Number(sim.teamDpr || 0)
    : Number(sim.teamActualDps || 0);
}

/**
 * Infers the current Disc [5] main stat in `panel` direct-input mode so Disc [5] Showdown
 * perturbs ONLY the [5] main stat delta on the user's panel without collapsing their stats (#8 H1).
 */
function inferPanelDisc5Main(sl: SlotConfig, d5Cands: string[], statMain: string): string {
  if (sl.d5 && d5Cands.includes(sl.d5)) return sl.d5;
  const pn = sl.panel || {};
  if (d5Cands.includes("PEN") && Number(pn.penRatio || 0) >= 24) return "PEN";
  if (d5Cands.includes("ELEM") && Number(pn.elemBonus || 0) >= 25) return "ELEM";
  return statMain;
}

function applyPanelDisc5Swap(
  sl: SlotConfig,
  fromMain: string,
  toMain: string,
  ch: AgentDef,
  w?: WEngineDef | null
): void {
  if (!sl.panel || fromMain === toMain) return;
  const aScale = calcBaseStatLvMult(sl.agentLv ?? 60);
  const wScale = calcBaseStatLvMult(sl.wepLv ?? 60);
  const bAtk = ch.atk * aScale + (w?.batk || 0) * wScale;
  const bHp = ch.hp * aScale;
  const bDef = ch.def * aScale + (w?.bdef || 0) * wScale;
  const pn = sl.panel;

  const delta = (main: string, sign: 1 | -1) => {
    if (main === "ELEM") {
      pn.elemBonus = Math.max(0, (Number(pn.elemBonus) || 0) + sign * 30);
    } else if (main === "PEN") {
      pn.penRatio = Math.max(0, (Number(pn.penRatio) || 0) + sign * 24);
    } else if (main === "ATK%") {
      pn.atk = Math.max(100, (Number(pn.atk) || 0) + sign * 0.30 * bAtk);
    } else if (main === "HP%") {
      pn.hp = Math.max(1000, (Number(pn.hp) || 0) + sign * 0.30 * bHp);
    } else if (main === "DEF%") {
      pn.def = Math.max(100, (Number(pn.def) || 0) + sign * 0.48 * bDef);
    }
  };
  delta(fromMain, -1);
  delta(toMain, 1);
  sl.d5 = toMain;
}

function classifyMarginal(key: string, selfGain: number, chWt: string, shred: number, totalPen: number): {
  status: MarginalBuffRow["status"];
  statusLabel: string;
} {
  if (selfGain <= 0.002) {
    return { status: "zero", statusLabel: "0收益机制" };
  }
  if (key === "shred20" && shred >= 0.30 && selfGain >= 0.145) {
    return { status: "anti", statusLabel: "反稀释红利" };
  }
  if (key === "pen24" && totalPen >= 0.24 && selfGain >= 0.165) {
    return { status: "anti", statusLabel: "穿透反稀释" };
  }
  if (key === "res15" && selfGain >= 0.165) {
    return { status: "anti", statusLabel: "逆抗放大" };
  }
  if (key === "dmg30" || key === "cd40") {
    if (selfGain < 0.105) return { status: "heavy", statusLabel: "严重稀释" };
    if (selfGain < 0.135) return { status: "normal", statusLabel: "中度稀释" };
    return { status: "high", statusLabel: "高收益" };
  }
  if (key === "pen24") {
    if (selfGain < 0.105) return { status: "heavy", statusLabel: "减防互稀释" };
    if (selfGain < 0.145) return { status: "normal", statusLabel: "常规收益" };
    return { status: "high", statusLabel: "高收益" };
  }
  if (key === "shred20") {
    if (selfGain < 0.10) return { status: "heavy", statusLabel: "穿透互稀释" };
    if (selfGain < 0.135) return { status: "normal", statusLabel: "常规收益" };
    return { status: "high", statusLabel: "高收益" };
  }
  if (key === "stun30") {
    if (selfGain < 0.065) return { status: "heavy", statusLabel: "窗口压缩" };
    if (selfGain < 0.115) return { status: "normal", statusLabel: "温和收益" };
    return { status: "high", statusLabel: "爆发放大" };
  }
  if (key === "ap80") {
    if (selfGain < 0.10) return { status: "heavy", statusLabel: "精通高饱和" };
    if (selfGain < 0.15) return { status: "normal", statusLabel: "温和稀释" };
    return { status: "high", statusLabel: "高收益" };
  }
  // flat base (+300 ATK / +200 Sheer / +15% DEF)
  if (chWt === "Rupture") {
    return selfGain < 0.065 ? { status: "heavy", statusLabel: "贯穿池稀释" } : { status: "normal", statusLabel: "稳健收益" };
  }
  return selfGain < 0.068 ? { status: "heavy", statusLabel: "攻击池膨胀" } : { status: "normal", statusLabel: "稳健收益" };
}

/**
 * Evaluates full live Dilution, Marginal Returns, Disc [5] Showdown, 6-Stage Weather Matrix,
 * and 8-Boss Stress Test for the active squad & selected slot.
 */
export function analyzeTeamDilution(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  simRes: any,
  targetSlotIdx = 0,
  charMap = CHAR_MAP,
  wepMap = SC_WEPS
): TeamDilutionAnalysis | null {
  if (!simRes || !simRes.slotResults || simRes.slotResults.length === 0) return null;
  const srTarget =
    simRes.slotResults.find((r: any) => r.slotIdx === targetSlotIdx) || simRes.slotResults[0];
  if (!srTarget) return null;

  const actualSlotIdx = srTarget.slotIdx;
  const ch = srTarget.ch;
  const bd = srTarget.bd;
  const targetCfg = slots[actualSlotIdx];
  const locked = lockSolvedSlotsForMarginal(slots, simRes);

  // Preserve coupled timeline during marginal probes! (fastMode: true disables tlMatch in simulator.ts)
  // Because `locked` has discAuto=false & subAuto=false, fastMode=false on locked slots is already fast.
  const preserveTl = Boolean(env?.timelineCoupled);
  const probeOpts = { fastMode: !preserveTl, skipSoloBaseline: true };

  const baseProbeSim = preserveTl
    ? simRes
    : simulateTeamV2(locked, env, charMap, wepMap, probeOpts);
  const baseSr = baseProbeSim.slotResults.find((r: any) => r.slotIdx === actualSlotIdx) || baseProbeSim.slotResults[0];
  const baseSelf = Math.max(1e-6, baseSr?.rawDmg || 1);
  const baseTeam = Math.max(1e-6, getTeamMetricValue(baseProbeSim, env) || 1);

  const evalDelta = (mutateFn: (sl: SlotConfig, envMut: EnvConfig) => void) => {
    const nextSlots = deepClone(locked);
    const nextEnv = deepClone(env);
    if (!nextEnv.stageBuffs) {
      nextEnv.stageBuffs = deepClone(STAGE_BUFFS[nextEnv.stageId || "none"] || STAGE_BUFFS.none);
    }
    const targetSl = nextSlots[actualSlotIdx];
    if (!targetSl) return { selfGain: 0, teamGain: 0 };
    if (!targetSl.slotExtra) targetSl.slotExtra = {};
    mutateFn(targetSl, nextEnv);
    const nextSim = simulateTeamV2(nextSlots, nextEnv, charMap, wepMap, probeOpts);
    const nextSr = nextSim.slotResults.find((x: any) => x.slotIdx === actualSlotIdx);
    return {
      selfGain: nextSr ? Math.max(0, nextSr.rawDmg / baseSelf - 1) : 0,
      teamGain: Math.max(0, getTeamMetricValue(nextSim, nextEnv) / baseTeam - 1)
    };
  };

  const baseUnitLabel =
    ch.wt === "Rupture" ? "+200 贯穿力" : ch.wt === "Armorer" ? "+15% 局内防御" : "+300 固定攻击";

  const probes: Array<{
    key: string;
    label: string;
    unitLabel: string;
    fn: (sl: SlotConfig, envMut: EnvConfig) => void;
  }> = [
    { key: "dmg30", label: "增伤区", unitLabel: "+30% 全/属伤", fn: (sl) => { sl.slotExtra.dmg = (sl.slotExtra.dmg || 0) + 30; } },
    { key: "cd40", label: "暴伤区", unitLabel: "+40% 暴击伤害", fn: (sl) => { sl.slotExtra.cd = (sl.slotExtra.cd || 0) + 40; } },
    { key: "pen24", label: "穿透区", unitLabel: "+24% 穿透率", fn: (sl) => { sl.slotExtra.pen = (sl.slotExtra.pen || 0) + 24; } },
    { key: "shred20", label: "减防区", unitLabel: "+20% 无视/减防", fn: (sl) => { sl.slotExtra.def_shred = (sl.slotExtra.def_shred || 0) + 20; } },
    { key: "res15", label: "抗性区", unitLabel: "+15% 减抗", fn: (sl) => { sl.slotExtra.res_shred = (sl.slotExtra.res_shred || 0) + 15; } },
    {
      key: "stun30",
      label: "失衡易伤",
      unitLabel: "+30% 失衡易伤",
      fn: (_sl, envMut) => {
        envMut.stageBuffs.stun_mult = (envMut.stageBuffs.stun_mult || 0) + 0.30;
      }
    },
    {
      key: "flatBase",
      label: ch.wt === "Rupture" ? "贯穿基础" : ch.wt === "Armorer" ? "防御基础" : "攻击基础",
      unitLabel: baseUnitLabel,
      fn: (sl) => {
        if (ch.wt === "Rupture") sl.slotExtra.sheer = (sl.slotExtra.sheer || 0) + 200;
        else if (ch.wt === "Armorer") sl.slotExtra.def_pct = (sl.slotExtra.def_pct || 0) + 15;
        else sl.slotExtra.atk_flat = (sl.slotExtra.atk_flat || 0) + 300;
      }
    }
  ];

  if (ch.wt === "Anomaly" || ch.prof?.anom_split || ch.id === "1031") {
    probes.push({
      key: "ap80",
      label: "异常精通",
      unitLabel: "+80 异常精通",
      fn: (sl) => {
        sl.slotExtra.ap = (sl.slotExtra.ap || 0) + 80;
      }
    });
  }

  const defShred = Number(bd.baseShred ?? bd.shred ?? 0);
  const totalPen = Number(bd.totalPen || 0);
  const rawTotalPen = Number(bd.rawTotalPen ?? totalPen);
  const penFlat = Number(bd.s_pen_flat || 0);
  const enemyDef = Math.max(0, Number(env.enemyDef ?? 953));
  const agentLv = Number(targetCfg?.agentLv ?? 60);
  const miasma = resolveMiasmaParams(env, env.bossRoomMods);

  const marginals: MarginalBuffRow[] = probes.map((p) => {
    const res = evalDelta(p.fn);
    const { status, statusLabel } = classifyMarginal(p.key, res.selfGain, ch.wt, defShred, totalPen);
    return {
      key: p.key,
      label: p.label,
      unitLabel: p.unitLabel,
      selfGain: res.selfGain,
      teamGain: res.teamGain,
      status,
      statusLabel
    };
  });

  // 2. Disc [5] Showdown (ELEM vs PEN vs ATK%/HP%/DEF% — includes HP%/DEF% for Lucia/Zhao/Robin/Ben & custom scalers!)
  const hpScalingSupport =
    ch.id === "1451" || ch.id === "1341" || ch.id === "1661" || ch.customTeamBuff?.convFrom === "init_hp";
  const defScalingSupport =
    ch.id === "1121" || ch.customTeamBuff?.convFrom === "init_def";
  const statMain =
    ch.wt === "Rupture" || hpScalingSupport
      ? "HP%"
      : ch.wt === "Armorer" || defScalingSupport
      ? "DEF%"
      : "ATK%";
  const targetBuildMode = targetCfg?.buildMode || "auto";
  const rawCurD5 =
    targetBuildMode === "pieces"
      ? targetCfg?.pieces?.[4]?.main || srTarget.st?.d5 || "ELEM"
      : targetBuildMode === "panel"
      ? undefined
      : srTarget.st?.d5 || "ELEM";
  const d5CandSet = new Set<string>(
    ch.wt === "Rupture" ? ["ELEM", "HP%"] : ["ELEM", "PEN", statMain]
  );
  if (hpScalingSupport || defScalingSupport) d5CandSet.add("ATK%");
  if (rawCurD5 && ["ELEM", "PEN", "ATK%", "HP%", "DEF%"].includes(rawCurD5)) {
    d5CandSet.add(rawCurD5);
  }
  const d5Cands = [...d5CandSet];
  const useTeamMetric = ["Support", "Defense", "Stun"].includes(ch.wt);
  const curD5 =
    targetBuildMode === "panel" && targetCfg
      ? inferPanelDisc5Main(targetCfg, d5Cands, statMain)
      : rawCurD5 || "ELEM";
  if (!d5Cands.includes(curD5) && ["ELEM", "PEN", "ATK%", "HP%", "DEF%"].includes(curD5)) {
    d5Cands.push(curD5);
  }

  const d5Raw: Array<{ main: string; selfDmg: number; teamDps: number }> = d5Cands.map((cand) => {
    if (cand === curD5) {
      return {
        main: cand,
        selfDmg: srTarget.rawDmg || 0,
        teamDps: getTeamMetricValue(simRes, env)
      };
    }
    const testSlots = deepClone(locked);
    const tSl = testSlots[actualSlotIdx]!;
    if ((tSl.buildMode || "auto") === "pieces" && Array.isArray(tSl.pieces) && tSl.pieces[4]) {
      tSl.pieces[4].main = cand;
      if (cand === "ELEM") tSl.pieces[4].elemType = ch.eb as ElementCode;
    } else if ((tSl.buildMode || "auto") === "panel") {
      // Properly perturb ONLY Disc [5] delta directly on user's panel baseline (#8 H1)
      applyPanelDisc5Swap(tSl, curD5, cand, ch, srTarget.w);
    } else {
      tSl.discAuto = false;
      tSl.d5 = cand;
      tSl.subAuto = targetCfg?.subAuto !== false;
    }
    const r = simulateTeamV2(testSlots, env, charMap, wepMap, {
      fastMode: false,
      skipSoloBaseline: true
    });
    const sr = r.slotResults.find((x: any) => x.slotIdx === actualSlotIdx);
    return {
      main: cand,
      selfDmg: sr ? sr.rawDmg : 0,
      teamDps: getTeamMetricValue(r, env)
    };
  });

  const metricOf = (x: { selfDmg: number; teamDps: number }) => (useTeamMetric ? x.teamDps : x.selfDmg);
  const sortedD5 = [...d5Raw].sort((a, b) => metricOf(b) - metricOf(a));
  const bestD5Val = Math.max(1e-6, metricOf(sortedD5[0]));
  const secondD5Val = sortedD5[1] ? metricOf(sortedD5[1]) : bestD5Val;

  const disc5Items: Disc5ShowdownItem[] = sortedD5.map((x, idx) => ({
    main: x.main,
    label: DISC_MAIN_ZH[x.main] || x.main,
    selfDmg: x.selfDmg,
    teamDps: x.teamDps,
    relPct: idx === 0 ? 0 : metricOf(x) / bestD5Val - 1,
    isBest: idx === 0,
    isCurrent: x.main === curD5
  }));

  // Break-even DMG% bonus for +24% PEN vs +30% ELEM given current shred, flat PEN, agentLv, unclamped PEN & Miasma +80% DEF
  const penWithoutD5 = Math.max(0, rawTotalPen - (curD5 === "PEN" ? 0.24 : 0));
  let pen24BreakEvenDmgBonus: number | null = null;
  if (ch.wt !== "Rupture" && (defShred < 0.999 || (miasma.uptime > 0 && miasma.defBonus > 0))) {
    const m0 = calcMiasmaAwareDefMult({
      enemyDef,
      defShred,
      penRatio: penWithoutD5,
      penFlat,
      agentLv,
      miasma
    });
    const m24 = calcMiasmaAwareDefMult({
      enemyDef,
      defShred,
      penRatio: penWithoutD5 + 0.24,
      penFlat,
      agentLv,
      miasma
    });
    const pen24PureGain = m0 > 1e-6 ? m24 / m0 - 1 : 0;
    if (pen24PureGain > 0.002) {
      pen24BreakEvenDmgBonus = Math.max(0, 0.30 / pen24PureGain - 1.0);
    }
  }

  // 3. 6-Stage Weather Environment Preview (honors actualSlotIdx, metricMode, and isolates from active bossRoomMods)
  const evalSlots = slots.map((s) => (s && s.cid ? deepClone(s) : null));
  const curStageId = env.stageId || "none";
  const hasActiveBossRoom = Boolean(env.bossRoomMods);

  const canReuseSimForNone = curStageId === "none" && !env.highAggro && !hasActiveBossRoom;
  const noneEnv: EnvConfig = {
    ...deepClone(env),
    stageId: "none",
    stageBuffs: deepClone(STAGE_BUFFS.none),
    bossRoomMods: null,
    highAggro: false
  };
  const noneSim = canReuseSimForNone
    ? simRes
    : simulateTeamV2(evalSlots, noneEnv, charMap, wepMap, {
        fastMode: false,
        skipSoloBaseline: true
      });
  const noneMetric = Math.max(1e-6, getTeamMetricValue(noneSim, noneEnv));
  const noneTargetSr =
    noneSim.slotResults.find((x: any) => x.slotIdx === actualSlotIdx) || noneSim.slotResults[0];
  const noneMainD5 = noneTargetSr?.st?.d5 || curD5 || "ELEM";

  const stages: StageEnvPreviewRow[] = STAGE_SHORT_META.map((sm) => {
    const sb = deepClone(STAGE_BUFFS[sm.id] || STAGE_BUFFS.none);
    const isCurrentStage = curStageId === sm.id;
    const sEnv: EnvConfig = {
      ...deepClone(env),
      stageId: sm.id,
      stageBuffs: sb,
      bossRoomMods: null,
      highAggro: Boolean(sb.highAggro)
    };
    if (sm.id === "tower_high") {
      sEnv.swapConfig = {
        ...makeDefaultSwapConfig(env.swapMode || "standard"),
        ...(env.swapConfig || {}),
        safetyPolicy: "safe_only",
        parryCount: Math.min(1.0, Number(env.swapConfig?.parryCount ?? 2.5))
      };
    }
    const r =
      isCurrentStage && !hasActiveBossRoom && sm.id !== "tower_high" && Boolean(sb.highAggro) === Boolean(env.highAggro)
        ? simRes
        : sm.id === "none"
        ? noneSim
        : simulateTeamV2(evalSlots, sEnv, charMap, wepMap, {
            fastMode: false,
            skipSoloBaseline: true
          });
    const rTargetSr = r.slotResults.find((x: any) => x.slotIdx === actualSlotIdx) || r.slotResults[0];
    const d5Code = rTargetSr?.st?.d5 || noneMainD5;
    const stageMetric = getTeamMetricValue(r, sEnv);
    return {
      stageId: sm.id,
      shortName: sm.shortName,
      tag: sm.tag,
      teamDps: stageMetric,
      gainVsNone: stageMetric / noneMetric - 1,
      bestD5: d5Code,
      bestD5Zh: DISC_MAIN_ZH[d5Code] || d5Code,
      d5Shifted: sm.id !== "none" && sm.id !== "tower_high" && d5Code !== noneMainD5,
      isCurrent: isCurrentStage
    };
  });

  // 4. 8-Boss Archetype Stress Test (baseline = B1 Standard Boss with current stage buff, isolated from active bossRoomMods)
  const targetElem = ch.eb;
  const b1Env: EnvConfig = {
    ...deepClone(env),
    ...BOSS_ARCHETYPES[0].buildOverrides(targetElem)
  };
  const b1Sim = simulateTeamV2(evalSlots, b1Env, charMap, wepMap, {
    fastMode: false,
    skipSoloBaseline: true
  });
  const b1Metric = Math.max(1e-6, getTeamMetricValue(b1Sim, b1Env));
  const b1TargetSr = b1Sim.slotResults.find((x: any) => x.slotIdx === actualSlotIdx) || b1Sim.slotResults[0];
  const b1D5 = b1TargetSr?.st?.d5 || curD5 || "ELEM";

  const bosses: BossPreviewRow[] = BOSS_ARCHETYPES.map((b, idx) => {
    const bEnv: EnvConfig = {
      ...deepClone(env),
      ...b.buildOverrides(targetElem)
    };
    const r =
      idx === 0
        ? b1Sim
        : simulateTeamV2(evalSlots, bEnv, charMap, wepMap, {
            fastMode: false,
            skipSoloBaseline: true
          });
    const rTargetSr = r.slotResults.find((x: any) => x.slotIdx === actualSlotIdx) || r.slotResults[0];
    const d5Code = rTargetSr?.st?.d5 || b1D5;
    const bossMetric = getTeamMetricValue(r, bEnv);
    return {
      bossId: b.id,
      shortName: b.shortName,
      specText: b.specText,
      teamDps: bossMetric,
      retention: bossMetric / b1Metric,
      sShare: rTargetSr?.bd?.sShare ?? 0.5,
      bestD5: d5Code,
      bestD5Zh: DISC_MAIN_ZH[d5Code] || d5Code,
      d5Shifted: idx > 0 && d5Code !== b1D5
    };
  });

  // 5. White base expansion & headline diagnosis
  const w = srTarget.w;
  const whiteBase = getWhiteBaseVal(ch, w, agentLv, Number(targetCfg?.wepLv ?? 60));
  const baseExpand = (bd.baseVal || whiteBase) / Math.max(1, whiteBase);

  const mDmg = marginals.find((m) => m.key === "dmg30")?.selfGain || 0;
  const mPen = marginals.find((m) => m.key === "pen24")?.selfGain || 0;
  const mShred = marginals.find((m) => m.key === "shred20")?.selfGain || 0;
  const mRes = marginals.find((m) => m.key === "res15")?.selfGain || 0;
  const miasmaDmgTaken = calcMiasmaDmgTakenMult(miasma);

  let headlineDiag = "";
  if (ch.wt === "Rupture") {
    const b7Ret = (bosses.find((x) => x.bossId === "b7_miasma")?.retention ?? miasmaDmgTaken) * 100;
    headlineDiag = `命破天生无视100%防御与秽盾+80%加防（仍受秽盾-25%通用减伤，秽盾Boss保持率${b7Ret.toFixed(
      1
    )}%），穿透/减防为0收益；优先补贯穿独立增伤/减抗(+${(mRes * 100).toFixed(1)}%)与失衡易伤，5号盘选【${
      disc5Items[0].label
    }】。`;
  } else if (ch.wt === "Armorer") {
    headlineDiag = `锋御暴击上限200%享二次撕裂平方收益，传统暴伤为0收益；当前【+24%穿透】净增幅高达 +${(
      mPen * 100
    ).toFixed(1)}%，5号盘锁定【${disc5Items[0].label}】。`;
  } else if (bd.anomTelemetry && bd.anomTelemetry.dilutionMult < 0.94) {
    headlineDiag = `检测到同属性积蓄染色稀释（快照纯度 ${(bd.anomTelemetry.snapshotPurity * 100).toFixed(
      0
    )}%，单次折损 -${((1 - bd.anomTelemetry.dilutionMult) * 100).toFixed(
      1
    )}%），建议避开低精通/低增伤同色队友或改配异色紊乱底色；5号盘优选【${disc5Items[0].label}】。`;
  } else if (defShred >= 0.35) {
    headlineDiag = `队内高减防(${(defShred * 100).toFixed(0)}%)与穿透互稀释（+24%穿透降至 +${(
      mPen * 100
    ).toFixed(1)}%，续叠+20%减防反升至 +${(mShred * 100).toFixed(1)}%）；当前5号盘最优【${
      disc5Items[0].label
    }】。`;
  } else if ((bd.dmgM || 1) >= 2.60) {
    headlineDiag = `增伤区明显拥挤(${(bd.dmgM || 1).toFixed(2)}×，+30%增伤仅剩 +${(
      mDmg * 100
    ).toFixed(1)}%)，穿透(+${(mPen * 100).toFixed(1)}%)与减抗(+${(mRes * 100).toFixed(
      1
    )}%)优先级更高；5号盘选【${disc5Items[0].label}】。`;
  } else {
    headlineDiag = `当前乘区分布较均衡（增伤${(bd.dmgM || 1).toFixed(2)}× / 防御${(
      bd.defM || 0.5
    ).toFixed(3)}×），外拐优先【+24%穿透(+${(mPen * 100).toFixed(1)}%) / +15%减抗(+${(
      mRes * 100
    ).toFixed(1)}%)】，5号盘推荐【${disc5Items[0].label}】。`;
  }

  return {
    slotIdx: actualSlotIdx,
    cid: ch.id,
    agentName: ch.n,
    wt: ch.wt,
    baseExpand,
    defShred,
    totalPen,
    enemyDef,
    currentDmgM: Number(bd.dmgM || 1),
    pen24BreakEvenDmgBonus,
    marginals,
    disc5: {
      items: disc5Items,
      bestMain: disc5Items[0].main,
      bestLabel: disc5Items[0].label,
      runnerUpLabel: disc5Items[1]?.label || disc5Items[0].label,
      leadGap: (bestD5Val - secondD5Val) / bestD5Val,
      currentMain: curD5,
      useTeamMetric
    },
    stages,
    bosses,
    headlineDiag
  };
}
