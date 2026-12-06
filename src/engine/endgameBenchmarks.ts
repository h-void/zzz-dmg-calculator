// ============================================================================
// ZZZ v3.4.1 Live Endgame Cycle Archives & Practical Clear/Score Benchmarks
// ============================================================================
// Aligned to live 2026/12/05 ZZZ v3.4.1 Deadly Assault (3 Trial + 1 Adversity)
// and ongoing Shiyu Defense Critical Node 5th Frontier (3 rooms, 50,000-pt
// time-bracket scoring, 2026/11/27 – 2026/12/11), plus upcoming v3.4.1 Shiyu
// (12/11) and v3.4.2 Deadly Assault (12/18) previews.
// ============================================================================

import { ALL_ELEMENTS } from "./constants";
import type { BossRoomMods, ElementCode, EnvConfig } from "../types";

export type EndgameMode = "da" | "shiyu";
export type CycleStatus = "ongoing" | "upcoming" | "archive";

export interface EndgameBossPreset {
  id: string;
  mode: EndgameMode;
  cycleTag: string;
  dateRange: string;
  status: CycleStatus;
  name: string;
  subtitle: string;
  weaknesses: ElementCode[];
  resistances: ElementCode[];
  stageId: string;
  /** Optional list of selectable cycle stage buffs (e.g. Deadly Assault's 3 selectable buffs) */
  allowedStageIds?: string[];
  /** True for Deadly Assault Adversity (绝境) bosses that use the nonlinear 15k/25k/60k score curve */
  isAdversity?: boolean;
  /** Live full-point HP (DA 60k kill HP in live scale, or Shiyu 5th Frontier room total HP) */
  refHp: number;
  enemyDef: number;
  stunMultBase: number;
  dazeThreshold: number;
  stunDurationBase: number;
  anomThresholdScale: number;
  miasmaFactor: number;
  highAggro: boolean;
  roomMods?: BossRoomMods;
  mechanicsNote: string;
}

export interface EndgameSquadMeta {
  carryWt?: string;
  anomCount?: number;
}

export interface EndgameEstimate {
  daDmgScore: number;
  daOpsScore: number;
  daTotalScore: number;
  daStars: 0 | 1 | 2 | 3;
  daTierLabel: string;
  daTierClass: "ok" | "info" | "warn";
  daKillPct: number;
  daRefHp: number;
  isAdversity: boolean;
  opsCappedReason: string | null;
  shiyuScore: number;
  shiyuClearSec: number;
  shiyuTimedOut: boolean;
  shiyuGradeLabel: string;
  shiyuGradeClass: "ok" | "info" | "warn";
  shiyuRefHp: number;
  /** Practical combat uptime factor applied to theoretical DPS (boss invuln / phase swaps) */
  combatUptimeFactor: number;
  /** Simulator DPS scaled to live ZZZ v3.4 HP scale */
  liveDps: number;
}

/**
 * Conversion factor from simulator normalized mvScale DPS (~10–35万/s) to live
 * ZZZ v3.4 combat HP scale (DA Trial 2.25–3.40亿 / Adversity 6.14亿 / Shiyu 6100–6400万).
 */
export const LIVE_DMG_SCALE = 4.8;
/** Typical wave-transition & spawn run-up overhead (seconds) in 2-wave Shiyu 5th Frontier rooms */
export const SHIYU_WAVE_OVERHEAD_SEC = 10;
/** Default practical combat uptime ratio when no boss-specific archetype uptime is specified */
export const PRACTICAL_COMBAT_UPTIME = 0.88;
export const DEFAULT_DA_KILL_HP = 265_000_000;
export const DEFAULT_SHIYU_SIDE_HP = 62_000_000;

export const DA_V34_P1_STAGE_IDS = ["da_34_armorer", "da_34_encircle", "da_34_blazing"];

function makeZeroResMap(): Record<ElementCode, number> {
  const out = {} as Record<ElementCode, number>;
  for (const e of ALL_ELEMENTS) out[e.eb] = 0;
  return out;
}

export const ENDGAME_BOSS_PRESETS: EndgameBossPreset[] = [
  // ======================== Live v3.4.1 Deadly Assault (2026/12/02 – 2026/12/18) ========================
  {
    id: "da_v34_cur_1",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 1 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 1 路 · 新生之结·？？？",
    subtitle: "危局试炼 · 3.40亿血 · 弱火/抗冰 · 异常减伤40%/裂核",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 339_619_179,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4400,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.05,
    miasmaFactor: 1.0,
    highAggro: true,
    roomMods: {
      anomDmgTakenMult: 0.60,
      roomSharpDmg: 0.30,
      roomStunMult: 0.20,
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.80, rupture: 0.82, attack: 0.82 },
      mechanicSummary: "异常伤-40% · 裂核(锐化+30%/易伤+20%) · 紫盾弹刀"
    },
    mechanicsNote: "v3.4.1 当期试炼 1 路（3.40亿血，953防，弱火抗冰）：自带属性异常受伤-40%，招架/击破紫盾叠2层「裂核」使锋御锐化+30%、失衡易伤+20%，强推火锋御挽昼体系。"
  },
  {
    id: "da_v34_cur_2",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 2 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 2 路 · 焚昼余火·法厄同",
    subtitle: "危局试炼 · 2.25亿血 · 弱冰·风/抗物理 · 赴火清层/异放+30%",
    weaknesses: ["Ice", "Wind"],
    resistances: ["Physical"],
    stageId: "da_34_encircle",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 225_371_214,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    roomMods: {
      abloomBonusIfAnom: 0.30,
      critDmgResMult: 0.65,
      critDmgResOnlyWithoutAnom: true,
      uptimeByArchetype: { anomaly: 0.90, armorer: 0.84, rupture: 0.84, attack: 0.84 },
      mechanicSummary: "焚风5层赴火(无异常大幅降暴伤/锐暴) · 异常驱散+30%异放 · 招架+部位破坏满5000操作分"
    },
    mechanicsNote: "v3.4.1 当期试炼 2 路（2.25亿血，953防，弱冰/风，抗物理）：完美反制(2000)+升空三招架(1500)+焚风期异常部位破坏(1250×2)均可打满5000操作分；但焚风5层「赴火」每层削减25%暴击/锐暴伤，非异常队清层慢、输出受损明显。"
  },
  {
    id: "da_v34_cur_3",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 3 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 3 路 · 以太异体·特里薇亚",
    subtitle: "危局试炼 · 2.65亿血 · 弱火/抗冰 · 蜡翼异常+30%/双紫盾",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "da_34_blazing",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 264_564_427,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4600,
    stunDurationBase: 11.0,
    anomThresholdScale: 0.95,
    miasmaFactor: 1.0,
    highAggro: true,
    roomMods: {
      buildupBonus: 0.10,
      anomDmgTakenMultByAnom: [1.0, 1.12, 1.25],
      critDmgResMult: 0.72,
      uptimeByArchetype: { anomaly: 0.88, armorer: 0.80, rupture: 0.78, attack: 0.78 },
      mechanicSummary: "积蓄+10% · 蜡翼(异常受创+30%) · 双紫侵蚀护盾压直伤"
    },
    mechanicsNote: "v3.4.1 当期试炼 3 路（2.65亿血，953防，弱火抗冰）：自带积蓄+10%与「蜡翼」异常易伤+30%，并开启双段紫色侵蚀护盾压制非异常直伤；极度利好菲尼克斯/蕾菲维/卡薇火异放体系。"
  },
  {
    id: "da_v34_adv_1",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 绝境首领",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    isAdversity: true,
    name: "绝境首领 · 异构·库萨里库",
    subtitle: "绝境非线性计分 · 6.14亿血 · 弱火 · 识破锐化+50%/3万满奖",
    weaknesses: ["Fire"],
    resistances: [],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 613_956_869,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4800,
    stunDurationBase: 11.5,
    anomThresholdScale: 1.15,
    miasmaFactor: 1.0,
    highAggro: true,
    roomMods: {
      roomSharpDmg: 0.50,
      roomLacDmg: 0.15,
      critDmgResMult: 0.75,
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.84, rupture: 0.80, attack: 0.80 },
      mechanicSummary: "绝境6.14亿(28%=1.5万/39%=2.5万分) · 识破(锐化+50%/锐暴+15%) · 侵蚀盾"
    },
    mechanicsNote: "v3.4.1 当期绝境首领（6.14亿血，953防，弱火无抗）：采用非线性计分（打28%血=1.5万伤害分/2万总分3★，39%血=2.5万伤害分/3万总分满奖）；招架叠4层「识破」大幅放大锋御锐化与锐暴，非锋御常规双暴队受侵蚀盾压制。"
  },

  // ======================== Ongoing Shiyu 5th Frontier (2026/11/27 – 2026/12/11) ========================
  {
    id: "shiyu_v333_r1",
    mode: "shiyu",
    cycleTag: "当期式舆 · 第五防线 1 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "ongoing",
    name: "第五防线 · 1 间「征服者」",
    subtitle: "5万分制(S≥2.5万) · 6379万总血 · 弱电·风/抗物理 · 瞬风裂界",
    weaknesses: ["Electric", "Wind"],
    resistances: ["Physical"],
    stageId: "shiyu_333_r1",
    refHp: 63_790_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4000,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { attack: 0.85, armorer: 0.84, anomaly: 0.84, rupture: 0.84 },
      mechanicSummary: "小怪+4705万首领 · 光学迷彩紫盾 · 强攻暴伤+40%/风伤+30%"
    },
    mechanicsNote: "2026/11/27 – 12/11 当期式舆第五防线 1 间（总血6379万，S线25,000分，三间S+需10万分）：弱电/风抗物理，征服者具备光学迷彩紫盾机制；房间增益「瞬风裂界」仅利好强攻/风属性。"
  },
  {
    id: "shiyu_v333_r2",
    mode: "shiyu",
    cycleTag: "当期式舆 · 第五防线 2 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "ongoing",
    name: "第五防线 · 2 间「秽蚀·『骇鸟』」",
    subtitle: "5万分制(S≥2.5万) · 6111万总血 · 弱火·电/抗以太 · 炎霆焚星",
    weaknesses: ["Fire", "Electric"],
    resistances: ["Ether"],
    stageId: "shiyu_333_r2",
    refHp: 61_110_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.88,
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.88, rupture: 0.88, attack: 0.88 },
      mechanicSummary: "小怪+4498万秽盾首领 · 锋御防+15%/锐化+15% · 无视10%火电抗"
    },
    mechanicsNote: "2026/11/27 – 12/11 当期式舆第五防线 2 间（总血6111万，弱火/电，抗以太，带秽息盾）：房间增益「炎霆焚星」赋予锋御+15%防/+15%锐化与火·电10%无视抗，是挽昼与克拉蕾本期的绝对优势间。"
  },
  {
    id: "shiyu_v333_r3",
    mode: "shiyu",
    cycleTag: "当期式舆 · 第五防线 3 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "ongoing",
    name: "第五防线 · 3 间「秽蚀·色雷斯人」",
    subtitle: "5万分制(S≥2.5万) · 6224万总血 · 弱以太·风/抗电 · 灵域碎壁",
    weaknesses: ["Ether", "Wind"],
    resistances: ["Electric"],
    stageId: "shiyu_333_r3",
    refHp: 62_240_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 11.5,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.85,
    highAggro: true,
    roomMods: {
      uptimeByArchetype: { armorer: 0.82, anomaly: 0.84, rupture: 0.84, attack: 0.82 },
      mechanicSummary: "2精英+5067万秽盾首领 · 抗电 · 升空无敌轴 · 帷幕无视20%以太抗"
    },
    mechanicsNote: "2026/11/27 – 12/11 当期式舆第五防线 3 间（总血6224万，弱以太/风，抗电，带秽息盾与滞空机制）：「灵域碎壁」利好以太帷幕/异常体系，电属性队伍遭遇20%抗性与秽盾双重压制。"
  },

  // ======================== Upcoming Previews (12/11 Shiyu & 12/18 DA) ========================
  {
    id: "shiyu_v34_p1_r1",
    mode: "shiyu",
    cycleTag: "下期式舆 3.4 一期 · 12/11 预告",
    dateRange: "2026/12/11 – 2026/12/25",
    status: "upcoming",
    name: "3.4 一期式舆 · 第五防线 1 间预告",
    subtitle: "12/11 换期 · 6300万总血 · 弱火/抗冰 · 锋御无视20%火抗",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "shiyu_341_r1",
    refHp: 63_000_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.86, rupture: 0.86, attack: 0.86 },
      mechanicSummary: "12/11 新期 · 全员防+15% · 锋御锐化+20%/火锋御无视20%火抗"
    },
    mechanicsNote: "2026/12/11 上线的 v3.4.1 式舆第五防线 1 间预告：防+15%、锋御锐化+20%且锋御无视20%火抗（同期的 2 间为火异常暴击、3 间为强攻风伤普攻+40%）。"
  },
  {
    id: "da_v34_next_1",
    mode: "da",
    cycleTag: "v3.4.2 危局强袭战 · 12/18 预告",
    dateRange: "2026/12/18 – 2027/01/01",
    status: "upcoming",
    isAdversity: true,
    name: "二期绝境预告 · 异构·基塔布鲁·滞变畸兽",
    subtitle: "12/18 换期绝境 · 6.20亿血 · 弱火·风 · 1.25×异常条压力",
    weaknesses: ["Fire", "Wind"],
    resistances: [],
    stageId: "da_34_armorer",
    allowedStageIds: ["da_34_armorer", "da_34_elec_anom", "da_34_blazing"],
    refHp: 620_000_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4800,
    stunDurationBase: 11.0,
    anomThresholdScale: 1.25,
    miasmaFactor: 1.0,
    highAggro: true,
    roomMods: {
      roomSharpDmg: 0.35,
      critDmgResMult: 0.78,
      uptimeByArchetype: { armorer: 0.86, anomaly: 0.82, rupture: 0.80, attack: 0.80 },
      mechanicSummary: "12/18 绝境预告 · 6.20亿非线性计分 · 1.25×异常抗性"
    },
    mechanicsNote: "2026/12/18 上线的 v3.4.2 危局绝境首领预告（同期试炼：新生之结·？？？ / 魇缚者·叶释渊 / 滞变畸兽）：高压多段攻势与 1.25× 异常积蓄门槛。"
  },

  // ======================== Archive Neutral Reference ========================
  {
    id: "da_v33_arc_1",
    mode: "da",
    cycleTag: "跨版本基准 · 往期档案",
    dateRange: "2026/11/06 – 2026/11/20",
    status: "archive",
    name: "提丰·重装破坏者（标准感电木桩）",
    subtitle: "往期标准木桩 · 2.15亿血 · 953防 + 175%易伤 · 无场地Buff",
    weaknesses: ["Electric", "Wind"],
    resistances: ["Fire"],
    stageId: "none",
    refHp: 215_000_000,
    enemyDef: 953,
    stunMultBase: 1.75,
    dazeThreshold: 4000,
    stunDurationBase: 12.5,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { armorer: 0.90, anomaly: 0.90, rupture: 0.90, attack: 0.90 },
      mechanicSummary: "标准弹刀高易伤参考桩 · 无特殊减伤机制"
    },
    mechanicsNote: "经典弹刀破韧型首领，953 标准防御 + 175% 高失衡易伤 + 无场地 Buff，适合作为跨版本电/风队伍横向对比基准。"
  }
];

export function buildEnvPatchForEndgamePreset(
  preset: EndgameBossPreset,
  overrideStageId?: string
): Partial<EnvConfig> {
  const elemResMap = makeZeroResMap();
  for (const w of preset.weaknesses) elemResMap[w] = -0.20;
  for (const r of preset.resistances) elemResMap[r] = 0.20;
  const chosenStage =
    overrideStageId && preset.allowedStageIds?.includes(overrideStageId)
      ? overrideStageId
      : preset.stageId;
  return {
    stageId: chosenStage,
    elemResMap,
    enemyDef: preset.enemyDef,
    stunMultBase: preset.stunMultBase,
    dazeThreshold: preset.dazeThreshold,
    stunDurationBase: preset.stunDurationBase,
    anomThresholdScale: preset.anomThresholdScale,
    miasmaFactor: preset.miasmaFactor,
    highAggro: preset.highAggro,
    bossRoomMods: preset.roomMods ? { ...preset.roomMods } : null,
    activeEndgameId: preset.id
  };
}

/**
 * Checks whether the current live environment matches every boss parameter
 * of a given endgame preset (stage buff or allowed cycle buff, DEF, elemental
 * resistances, stun & miasma).
 */
export function doesEnvMatchEndgamePreset(env: any, preset: EndgameBossPreset): boolean {
  if (!env || !preset) return false;
  const sid = env.stageId || "none";
  const stageOk = preset.allowedStageIds?.length
    ? (sid === preset.stageId || preset.allowedStageIds.includes(sid))
    : sid === preset.stageId;
  if (!stageOk) return false;
  if (Math.abs((Number(env.enemyDef) || 0) - preset.enemyDef) >= 0.5) return false;
  if (Math.abs((Number(env.stunMultBase) || 0) - preset.stunMultBase) >= 0.005) return false;
  if (Math.abs((Number(env.dazeThreshold) || 0) - preset.dazeThreshold) >= 1) return false;
  if (Math.abs((Number(env.stunDurationBase) || 0) - preset.stunDurationBase) >= 0.05) return false;
  if (Math.abs((Number(env.anomThresholdScale) || 0) - preset.anomThresholdScale) >= 0.005) return false;
  if (Math.abs(Number(env.miasmaFactor ?? 1) - preset.miasmaFactor) >= 0.005) return false;
  if (Boolean(env.highAggro) !== Boolean(preset.highAggro)) return false;

  const expectedRes = makeZeroResMap();
  for (const w of preset.weaknesses) expectedRes[w] = -0.20;
  for (const r of preset.resistances) expectedRes[r] = 0.20;
  const curRes = env.elemResMap || {};
  for (const eb of Object.keys(expectedRes) as ElementCode[]) {
    const curVal = curRes[eb] !== undefined ? Number(curRes[eb]) || 0 : Number(env.enemyRes) || 0;
    if (Math.abs(curVal - expectedRes[eb]) >= 0.005) return false;
  }
  return true;
}

/**
 * Resolves the endgame boss preset that truly matches the live environment.
 * Returns undefined when the user is on the neutral default benchmark or custom parameters.
 */
export function resolveMatchedEndgamePreset(env: any): EndgameBossPreset | undefined {
  if (!env) return undefined;
  if (env.activeEndgameId) {
    const claimed = ENDGAME_BOSS_PRESETS.find((p) => p.id === env.activeEndgameId);
    if (claimed && doesEnvMatchEndgamePreset(env, claimed)) return claimed;
  }
  return ENDGAME_BOSS_PRESETS.find((p) => doesEnvMatchEndgamePreset(env, p));
}

const SHIYU_TIME_BRACKETS: Array<{ end: number; mult: number }> = [
  { end: 60, mult: 5.0 },
  { end: 70, mult: 4.2 },
  { end: 80, mult: 3.5 },
  { end: 90, mult: 3.0 },
  { end: 105, mult: 2.5 },
  { end: 120, mult: 2.0 },
  { end: 135, mult: 1.6 },
  { end: 150, mult: 1.3 },
  { end: 300, mult: 1.0 }
];

function getShiyuTimeMult(t: number): number {
  for (const b of SHIYU_TIME_BRACKETS) {
    if (t <= b.end) return b.mult;
  }
  return 1.0;
}

/**
 * Computes Shiyu Defense Critical Node 5th Frontier score (0–50,000 per room)
 * by integrating continuous damage points (8,000 base) + wave clear bonuses
 * (500 mob wave at 25% time + 1,500 boss kill at 100% time) across official
 * time-bracket multipliers (5.0× down to 1.0×, 300s hard cap).
 */
export function computeShiyu5Score(clearSec: number): { score: number; timedOut: boolean } {
  if (!Number.isFinite(clearSec) || clearSec <= 0) return { score: 0, timedOut: true };
  const capT = 300;
  const timedOut = clearSec > capT;
  const effectiveT = Math.min(clearSec, capT);
  let total = 0;

  // Integrate continuous 8,000 base damage points across [0, effectiveT]
  let prev = 0;
  for (const b of SHIYU_TIME_BRACKETS) {
    if (prev >= effectiveT) break;
    const segEnd = Math.min(b.end, effectiveT);
    const dt = Math.max(0, segEnd - prev);
    if (dt > 0) {
      total += (dt / clearSec) * 8000 * b.mult;
    }
    prev = b.end;
  }

  // Wave 1 (mob wave) clear bonus: 500 base pts at 25% of clearSec
  const mobClearT = clearSec * 0.25;
  if (mobClearT <= capT) {
    total += 500 * getShiyuTimeMult(mobClearT);
  }
  // Final boss kill bonus: 1,500 base pts at clearSec (only if cleared within 300s)
  if (!timedOut) {
    total += 1500 * getShiyuTimeMult(clearSec);
  }
  return { score: Math.min(50000, Math.round(total)), timedOut };
}

function resolveCombatUptime(roomMods: BossRoomMods | null | undefined, carryWt?: string): number {
  const byArch = roomMods?.uptimeByArchetype;
  if (!byArch) return PRACTICAL_COMBAT_UPTIME;
  const key =
    carryWt === "Armorer" ? "armorer" :
    carryWt === "Anomaly" ? "anomaly" :
    carryWt === "Rupture" ? "rupture" :
    carryWt ? "attack" : null;
  if (key && typeof byArch[key] === "number" && Number.isFinite(byArch[key])) {
    return byArch[key] as number;
  }
  const vals = Object.values(byArch).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (vals.length > 0) return vals.reduce((a, b) => a + b, 0) / vals.length;
  return PRACTICAL_COMBAT_UPTIME;
}

export function estimateEndgamePerformance(
  teamActualDps: number,
  da3MinTotal: number,
  env: any,
  squadMeta?: EndgameSquadMeta
): EndgameEstimate {
  const activePreset = resolveMatchedEndgamePreset(env);
  const roomMods: BossRoomMods | null = env?.bossRoomMods || activePreset?.roomMods || null;
  const isAdversity = Boolean(activePreset?.isAdversity);
  const daRefHp = activePreset?.mode === "da" ? activePreset.refHp : DEFAULT_DA_KILL_HP;
  const shiyuRefHp = activePreset?.mode === "shiyu" ? activePreset.refHp : DEFAULT_SHIYU_SIDE_HP;

  const rawOps = Math.max(0, Math.min(5000, Math.round(Number(env?.daOpsScore ?? 5000))));
  let daOpsScore = rawOps;
  let opsCappedReason: string | null = null;
  if (
    typeof roomMods?.opsScoreCapNoAnom === "number" &&
    squadMeta !== undefined &&
    (squadMeta.anomCount ?? 0) === 0
  ) {
    if (rawOps > roomMods.opsScoreCapNoAnom) {
      daOpsScore = roomMods.opsScoreCapNoAnom;
      opsCappedReason = `无异常角色驱散赴火，操作分封顶 ${roomMods.opsScoreCapNoAnom}`;
    }
  }

  const combatUptimeFactor = resolveCombatUptime(roomMods, squadMeta?.carryWt);
  const liveDps = Math.max(0, Number(teamActualDps) || 0) * LIVE_DMG_SCALE;
  const effLive3mDmg = Math.max(0, Number(da3MinTotal) || 0) * LIVE_DMG_SCALE * combatUptimeFactor;
  const daKillPct = daRefHp > 0 ? effLive3mDmg / daRefHp : 0;

  let daDmgScore = 0;
  if (isAdversity) {
    // Official v3.4 Deadly Assault Adversity piecewise nonlinear curve:
    // 0–28% HP -> 0–15,000 pts | 28–39% HP -> 15,000–25,000 pts | 39–100% HP -> 25,000–60,000 pts
    const p = Math.max(0, Math.min(1, daKillPct));
    if (p <= 0.28) {
      daDmgScore = Math.round((p / 0.28) * 15000);
    } else if (p <= 0.39) {
      daDmgScore = Math.round(15000 + ((p - 0.28) / 0.11) * 10000);
    } else {
      daDmgScore = Math.round(25000 + ((p - 0.39) / 0.61) * 35000);
    }
  } else {
    daDmgScore = Math.min(60000, Math.round(daKillPct * 60000));
  }
  const daTotalScore = Math.min(65000, daDmgScore + daOpsScore);

  let daStars: 0 | 1 | 2 | 3 = 0;
  let daTierLabel = "练度不足";
  let daTierClass: "ok" | "info" | "warn" = "warn";
  if (daDmgScore >= 60000) {
    daStars = 3;
    daTierLabel = "3★ 击杀满分";
    daTierClass = "ok";
  } else if (isAdversity) {
    if (daTotalScore >= 40000) {
      daStars = 3;
      daTierLabel = "3★ 绝境高分";
      daTierClass = "ok";
    } else if (daTotalScore >= 30000) {
      daStars = 3;
      daTierLabel = "3★ 绝境满奖";
      daTierClass = "ok";
    } else if (daTotalScore >= 20000) {
      daStars = 3;
      daTierLabel = "3★ 绝境过线";
      daTierClass = "info";
    } else if (daTotalScore >= 14000) {
      daStars = 2;
      daTierLabel = "2★ 绝境吃力";
      daTierClass = "warn";
    } else if (daTotalScore >= 6000) {
      daStars = 1;
      daTierLabel = "1★ 绝境未过3★";
      daTierClass = "warn";
    }
  } else {
    if (daTotalScore >= 40000) {
      daStars = 3;
      daTierLabel = "3★ 高分强杀";
      daTierClass = "ok";
    } else if (daTotalScore >= 24000) {
      daStars = 3;
      daTierLabel = "3★ 稳过满星";
      daTierClass = "ok";
    } else if (daTotalScore >= 20000) {
      daStars = 3;
      daTierLabel = "3★ 压线满星";
      daTierClass = "info";
    } else if (daTotalScore >= 14000) {
      daStars = 2;
      daTierLabel = "2★ 差临门一脚";
      daTierClass = "warn";
    } else if (daTotalScore >= 6000) {
      daStars = 1;
      daTierLabel = "1★ 练度/对策不足";
      daTierClass = "warn";
    }
  }

  const effLiveDps = Math.max(1, liveDps * combatUptimeFactor);
  const shiyuClearSec = liveDps > 0 ? Math.min(999, shiyuRefHp / effLiveDps + SHIYU_WAVE_OVERHEAD_SEC) : 999;
  const { score: shiyuScore, timedOut: shiyuTimedOut } =
    liveDps > 0 ? computeShiyu5Score(shiyuClearSec) : { score: 0, timedOut: true };

  let shiyuGradeLabel = "B 级/超时";
  let shiyuGradeClass: "ok" | "info" | "warn" = "warn";
  if (!shiyuTimedOut && shiyuScore >= 40000) {
    shiyuGradeLabel = "S+ 极速冲榜";
    shiyuGradeClass = "ok";
  } else if (!shiyuTimedOut && shiyuScore >= 33334) {
    shiyuGradeLabel = "S+ 冲10万";
    shiyuGradeClass = "ok";
  } else if (!shiyuTimedOut && shiyuScore >= 28000) {
    shiyuGradeLabel = "S 级舒适";
    shiyuGradeClass = "ok";
  } else if (!shiyuTimedOut && shiyuScore >= 25000) {
    shiyuGradeLabel = "S 级压线";
    shiyuGradeClass = "info";
  } else if (!shiyuTimedOut && shiyuScore >= 18000) {
    shiyuGradeLabel = "A 级未满S";
    shiyuGradeClass = "warn";
  }

  return {
    daDmgScore,
    daOpsScore,
    daTotalScore,
    daStars,
    daTierLabel,
    daTierClass,
    daKillPct,
    daRefHp,
    isAdversity,
    opsCappedReason,
    shiyuScore,
    shiyuClearSec,
    shiyuTimedOut,
    shiyuGradeLabel,
    shiyuGradeClass,
    shiyuRefHp,
    combatUptimeFactor,
    liveDps
  };
}
