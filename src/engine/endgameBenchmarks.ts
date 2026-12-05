// ============================================================================
// ZZZ v3.4 Endgame Cycle Archives & Practical Clear/Score Benchmarks
// ============================================================================
// Calibrated against zzz-dmg-calculator's true DPS & 180s total output scale,
// providing concrete Deadly Assault (危局强袭战) & Shiyu Defense (式舆防卫战)
// reference lines and 1-click real Boss presets.
// ============================================================================

import { makeZeroElemResMap } from "./dilutionEngine";
import type { ElementCode, EnvConfig } from "../types";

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
  /** Reference full-point HP (Deadly Assault 60k dmg kill HP, or Shiyu single-side clear HP) */
  refHp: number;
  enemyDef: number;
  stunMultBase: number;
  dazeThreshold: number;
  stunDurationBase: number;
  anomThresholdScale: number;
  miasmaFactor: number;
  highAggro: boolean;
  mechanicsNote: string;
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
  shiyuClearSec: number;
  shiyuGradeLabel: string;
  shiyuGradeClass: "ok" | "info" | "warn";
  shiyuRefHp: number;
  /** Practical combat uptime factor applied to theoretical DPS (boss invuln / phase swaps) */
  combatUptimeFactor: number;
}

/** Realistic combat uptime ratio converting theoretical sheet DPS to real-fight output */
export const PRACTICAL_COMBAT_UPTIME = 0.90;
export const DEFAULT_DA_KILL_HP = 72_000_000;
export const DEFAULT_SHIYU_SIDE_HP = 11_500_000;

export const ENDGAME_BOSS_PRESETS: EndgameBossPreset[] = [
  {
    id: "da_v34_cur_1",
    mode: "da",
    cycleTag: "v3.4 危局强袭战 · 一期当期",
    dateRange: "2026/12/02 – 2026/12/20",
    status: "ongoing",
    name: "异构·库萨里库 / 新生之结·？？？",
    subtitle: "危局 1 路 · 弱火/物理 + 1180 重甲",
    weaknesses: ["Fire", "Physical"],
    resistances: ["Ice"],
    stageId: "da_34_armorer",
    refHp: 74_000_000,
    enemyDef: 1180,
    stunMultBase: 1.5,
    dazeThreshold: 4400,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.15,
    miasmaFactor: 1.0,
    highAggro: true,
    mechanicsNote: "v3.4 一期锋御主场首领（极端首领异构·库萨里库 / 试炼首领新生之结·？？？）：高频招架可抬升撕裂伤并回喧响，极度利好挽昼+洛克茜/诺姆+知更鸟体系。"
  },
  {
    id: "da_v34_cur_2",
    mode: "da",
    cycleTag: "v3.4 危局强袭战 · 一期当期",
    dateRange: "2026/12/02 – 2026/12/20",
    status: "ongoing",
    name: "焚昼余火·法厄同（感电紊乱特化）",
    subtitle: "危局 2 路 · 弱电/以太 + 感电减防",
    weaknesses: ["Electric", "Ether"],
    resistances: ["Fire"],
    stageId: "da_34_elec_anom",
    refHp: 72_000_000,
    enemyDef: 1050,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 0.95,
    miasmaFactor: 1.0,
    highAggro: false,
    mechanicsNote: "v3.4 一期试炼首领：触发感电附带 25% 减防与 10% 减全抗，卡芙卡+潜能薇薇安+蕾米埃尔/柚叶极性紊乱轴可大幅压血线。"
  },
  {
    id: "da_v34_cur_3",
    mode: "da",
    cycleTag: "v3.4 危局强袭战 · 一期当期",
    dateRange: "2026/12/02 – 2026/12/20",
    status: "ongoing",
    name: "以太异体·特里薇亚（多异常/紊乱异放）",
    subtitle: "危局 3 路 · 弱火/以太/流明 + 高攻击欲",
    weaknesses: ["Fire", "Ether", "Lumiflux"],
    resistances: ["Physical"],
    stageId: "da_34_anom_ab",
    refHp: 74_000_000,
    enemyDef: 1150,
    stunMultBase: 1.5,
    dazeThreshold: 4800,
    stunDurationBase: 10.5,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: true,
    mechanicsNote: "v3.4 一期试炼首领：紊乱与异放增伤高达 +40%，蕾菲维三异常与卡薇蕾/爱蕾维均具极强统治力；高频攻击需注意护盾或无敌帧合轴。"
  },
  {
    id: "shiyu_v34_p1_a",
    mode: "shiyu",
    cycleTag: "v3.4 式舆防卫战 · 一期剧变",
    dateRange: "2026/12/04 – 2026/12/18",
    status: "ongoing",
    name: "剧变节点 7 · 1/3 间（锋御无视火抗 / 强攻风伤）",
    subtitle: "式舆单路 S 线 ≤ 120s · 弱火/风",
    weaknesses: ["Fire", "Wind"],
    resistances: ["Electric"],
    stageId: "shiyu_33_3",
    refHp: 11_500_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4000,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    mechanicsNote: "v3.4 式舆一期：1间防御+15%/锐化+20%/锋御无视20%火抗；3间强攻风伤+30%/攻击+10%/强化E无视20%风抗且普攻+40%，挽昼/赛维里安/满影佩洛伊斯均极度顺风。"
  },
  {
    id: "shiyu_v34_p1_b",
    mode: "shiyu",
    cycleTag: "v3.4 式舆防卫战 · 一期剧变",
    dateRange: "2026/12/04 – 2026/12/18",
    status: "ongoing",
    name: "剧变节点 7 · 2 间（异常火暴击 / 帷幕高压）",
    subtitle: "式舆单路 S 线 ≤ 120s · 弱火/以太 + 秽盾",
    weaknesses: ["Fire", "Ether"],
    resistances: ["Electric"],
    stageId: "da_veil",
    refHp: 12_200_000,
    enemyDef: 1150,
    stunMultBase: 1.5,
    dazeThreshold: 4400,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.80,
    highAggro: false,
    mechanicsNote: "v3.4 式舆一期 2 间（火异常积蓄+10%/火异常伤+10%/异常暴击+60精通）兼顾以太帷幕与贯穿压血，蕾菲维三异常与仪玄+潜能橘福福+卢西娅优势明显。"
  },
  {
    id: "da_v34_next_1",
    mode: "da",
    cycleTag: "v3.4 危局强袭战 · 二期预告",
    dateRange: "2026/12/20 – 2027/01/07",
    status: "upcoming",
    name: "异构·基塔布鲁·滞变畸兽（1480重甲高压）",
    subtitle: "二期极端首领压力测试 · 1480 防 + 1.30× 异常条",
    weaknesses: ["Fire", "Electric"],
    resistances: ["Ice"],
    stageId: "da_34_armorer",
    refHp: 78_000_000,
    enemyDef: 1480,
    stunMultBase: 1.5,
    dazeThreshold: 4800,
    stunDurationBase: 11.0,
    anomThresholdScale: 1.30,
    miasmaFactor: 1.0,
    highAggro: true,
    mechanicsNote: "v3.4 二期危局极端首领（同期试炼：新生之结·？？？ / 魇缚者·叶释渊 / 基塔布鲁）：1480 超高重甲大幅放大无视防御（挽昼+星之碑4件套40%无视防/知更鸟M1 20%减防）与命破贯穿收益。"
  },
  {
    id: "da_v33_arc_1",
    mode: "da",
    cycleTag: "跨版本基准 · 往期档案",
    dateRange: "2026/10/14 – 2026/11/11",
    status: "archive",
    name: "提丰·重装破坏者（标准感电木桩）",
    subtitle: "往期标准木桩 · 953 防 + 175% 易伤",
    weaknesses: ["Electric", "Wind"],
    resistances: ["Fire"],
    stageId: "none",
    refHp: 64_000_000,
    enemyDef: 953,
    stunMultBase: 1.75,
    dazeThreshold: 4000,
    stunDurationBase: 12.5,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    mechanicsNote: "经典弹刀破韧型首领，高失衡易伤窗口适合作为跨版本队伍横向对比的标准参考桩。"
  }
];

export function buildEnvPatchForEndgamePreset(preset: EndgameBossPreset): Partial<EnvConfig> {
  const elemResMap = makeZeroElemResMap(0);
  for (const w of preset.weaknesses) elemResMap[w] = -0.20;
  for (const r of preset.resistances) elemResMap[r] = 0.20;
  return {
    stageId: preset.stageId,
    elemResMap,
    enemyDef: preset.enemyDef,
    stunMultBase: preset.stunMultBase,
    dazeThreshold: preset.dazeThreshold,
    stunDurationBase: preset.stunDurationBase,
    anomThresholdScale: preset.anomThresholdScale,
    miasmaFactor: preset.miasmaFactor,
    highAggro: preset.highAggro,
    activeEndgameId: preset.id
  };
}

/**
 * Checks whether the current live environment matches every boss parameter
 * of a given endgame preset (stage buff, DEF, elemental resistances, stun & miasma).
 */
export function doesEnvMatchEndgamePreset(env: any, preset: EndgameBossPreset): boolean {
  if (!env || !preset) return false;
  if ((env.stageId || "none") !== preset.stageId) return false;
  if (Math.abs((Number(env.enemyDef) || 0) - preset.enemyDef) >= 0.5) return false;
  if (Math.abs((Number(env.stunMultBase) || 0) - preset.stunMultBase) >= 0.005) return false;
  if (Math.abs((Number(env.dazeThreshold) || 0) - preset.dazeThreshold) >= 1) return false;
  if (Math.abs((Number(env.stunDurationBase) || 0) - preset.stunDurationBase) >= 0.05) return false;
  if (Math.abs((Number(env.anomThresholdScale) || 0) - preset.anomThresholdScale) >= 0.005) return false;
  if (Math.abs(Number(env.miasmaFactor ?? 1) - preset.miasmaFactor) >= 0.005) return false;
  if (Boolean(env.highAggro) !== Boolean(preset.highAggro)) return false;

  const expectedRes = makeZeroElemResMap(0);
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

export function estimateEndgamePerformance(
  teamActualDps: number,
  da3MinTotal: number,
  env: any
): EndgameEstimate {
  const activePreset = resolveMatchedEndgamePreset(env);
  const daRefHp = activePreset?.mode === "da" ? activePreset.refHp : DEFAULT_DA_KILL_HP;
  const shiyuRefHp = activePreset?.mode === "shiyu" ? activePreset.refHp : DEFAULT_SHIYU_SIDE_HP;
  const daOpsScore = Math.max(0, Math.min(5000, Math.round(Number(env?.daOpsScore ?? 4000))));

  const eff3mDmg = Math.max(0, Number(da3MinTotal) || 0) * PRACTICAL_COMBAT_UPTIME;
  const daKillPct = daRefHp > 0 ? eff3mDmg / daRefHp : 0;
  const daDmgScore = Math.min(60000, Math.round(daKillPct * 60000));
  const daTotalScore = Math.min(65000, daDmgScore + daOpsScore);

  let daStars: 0 | 1 | 2 | 3 = 0;
  let daTierLabel = "练度不足";
  let daTierClass: "ok" | "info" | "warn" = "warn";
  if (daDmgScore >= 60000) {
    daStars = 3;
    daTierLabel = "3★ 击杀满分";
    daTierClass = "ok";
  } else if (daTotalScore >= 40000) {
    daStars = 3;
    daTierLabel = "3★ 高分强杀";
    daTierClass = "ok";
  } else if (daTotalScore >= 20000) {
    daStars = 3;
    daTierLabel = "3★ 稳过满星";
    daTierClass = "ok";
  } else if (daTotalScore >= 14000) {
    daStars = 2;
    daTierLabel = "2★ 接近满星";
    daTierClass = "info";
  } else if (daTotalScore >= 6000) {
    daStars = 1;
    daTierLabel = "1★ 待提练度";
    daTierClass = "warn";
  }

  const effDps = Math.max(1, (Number(teamActualDps) || 0) * PRACTICAL_COMBAT_UPTIME);
  const shiyuClearSec = teamActualDps > 0 ? Math.min(999, shiyuRefHp / effDps) : 999;

  let shiyuGradeLabel = "超时风险";
  let shiyuGradeClass: "ok" | "info" | "warn" = "warn";
  if (shiyuClearSec <= 50) {
    shiyuGradeLabel = "S 极速竞速";
    shiyuGradeClass = "ok";
  } else if (shiyuClearSec <= 95) {
    shiyuGradeLabel = "S 级舒适";
    shiyuGradeClass = "ok";
  } else if (shiyuClearSec <= 150) {
    shiyuGradeLabel = "S 级及格";
    shiyuGradeClass = "info";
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
    shiyuClearSec,
    shiyuGradeLabel,
    shiyuGradeClass,
    shiyuRefHp,
    combatUptimeFactor: PRACTICAL_COMBAT_UPTIME
  };
}
