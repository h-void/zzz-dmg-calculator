// ============================================================================
// ZZZ v3.4.1 Live Endgame Cycle Archives & Practical Clear/Score Benchmarks
// ============================================================================
// Aligned to live 2026/12/12 ZZZ v3.4.1 Deadly Assault (2026/12/02 - 12/18,
// 3 Trial + 1 Adversity) and ongoing Shiyu Defense Critical Node 5th Frontier
// (2026/12/11 - 12/25, 3 rooms, 50,000-pt time-bracket scoring), with archived
// v3.3.3 Shiyu (11/27 - 12/11) and upcoming v3.4.2 Deadly Assault (12/18) full
// 4-boss previews.
// ============================================================================

import { ALL_ELEMENTS } from "./constants";
import type { BossRoomMods, ElementCode, EnvConfig } from "../types";

export type EndgameMode = "da" | "shiyu" | "dummy";
export type CycleStatus = "ongoing" | "upcoming" | "archive" | "benchmark";
/**
 * Whether a boss's Control Skill (控制技) can be interrupted by Counter Assist (反制支援/角力)
 * from Armorer (锋御) or Counter-Assist-enabled Defense (防护) agents:
 * - "clashable": Boss has a physical/contact Control Skill that can be clashed to skip the sequence & force Shutdown
 * - "unclashable": Boss has a Control Skill (e.g. non-contact/ranged/illusion), but Counter Assist cannot clash it
 * - "none": Boss has no Control Skill (or only standard attacks / Chain Parry / shields)
 */
export type ControlSkillClashMode = "clashable" | "unclashable" | "none";

export type BossMechanicPhaseKind =
  | "control_skill"
  | "chain_parry"
  | "parry_sequence"
  | "dodge_sequence"
  | "invuln_phase"
  | "shield_phase";

export type BossArchetypeKey = "armorer" | "anomaly" | "rupture" | "attack";

export interface BossMechanicPhase {
  /** Concise label describing the mandatory mid-fight mechanic / transition phase */
  name: string;
  kind: BossMechanicPhaseKind;
  /** Baseline net output seconds lost during this phase (with required parries satisfied, before Counter Assist clash) */
  sec: number;
  /** Optional archetype-specific baseline seconds overriding `sec` */
  secByArchetype?: Partial<Record<BossArchetypeKey, number>>;
  /** Optional Anomaly-count-indexed baseline seconds [0, 1, 2+] (e.g. Phaethon 5-stack Into Flames clear speed) */
  secByAnomCount?: [number, number, number];
  /** True when Counter Assist (反制支援/角力) can clash & shorten this Control Skill phase */
  clashable?: boolean;
  /** Extra lost seconds when squad has only 1 Defensive Assist agent on a × Chain Parry phase */
  extraSecSingleParry?: number;
  /** Extra lost seconds when squad has 0 Defensive Assist agents on a parry / Chain Parry phase */
  extraSecNoParry?: number;
}

export interface MechanicPhaseResolvedEntry {
  name: string;
  kind: BossMechanicPhaseKind;
  baseSec: number;
  actualSec: number;
  /** Negative when shortened (e.g. Counter Assist clash), positive when lengthened (missing parry / single parry) */
  deltaSec: number;
  note?: string;
}

export interface ResolvedMechanicPhases {
  phases: MechanicPhaseResolvedEntry[];
  baseTotalSec: number;
  totalSec: number;
  clashSavedSec: number;
  parryPenaltySec: number;
  summary: string | null;
}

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
  /** Elemental resistance applied to `resistances` (defaults to 0.40 for DA Notorious Bosses, 0.20 for Shiyu) */
  resistanceVal?: number;
  stageId: string;
  /** Optional list of selectable cycle stage buffs (e.g. Deadly Assault's 3 selectable buffs) */
  allowedStageIds?: string[];
  /** True for Deadly Assault Adversity (绝境) bosses that use the nonlinear 15k/25k/60k score curve */
  isAdversity?: boolean;
  /** Live full-point HP (DA 60k kill HP in live scale, or Shiyu 5th Frontier room total HP) */
  refHp: number;
  /** Wave-1 mob HP share in 2-wave Shiyu rooms (0..0.6, default 0.25) */
  wave1HpFrac?: number;
  enemyDef: number;
  stunMultBase: number;
  dazeThreshold: number;
  stunDurationBase: number;
  anomThresholdScale: number;
  miasmaFactor: number;
  /** Authentic Miasma Shield DEF bonus (+0.80 = +80% enemy DEF, bypassed by Rupture) */
  miasmaDefBonus?: number;
  /** Authentic Miasma Shield DMG Taken reduction (0.25 standard / 0.60 Thracian, applies to ALL incl. Rupture) */
  miasmaDmgRed?: number;
  /** Fraction of combat under Miasma Shield (0..1) */
  miasmaUptime?: number;
  /** True when boss has parry-shield / airborne-parry mechanics requiring Defensive Assist */
  requiresParry?: boolean;
  /** True when boss has × Chain Parry (连携双招架) requiring >= 2 Defensive Assist agents */
  requiresChainParry?: boolean;
  /** DA ops score cap when squad has 0 Defensive Assist agents (default 3500 when requiresParry is true) */
  opsCapNoParry?: number;
  /** DA ops score cap when squad has only 1 Defensive Assist agent on a Chain Parry boss (default 4000) */
  opsCapSingleParry?: number;
  /** Whether boss Control Skill supports Armorer/Defense Counter Assist (反制支援/角力) */
  controlSkillClash?: ControlSkillClashMode;
  /** Net combat seconds saved by clashing the boss's Control Skill instead of playing out the full sequence */
  clashTimeSavedSec?: number;
  /** Structured mid-fight mandatory mechanic / parry / invuln / transition phases */
  mechanicPhases?: BossMechanicPhase[];
  highAggro: boolean;
  roomMods?: BossRoomMods;
  /** Optional UI-only summary banner shown on preset cards without adding combat roomMods */
  summaryBanner?: string;
  mechanicsNote: string;
}

export interface EndgameSquadMeta {
  carryWt?: string;
  anomCount?: number;
  /** Whether the squad includes at least one Defensive Assist (招架支援/弹刀) agent */
  hasDefAssist?: boolean;
  /** Number of Defensive Assist agents in the squad (0 = all Evasive Assist; 1 = single parry only; >=2 = × Chain Parry capable) */
  defAssistCount?: number;
  /** Whether the squad includes at least one Counter Assist (反制支援/角力) agent (Armorer or v3.4+ Defense) */
  hasCounterAssist?: boolean;
  /** Display names of Counter Assist agents present in the squad */
  counterAssistNames?: string[];
  /** Effective rotation cycle duration in seconds (for DA 180s cycle quantization) */
  cycleSec?: number;
  /** Carry's damage fraction dealt during Boss Stun window (0..1, for DA tail quantization) */
  carryStunShare?: number;
  /** Actual out-of-stun setup time fraction of a cycle (outStunSec / cycleSec, defaults to 0.48) */
  outStunFrac?: number;
  /** Actual stunned window time fraction of a cycle (stunSec / cycleSec; derives outStunFrac = 1 - stunTimeFrac) */
  stunTimeFrac?: number;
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
  /** Practical combat uptime factor applied to theoretical DPS (boss invuln / parry / phase transitions) */
  combatUptimeFactor: number;
  /** Total resolved mid-fight mechanic / parry / invuln / transition downtime in seconds */
  mechanicDowntimeSec: number;
  /** Per-phase resolved breakdown of mandatory mid-fight boss mechanics */
  mechanicPhaseBreakdown: MechanicPhaseResolvedEntry[];
  /** Human-readable tooltip summarizing every mid-fight mechanic phase & its time cost */
  mechanicDowntimeSummary: string | null;
  /** Whether Counter Assist (反制支援/角力) triggered on this boss's Control Skill */
  counterAssistTriggered: boolean;
  /** Net combat seconds saved via Counter Assist clash (0 when boss cannot be clashed or squad lacks CA) */
  counterAssistTimeSavedSec: number;
  /** Human-readable tooltip explaining Counter Assist clash bonus or ineligibility */
  counterAssistNote: string | null;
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
/** Default split of the 10s Shiyu dead overhead: 3.5s opening run-up + 6.5s Wave-1->Wave-2 spawn transition */
export const SHIYU_OPENING_RUNUP_SEC = 3.5;
/** Default practical combat uptime ratio when no boss-specific archetype uptime is specified */
export const PRACTICAL_COMBAT_UPTIME = 0.88;
export const DEFAULT_DA_KILL_HP = 265_000_000;
export const DEFAULT_SHIYU_SIDE_HP = 62_000_000;
export const STANDARD_DUMMY_ID = "std_neutral_dummy";

export const DA_V34_P1_STAGE_IDS = ["da_34_armorer", "da_34_encircle", "da_34_blazing"];
export const DA_V34_P2_STAGE_IDS = ["da_34_armorer", "da_34_elec_anom", "da_34_blazing"];

function makeZeroResMap(): Record<ElementCode, number> {
  const out = {} as Record<ElementCode, number>;
  for (const e of ALL_ELEMENTS) out[e.eb] = 0;
  return out;
}

export const ENDGAME_BOSS_PRESETS: EndgameBossPreset[] = [
  // ======================== Neutral Zero-Weakness Training Dummy ========================
  {
    id: STANDARD_DUMMY_ID,
    mode: "dummy",
    cycleTag: "常驻通用基准 · 零弱点木桩",
    dateRange: "全版本常驻",
    status: "benchmark",
    name: "标准木桩（全属性0%无弱点）",
    subtitle: "通用基准 · 953防 · 150%易伤 · 无弱点/无抗性/无场地Buff",
    weaknesses: [],
    resistances: [],
    stageId: "none",
    refHp: DEFAULT_DA_KILL_HP,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    highAggro: false,
    summaryBanner: "全 7 属性 0% 无弱点/无抗性 · 无场地 Buff · 无秽盾/紫盾等特殊机制",
    mechanicsNote: "纯中性 Lv.70 标准木桩：全 7 属性 0% 抗性（不设任何弱点或抗性）、953 基础防御、150% 失衡易伤、4200 失衡条/12s 失衡、无场地 Buff、无秽盾或特殊房间机制，适合跨属性公平对比所有队伍裸伤与 DPS。"
  },

  // ======================== Live v3.4.1 Deadly Assault (2026/12/02 – 2026/12/18) ========================
  {
    id: "da_v34_cur_1",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 1 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 1 路 · 新生之结·？？？",
    subtitle: "危局试炼 · 3.40亿血 · 弱火/抗冰(+40%) · 125%基易伤/裂核/侵蚀紫盾",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 339_619_179,
    enemyDef: 953,
    stunMultBase: 1.25,
    dazeThreshold: 4400,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.25,
    miasmaFactor: 1.0,
    requiresParry: true,
    requiresChainParry: true,
    opsCapNoParry: 3500,
    opsCapSingleParry: 4000,
    controlSkillClash: "clashable",
    clashTimeSavedSec: 7.0,
    mechanicPhases: [
      { name: "开场控制技(三段慢刀)", kind: "control_skill", sec: 11.0, clashable: true },
      {
        name: "紫盾分裂体连斩+×连携招架",
        kind: "chain_parry",
        sec: 9.5,
        secByArchetype: { armorer: 8.0, anomaly: 10.5 },
        extraSecSingleParry: 4.0,
        extraSecNoParry: 10.0
      },
      {
        name: "升空双「始主祭剑」招架弹反",
        kind: "parry_sequence",
        sec: 8.5,
        secByArchetype: { armorer: 7.5 },
        extraSecNoParry: 10.0
      },
      {
        name: "强化部位招架与转场位移",
        kind: "parry_sequence",
        sec: 6.0,
        secByArchetype: { armorer: 5.0, anomaly: 7.0 },
        extraSecNoParry: 5.0
      }
    ],
    highAggro: true,
    roomMods: {
      anomDmgTakenMult: 0.60,
      roomSharpDmg: 0.30,
      roomStunMult: 0.20,
      critDmgSub: 1.00,
      critDmgSubUptime: 0.28,
      uptimeByArchetype: { armorer: 0.825, anomaly: 0.7944, rupture: 0.8056, attack: 0.8056 },
      mechanicSummary: "基易伤125% · 异常伤-40% · 紫盾(-100%暴伤/锋御免疫) · 裂核(锐化+30%/易伤+20%) · 控制技可角力(-7s) · 需×双招架"
    },
    mechanicsNote: "v3.4.1 当期试炼 1 路（3.40亿血，953防，弱火/抗冰+40%，S3 1.25×异常积蓄）：实装基础失衡易伤 125%（招架/破紫盾叠满2层「裂核」后达 145% 并赋予锋御锐化+30%），自带属性异常受伤-40%与侵蚀紫盾（盾期-100%加算暴伤，锋御锐暴免疫）；全程含开场控制技（锋御/知更鸟/凯撒/赛斯角力可省 7s）、紫盾分裂体×连携招架与升空双「始主祭剑」弹反（完美反制/部位破坏附带高额百分比扣血，折算机制净耗约 24.5–37s）。"
  },
  {
    id: "da_v34_cur_2",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 2 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 2 路 · 焚昼余火·法厄同",
    subtitle: "危局试炼 · 2.25亿血 · 弱冰·风/抗物理(+40%) · 双焚风/赴火-125%暴伤/自挂风化",
    weaknesses: ["Ice", "Wind"],
    resistances: ["Physical"],
    stageId: "da_34_encircle",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 225_371_214,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.25,
    miasmaFactor: 1.0,
    requiresParry: true,
    opsCapNoParry: 3500,
    controlSkillClash: "clashable",
    clashTimeSavedSec: 7.0,
    mechanicPhases: [
      { name: "开场控制技(慢·慢·快三段)", kind: "control_skill", sec: 10.0, clashable: true },
      { name: "升空三连招架击落", kind: "parry_sequence", sec: 10.5, extraSecNoParry: 9.0 },
      {
        name: "双轮「焚风」风甲龙卷与5层赴火清层",
        kind: "shield_phase",
        sec: 28.0,
        secByAnomCount: [28.0, 20.5, 15.0],
        secByArchetype: { anomaly: 15.0 }
      },
      {
        name: "拟态重构与跨场冲刺位移",
        kind: "invuln_phase",
        sec: 8.0,
        secByAnomCount: [8.0, 6.5, 6.0],
        secByArchetype: { anomaly: 6.0 }
      }
    ],
    highAggro: false,
    roomMods: {
      abloomBonusIfAnom: 0.12,
      bossSelfWindswept: true,
      critDmgSubByAnom: [1.25, 0.85, 0.25],
      critDmgSubUptime: 0.62,
      opsScoreCapNoAnom: 3500,
      uptimeByArchetype: { anomaly: 0.7694, armorer: 0.725, rupture: 0.6861, attack: 0.6861 },
      mechanicSummary: "双轮焚风风甲(5层赴火-125%暴伤/锋御免疫/无异常操作分≤3500) · 自挂风化稀释异放与紊乱 · 升空三连弹刀 · 开场角力(-7s)"
    },
    mechanicsNote: "v3.4.1 当期试炼 2 路（2.25亿血，953防，弱冰/风，抗物理+40%，S3 1.25×异常积蓄）：开场控制技支持锋御/防护反制支援角力跳过（约省 7s 并立刻拿满完美反制操作分）；中段强制升空需招架支援三连击落；全程约 2 轮「焚风」绿色风甲龙卷会自挂低面板风化（非维利娜队异放/紊乱受干扰，单冰异常雅的紊乱回落霜亦受影响）并叠满 5 层「赴火」（每层-25%共-125%加算暴伤，锋御锐暴免疫，无异常队无法触发部位破坏且操作分封顶 3500），机制净耗约 41.5s（双异常）/47.5s（单异常）/49.5–56.5s（无异常）。"
  },
  {
    id: "da_v34_cur_3",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 试炼 3 路",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    name: "试炼 3 路 · 以太异体·特里薇亚",
    subtitle: "危局试炼 · 2.65亿血 · 弱火/抗冰(+40%) · 蜡翼异常+30%/双侵蚀紫盾/15s失衡",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "da_34_blazing",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 264_564_427,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4600,
    stunDurationBase: 15.0,
    anomThresholdScale: 1.18,
    miasmaFactor: 1.0,
    requiresParry: true,
    requiresChainParry: true,
    opsCapSingleParry: 3000,
    opsCapNoParry: 500,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "开场首道紫盾+×连携招架",
        kind: "chain_parry",
        sec: 14.0,
        secByArchetype: { anomaly: 8.0, armorer: 12.0 },
        extraSecSingleParry: 5.0,
        extraSecNoParry: 12.0
      },
      {
        name: "泄露奇点与半场紫圈走位",
        kind: "invuln_phase",
        sec: 10.0,
        secByArchetype: { anomaly: 9.0 }
      },
      {
        name: "二段无敌紫盾+踩金色曜界双招架+×连携",
        kind: "chain_parry",
        sec: 26.2,
        secByArchetype: { anomaly: 22.6, armorer: 24.5 },
        extraSecSingleParry: 8.0,
        extraSecNoParry: 18.0
      },
      {
        name: "双紫盾冻失衡/吞伤额外损耗",
        kind: "shield_phase",
        sec: 11.0,
        secByArchetype: { anomaly: 0, armorer: 3.0 }
      }
    ],
    highAggro: true,
    roomMods: {
      buildupBonus: 0.10,
      anomDmgTakenMultByAnom: [1.0, 1.10, 1.18],
      critDmgSub: 1.00,
      critDmgSubUptime: 0.48,
      uptimeByArchetype: { anomaly: 0.78, armorer: 0.725, rupture: 0.66, attack: 0.66 },
      mechanicSummary: "积蓄+10% · 蜡翼(异常受创+30%) · 双紫盾(-100%暴伤/锋御免疫)+踩金圈+×双招架(耗40~61s) · 不可角力"
    },
    mechanicsNote: "v3.4.1 当期试炼 3 路（2.65亿血，953防，弱火/抗冰+40%，S3 1.18×异常积蓄，实装失衡时长 15.02s）：无控制技（不可角力）；全部 5,000 操作分均绑定踩金色曜界招架与两轮×连携双招架（仅 1 名招架角色会丢失 2×1000 连携分且多耗约 13s）；两道侵蚀紫盾期间附带-100%加算暴伤（强攻/命破大受压制，锋御锐暴免疫可直接压盾破防），机制净耗约 39.6s（异常）/49.5s（锋御）/61.2s（直伤）。"
  },
  {
    id: "da_v34_adv_1",
    mode: "da",
    cycleTag: "v3.4.1 危局强袭战 · 绝境首领",
    dateRange: "2026/12/02 – 2026/12/18",
    status: "ongoing",
    isAdversity: true,
    name: "绝境首领 · 异构·库萨里库",
    subtitle: "绝境非线性计分 · 6.14亿血 · 弱火 · 识破锐化+50%/侵蚀紫盾/3万满奖",
    weaknesses: ["Fire"],
    resistances: [],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P1_STAGE_IDS,
    refHp: 613_956_869,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4800,
    stunDurationBase: 11.5,
    anomThresholdScale: 1.25,
    miasmaFactor: 1.0,
    requiresParry: true,
    opsCapNoParry: 3500,
    controlSkillClash: "clashable",
    clashTimeSavedSec: 8.0,
    mechanicPhases: [
      { name: "开场控制技(升空四段反制)", kind: "control_skill", sec: 12.0, clashable: true },
      {
        name: "紫盾「裂界闪袭」钻缝连弹(3–4段)",
        kind: "parry_sequence",
        sec: 18.0,
        secByArchetype: { armorer: 15.0, anomaly: 16.0 },
        extraSecNoParry: 14.0
      },
      {
        name: "禁追击/高机动后撤位移耗轴",
        kind: "invuln_phase",
        sec: 6.0,
        secByArchetype: { armorer: 4.5, anomaly: 5.3 }
      }
    ],
    highAggro: true,
    roomMods: {
      roomSharpDmg: 0.50,
      roomLacDmg: 0.15,
      critDmgSub: 1.00,
      critDmgSubUptime: 0.36,
      uptimeByArchetype: { armorer: 0.825, anomaly: 0.815, rupture: 0.80, attack: 0.80 },
      mechanicSummary: "绝境6.14亿(28%=1.5万/39%=2.5万分) · 紫盾(-100%暴伤/锋御免疫) · 识破(锐化+50%/锐暴+15%) · 裂界闪袭连弹 · 开场角力(-8s)"
    },
    mechanicsNote: "v3.4.1 当期绝境首领（6.14亿血，953防，弱火无抗，S3 1.25×异常积蓄）：采用非线性计分（打28%血=1.5万伤害分/2万总分3★，39%血=2.5万伤害分/3万总分满奖）；含开场升空四段控制技（锋御/防护角力可省 8s）及侵蚀紫盾「裂界闪袭」3–4 段钻缝招架弹刀（盾期-100%暴伤、锋御免疫，叠 4 层「识破」并大幅放大锋御锐化/锐暴），全程机制约耗 23.5–36s。"
  },

  // ======================== Ongoing Shiyu 3.4.1 5th Frontier (2026/12/11 – 2026/12/25) ========================
  {
    id: "shiyu_v34_p1_r1",
    mode: "shiyu",
    cycleTag: "当期式舆 3.4.1 · 第五防线 1 间",
    dateRange: "2026/12/11 – 2026/12/25",
    status: "ongoing",
    name: "第五防线 · 1 间「蜕生·特佩什」",
    subtitle: "5万分制(S≥2.5万) · 6350万总血 · 弱火·电/抗冰 · 125%易伤/锋御无视20%火抗",
    weaknesses: ["Fire", "Electric"],
    resistances: ["Ice"],
    stageId: "shiyu_341_r1",
    refHp: 63_500_000,
    wave1HpFrac: 0.25,
    enemyDef: 953,
    stunMultBase: 1.25,
    dazeThreshold: 4300,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    requiresParry: true,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "双钉锤连续招架破位(解除减伤)",
        kind: "parry_sequence",
        sec: 8.0,
        secByArchetype: { armorer: 6.5 },
        extraSecNoParry: 10.0
      }
    ],
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.85, rupture: 0.85, attack: 0.85 },
      mechanicSummary: "特攻小怪+蜕生特佩什(125%易伤) · 双钉锤连续招架破位(~6.5~8s) · 防+15%/锋御锐化+20%/无视20%火抗"
    },
    mechanicsNote: "2026/12/11 – 12/25 当期式舆 3.4.1 第五防线 1 间（弱火·电，抗冰+20%，125% 失衡易伤）：蜕生·特佩什无控制技（不可角力），中段会强化双钉锤高减伤状态，需连续招架破位约耗 6.5–8s（无招架支援会额外多拖约 10s）；房间增益强推火锋御挽昼与电锋御克拉蕾体系。"
  },
  {
    id: "shiyu_v34_p1_r2",
    mode: "shiyu",
    cycleTag: "当期式舆 3.4.1 · 第五防线 2 间",
    dateRange: "2026/12/11 – 2026/12/25",
    status: "ongoing",
    name: "第五防线 · 2 间「蜕生·阿瓦鲁斯」",
    subtitle: "5万分制(S≥2.5万) · 6250万总血 · 弱火·以太/抗冰 · 秽息盾/火异常暴击",
    weaknesses: ["Fire", "Ether"],
    resistances: ["Ice"],
    stageId: "shiyu_341_r2",
    refHp: 62_500_000,
    wave1HpFrac: 0.24,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.88,
    miasmaDefBonus: 0.80,
    miasmaDmgRed: 0.25,
    miasmaUptime: 0.45,
    requiresParry: true,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "半血「秽浊流界」开盾转场",
        kind: "invuln_phase",
        sec: 5.5,
        secByArchetype: { rupture: 4.5 }
      },
      {
        name: "滚球三连招架打断与削盾",
        kind: "parry_sequence",
        sec: 4.5,
        secByArchetype: { rupture: 3.5 },
        extraSecNoParry: 7.0
      }
    ],
    highAggro: false,
    roomMods: {
      miasmaDefBonus: 0.80,
      miasmaDmgRed: 0.25,
      miasmaUptime: 0.45,
      uptimeByArchetype: { armorer: 0.85, anomaly: 0.86, rupture: 0.88, attack: 0.84 },
      mechanicSummary: "小怪+秽盾蜕生阿瓦鲁斯(+80%防/-25%伤) · 秽浊流界+滚球三连招架(~8~10s) · 异常暴击回能"
    },
    mechanicsNote: "2026/12/11 – 12/25 当期式舆 3.4.1 第五防线 2 间（弱火·以太，抗冰，无控制技不可角力）：半血开启「秽浊流界」秽息盾（+80%防/-25%承伤）并接滚球三连冲撞招架，机制共耗约 8–10s（无招架支援无法打断滚球会额外拖轴 ~7s）；利好火以太异常及无视加防的命破队。"
  },
  {
    id: "shiyu_v34_p1_r3",
    mode: "shiyu",
    cycleTag: "当期式舆 3.4.1 · 第五防线 3 间",
    dateRange: "2026/12/11 – 2026/12/25",
    status: "ongoing",
    name: "第五防线 · 3 间「自律强袭单位·空域戒卫」",
    subtitle: "5万分制(S≥2.5万) · 6300万总血 · 弱冰·风/抗以太 · 强攻风伤/普攻+40%",
    weaknesses: ["Ice", "Wind"],
    resistances: ["Ether"],
    stageId: "shiyu_341_r3",
    refHp: 63_000_000,
    wave1HpFrac: 0.25,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "炮台/四足变身与激光扫射位移",
        kind: "invuln_phase",
        sec: 4.5,
        secByArchetype: { attack: 3.5 }
      },
      {
        name: "重击招架暴露核心破位",
        kind: "parry_sequence",
        sec: 3.5,
        secByArchetype: { attack: 3.0 },
        extraSecNoParry: 4.5
      }
    ],
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { attack: 0.87, armorer: 0.84, anomaly: 0.85, rupture: 0.85 },
      mechanicSummary: "秽蚀精英+空域戒卫 · 变身激光+招架露核(~6.5~8s) · 强攻风伤+30%/强E无视20%风抗/普攻+40%"
    },
    mechanicsNote: "2026/12/11 – 12/25 当期式舆 3.4.1 第五防线 3 间（弱冰·风，抗以太，无控制技不可角力）：空域戒卫中段切换炮台/四足形态并释放激光扫射与重击（招架暴露核心），机制耗约 6.5–8s；房间增益强推赛维里安风强攻，亦利好希格莉德/星见雅/叶瞬光普攻流。"
  },

  // ======================== Upcoming v3.4.2 Deadly Assault (2026/12/18 – 2027/01/01) ========================
  {
    id: "da_v34_next_t1",
    mode: "da",
    cycleTag: "v3.4.2 危局强袭战 · 12/18 试炼 1 路预告",
    dateRange: "2026/12/18 – 2027/01/01",
    status: "upcoming",
    name: "二期试炼 1 路 · 新生之结·？？？",
    subtitle: "12/18 预告 · 3.45亿血 · 弱火/抗冰(+40%) · 125%基易伤/裂核/侵蚀紫盾",
    weaknesses: ["Fire"],
    resistances: ["Ice"],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P2_STAGE_IDS,
    refHp: 345_000_000,
    enemyDef: 953,
    stunMultBase: 1.25,
    dazeThreshold: 4400,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.25,
    miasmaFactor: 1.0,
    requiresParry: true,
    requiresChainParry: true,
    opsCapNoParry: 3500,
    opsCapSingleParry: 4000,
    controlSkillClash: "clashable",
    clashTimeSavedSec: 7.0,
    mechanicPhases: [
      { name: "开场控制技(三段慢刀)", kind: "control_skill", sec: 11.0, clashable: true },
      {
        name: "紫盾分裂体连斩+×连携招架",
        kind: "chain_parry",
        sec: 9.5,
        secByArchetype: { armorer: 8.0, anomaly: 10.5 },
        extraSecSingleParry: 4.0,
        extraSecNoParry: 10.0
      },
      {
        name: "升空双「始主祭剑」招架弹反",
        kind: "parry_sequence",
        sec: 8.5,
        secByArchetype: { armorer: 7.5 },
        extraSecNoParry: 10.0
      },
      {
        name: "强化部位招架与转场位移",
        kind: "parry_sequence",
        sec: 6.0,
        secByArchetype: { armorer: 5.0, anomaly: 7.0 },
        extraSecNoParry: 5.0
      }
    ],
    highAggro: true,
    roomMods: {
      anomDmgTakenMult: 0.60,
      roomSharpDmg: 0.30,
      roomStunMult: 0.20,
      critDmgSub: 1.00,
      critDmgSubUptime: 0.28,
      uptimeByArchetype: { armorer: 0.825, anomaly: 0.7944, rupture: 0.8056, attack: 0.8056 },
      mechanicSummary: "12/18 预告 · 基易伤125% · 异常伤-40% · 紫盾(-100%暴伤/锋御免疫) · 裂核(锐化+30%/易伤+20%) · 可角力(-7s) · 需×双招架"
    },
    mechanicsNote: "2026/12/18 上线的 v3.4.2 危局试炼 1 路预告：延续新生之结全套机制（弱火/抗冰+40%、S3 1.25×异常积蓄、开场控制技可角力省 7s、侵蚀紫盾-100%暴伤且锋御免疫、升空双「始主祭剑」弹反与裂核易伤），继续作为火锋御挽昼主场。"
  },
  {
    id: "da_v34_next_t2",
    mode: "da",
    cycleTag: "v3.4.2 危局强袭战 · 12/18 试炼 2 路预告",
    dateRange: "2026/12/18 – 2027/01/01",
    status: "upcoming",
    name: "二期试炼 2 路 · 魇缚者·叶释渊",
    subtitle: "12/18 预告 · 2.55亿血 · 弱冰·物理·风/抗电(+40%) · 秽盾/索贝克换场/6连弹刀",
    weaknesses: ["Ice", "Physical", "Wind"],
    resistances: ["Electric"],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P2_STAGE_IDS,
    refHp: 255_000_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4500,
    stunDurationBase: 11.0,
    anomThresholdScale: 1.25,
    miasmaFactor: 0.90,
    miasmaDefBonus: 0.80,
    miasmaDmgRed: 0.25,
    miasmaUptime: 0.35,
    requiresParry: true,
    opsCapNoParry: 3500,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "开场空中无敌表演+合体俯冲振刀",
        kind: "invuln_phase",
        sec: 9.0,
        extraSecNoParry: 5.0
      },
      {
        name: "索贝克换场与击杀后复活无敌窗",
        kind: "invuln_phase",
        sec: 10.0,
        secByArchetype: { anomaly: 18.0 }
      },
      {
        name: "秽息盾合体二波6连招架突袭",
        kind: "parry_sequence",
        sec: 14.0,
        extraSecNoParry: 12.0
      },
      {
        name: "二轮换场与后撤空刀损耗",
        kind: "invuln_phase",
        sec: 4.0,
        secByArchetype: { rupture: 3.0, anomaly: 5.8 }
      }
    ],
    highAggro: true,
    roomMods: {
      anomDmgTakenMult: 0.70,
      miasmaDefBonus: 0.80,
      miasmaDmgRed: 0.25,
      miasmaUptime: 0.35,
      uptimeByArchetype: { attack: 0.7944, rupture: 0.80, armorer: 0.7944, anomaly: 0.74 },
      mechanicSummary: "12/18 预告 · 秽息盾(+80%防/-25%伤) · 开场9s无敌+索贝克换场+6连弹刀(机制耗36~47s) · 不可角力"
    },
    mechanicsNote: "2026/12/18 上线的 v3.4.2 危局试炼 2 路预告：魇缚者·叶释渊弱冰/物理/风、抗电+40%、无控制技（不可角力），实装极长过场机制——开场约 9s 空中表演才可锁定、中段召唤免疫异常与失衡的索贝克换场、秽息盾二波 6 连招架突袭，全程机制净耗约 36–47s（异常队极度受压），利好叶瞬光、赛维里安、星徽·比利与仪玄直伤/命破体系。"
  },
  {
    id: "da_v34_next_t3",
    mode: "da",
    cycleTag: "v3.4.2 危局强袭战 · 12/18 试炼 3 路预告",
    dateRange: "2026/12/18 – 2027/01/01",
    status: "upcoming",
    name: "二期试炼 3 路 · 基塔布鲁（滞变畸兽）",
    subtitle: "12/18 预告 · 2.60亿血 · 弱电·火/抗冰(+40%) · 侵蚀紫盾/电异常紊乱/×连携招架",
    weaknesses: ["Electric", "Fire"],
    resistances: ["Ice"],
    stageId: "da_34_elec_anom",
    allowedStageIds: DA_V34_P2_STAGE_IDS,
    refHp: 260_000_000,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4400,
    stunDurationBase: 11.5,
    anomThresholdScale: 1.20,
    miasmaFactor: 1.0,
    requiresParry: true,
    requiresChainParry: true,
    opsCapSingleParry: 4000,
    opsCapNoParry: 3000,
    controlSkillClash: "none",
    mechanicPhases: [
      {
        name: "侵蚀紫盾连续下砸招架+×连携招架",
        kind: "chain_parry",
        sec: 15.0,
        secByArchetype: { anomaly: 12.0, armorer: 14.0 },
        extraSecSingleParry: 5.0,
        extraSecNoParry: 12.0
      },
      {
        name: "召唤眷属三连招架(活性转化)",
        kind: "parry_sequence",
        sec: 9.0,
        extraSecNoParry: 7.0
      },
      {
        name: "紫盾减伤与后撤位移耗轴",
        kind: "shield_phase",
        sec: 9.3,
        secByArchetype: { anomaly: 6.0, armorer: 7.6 }
      }
    ],
    highAggro: true,
    roomMods: {
      critDmgSub: 1.00,
      critDmgSubUptime: 0.35,
      uptimeByArchetype: { anomaly: 0.85, armorer: 0.83, attack: 0.815, rupture: 0.815 },
      mechanicSummary: "12/18 预告 · 弱电火抗冰(+40%) · 紫盾(-100%暴伤/锋御免疫)+×双招架+眷属三连弹刀(耗27~33s) · 不可角力"
    },
    mechanicsNote: "2026/12/18 上线的 v3.4.2 危局试炼 3 路预告：常规试炼版基塔布鲁无控制技（不可角力，区别于绝境版异构·基塔布鲁），但包含侵蚀紫盾（盾期-100%暴伤、锋御免疫）连续下砸+×连携双招架及召唤眷属三连招架，全程机制耗时约 27–33.3s；弱电/火抗冰+40%，配合电异常紊乱增益强推卡芙卡、柳与菲欧妮体系。"
  },
  {
    id: "da_v34_next_1",
    mode: "da",
    cycleTag: "v3.4.2 危局强袭战 · 12/18 绝境预告",
    dateRange: "2026/12/18 – 2027/01/01",
    status: "upcoming",
    isAdversity: true,
    name: "二期绝境预告 · 异构·基塔布鲁·滞变畸兽",
    subtitle: "12/18 换期绝境 · 6.20亿血 · 弱火·风 · 100%基易伤/侵蚀紫盾/1.30×异常条",
    weaknesses: ["Fire", "Wind"],
    resistances: [],
    stageId: "da_34_armorer",
    allowedStageIds: DA_V34_P2_STAGE_IDS,
    refHp: 620_000_000,
    enemyDef: 953,
    stunMultBase: 1.0,
    dazeThreshold: 4800,
    stunDurationBase: 11.0,
    anomThresholdScale: 1.30,
    miasmaFactor: 1.0,
    requiresParry: true,
    opsCapNoParry: 3500,
    controlSkillClash: "clashable",
    clashTimeSavedSec: 7.5,
    mechanicPhases: [
      { name: "控制技(多段无黄光反制)", kind: "control_skill", sec: 11.5, clashable: true },
      {
        name: "侵蚀紫盾充能打断与招架破位",
        kind: "parry_sequence",
        sec: 16.0,
        secByArchetype: { armorer: 14.5, anomaly: 14.5 },
        extraSecNoParry: 12.0
      },
      {
        name: "绝境高压连段/位移损耗",
        kind: "shield_phase",
        sec: 8.5,
        secByArchetype: { armorer: 6.4, anomaly: 6.4 }
      }
    ],
    highAggro: true,
    roomMods: {
      roomSharpDmg: 0.35,
      critDmgSub: 1.00,
      critDmgSubUptime: 0.40,
      uptimeByArchetype: { armorer: 0.82, anomaly: 0.82, rupture: 0.80, attack: 0.80 },
      mechanicSummary: "12/18 绝境预告 · 6.20亿非线性 · 100%基易伤/1.30×异常条 · 紫盾(-100%暴伤/锋御免疫) · 控制技可角力(-7.5s)"
    },
    mechanicsNote: "2026/12/18 上线的 v3.4.2 危局绝境首领预告（实装基础失衡易伤 100%，1.30× 异常积蓄门槛）：异构绝境版附带可反制角力的控制技（约省 7.5s）及侵蚀紫盾充能招架打断（盾期-100%暴伤、锋御免疫），全程机制约耗 24.9–36s。"
  },

  // ======================== Archived Shiyu 3.3.3 5th Frontier (2026/11/27 – 2026/12/11) ========================
  {
    id: "shiyu_v333_r1",
    mode: "shiyu",
    cycleTag: "往期式舆 3.3.3 · 第五防线 1 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "archive",
    name: "往期 3.3.3 · 1 间「征服者」",
    subtitle: "已结期归档 · 6379万总血 · 弱电·风/抗物理 · 瞬风裂界",
    weaknesses: ["Electric", "Wind"],
    resistances: ["Physical"],
    stageId: "shiyu_333_r1",
    refHp: 63_790_000,
    wave1HpFrac: 0.2624,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4000,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 1.0,
    controlSkillClash: "none",
    mechanicPhases: [
      { name: "光学迷彩护盾(2×红光扑击闪反破盾)", kind: "dodge_sequence", sec: 7.5 },
      { name: "高频后跳拉扯位移", kind: "invuln_phase", sec: 3.0 }
    ],
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { attack: 0.85, armorer: 0.84, anomaly: 0.84, rupture: 0.84 },
      mechanicSummary: "往期归档 · 光学迷彩护盾(2×红光闪反破盾 ~10.5s，全员可触发) · 强攻暴伤+40%/风伤+30%"
    },
    mechanicsNote: "2026/11/27 – 12/11 往期式舆 3.3.3 第五防线 1 间归档（总血6379万，S线25,000分）：征服者开启光学迷彩护盾后发动 2 次红光扑击，需通过极限闪避反击破盾（全角色均可触发，不吃无招架惩罚），含高频后跳机制共耗约 10.5s；房间增益「瞬风裂界」仅利好强攻/风属性。"
  },
  {
    id: "shiyu_v333_r2",
    mode: "shiyu",
    cycleTag: "往期式舆 3.3.3 · 第五防线 2 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "archive",
    name: "往期 3.3.3 · 2 间「秽蚀·『骇鸟』」",
    subtitle: "已结期归档 · 6111万总血 · 弱火·电/抗以太 · 炎霆焚星",
    weaknesses: ["Fire", "Electric"],
    resistances: ["Ether"],
    stageId: "shiyu_333_r2",
    refHp: 61_110_000,
    wave1HpFrac: 0.2640,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.88,
    miasmaDefBonus: 0.80,
    miasmaDmgRed: 0.25,
    miasmaUptime: 0.48,
    controlSkillClash: "none",
    mechanicPhases: [
      { name: "秽息弹幕招架弹反瘫痪", kind: "parry_sequence", sec: 4.0, extraSecNoParry: 5.0 },
      { name: "秽浊流界与6无人机闪现/后撤", kind: "invuln_phase", sec: 4.5 }
    ],
    highAggro: false,
    roomMods: {
      miasmaDefBonus: 0.80,
      miasmaDmgRed: 0.25,
      miasmaUptime: 0.48,
      uptimeByArchetype: { armorer: 0.88, anomaly: 0.88, rupture: 0.88, attack: 0.88 },
      mechanicSummary: "往期归档 · 秽盾首领(+80%防/-25%伤) · 弹幕弹反+无人机位移(~8.5s) · 锋御防+15%/锐化+15%"
    },
    mechanicsNote: "2026/11/27 – 12/11 往期式舆 3.3.3 第五防线 2 间归档（总血6111万，弱火/电，抗以太，带秽息盾+80%防御/-25%全承伤，无控制技不可角力）：中段展开秽浊流界并召唤无人机后撤、发射秽息弹幕（招架弹反可致瘫，机制共耗约 8.5s）；「炎霆焚星」利好火/电锋御。"
  },
  {
    id: "shiyu_v333_r3",
    mode: "shiyu",
    cycleTag: "往期式舆 3.3.3 · 第五防线 3 间",
    dateRange: "2026/11/27 – 2026/12/11",
    status: "archive",
    name: "往期 3.3.3 · 3 间「秽蚀·色雷斯人」",
    subtitle: "已结期归档 · 6224万总血 · 弱以太·风/抗电 · 灵域碎壁",
    weaknesses: ["Ether", "Wind"],
    resistances: ["Electric"],
    stageId: "shiyu_333_r3",
    refHp: 62_240_000,
    wave1HpFrac: 0.1859,
    enemyDef: 953,
    stunMultBase: 1.5,
    dazeThreshold: 4200,
    stunDurationBase: 11.5,
    anomThresholdScale: 1.0,
    miasmaFactor: 0.85,
    miasmaDefBonus: 0.80,
    miasmaDmgRed: 0.60,
    miasmaUptime: 0.25,
    controlSkillClash: "none",
    mechanicPhases: [
      { name: "秽浊流界展开+瞬移滞空无敌雷枪强袭", kind: "invuln_phase", sec: 9.5 },
      {
        name: "高减伤秽盾(-60%承伤)破盾耗轴",
        kind: "shield_phase",
        sec: 3.5,
        secByArchetype: { rupture: 2.0, anomaly: 2.5 }
      }
    ],
    highAggro: true,
    roomMods: {
      miasmaDefBonus: 0.80,
      miasmaDmgRed: 0.60,
      miasmaUptime: 0.25,
      uptimeByArchetype: { armorer: 0.82, anomaly: 0.84, rupture: 0.84, attack: 0.82 },
      mechanicSummary: "往期归档 · 秽盾首领(+80%防/-60%伤) · 瞬移滞空雷枪无敌轴(~11.5~13s) · 帷幕无视20%以太抗"
    },
    mechanicsNote: "2026/11/27 – 12/11 往期式舆 3.3.3 第五防线 3 间归档（总血6224万，弱以太/风，抗电，无控制技不可角力）：色雷斯人秽息盾附带 +80% 防御/-60% 全承伤及高频率瞬移滞空无敌雷枪强袭，机制纯耗约 11.5–13s；「灵域碎壁」利好以太帷幕/异常体系。"
  },

  // ======================== Archive Neutral Reference ========================
  {
    id: "da_v33_arc_1",
    mode: "da",
    cycleTag: "跨版本基准 · 往期档案",
    dateRange: "2026/11/06 – 2026/11/20",
    status: "archive",
    name: "提丰·重装破坏者（标准感电木桩）",
    subtitle: "往期标准木桩 · 2.15亿血 · 弱电·风/抗火(+40%) · 175%易伤/无场地Buff",
    weaknesses: ["Electric", "Wind"],
    resistances: ["Fire"],
    stageId: "none",
    refHp: 215_000_000,
    enemyDef: 953,
    stunMultBase: 1.75,
    dazeThreshold: 4000,
    stunDurationBase: 12.5,
    anomThresholdScale: 1.10,
    miasmaFactor: 1.0,
    requiresParry: true,
    opsCapNoParry: 3500,
    controlSkillClash: "none",
    mechanicPhases: [
      { name: "跳砸三连黄光弹刀破位(×3轮)", kind: "parry_sequence", sec: 14.0, extraSecNoParry: 16.0 },
      { name: "飞扑起跳与蓄力前摇位移", kind: "invuln_phase", sec: 4.0 }
    ],
    highAggro: false,
    roomMods: {
      uptimeByArchetype: { armorer: 0.90, anomaly: 0.90, rupture: 0.90, attack: 0.90 },
      mechanicSummary: "标准三连弹刀破位参考桩(机制耗18s) · 无特殊减伤机制 · 无控制技不可角力"
    },
    mechanicsNote: "经典弹刀破韧型首领（无控制技，不可角力），953 标准防御 + 175% 高失衡易伤 + 弱电风/抗火+40% + 无场地 Buff；全程含约 3 轮跳砸三连黄光招架破位（共耗约 18s，无招架支援会额外多拖 16s 并扣减弹刀操作分），适合作为跨版本电/风队伍横向对比基准。"
  }
];

export function resolvePresetResistanceVal(preset: EndgameBossPreset): number {
  if (typeof preset.resistanceVal === "number" && Number.isFinite(preset.resistanceVal)) {
    return preset.resistanceVal;
  }
  return preset.mode === "da" ? 0.40 : 0.20;
}

export function buildEnvPatchForEndgamePreset(
  preset: EndgameBossPreset,
  overrideStageId?: string
): Partial<EnvConfig> {
  const elemResMap = makeZeroResMap();
  const resVal = resolvePresetResistanceVal(preset);
  for (const w of preset.weaknesses) elemResMap[w] = -0.20;
  for (const r of preset.resistances) elemResMap[r] = resVal;
  const chosenStage =
    overrideStageId && preset.allowedStageIds?.includes(overrideStageId)
      ? overrideStageId
      : preset.stageId;
  return {
    stageId: chosenStage,
    elemResMap,
    enemyRes: 0,
    enemyDef: preset.enemyDef,
    stunMultBase: preset.stunMultBase,
    dazeThreshold: preset.dazeThreshold,
    stunDurationBase: preset.stunDurationBase,
    anomThresholdScale: preset.anomThresholdScale,
    ...(preset.mode === "dummy" ? { disorderSec: 7.0 } : {}),
    miasmaFactor: preset.miasmaFactor,
    miasmaDefBonus: preset.miasmaDefBonus,
    miasmaDmgRed: preset.miasmaDmgRed,
    miasmaUptime: preset.miasmaUptime,
    highAggro: preset.highAggro,
    bossRoomMods: preset.roomMods
      ? {
          ...preset.roomMods,
          ...(preset.roomMods.uptimeByArchetype
            ? { uptimeByArchetype: { ...preset.roomMods.uptimeByArchetype } }
            : {}),
          ...(preset.roomMods.anomDmgTakenMultByAnom
            ? { anomDmgTakenMultByAnom: [...preset.roomMods.anomDmgTakenMultByAnom] as [number, number, number] }
            : {}),
          ...(preset.roomMods.critDmgSubByAnom
            ? { critDmgSubByAnom: [...preset.roomMods.critDmgSubByAnom] as [number, number, number] }
            : {})
        }
      : null,
    activeEndgameId: preset.id
  };
}

/**
 * Applies an endgame boss/dummy preset onto a mutable env object, ensuring
 * optional Miasma Shield overrides from a previous boss are cleanly cleared
 * when switching to a non-Miasma preset (deepClone strips undefined keys).
 */
export function applyEndgamePresetToEnv(
  env: any,
  preset: EndgameBossPreset,
  overrideStageId?: string
): Partial<EnvConfig> {
  const patch = buildEnvPatchForEndgamePreset(preset, overrideStageId);
  Object.assign(env, patch);
  if (preset.miasmaDefBonus === undefined) delete env.miasmaDefBonus;
  if (preset.miasmaDmgRed === undefined) delete env.miasmaDmgRed;
  if (preset.miasmaUptime === undefined) delete env.miasmaUptime;
  return patch;
}

/**
 * Checks whether the current live environment matches every boss parameter
 * of a given endgame preset (stage buff or allowed cycle buff, DEF, elemental
 * resistances, stun, miasma, and room mods).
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
  if (env.miasmaUptime !== undefined) {
    if (Math.abs((Number(env.miasmaUptime) || 0) - (preset.miasmaUptime ?? 0)) >= 0.005) return false;
  }
  if (preset.miasmaDefBonus !== undefined && env.miasmaDefBonus !== undefined) {
    if (Math.abs(Number(env.miasmaDefBonus) - preset.miasmaDefBonus) >= 0.005) return false;
  } else if (preset.miasmaDefBonus === undefined && env.miasmaDefBonus !== undefined) {
    if (Math.abs(Number(env.miasmaDefBonus) || 0) >= 0.005) return false;
  }
  if (preset.miasmaDmgRed !== undefined && env.miasmaDmgRed !== undefined) {
    if (Math.abs(Number(env.miasmaDmgRed) - preset.miasmaDmgRed) >= 0.005) return false;
  } else if (preset.miasmaDmgRed === undefined && env.miasmaDmgRed !== undefined) {
    if (Math.abs(Number(env.miasmaDmgRed) || 0) >= 0.005) return false;
  }
  if (Boolean(env.highAggro) !== Boolean(preset.highAggro)) return false;

  const expectedRes = makeZeroResMap();
  const resVal = resolvePresetResistanceVal(preset);
  for (const w of preset.weaknesses) expectedRes[w] = -0.20;
  for (const r of preset.resistances) expectedRes[r] = resVal;
  const curRes = env.elemResMap || {};
  for (const eb of Object.keys(expectedRes) as ElementCode[]) {
    const curVal = curRes[eb] !== undefined ? Number(curRes[eb]) || 0 : Number(env.enemyRes) || 0;
    if (Math.abs(curVal - expectedRes[eb]) >= 0.005) return false;
  }
  return true;
}

/**
 * Resolves the endgame boss or dummy preset that truly matches the live environment.
 * Returns undefined when the user has custom parameters that do not match any preset.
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
 * Integrates continuous base points distributed uniformly at rate `ptsPerSec`
 * across active combat interval `[a, b]`, clipped to `[0, capT]`.
 */
function integrateShiyuInterval(a: number, b: number, ptsPerSec: number, capT: number): number {
  const start = Math.max(0, a);
  const end = Math.min(capT, b);
  if (end <= start || ptsPerSec <= 0) return 0;
  let acc = 0;
  let prev = 0;
  for (const br of SHIYU_TIME_BRACKETS) {
    const segStart = Math.max(prev, start);
    const segEnd = Math.min(br.end, end);
    if (segEnd > segStart) {
      acc += (segEnd - segStart) * ptsPerSec * br.mult;
    }
    prev = br.end;
    if (prev >= end) break;
  }
  return acc;
}

/**
 * Computes Shiyu Defense Critical Node 5th Frontier score (0–50,000 per room)
 * treating the 10s run-up & wave-transition overhead strictly as DEAD transition time
 * (0 damage accrued during opening run-up `[0, tRunup]` and wave transition `[tW1End, tW2Start]`),
 * while integrating continuous 8,000 damage points exclusively across active Wave-1 and Wave-2
 * combat intervals + 500 Wave-1 clear bonus + 1,500 Boss kill bonus across official time brackets.
 */
export function computeShiyu5Score(
  clearSec: number,
  wave1HpFrac = 0.25,
  overheadSec = SHIYU_WAVE_OVERHEAD_SEC,
  bossMechanicSec = 0
): { score: number; timedOut: boolean } {
  if (!Number.isFinite(clearSec) || clearSec <= 0) return { score: 0, timedOut: true };
  const capT = 300;
  const timedOut = clearSec > capT;

  const w1Frac = Math.max(0.05, Math.min(0.60, Number(wave1HpFrac) || 0.25));
  const deadTotal = Math.max(0, Math.min(clearSec * 0.85, Number(overheadSec) || 0));
  const maxBossStall = Math.max(0, clearSec - deadTotal - 0.1);
  const bossStall = Math.max(0, Math.min(maxBossStall, Number(bossMechanicSec) || 0));
  const combatSec = Math.max(0.1, clearSec - deadTotal - bossStall);
  const tRunup = deadTotal > 0 ? Math.min(SHIYU_OPENING_RUNUP_SEC, deadTotal * 0.35) : 0;
  const tTrans = Math.max(0, deadTotal - tRunup);

  const w1Start = tRunup;
  const w1End = w1Start + combatSec * w1Frac;
  const w2Start = w1End + tTrans;
  const w2Combat = combatSec * (1 - w1Frac);
  const w2MidStart = w2Start + w2Combat * 0.5;
  const w2MidEnd = w2MidStart + bossStall;
  const w2End = clearSec;

  const ptsPerCombatSec = 8000 / combatSec;
  let total = 0;
  total += integrateShiyuInterval(w1Start, w1End, ptsPerCombatSec, capT);
  if (bossStall > 0) {
    total += integrateShiyuInterval(w2Start, w2MidStart, ptsPerCombatSec, capT);
    total += integrateShiyuInterval(w2MidEnd, w2End, ptsPerCombatSec, capT);
  } else {
    total += integrateShiyuInterval(w2Start, w2End, ptsPerCombatSec, capT);
  }

  // Wave 1 (mob wave) clear bonus: 500 base pts at w1End
  if (w1End <= capT) {
    total += 500 * getShiyuTimeMult(w1End);
  }
  // Final boss kill bonus: 1,500 base pts at clearSec (only if cleared within 300s)
  if (!timedOut) {
    total += 1500 * getShiyuTimeMult(clearSec);
  }
  return { score: Math.min(50000, Math.round(total)), timedOut };
}

/**
 * Computes Deadly Assault 180s stun-burst cycle quantization factor.
 * In a stun-concentrated rotation (`carryStunShare > 0.5`), ending the 180s timer
 * halfway through an out-of-stun setup phase before the final stun burst lands yields
 * less tail damage than finishing a full burst cycle.
 */
export function computeDaCycleQuantFactor(
  effFightSec: number,
  cycleSec?: number,
  carryStunShare?: number,
  outStunFrac?: number
): number {
  if (!cycleSec || !Number.isFinite(cycleSec) || cycleSec <= 4) return 1.0;
  const N = effFightSec / cycleSec;
  if (N <= 0.5) return 1.0;
  const fullCycles = Math.floor(N);
  const frac = N - fullCycles;
  const alpha =
    typeof outStunFrac === "number" && Number.isFinite(outStunFrac) && outStunFrac > 0 && outStunFrac < 1
      ? Math.max(0.15, Math.min(0.85, outStunFrac))
      : 0.48; // Out-of-stun setup fraction of a cycle (fallback 0.48)
  const wBurst = Math.max(0.25, Math.min(0.92, carryStunShare ?? 0.52));
  const realizedTail =
    frac <= alpha
      ? (frac / alpha) * (1.0 - wBurst)
      : (1.0 - wBurst) + ((frac - alpha) / (1.0 - alpha)) * wBurst;
  const q = (fullCycles + realizedTail) / N;
  return Math.max(0.90, Math.min(1.0, q));
}

function toArchetypeKey(carryWt?: string): BossArchetypeKey | null {
  if (carryWt === "Armorer") return "armorer";
  if (carryWt === "Anomaly") return "anomaly";
  if (carryWt === "Rupture") return "rupture";
  return carryWt ? "attack" : null;
}

function fmtPhaseSec(sec: number): string {
  const rounded = Math.round(sec * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Resolves a boss preset's structured mid-fight mechanic phases (opening Control Skills,
 * sequential gold-flash parries, × Chain Parries, red-flash dodge counters, airborne/invuln
 * transitions, and shield downtime) for a specific squad archetype, Defensive Assist count,
 * and Counter Assist clash status — without double-counting Counter Assist or wave overhead.
 */
export function resolveBossMechanicPhases(
  preset: EndgameBossPreset | undefined,
  opts?: {
    carryWt?: string;
    anomCount?: number;
    defAssistCount?: number;
    counterAssistTriggered?: boolean;
    counterAssistTimeSavedSec?: number;
  }
): ResolvedMechanicPhases {
  if (!preset?.mechanicPhases?.length) {
    return {
      phases: [],
      baseTotalSec: 0,
      totalSec: 0,
      clashSavedSec: 0,
      parryPenaltySec: 0,
      summary: null
    };
  }
  const archKey = toArchetypeKey(opts?.carryWt);
  const anomIdx =
    typeof opts?.anomCount === "number" && Number.isFinite(opts.anomCount)
      ? Math.min(2, Math.max(0, Math.round(opts.anomCount)))
      : null;
  const defCount = typeof opts?.defAssistCount === "number" && Number.isFinite(opts.defAssistCount)
    ? Math.max(0, Math.round(opts.defAssistCount))
    : 2;
  let remainingClashSave = opts?.counterAssistTriggered
    ? Math.max(0, Number(opts?.counterAssistTimeSavedSec) || 0)
    : 0;

  let baseTotalSec = 0;
  let totalSec = 0;
  let clashSavedSec = 0;
  let parryPenaltySec = 0;
  const phases: MechanicPhaseResolvedEntry[] = [];

  for (const ph of preset.mechanicPhases) {
    const baseSec =
      anomIdx !== null && Array.isArray(ph.secByAnomCount) && typeof ph.secByAnomCount[anomIdx] === "number"
        ? (ph.secByAnomCount[anomIdx] as number)
        : archKey && typeof ph.secByArchetype?.[archKey] === "number"
        ? (ph.secByArchetype[archKey] as number)
        : ph.sec;
    let actualSec = baseSec;
    const notes: string[] = [];

    if (ph.clashable && remainingClashSave > 0) {
      const saved = Math.min(remainingClashSave, Math.max(0, actualSec - 1.5));
      if (saved > 0) {
        actualSec -= saved;
        clashSavedSec += saved;
        remainingClashSave -= saved;
        notes.push(`角力-${fmtPhaseSec(saved)}s`);
      }
    }

    if (defCount === 0 && (ph.extraSecNoParry || 0) > 0) {
      const add = ph.extraSecNoParry as number;
      actualSec += add;
      parryPenaltySec += add;
      notes.push(`无招架+${fmtPhaseSec(add)}s`);
    } else if (defCount === 1 && ph.kind === "chain_parry" && (ph.extraSecSingleParry || 0) > 0) {
      const add = ph.extraSecSingleParry as number;
      actualSec += add;
      parryPenaltySec += add;
      notes.push(`缺双招架+${fmtPhaseSec(add)}s`);
    }

    const rActual = Math.round(actualSec * 100) / 100;
    const rDelta = Math.round((rActual - baseSec) * 100) / 100;
    baseTotalSec += baseSec;
    totalSec += rActual;
    phases.push({
      name: ph.name,
      kind: ph.kind,
      baseSec,
      actualSec: rActual,
      deltaSec: rDelta,
      note: notes.length > 0 ? notes.join("/") : undefined
    });
  }

  baseTotalSec = Math.round(baseTotalSec * 100) / 100;
  totalSec = Math.round(totalSec * 100) / 100;
  clashSavedSec = Math.round(clashSavedSec * 100) / 100;
  parryPenaltySec = Math.round(parryPenaltySec * 100) / 100;

  const breakdownText = phases
    .map((p) => `${p.name} ${fmtPhaseSec(p.actualSec)}s${p.note ? `(${p.note})` : ""}`)
    .join(" + ");
  const summary = `机制总耗时约 ${fmtPhaseSec(totalSec)}s：${breakdownText}`;

  return { phases, baseTotalSec, totalSec, clashSavedSec, parryPenaltySec, summary };
}

function resolveCombatUptime(roomMods: BossRoomMods | null | undefined, carryWt?: string): number {
  const byArch = roomMods?.uptimeByArchetype;
  if (!byArch) return PRACTICAL_COMBAT_UPTIME;
  const key = toArchetypeKey(carryWt);
  if (key && typeof byArch[key] === "number" && Number.isFinite(byArch[key])) {
    return byArch[key] as number;
  }
  const vals = Object.values(byArch).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (vals.length > 0) return vals.reduce((a, b) => a + b, 0) / vals.length;
  return PRACTICAL_COMBAT_UPTIME;
}

/**
 * Builds complete EndgameSquadMeta from a team simulation result so both the
 * workbench UI cards and multi-team endgame solver apply identical DA cycle
 * quantization, Defensive Assist / × Chain Parry counts, and Counter Assist (反制支援/角力) rules.
 */
export function buildEndgameSquadMeta(sim: any): EndgameSquadMeta {
  const sr: any[] = Array.isArray(sim?.slotResults) ? sim.slotResults : [];
  if (sr.length === 0) return {};
  const carry = sr.reduce(
    (a: any, b: any) => ((Number(b?.dpsShare) || 0) > (Number(a?.dpsShare) || 0) ? b : a),
    sr[0]
  );
  const carryWt = carry?.ch?.wt ? String(carry.ch.wt) : sr[0]?.ch?.wt ? String(sr[0].ch.wt) : undefined;
  const anomCount = sr.filter((x: any) => x?.ch?.wt === "Anomaly").length;
  const defAssistCount = sr.filter((x: any) => Boolean(x?.ch?.defAssist)).length;
  const hasDefAssist = defAssistCount > 0;
  const caSlots = sr
    .filter((x: any) => Boolean(x?.ch?.counterAssist))
    .sort((a: any, b: any) => (a?.ch?.wt === "Armorer" ? 0 : 1) - (b?.ch?.wt === "Armorer" ? 0 : 1));
  const hasCounterAssist = caSlots.length > 0;
  const counterAssistNames = caSlots
    .map((x: any) => String(x?.ch?.n || "").trim())
    .filter(Boolean);
  const cycleSec = Number(sim?.cycleSec || sim?.qaSwap?.cycleSec) || undefined;
  const outStunSec = Number(sim?.qaSwap?.outStunSec);
  const outStunFrac =
    cycleSec && cycleSec > 0 && Number.isFinite(outStunSec) && outStunSec > 0
      ? Math.max(0.15, Math.min(0.85, outStunSec / cycleSec))
      : undefined;
  const carryStunShare =
    typeof carry?.bd?.sShare === "number" && Number.isFinite(carry.bd.sShare)
      ? carry.bd.sShare
      : undefined;
  return {
    carryWt,
    anomCount,
    hasDefAssist,
    defAssistCount,
    hasCounterAssist,
    counterAssistNames,
    cycleSec,
    carryStunShare,
    outStunFrac
  };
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
  const wave1HpFrac = activePreset?.mode === "shiyu" ? (activePreset.wave1HpFrac ?? 0.25) : 0.25;

  // Resolve Defensive Assist count: explicit hasDefAssist: false always takes precedence
  // for backward compatibility with callers spreading buildEndgameSquadMeta() + { hasDefAssist: false }.
  const resolvedDefAssistCount =
    squadMeta?.hasDefAssist === false
      ? 0
      : typeof squadMeta?.defAssistCount === "number" && Number.isFinite(squadMeta.defAssistCount)
      ? Math.max(0, Math.round(squadMeta.defAssistCount))
      : 2;

  const rawOps = Math.max(0, Math.min(5000, Math.round(Number(env?.daOpsScore ?? 5000))));
  let daOpsScore = rawOps;
  const opsReasons: string[] = [];
  const noAnomCapped =
    typeof roomMods?.opsScoreCapNoAnom === "number" &&
    squadMeta !== undefined &&
    (squadMeta.anomCount ?? 0) === 0 &&
    rawOps > roomMods.opsScoreCapNoAnom;
  if (noAnomCapped) {
    daOpsScore = Math.min(daOpsScore, roomMods!.opsScoreCapNoAnom!);
    opsReasons.push(`无异常角色驱散赴火，操作分封顶 ${roomMods!.opsScoreCapNoAnom}`);
  }

  if (activePreset?.requiresParry && resolvedDefAssistCount === 0) {
    const capNoParry = activePreset.opsCapNoParry ?? 3500;
    const parryPenalty = Math.max(0, 5000 - capNoParry);
    const nextCap = noAnomCapped
      ? Math.max(0, daOpsScore - parryPenalty)
      : Math.min(daOpsScore, capNoParry);
    if (nextCap < daOpsScore) {
      daOpsScore = nextCap;
      opsReasons.push(
        activePreset.requiresChainParry
          ? `全队无招架支援(弹刀)，无法完成弹反与×连携招架，操作分封顶 ${nextCap}`
          : `全队无招架支援(弹刀)，招架破盾/击落操作分封顶 ${nextCap}`
      );
    }
  } else if (activePreset?.requiresChainParry && resolvedDefAssistCount === 1) {
    const capSingleParry = activePreset.opsCapSingleParry ?? 4000;
    if (daOpsScore > capSingleParry) {
      daOpsScore = capSingleParry;
      opsReasons.push(`仅 1 名招架支援角色，无法触发「×连携双招架」，操作分封顶 ${capSingleParry}`);
    }
  }
  const opsCappedReason = opsReasons.length > 0 ? opsReasons.join("；") : null;

  // Counter Assist (反制支援/角力) on boss Control Skills:
  // Armorer (锋御) and Counter-Assist-enabled Defense (防护: 知更鸟/凯撒/赛斯) can clash
  // physical/contact Control Skills to skip the full mechanic sequence and trigger Shutdown early.
  let counterAssistTriggered = false;
  let counterAssistTimeSavedSec = 0;
  let counterAssistNote: string | null = null;
  const clashMode = activePreset?.controlSkillClash;
  const clashSaveSec = Math.max(0, Number(activePreset?.clashTimeSavedSec) || 0);
  const caWho =
    squadMeta?.counterAssistNames && squadMeta.counterAssistNames.length > 0
      ? `（${squadMeta.counterAssistNames.join("/")}）`
      : "";
  if (
    clashMode === "clashable" &&
    squadMeta?.hasCounterAssist &&
    resolvedDefAssistCount > 0 &&
    clashSaveSec > 0
  ) {
    counterAssistTriggered = true;
    counterAssistTimeSavedSec = clashSaveSec;
    counterAssistNote = `反制支援角力${caWho}：跳过首领控制技并立刻触发完美反制，约省 ${clashSaveSec}s 战斗时间`;
  } else if (clashMode === "unclashable" && squadMeta?.hasCounterAssist) {
    counterAssistNote = `当前队伍虽含反制支援角色${caWho}，但该首领的控制技不支持角力跳过`;
  }

  const hasStructuredPhases = Boolean(activePreset?.mechanicPhases?.length);
  const resolvedPhases = resolveBossMechanicPhases(activePreset, {
    carryWt: squadMeta?.carryWt,
    anomCount: squadMeta?.anomCount,
    defAssistCount: resolvedDefAssistCount,
    counterAssistTriggered,
    counterAssistTimeSavedSec
  });
  const mechanicDowntimeSec = resolvedPhases.totalSec;
  const mechanicPhaseBreakdown = resolvedPhases.phases;
  const mechanicDowntimeSummary = resolvedPhases.summary;

  let combatUptimeFactor = resolveCombatUptime(roomMods, squadMeta?.carryWt);
  if (activePreset?.mode === "da" && hasStructuredPhases) {
    // Derive DA practical combat uptime directly from the 180s timer minus resolved
    // mid-fight mechanic phases (already reflects Counter Assist clash & missing-parry stalls
    // with zero double-counting).
    combatUptimeFactor = Math.max(0.45, Math.min(0.95, (180.0 - resolvedPhases.totalSec) / 180.0));
  } else if (!hasStructuredPhases) {
    if (counterAssistTriggered && activePreset?.mode === "da") {
      combatUptimeFactor = Math.min(0.95, combatUptimeFactor + clashSaveSec / 180.0);
    }
    if (activePreset?.requiresParry && resolvedDefAssistCount === 0) {
      combatUptimeFactor *= 0.90;
    }
  }

  const liveDps = Math.max(0, Number(teamActualDps) || 0) * LIVE_DMG_SCALE;
  const resolvedOutStunFrac =
    typeof squadMeta?.outStunFrac === "number" && Number.isFinite(squadMeta.outStunFrac)
      ? squadMeta.outStunFrac
      : typeof squadMeta?.stunTimeFrac === "number" && Number.isFinite(squadMeta.stunTimeFrac)
      ? 1.0 - squadMeta.stunTimeFrac
      : undefined;
  const daQuantFactor = computeDaCycleQuantFactor(
    180.0 * combatUptimeFactor,
    squadMeta?.cycleSec,
    squadMeta?.carryStunShare,
    resolvedOutStunFrac
  );
  const effLive3mDmg = Math.max(0, Number(da3MinTotal) || 0) * LIVE_DMG_SCALE * combatUptimeFactor * daQuantFactor;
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

  let shiyuClearSec = 999;
  let shiyuScore = 0;
  let shiyuTimedOut = true;
  if (liveDps > 0) {
    if (activePreset?.mode === "shiyu" && hasStructuredPhases) {
      // Additive physical Shiyu model:
      // activeCombatSec (5% baseline dodge/reposition friction) + 10s wave transition + Boss mid-HP mechanic stall
      const activeCombatSec = shiyuRefHp / Math.max(1, liveDps * 0.95);
      const bossStallSec = resolvedPhases.totalSec;
      shiyuClearSec = Math.min(999, activeCombatSec + SHIYU_WAVE_OVERHEAD_SEC + bossStallSec);
      combatUptimeFactor = Math.max(
        0.45,
        Math.min(0.95, (shiyuRefHp / liveDps) / Math.max(1, activeCombatSec + bossStallSec))
      );
      const res = computeShiyu5Score(shiyuClearSec, wave1HpFrac, SHIYU_WAVE_OVERHEAD_SEC, bossStallSec);
      shiyuScore = res.score;
      shiyuTimedOut = res.timedOut;
    } else {
      const effLiveDps = Math.max(1, liveDps * combatUptimeFactor);
      const rawShiyuClearSec = Math.min(999, shiyuRefHp / effLiveDps + SHIYU_WAVE_OVERHEAD_SEC);
      shiyuClearSec =
        counterAssistTriggered && activePreset?.mode === "shiyu"
          ? Math.max(SHIYU_WAVE_OVERHEAD_SEC + 1, rawShiyuClearSec - counterAssistTimeSavedSec)
          : rawShiyuClearSec;
      const res = computeShiyu5Score(shiyuClearSec, wave1HpFrac, SHIYU_WAVE_OVERHEAD_SEC);
      shiyuScore = res.score;
      shiyuTimedOut = res.timedOut;
    }
  }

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
    mechanicDowntimeSec,
    mechanicPhaseBreakdown,
    mechanicDowntimeSummary,
    counterAssistTriggered,
    counterAssistTimeSavedSec,
    counterAssistNote,
    liveDps
  };
}
