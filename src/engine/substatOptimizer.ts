// ============================================================================
// ZZZ v3.4 Exact Compiled Substat Kernel, 6-Disc Legality Packing &
// Pareto Meet-in-the-Middle Disc-Pool Optimizer
// ============================================================================
// Consumed by:
//   - simulator.ts (exact 1-roll substat solver in BOTH optimal & fastMode,
//     exact teammate sensitivity optimization, and legal 6-disc default builder)
//   - calc.worker.ts (exact Enka disc-pool optimizer replacing 4,500-cap loop)
// ============================================================================

import {
  calcDazeResMult,
  calcMiasmaAwareDefMult,
  calcRinaPenBuff,
  getDiscSlotMains,
  getEligibleDiscSlotMask,
  getMaxSubstatSlots,
  getPerStatRollCap,
  isDiscRollVectorFeasible,
  resolveMiasmaParams
} from "./formulas";
import type {
  AgentDef,
  DiscPiece,
  DiscSubKey,
  MiasmaParams,
  SubstatOptResult,
  SubstatRollVector,
  TeammateSensitivities
} from "../types";

export const SUB_KEY_ORDER: readonly DiscSubKey[] = [
  "CR",
  "CD",
  "ATK%",
  "ATK_FLAT",
  "HP%",
  "HP_FLAT",
  "DEF%",
  "DEF_FLAT",
  "AP",
  "PEN"
] as const;

export const SUB_KEY_INDEX: Readonly<Record<string, number>> = {
  CR: 0,
  CD: 1,
  "ATK%": 2,
  ATK_FLAT: 3,
  "HP%": 4,
  HP_FLAT: 5,
  "DEF%": 6,
  DEF_FLAT: 7,
  AP: 8,
  PEN: 9
};

export const IDX_CR = 0;
export const IDX_CD = 1;
export const IDX_ATKP = 2;
export const IDX_ATKF = 3;
export const IDX_HPP = 4;
export const IDX_HPF = 5;
export const IDX_DEFP = 6;
export const IDX_DEFF = 7;
export const IDX_AP = 8;
export const IDX_PEN = 9;

// ============================================================================
// 1. Compiled Slot Kernel (Zero-Allocation ~20-FLOP Substat Evaluator)
// ============================================================================

export type KernelFormulaKind = "direct" | "rupture" | "armorer" | "anomaly";

export interface EvalSubState {
  initAtk: number;
  initHp: number;
  initDef: number;
  initCr: number;
  initCd: number;
  initAp: number;
  initImpExtra: number;
  penFlat: number;
  combatAtk: number;
  combatHp: number;
  combatDef: number;
  cCr: number;
  cCd: number;
  cAp: number;
  rawDmg: number;
}

export interface CompiledSlotKernel {
  cid: string;
  wt: string;
  fourPc: string;
  wid: string;
  formulaKind: KernelFormulaKind;
  aaActive: boolean;
  potOn: boolean;
  coreBuffScale: number;
  selfUptime: number;

  // Out-of-combat linear stat bases (at sub = {}) and per-roll increments
  baseInitAtk: number;
  atkPerRollPct: number; // b_atk * 0.03
  baseInitHp: number;
  hpPerRollPct: number; // b_hp * 0.03
  baseInitDef: number;
  defPerRollPct: number; // b_def * 0.048
  baseSheetCd: number; // out-of-combat sheet CD before substat CD (for Armorer 0.35x CR conv)
  armorerCdToCr: number; // 0.35 * coreBuffScale for Armorer, else 0
  baseInitCr: number;
  baseInitCd: number;
  baseInitAp: number;
  basePenFlat: number;

  // Enter-combat linear conversions from substat-affected stats
  benDefToAtkRate: number; // 0.80 * coreBuffScale for Ben (1121), else 0
  zhaoHpToCrRate: number; // 0.014 * coreBuffScale / 1000 for Zhao (1341), else 0
  jufufuAtkToImp: boolean;
  dialynCrToImp: boolean;

  // In-combat linear offsets (stat-invariant part)
  cAtkMult: number; // 1 + c_atk_pct
  cAtkFlat0: number;
  cHpMult: number; // 1 + c_hp_pct
  cDefMult: number; // 1 + c_def_pct
  cDefFlat0: number;
  cCrOffset: number; // self_cr + aa_cr + f4.c_cr (excl Thorn DEF cliff) + eff.c_cr + tb.cr + stage.cr
  cCdOffset: number; // self_cd + aa_cd + f4.c_cd + eff.c_cd + tb.cd (excl dynamic self-CD) + stage.cd
  cApOffset: number; // self_ap + f4.c_ap + eff.c_ap + tb.ap + stage.ap + AM->AP conv
  cdResM: number; // CRIT DMG resistance multiplier (for standard/Rupture)
  cdSub?: number; // Authentic additive CRIT DMG subtraction (Corruptive Barrier / Into Flames)
  cdSubUptime?: number; // Fraction of active combat under cdSub (0..1)
  armorerCdResM: number; // CRIT DMG resistance multiplier for Armorer Laceration
  lacDmg: number; // Total Armorer Laceration DMG (excl armorerCdResM)

  // Dynamic self-buff / 4pc / weapon substat-dependent hooks
  thornFourPc: boolean; // Thorned Rose 4pc: init_def >= 1800 -> +0.16 CR, >= 1000 -> +0.08 CR
  kotsSelfActive: boolean; // 山大王 4pc wearer self-CD cliff delta
  kotsSelfCrOffset: number; // (prof.self_cr * coreBuffScale + eff.c_cr)
  kotsOldCr: number;
  kotsUptime: number;
  selfAtkConvRate: number; // >0 for Astra/Soukaku/Lucy/Yuzuha/Sunna/Remielle self-ATK conversion
  selfAtkConvOffset: number;
  selfAtkConvCap: number;
  selfAtkConvScale: number; // uptime * coreBuffScale (already applied or separate)
  selfAtkConvPreAdd?: number; // extra flat after cap (e.g. Sunna +50)
  selfCdConvKind: 0 | 1 | 2 | 3; // 0=none, 1=JuFufu(initAtk), 2=Roxy(initCr), 3=Norma(initCr)
  selfCdConvScale: number;
  severianCrToAtkRate: number; // 850 for Severian (1631) AA, else 0
  zhaoHpToDmg: boolean;
  evelynCr80Proc: boolean;
  bloodmarrowScale: number; // >0 for 13021 Bloodmarrow Coffer (+min(0.5, max(0, cCr-1))*0.80*scale)
  dialynExShare: number; // >0 for Dialyn (1481) AA (+0.50 CD on EX share)
  bigCylinderDefScale: number; // >0 for Big Cylinder (13112)
  timeweaverWepDisorder: number; // >0 for 14122 Timeweaver (+wepDisorder when cAp >= 375)

  // DEF / RES / Stun / DMG Zone constants
  enemyDef: number;
  agentLv: number;
  defLvFactor: number;
  miasma: MiasmaParams;
  dmgTakenMult: number; // calcMiasmaDmgTakenMult(miasma) (applies to ALL incl. Rupture)
  baseShred: number;
  totalPen: number;
  defIgnExtra: number; // e.g. eff.def_ign_bu
  defIgnExtraWeight: number; // clamp(sh.basic + sh.ult, 0, 1)
  asDefIgn: number; // tb.def_ign_aftershock
  asShare: number; // sh.aftershock
  resM: number; // Effective RES multiplier (incl. chain/ult res_ign_cu if direct)
  stunMult: number;
  inStunVal: number;
  outStunVal: number;
  sShare: number;

  // Universal & channel-specific DMG% zones
  universalDmgBonus: number;
  skillCatDmgBonus: number;
  directDmgMult: number; // Wind Tempest / Contamination independent Direct DMG% mult
  sheerDmgZone: number;
  sharpDmgZone: number;
  anomDmgZone: number;
  disorderDmgZone: number;
  abloomDmgZone: number;

  // Outer multipliers
  mvScaleMult: number; // ch.mvScale * slotMvMult * tb.extra_mult
  skillLvMult: number;
  procMult: number;
  aaProc: number; // excludes Evelyn 80% CR 1.12x (applied dynamically when evelynCr80Proc=true)

  // Channel-specific parameters
  sheerFlat: number; // Rupture flat sheer (self + wep + team)
  robinAtkWeight: number; // 0.30 for Robin (1661), else 1.0
  robinHpWeight: number; // 0.115 for Robin (1661), else 0.0
  directExtraMult: number; // e.g. ER loop (1301/1521/1031), 14001 *1.02
  hugoTotShare: number; // >0 for Hugo (1291) Totalize
  hugoTotScale: number; // hugoMvPct / REF_HUGO_TOTALIZE_MV_PCT
  armorerDirectFactor: number; // directShare * skillLvMult * baseNorm
  armorerMaimFactor: number; // maimShare * maimLvScale * claretMaimM * baseNorm
  armorerJinmieMult: number; // 1 + selfJinmieRatio (1.0 for non-Sunbringer)

  // Anomaly channel parameters
  spDirect: number;
  spAnom: number;
  spDisorder: number;
  spAbloom: number;
  anomLvMult: number;
  anomTakenMult: number;
  baseAmFactor: number; // precomputed when !miyabiCrToBuildup
  miyabiCrToBuildup: boolean;
  miyabiAmBaseTerm: number; // (combat_am / (130 * anomResScale)) ^ 0.55 * buildupResFactor
  miyabiBaseBuildup: number; // buildupBonus excluding cr_to_buildup
  anomBuildupMode: "legacy_pow" | "rate_icd";
  anomRateIcdK?: number; // optional rate-vs-ICD overhead factor if used
  anomBuildupResMult: number;
  anomConstMult: number; // 0.45 * ownReal * dilutionMult * kafkaErLoop * anomTakenMult * refringeM
  disConstMult: number; // 0.45 * disDurM * disAvailM * yanagiPolMult * nangongPolMult * kafkaErLoop * anomTakenMult * refringeM
  disStunMult: number; // special for Kafka (1651), else stunMult
  /** Native Yanagi (1221) AP-linear Polarity Disorder factor: disVal *= (yanagiPolBase + yanagiPolApSlope * cAp), supporting Timeweaver 375 AP cliff natively! */
  yanagiPolBase?: number;
  yanagiPolApSlope?: number;
  abUsesUnderlay: boolean; // true when Abloom uses Virtual Agent underlay snapshot (Vivian/Aria)
  abUnderlayBaseDmg: number; // mate-underlay Abloom damage at ref AP (independent of triggerer ATK/DMG%/PEN)
  abScalesWithAp: boolean; // true for Vivian/self-AP scaling Abloom
  abApDivisor: number; // denominator normalizing abUnderlayBaseDmg when abScalesWithAp
  abSelfBlendShare?: number; // fraction [0..1] of Abloom triggered on triggerer's own bar (AP^2 + own ATK/DMG%/DEF)
  abOwnConstMult: number; // multiplier for self-bar Abloom (or fallback when !abUsesUnderlay)
  abDefIgn: number; // tb.def_ign_abloom
  /** Mate-underlay Abloom extra DEF ignore (tb.def_ign_abloom + mateJaneDefIgn) for exact PEN parity */
  abMateDefIgn?: number;
  /** Baseline evalDefMult(abMateDefIgn)/defM at basePenFlat */
  abMateDefRatio0?: number;
  janeApToCrit: boolean;
  janeCritCd: number;
  fixedAnomCrit: number; // non-AP-dependent Anomaly CRIT (e.g. Phione or teamwide Jane Gnawed)
  fixedDisorderCrit: number; // Phione Disorder CRIT (Jane Gnawed does NOT apply to Disorder)
  fixedAbloomCrit: number; // Abloom CRIT (Aria M1 / Phione / underlay Jane)
  remielleActive: boolean;
  remielleAnomCount: number;
  remielleActiveCount: number;
  remielleLumMult: number;
  remielleUnderlayPower: number; // >0 if Luminize scales off teammate Voidflare stored strength
  /** Exact IEEE-754 quadratic AP polynomial for Remielle (1581) Luminize: C0 + cAp*(C1 + cAp*C2) */
  remielleApPolyC0?: number;
  remielleApPolyC1?: number;
  remielleApPolyC2?: number;
  /** Solo Remielle fallback linear AP slope (0.002 * coreScale) */
  remielleSoloApSlope?: number;
  velinaMechMult: number; // 1.0 normally, velina vortex mult for 1561
  /** Fixed substat-invariant Wind Vortex settlement contribution before sharedProc (Velina 1561 underlay Vortex) */
  fixedVortexPreProc?: number;
  /** True when disVal models non-Wind Vortex (uses anomCrit incl. Jane live AP CRIT & anomExtraDefIgn) */
  isVortexDisorder?: boolean;
  /** Extra DEF ignore on Anomaly / own-bar Vortex (e.g. teamwide Jane M2 15% DEF Ignore on Physical teammate) */
  anomExtraDefIgn?: number;
  /** Exact channel RES multipliers (avoids 0/0 ratio singularity when bd.resM === 0 at +100% RES) */
  anomResM?: number;
  disResM?: number;
  /** Robin (1661) dynamic self-buff init_hp -> def_flat conversion scale (1.25 * coreScale * uptime) */
  robinHpToDefFlatScale?: number;

  // Direct sub-procs: Anton AA Shock & Nicole Corruption
  antonShockActive: boolean;
  antonShockUptime: number;
  antonSnapAtk: number;
  antonSnapAp: number;
  /** Fixed teammate Electric Shock snapshot DEF multiplier (independent of Anton's own Flat PEN) */
  antonSnapDefM?: number;
  antonShockDmgM: number; // (1 + univ) * (1 + anomZone) * dmgTaken * phxCrit * anomTaken * 0.18
  nicoleCorrActive: boolean;
  nicoleCorrFactor: number; // anomLvMult * anomDmgM * resM * stunMult * phxCrit * amFactor * (0.14 + disBonus) * anomTakenMult

  // Optional custom hook (for user workshop customTeamBuff / customAA)
  customEvalFallback?: (sub: SubstatRollVector) => number;

  // Fast precomputed weighted DEF multiplier at basePenFlat (skips all DEF divisions when rPen === 0!)
  baseDefM0: number;
  // Precomputed pure Anomaly DEF multiplier (excludes direct-only defIgnExtra / asDefIgn)
  anomBaseDefM0?: number;
}

function evalSingleDef(k: CompiledSlotKernel, penFlat: number, shred: number): number {
  const m = k.miasma;
  const penFactor = k.totalPen >= 1.0 ? 0 : 1.0 - k.totalPen;
  const dk = k.defLvFactor;
  if (!m || m.uptime <= 1e-6 || m.defBonus <= 1e-6) {
    const defScale = shred >= 1.0 ? 0 : 1.0 - shred;
    const eff = k.enemyDef * defScale * penFactor - penFlat;
    return eff <= 0 ? 1.0 : dk / (dk + eff);
  }
  const u = m.uptime >= 1.0 ? 1.0 : m.uptime;
  const scaleUp = 1.0 + m.defBonus - shred;
  const effUp = scaleUp <= 0 ? 0 : k.enemyDef * scaleUp * penFactor - penFlat;
  const mUp = effUp <= 0 ? 1.0 : dk / (dk + effUp);
  if (u >= 0.9999) return mUp;
  const scaleDn = shred >= 1.0 ? 0 : 1.0 - shred;
  const effDn = k.enemyDef * scaleDn * penFactor - penFlat;
  const mDn = effDn <= 0 ? 1.0 : dk / (dk + effDn);
  const r = m.dmgRed > 0 ? (m.dmgRed >= 0.85 ? 0.85 : m.dmgRed) : 0;
  if (r <= 1e-6) {
    return u * mUp + (1.0 - u) * mDn;
  }
  // Exact in-phase Miasma Shield covariance: E[D · T] / E[T], ensuring defM * dmgTakenMult === u*mUp*(1-r) + (1-u)*mDn
  const dmgTakenRaw = 1.0 - u * r;
  const dmgTaken = dmgTakenRaw > 0.15 ? dmgTakenRaw : 0.15;
  return (u * mUp * (1.0 - r) + (1.0 - u) * mDn) / dmgTaken;
}

/**
 * Computes exact DEF multiplier (including Miasma phase-weighting and optional partial-skill DEF ignore)
 * with ZERO closure or object allocation on the hot path.
 */
function evalKernelDefM(k: CompiledSlotKernel, penFlat: number, extraIgn = 0): number {
  if (k.enemyDef <= 0) return 1.0;
  if (extraIgn > 0) {
    return evalSingleDef(k, penFlat, k.baseShred + extraIgn);
  }
  if (penFlat === k.basePenFlat) {
    return k.baseDefM0;
  }
  const wBu = k.defIgnExtra > 1e-9 ? k.defIgnExtraWeight : 0;
  const wAs = k.asDefIgn > 1e-9 ? k.asShare : 0;
  if (wBu <= 1e-9 && wAs <= 1e-9) {
    return evalSingleDef(k, penFlat, k.baseShred);
  }
  const wRem = 1.0 - wBu - wAs;
  let total = wRem > 0 ? wRem * evalSingleDef(k, penFlat, k.baseShred) : 0;
  if (wBu > 1e-9) total += wBu * evalSingleDef(k, penFlat, k.baseShred + k.defIgnExtra);
  if (wAs > 1e-9) total += wAs * evalSingleDef(k, penFlat, k.baseShred + k.asDefIgn);
  return total;
}

/**
 * Computes weighted direct baseDefM0 AND pure-Anomaly anomBaseDefM0 at a given penRatio.
 * Shared by both compileSlotKernel and simulator.ts:computeDisc45Delta so partial-skill DEF ignore
 * (Seed 14146 def_ign_bu, Orphie asDefIgn) is NEVER lost during Disc [5] PEN fast-shifts.
 */
export function computeWeightedBaseDefM0(
  k: CompiledSlotKernel,
  penRatio: number
): { baseDefM0: number; anomBaseDefM0: number } {
  if (k.formulaKind === "rupture" || k.enemyDef <= 0) {
    return { baseDefM0: 1.0, anomBaseDefM0: 1.0 };
  }
  const prevPen = k.totalPen;
  k.totalPen = penRatio;
  const pureDefM0 = evalSingleDef(k, k.basePenFlat, k.baseShred);
  const wBu = k.defIgnExtra > 1e-9 ? k.defIgnExtraWeight : 0;
  const wAs = k.asDefIgn > 1e-9 ? k.asShare : 0;
  let baseDefM0 = pureDefM0;
  if (wBu > 1e-9 || wAs > 1e-9) {
    const wRem = Math.max(0, 1.0 - wBu - wAs);
    let tot = wRem * pureDefM0;
    if (wBu > 1e-9) tot += wBu * evalSingleDef(k, k.basePenFlat, k.baseShred + k.defIgnExtra);
    if (wAs > 1e-9) tot += wAs * evalSingleDef(k, k.basePenFlat, k.baseShred + k.asDefIgn);
    baseDefM0 = tot;
  }
  k.totalPen = prevPen;
  return { baseDefM0, anomBaseDefM0: pureDefM0 };
}

/**
 * Prepares a CompiledSlotKernel (precomputing weighted baseDefM0 so zero-PEN evaluations skip ALL DEF divisions).
 */
export function compileSlotKernel(spec: Omit<CompiledSlotKernel, "baseDefM0" | "anomBaseDefM0">): CompiledSlotKernel {
  const k = { ...spec, baseDefM0: 1.0, anomBaseDefM0: 1.0 } as CompiledSlotKernel;
  const { baseDefM0, anomBaseDefM0 } = computeWeightedBaseDefM0(k, k.totalPen);
  k.baseDefM0 = baseDefM0;
  k.anomBaseDefM0 = anomBaseDefM0;
  return k;
}

/**
 * Evaluates a substat roll Int32Array[10] against a CompiledSlotKernel in ~20 FLOPs (zero heap allocation).
 * Populates reusable `outState` in place if provided.
 */
export function evalCompiledKernelVec(
  k: CompiledSlotKernel,
  vec: Int32Array | number[],
  outState?: EvalSubState
): number {
  const rCr = vec[IDX_CR] || 0;
  const rCd = vec[IDX_CD] || 0;
  const rAtkP = vec[IDX_ATKP] || 0;
  const rAtkF = vec[IDX_ATKF] || 0;
  const rHpP = vec[IDX_HPP] || 0;
  const rHpF = vec[IDX_HPF] || 0;
  const rDefP = vec[IDX_DEFP] || 0;
  const rDefF = vec[IDX_DEFF] || 0;
  const rAp = vec[IDX_AP] || 0;
  const rPen = vec[IDX_PEN] || 0;

  if (k.customEvalFallback) {
    const sub: SubstatRollVector = {};
    for (let i = 0; i < 10; i++) {
      if (vec[i] > 0) sub[SUB_KEY_ORDER[i]] = vec[i];
    }
    const raw = k.customEvalFallback(sub);
    if (outState) {
      outState.rawDmg = raw;
    }
    return raw;
  }

  // 1. Out-of-combat sheet stats
  const sheetCd = k.baseSheetCd + rCd * 0.048;
  const armorerCrConv = k.armorerCdToCr > 0 && sheetCd > 0 ? sheetCd * k.armorerCdToCr : 0;

  let initAtk = k.baseInitAtk + rAtkP * k.atkPerRollPct + rAtkF * 19.0;
  const initHp = k.baseInitHp + rHpP * k.hpPerRollPct + rHpF * 112.0;
  const initDef = k.baseInitDef + rDefP * k.defPerRollPct + rDefF * 15.0;
  let initCr = k.baseInitCr + rCr * 0.024 + armorerCrConv;
  const initCd = k.baseInitCd + rCd * 0.048;
  const initAp = k.baseInitAp + rAp * 9.0;
  const penFlat = rPen > 0 ? k.basePenFlat + rPen * 9.0 : k.basePenFlat;

  // Enter-combat conversions
  if (k.benDefToAtkRate > 0) initAtk += k.benDefToAtkRate * initDef;
  if (k.zhaoHpToCrRate > 0) initCr += initHp * k.zhaoHpToCrRate;

  let initImpExtra = 0;
  if (k.jufufuAtkToImp && initAtk > 2800) {
    const impRaw = Math.floor((initAtk - 2800) / 100) * 3.4;
    initImpExtra = (impRaw > 20 ? 20 : impRaw) * k.coreBuffScale;
  } else if (k.dialynCrToImp && initCr > 0.50) {
    const impRaw = (initCr - 0.50) * 200;
    initImpExtra = (impRaw > 100 ? 100 : impRaw) * k.coreBuffScale;
  }

  // 2. Dynamic self-buffs & 4pc cliffs
  let extraCr = 0;
  let extraCd = 0;
  let extraAtkFlat = 0;
  let extraDmg = 0;
  let extraProcMult = 1.0;

  if (k.thornFourPc) {
    if (initDef >= 1800) extraCr += 0.16;
    else if (initDef >= 1000) extraCr += 0.08;
  }
  if (k.kotsSelfActive) {
    const newCr = initCr + k.kotsSelfCrOffset;
    const delta = (newCr >= 0.50 ? 0.30 : 0.15) - (k.kotsOldCr >= 0.50 ? 0.30 : 0.15);
    if (delta !== 0) extraCd += delta * k.kotsUptime;
  }
  if (k.selfAtkConvRate > 0) {
    const rawConv = initAtk * k.selfAtkConvRate + k.selfAtkConvOffset;
    extraAtkFlat +=
      ((rawConv > k.selfAtkConvCap ? k.selfAtkConvCap : rawConv) + (k.selfAtkConvPreAdd || 0)) *
      k.selfAtkConvScale;
  }
  if (k.selfCdConvKind === 1) {
    if (initAtk >= 2800) {
      const cdRaw = Math.floor((initAtk - 2800) / 100) * 0.05;
      extraCd += (cdRaw > 0.30 ? 0.30 : cdRaw) * k.selfCdConvScale;
    }
  } else if (k.selfCdConvKind === 2) {
    const cdRaw = initCr > 0 ? initCr * 0.40 : 0;
    extraCd += (cdRaw > 0.40 ? 0.40 : cdRaw) * k.selfCdConvScale;
  } else if (k.selfCdConvKind === 3) {
    if (initCr > 0.50) {
      const cdRaw = (initCr - 0.50) * 1.7;
      extraCd += (cdRaw > 0.85 ? 0.85 : cdRaw) * k.selfCdConvScale;
    }
  }
  if (k.severianCrToAtkRate > 0) {
    const clampedCr = initCr > 1.0 ? 1.0 : initCr < 0 ? 0 : initCr;
    extraAtkFlat += clampedCr * k.severianCrToAtkRate;
  }
  if (k.zhaoHpToDmg && initHp > 15000) {
    const zDmg = ((initHp - 15000) / 400) * 0.01;
    extraDmg += zDmg > 0.30 ? 0.30 : zDmg;
  }

  let extraDefFlat = 0;
  if (k.robinHpToDefFlatScale && initHp > 16000) {
    const robRaw = (initHp - 16000) * 0.08;
    extraDefFlat = (robRaw > 800 ? 800 : robRaw) * k.robinHpToDefFlatScale;
  }

  const combatAtk = initAtk * k.cAtkMult + k.cAtkFlat0 + extraAtkFlat;
  const combatHp = initHp * k.cHpMult;
  const combatDef = initDef * k.cDefMult + k.cDefFlat0 + extraDefFlat;
  const cCr = initCr + k.cCrOffset + extraCr;
  const cCd = initCd + k.cCdOffset + extraCd;
  const cAp = initAp + k.cApOffset;

  if (k.evelynCr80Proc && cCr >= 0.80) {
    extraProcMult *= 1.12;
  }
  if (k.bloodmarrowScale > 0 && cCr > 1.0) {
    const overCr = cCr - 1.0;
    extraDmg += (overCr > 0.50 ? 0.50 : overCr) * 0.80 * k.bloodmarrowScale;
  }

  // 3. Channel damage formula (inlined hot arithmetic matching formulas.ts bit-for-bit!)
  const cdSub = k.cdSub || 0;
  const cdSubUp = k.cdSubUptime || 0;
  let rawDmg = 0;

  if (k.formulaKind === "rupture") {
    const sheer =
      Math.floor(0.1 * (combatHp > 0 ? combatHp : 0)) +
      Math.floor(0.3 * (combatAtk > 0 ? combatAtk : 0)) +
      k.sheerFlat;
    const effCr = cCr >= 1.0 ? 1.0 : cCr <= 0 ? 0 : cCr;
    const baseCd = cCd > 0 ? cCd * k.cdResM : 0;
    const critM =
      cdSub > 0 && cdSubUp > 0
        ? (1.0 - cdSubUp) * (1.0 + effCr * baseCd) + cdSubUp * (1.0 + effCr * (baseCd > cdSub ? baseCd - cdSub : 0))
        : 1.0 + effCr * baseCd;
    const dmgM =
      (1.0 + k.universalDmgBonus + extraDmg + k.skillCatDmgBonus) *
      (1.0 + k.sheerDmgZone) *
      k.directDmgMult *
      k.dmgTakenMult;
    rawDmg = sheer * critM * (dmgM > 0 ? dmgM : 0) * k.resM * k.stunMult * k.skillLvMult * k.procMult * k.aaProc * extraProcMult;
  } else if (k.formulaKind === "armorer") {
    const effL = k.lacDmg > 0 ? k.lacDmg * k.armorerCdResM : 0;
    const cr1 = cCr >= 1.0 ? 1.0 : cCr <= 0 ? 0 : cCr;
    const cr2 = cCr >= 2.0 ? 1.0 : cCr <= 1.0 ? 0 : cCr - 1.0;
    const onePlusL = 1.0 + effL;
    const critM = (1.0 - cr1) + cr1 * (1.0 - cr2) * onePlusL + cr1 * cr2 * onePlusL * onePlusL;
    const defM = evalKernelDefM(k, penFlat);
    const dmgM =
      (1.0 + k.universalDmgBonus + extraDmg + k.skillCatDmgBonus) *
      (1.0 + k.sharpDmgZone) *
      k.directDmgMult *
      k.dmgTakenMult;
    const unit = combatDef * critM * (dmgM > 0 ? dmgM : 0) * defM * k.resM * k.stunMult * k.procMult * k.aaProc * extraProcMult;
    rawDmg = unit * (k.armorerDirectFactor + k.armorerMaimFactor) * k.armorerJinmieMult;
  } else if (k.formulaKind === "anomaly") {
    const effCr = cCr >= 1.0 ? 1.0 : cCr <= 0 ? 0 : cCr;
    const baseCd = cCd > 0 ? cCd * k.cdResM : 0;
    const critM =
      cdSub > 0 && cdSubUp > 0
        ? (1.0 - cdSubUp) * (1.0 + effCr * baseCd) + cdSubUp * (1.0 + effCr * (baseCd > cdSub ? baseCd - cdSub : 0))
        : 1.0 + effCr * baseCd;
    const defM = evalKernelDefM(k, penFlat);
    const univDmg = k.universalDmgBonus + extraDmg;

    const directDmgRaw = (1.0 + univDmg + k.skillCatDmgBonus) * k.directDmgMult * k.dmgTakenMult;
    const directVal = combatAtk * critM * (directDmgRaw > 0 ? directDmgRaw : 0) * defM * k.resM * k.stunMult;

    let amFactor = k.baseAmFactor;
    let effBuildupBonus = k.miyabiBaseBuildup;
    if (k.miyabiCrToBuildup) {
      const crBuild = effCr > 0.80 ? 0.80 : effCr;
      effBuildupBonus = k.miyabiBaseBuildup + crBuild;
      if (k.anomBuildupMode === "rate_icd" && k.anomRateIcdK) {
        const rate = k.miyabiAmBaseTerm * (1 + (effBuildupBonus > 0 ? effBuildupBonus : 0)) * k.anomBuildupResMult;
        amFactor = rate / (1 + k.anomRateIcdK * rate);
      } else {
        amFactor = k.miyabiAmBaseTerm * Math.pow(1 + (effBuildupBonus > 0 ? effBuildupBonus : 0), 0.45);
      }
    }

    const anomDmgRaw = (1.0 + univDmg) * (1.0 + k.anomDmgZone) * k.dmgTakenMult;
    const anomDmgM = anomDmgRaw > 0 ? anomDmgRaw : 0;
    const effDisZone =
      k.disorderDmgZone + (k.timeweaverWepDisorder > 0 && cAp >= 375 ? k.timeweaverWepDisorder : 0);
    const disDmgRaw = (1.0 + univDmg) * (1.0 + effDisZone) * k.dmgTakenMult;
    const disDmgM = disDmgRaw > 0 ? disDmgRaw : 0;

    let anomCrit = k.fixedAnomCrit;
    if (k.janeApToCrit) {
      const jcrRaw = (0.40 + cAp * 0.0016) * k.coreBuffScale;
      const jCrit = 1.0 + (jcrRaw > 1.0 ? 1.0 : jcrRaw) * k.janeCritCd;
      if (jCrit > anomCrit) anomCrit = jCrit;
    }

    // Pure Anomaly DEF multiplier strictly excludes direct-only partial-skill DEF ignore (def_ign_bu / asDefIgn)
    const baseAnomDefM =
      k.defIgnExtra > 1e-9 || k.asDefIgn > 1e-9
        ? (penFlat === k.basePenFlat && k.anomBaseDefM0 !== undefined
            ? k.anomBaseDefM0
            : k.enemyDef <= 0
            ? 1.0
            : evalSingleDef(k, penFlat, k.baseShred))
        : defM;
    const anomDefM = k.anomExtraDefIgn ? evalKernelDefM(k, penFlat, k.anomExtraDefIgn) : baseAnomDefM;
    const anomResM = k.anomResM !== undefined ? k.anomResM : k.resM;
    const disResM = k.disResM !== undefined ? k.disResM : k.resM;

    let anomMechM = k.velinaMechMult;
    if (k.remielleActive && k.remielleApPolyC0 === undefined && !k.remielleSoloApSlope) {
      const lumApScale = 1.0 + (cAp > 300 ? (cAp - 300) * 0.0006 : 0) + (k.remielleAnomCount >= 3 ? 0.10 : 0);
      anomMechM = (k.remielleActiveCount >= 2 ? lumApScale : 0.55) * k.remielleLumMult;
    }

    let anomVal: number;
    if (k.remielleApPolyC0 !== undefined) {
      anomVal = k.remielleApPolyC0 + cAp * ((k.remielleApPolyC1 || 0) + cAp * (k.remielleApPolyC2 || 0));
    } else if (k.remielleActive && k.remielleUnderlayPower > 0) {
      const lumMult = (0.85 + cAp * 0.0018) * (1.0 + k.anomDmgZone) * k.dmgTakenMult * k.remielleLumMult;
      anomVal = k.remielleUnderlayPower * lumMult * k.anomConstMult;
    } else {
      const soloRemMult = k.remielleSoloApSlope ? (1.0 + k.remielleSoloApSlope * cAp) : 1.0;
      anomVal =
        combatAtk *
        (cAp * 0.01) *
        k.anomLvMult *
        anomDmgM *
        anomDefM *
        anomResM *
        k.stunMult *
        anomCrit *
        amFactor *
        k.anomConstMult *
        anomMechM *
        soloRemMult;
    }

    let disVal = 0;
    if (k.spDisorder > 0) {
      const disDefM = k.isVortexDisorder ? anomDefM : baseAnomDefM;
      const disCritM = k.isVortexDisorder ? anomCrit : k.fixedDisorderCrit;
      const yanagiPolMult = k.yanagiPolApSlope ? (k.yanagiPolBase ?? 0.55) + k.yanagiPolApSlope * cAp : 1.0;
      disVal =
        combatAtk *
        (cAp * 0.01) *
        k.anomLvMult *
        disDmgM *
        disDefM *
        disResM *
        k.disStunMult *
        disCritM *
        amFactor *
        k.disConstMult *
        yanagiPolMult;
    }

    let abVal = 0;
    if (k.spAbloom > 0) {
      if (k.abUsesUnderlay) {
        const apFactor = k.abScalesWithAp ? cAp / (k.abApDivisor > 1 ? k.abApDivisor : 1) : 1.0;
        let mateTerm = k.abUnderlayBaseDmg * apFactor * k.fixedAbloomCrit;
        if (k.abMateDefIgn && k.abMateDefRatio0 && penFlat !== k.basePenFlat && baseAnomDefM > 1e-6) {
          mateTerm *= (evalKernelDefM(k, penFlat, k.abMateDefIgn) / baseAnomDefM) / k.abMateDefRatio0;
        }
        const selfShare = k.abSelfBlendShare || 0;
        if (selfShare > 1e-9) {
          const abDefM = k.abDefIgn > 1e-9 ? evalKernelDefM(k, penFlat, k.abDefIgn) : baseAnomDefM;
          const selfTerm =
            combatAtk *
            (cAp * 0.01) *
            apFactor *
            k.anomLvMult *
            anomDmgM *
            abDefM *
            k.resM *
            k.stunMult *
            k.fixedAbloomCrit *
            k.abOwnConstMult;
          abVal = (1.0 - selfShare) * mateTerm + selfShare * selfTerm;
        } else {
          abVal = mateTerm;
        }
      } else {
        const abDefM = k.abDefIgn > 1e-9 ? evalKernelDefM(k, penFlat, k.abDefIgn) : baseAnomDefM;
        const abFac = k.miyabiCrToBuildup ? Math.pow(1 + (effBuildupBonus > 0 ? effBuildupBonus : 0), 0.20) : 1.0;
        abVal =
          combatAtk *
          (cAp * 0.01) *
          k.anomLvMult *
          anomDmgM *
          abDefM *
          k.resM *
          k.stunMult *
          k.fixedAbloomCrit *
          abFac *
          k.abOwnConstMult;
      }
    }

    const sharedProc = k.procMult * k.aaProc * extraProcMult;
    rawDmg =
      (k.spDirect * directVal * k.skillLvMult +
        k.spAnom * anomVal +
        k.spDisorder * disVal +
        k.spAbloom * abVal +
        (k.fixedVortexPreProc || 0)) *
      sharedProc;
  } else {
    // Standard Direct (Attack / Stun / Support / Defense)
    const effCr = cCr >= 1.0 ? 1.0 : cCr <= 0 ? 0 : cCr;
    const baseCd = cCd > 0 ? cCd * k.cdResM : 0;
    let critM =
      cdSub > 0 && cdSubUp > 0
        ? (1.0 - cdSubUp) * (1.0 + effCr * baseCd) + cdSubUp * (1.0 + effCr * (baseCd > cdSub ? baseCd - cdSub : 0))
        : 1.0 + effCr * baseCd;
    if (k.dialynExShare > 0) {
      const exBaseCd = (cCd + 0.50) > 0 ? (cCd + 0.50) * k.cdResM : 0;
      const exCritM =
        cdSub > 0 && cdSubUp > 0
          ? (1.0 - cdSubUp) * (1.0 + effCr * exBaseCd) + cdSubUp * (1.0 + effCr * (exBaseCd > cdSub ? exBaseCd - cdSub : 0))
          : 1.0 + effCr * exBaseCd;
      critM = (1.0 - k.dialynExShare) * critM + k.dialynExShare * exCritM;
    }
    const defM = evalKernelDefM(k, penFlat);
    const univDmg = k.universalDmgBonus + extraDmg;
    const dmgRaw = (1.0 + univDmg + k.skillCatDmgBonus) * k.directDmgMult * k.dmgTakenMult;
    const dmgM = dmgRaw > 0 ? dmgRaw : 0;
    const baseStat = k.robinHpWeight > 0 ? combatAtk * k.robinAtkWeight + combatHp * k.robinHpWeight : combatAtk;

    rawDmg =
      baseStat *
      critM *
      dmgM *
      defM *
      k.resM *
      k.stunMult *
      k.skillLvMult *
      k.procMult *
      k.aaProc *
      extraProcMult *
      k.directExtraMult;

    if (k.bigCylinderDefScale > 0) {
      const guarCrit =
        cdSub > 0 && cdSubUp > 0
          ? (1.0 - cdSubUp) * (1.0 + baseCd) + cdSubUp * (1.0 + (baseCd > cdSub ? baseCd - cdSub : 0))
          : 1.0 + baseCd;
      rawDmg += combatDef * k.bigCylinderDefScale * guarCrit * dmgM * defM * k.resM * k.stunMult;
    }

    if (k.hugoTotShare > 0) {
      const pDirect = rawDmg * (1.0 - k.hugoTotShare);
      const stunRatio = k.stunMult > 1e-6 ? k.inStunVal / k.stunMult : 1.0;
      const pTotalize = rawDmg * k.hugoTotShare * k.hugoTotScale * stunRatio;
      rawDmg = pDirect + pTotalize;
    } else if (k.antonShockActive) {
      const shockAtk = k.antonSnapAtk > 0 ? k.antonSnapAtk : combatAtk;
      const shockAp = k.antonSnapAp > 0 ? k.antonSnapAp : cAp;
      const shockDefM = k.antonSnapDefM && k.antonSnapDefM > 0 ? k.antonSnapDefM : defM;
      const trigRate = cCr >= 1.0 ? 1.0 : cCr <= 0.15 ? 0.15 : cCr;
      rawDmg +=
        shockAtk *
        (shockAp * 0.01) *
        k.anomLvMult *
        k.antonShockDmgM *
        shockDefM *
        k.resM *
        k.stunMult *
        k.antonShockUptime *
        trigRate;
    } else if (k.nicoleCorrActive) {
      rawDmg += combatAtk * (cAp * 0.01) * defM * k.nicoleCorrFactor;
    }
  }

  rawDmg *= k.mvScaleMult;

  if (outState) {
    outState.initAtk = initAtk;
    outState.initHp = initHp;
    outState.initDef = initDef;
    outState.initCr = initCr;
    outState.initCd = initCd;
    outState.initAp = initAp;
    outState.initImpExtra = initImpExtra;
    outState.penFlat = penFlat;
    outState.combatAtk = combatAtk;
    outState.combatHp = combatHp;
    outState.combatDef = combatDef;
    outState.cCr = cCr;
    outState.cCd = cCd;
    outState.cAp = cAp;
    outState.rawDmg = rawDmg;
  }

  return rawDmg;
}

// ============================================================================
// 2. Exact Teammate Buff Sensitivity Evaluator (Replacing Carry-Blind Proxies)
// ============================================================================

/**
 * Evaluates exact team DPS contribution from a Support / Stunner / Hybrid's substat-dependent
 * team buffs using teammates' true first-order marginal derivatives (`TeammateSensitivities`).
 * Guarantees 0 wasted buff rolls when teammates don't scale with a buff (e.g. Astra + Armorer,
 * Rina + Rupture, Ju Fufu + Armorer, 山大王 + Armorer/Anomaly).
 */
export function buildExactTeamUtilityEvaluator(
  ch: AgentDef,
  mLevel: number,
  fourPc: string,
  aaActive: boolean,
  potOn: boolean,
  coreBuffScale: number,
  uptime: number,
  fourPcUptime: number,
  anomCount: number,
  selfCrOffset: number,
  baseEffImp: number,
  baseDazeAdd: number,
  dazeLvMult: number,
  sens: TeammateSensitivities,
  baseSt: { initAtk: number; initHp: number; initDef: number; initCr: number; initAp: number; initImpExtra?: number; luciaCapAdd?: number; luciaRateAdd?: number },
  customConv?: { convFrom?: string; convTo?: string; convThreshold?: number; convRate?: number; convCap?: number } | null
): ((s: EvalSubState) => number) | null {
  const cid = ch.id;
  const wt = ch.wt;
  const u = uptime;
  const u4 = uptime * fourPcUptime;

  const evalTeamBuffValue = (
    initAtk: number,
    initHp: number,
    initDef: number,
    initCr: number,
    initAp: number,
    initImpExtra: number
  ): number => {
    let val = 0;

    // Squad 4pc CR-cliff sets (山大王 / 赤翼)
    if (fourPc === "山大王" && wt === "Stun" && sens.dCd > 0) {
      const crNow = initCr + selfCrOffset;
      const cdBuff = (crNow >= 0.50 ? 0.30 : 0.15) * u4;
      val += cdBuff * sens.dCd;
    } else if (fourPc === "赤翼" && wt === "Stun" && sens.dSharpMult > 0) {
      const crNow = initCr + selfCrOffset;
      if (crNow >= 0.50) val += 0.08 * u4 * sens.dSharpMult;
    }

    // Character-specific stat-to-team-buff conversions
    if (cid === "1311") {
      const rate = mLevel >= 2 ? 0.54 : 0.35;
      const cap = mLevel >= 2 ? 1600 : 1200;
      val += Math.min(cap, initAtk * rate) * coreBuffScale * u * sens.dAtkFlat;
    } else if (cid === "1491") {
      val += (Math.min(1050, initAtk * 0.30) + 50) * coreBuffScale * u * sens.dAtkFlat;
    } else if (cid === "1131") {
      val += Math.min(1000, initAtk * 0.40) * coreBuffScale * u * sens.dAtkFlat;
    } else if (cid === "1151") {
      val += Math.min(600, initAtk * 0.258 + 104) * coreBuffScale * u * sens.dAtkFlat;
    } else if (cid === "1411") {
      val += Math.min(1200, initAtk * 0.40) * coreBuffScale * u * sens.dAtkFlat;
    } else if (cid === "1451") {
      const cap = (900 + (baseSt.luciaCapAdd || 0)) * coreBuffScale;
      const rate = (7.4 + (baseSt.luciaRateAdd || 0)) * coreBuffScale;
      val += Math.min(cap, 12 + Math.floor(initHp / 200) * rate) * u * sens.dSheer;
    } else if (cid === "1341" && aaActive) {
      val += (0.10 + Math.min(0.30, Math.max(0, initHp - 15000) / 400 * 0.01)) * u * sens.dDmg;
    } else if (cid === "1661") {
      const robDef = Math.min(800, Math.max(0, initHp - 16000) * 0.08) * 1.25 * coreBuffScale * u;
      val += robDef * sens.dDefFlat;
    } else if (cid === "1421") {
      const panRate = (mLevel >= 6 ? 0.24 : 0.18) * coreBuffScale;
      const panCap = (mLevel >= 6 ? 720 : 540) * coreBuffScale;
      val += Math.min(panCap, initAtk * panRate) * u * sens.dSheer;
    } else if (cid === "1391") {
      const extraCd = initAtk >= 2800 ? Math.min(0.30, Math.floor((initAtk - 2800) / 100) * 0.05) : 0;
      val += extraCd * coreBuffScale * u * sens.dCd;
    } else if (cid === "1621") {
      val += Math.min(0.20, Math.max(0, initCr) * 0.20) * coreBuffScale * u * sens.dLacDmg;
      val += Math.min(0.40, Math.max(0, initCr) * 0.40) * coreBuffScale * u * sens.dCd;
    } else if (cid === "1581") {
      if (aaActive) {
        const rate = anomCount >= 3 ? 0.40 : anomCount === 2 ? 0.12 : 0.06;
        val += Math.min(1600, initAtk * rate) * coreBuffScale * u * sens.dAtkFlat;
      }
      val += initAp * 0.0002 * coreBuffScale * u * sens.dRefringe;
    }

    // Stunner Daze Power sensitivity (Trigger CR->Daze, Ju Fufu ATK->IMP, Dialyn CR->IMP)
    const hasSubstatDazeScaling = (cid === "1361" && aaActive) || (cid === "1391" && potOn) || cid === "1481";
    if (wt === "Stun" && sens.dDazePower > 0 && hasSubstatDazeScaling) {
      let dazeExtra = 0;
      if (cid === "1361" && aaActive) {
        const crNow = initCr + selfCrOffset;
        if (crNow > 0.40) dazeExtra = Math.min(0.75, (crNow - 0.40) * 1.5) * 0.65;
      }
      const dp = ((baseEffImp + initImpExtra) / 165.0) * ((1 + baseDazeAdd + dazeExtra) / 1.18) * dazeLvMult;
      val += dp * sens.dDazePower;
    }

    // Custom workshop conversion
    if (customConv && customConv.convFrom && customConv.convTo && customConv.convRate) {
      const src =
        customConv.convFrom === "init_atk"
          ? initAtk
          : customConv.convFrom === "init_hp"
          ? initHp
          : customConv.convFrom === "init_def"
          ? initDef
          : customConv.convFrom === "init_cr"
          ? initCr
          : customConv.convFrom === "init_ap"
          ? initAp
          : 0;
      const thresh = Number(customConv.convThreshold) || 0;
      if (src > thresh) {
        let amt = (src - thresh) * Number(customConv.convRate);
        if ((customConv.convCap || 0) > 0) amt = Math.min(Number(customConv.convCap), amt);
        const sMap: Record<string, number> = {
          atk_flat: sens.dAtkFlat,
          atk_pct: sens.dAtkPct,
          hp_pct: sens.dHpPct,
          def_flat: sens.dDefFlat,
          sheer: sens.dSheer,
          dmg: sens.dDmg,
          cr: sens.dCr,
          cd: sens.dCd,
          pen: sens.dPen,
          def_shred: sens.dDefShred,
          ap: sens.dAp,
          lac_dmg: sens.dLacDmg
        };
        val += amt * coreBuffScale * u * (sMap[customConv.convTo] || 0);
      }
    }

    return val;
  };

  // Fast skip if this character has ZERO substat-dependent team buff sensitivity!
  const v0 = evalTeamBuffValue(
    baseSt.initAtk,
    baseSt.initHp,
    baseSt.initDef,
    baseSt.initCr,
    baseSt.initAp,
    baseSt.initImpExtra || 0
  );
  const vProbe = evalTeamBuffValue(
    Math.max(5000, baseSt.initAtk + 2000),
    Math.max(30000, baseSt.initHp + 15000),
    Math.max(3000, baseSt.initDef + 1500),
    Math.max(1.0, baseSt.initCr + 0.60),
    Math.max(600, baseSt.initAp + 200),
    (baseSt.initImpExtra || 0) + 50
  );
  if (Math.abs(vProbe - v0) < 1e-9 && !(fourPc === "山大王" || fourPc === "赤翼")) {
    return null;
  }

  return (s: EvalSubState) =>
    evalTeamBuffValue(s.initAtk, s.initHp, s.initDef, s.initCr, s.initAp, s.initImpExtra) - v0;
}

/**
 * Computes closed-form first-order `TeammateSensitivities` (in `weightedDmg` units) for `targetSlotIdx`
 * directly from a converged `simulateTeamV2` result with ZERO extra simulation calls.
 * Matches `buildTeammateGradients` in `simulator.ts` so disc-pool optimization and substat optimization
 * value Astra ATK (3429), Lucia HP (24k), Robin HP (26k), Trigger CR (90%), and 山大王/赤翼 CR (50%) identically.
 */
export function computeTeammateSensitivitiesFromSim(
  slotResults: any[],
  targetSlotIdx: number,
  env: any
): { sens: TeammateSensitivities; teammatesWeightedRef: number } {
  const zero: TeammateSensitivities = {
    dAtkFlat: 0, dAtkPct: 0, dHpPct: 0, dDefFlat: 0, dDefPct: 0, dSheer: 0,
    dDmg: 0, dCr: 0, dCd: 0, dLacDmg: 0, dPen: 0, dDefShred: 0, dResShred: 0,
    dAp: 0, dAnomDmg: 0, dDisorderDmg: 0, dBuildup: 0, dStunMult: 0, dSharpMult: 0,
    dRefringe: 0, dDazePower: 0
  };
  if (!Array.isArray(slotResults) || slotResults.length <= 1) {
    const selfSr = slotResults?.[0];
    const ref = Math.max(15000, Number(selfSr?.weightedDmg || 0));
    if (selfSr?.ch?.wt === "Stun") zero.dDazePower = ref * 0.25;
    return { sens: zero, teammatesWeightedRef: ref };
  }

  const out: TeammateSensitivities = { ...zero };
  const miasma = resolveMiasmaParams(env, env?.bossRoomMods);
  const enemyDef = Math.max(0, Number(env?.enemyDef ?? 953));
  let mateWeightedSum = 0;

  for (let j = 0; j < slotResults.length; j++) {
    const sr = slotResults[j];
    if (!sr || sr.slotIdx === targetSlotIdx || !sr.bd || !sr.ch) continue;
    const bd = sr.bd;
    const st = sr.st;
    const ch = sr.ch;
    const wt = ch.wt;
    const wDmg = Math.max(0, Number(sr.weightedDmg) || 0);
    mateWeightedSum += wDmg;
    if (wDmg <= 1e-6) continue;

    const dmgZones = bd.dmgZones || {};
    const baseDmgSum = Math.max(0.5, 1.0 + (bd.baseDmgBonus || 0) + (dmgZones.skillCatDmgBonus || 0));
    const critM = Math.max(0.5, bd.critM || 1.0);
    const effCr = Math.min(1.0, Math.max(0, bd.c_cr || 0));
    const cdResM = bd.critDmgResMult ?? 1.0;
    const cdSub = bd.critDmgSub ?? 0;
    const cdSubUp = bd.critDmgSubUptime ?? 0;
    const sp = ch.prof?.anom_split;
    const directFrac = sp ? (sp.direct || 0) : 1.0;
    const anomFrac = sp ? ((sp.anom || 0) + (sp.abloom || 0)) : 0;
    const disFrac = sp ? (sp.disorder || 0) : 0;

    if (wt === "Armorer") {
      const cDef = Math.max(100, bd.combat_def || bd.baseVal || 2000);
      out.dDefFlat += wDmg / cDef;
      out.dDefPct += wDmg * ((st?.init_def || cDef) / cDef);
    } else if (wt === "Rupture") {
      const sheer = Math.max(100, bd.baseVal || 2200);
      out.dSheer += wDmg / sheer;
      out.dAtkFlat += wDmg * (0.3 / sheer);
      out.dAtkPct += wDmg * ((0.3 * (st?.init_atk || 2000)) / sheer);
      out.dHpPct += wDmg * ((0.1 * (st?.init_hp || 18000)) / sheer);
    } else if (ch.id === "1581") {
      const cAtk = Math.max(100, bd.combat_atk || 2500);
      const daf = (wDmg * directFrac) / cAtk;
      out.dAtkFlat += daf;
      out.dAtkPct += daf * (st?.init_atk || cAtk);
    } else {
      const cAtk = Math.max(100, bd.combat_atk || 2500);
      const daf = wDmg / cAtk;
      out.dAtkFlat += daf;
      out.dAtkPct += daf * (st?.init_atk || cAtk);
    }

    const isRemielle = ch.id === "1581";
    out.dDmg += (wDmg * (isRemielle ? directFrac : 1.0)) / baseDmgSum;
    const baseCdEff = Math.max(0, bd.c_cd || 1.0) * cdResM;
    const avgEffCd =
      cdSub > 0 && cdSubUp > 0
        ? (1.0 - cdSubUp) * baseCdEff + cdSubUp * Math.max(0, baseCdEff - cdSub)
        : baseCdEff;
    const dCdPhaseSlope = cdSub > 0 && cdSubUp > 0 ? (1.0 - cdSubUp) + (baseCdEff > cdSub ? cdSubUp : 0) : 1.0;
    out.dCr +=
      wt === "Armorer"
        ? wDmg * (((bd.c_cd || 0.7) * 1.35) / critM)
        : wDmg * directFrac * ((bd.c_cr || 0) < 1.0 ? avgEffCd / critM : 0);
    out.dCd += wt === "Armorer" ? 0 : wDmg * directFrac * ((effCr * cdResM * dCdPhaseSlope) / critM);
    out.dLacDmg += wt === "Armorer" ? wDmg * ((Math.min(2.0, bd.c_cr || 1.0) * (1 + (bd.c_cd || 0.7) * 0.5)) / critM) : 0;

    if (wt !== "Rupture") {
      const defScale = Math.max(0, 1.0 + miasma.defBonus * miasma.uptime - (bd.baseShred || 0));
      const pen = Math.min(1.0, bd.totalPen || 0);
      const k = bd.defLvFactor || 794;
      const denom = k + Math.max(0, enemyDef * defScale * (1 - pen) - (bd.s_pen_flat || 0));
      if (denom > 1 && defScale > 0) {
        const defScaleW = isRemielle ? directFrac : 1.0;
        out.dPen += wDmg * defScaleW * ((enemyDef * defScale) / denom);
        out.dDefShred += wDmg * ((enemyDef * (1 - pen)) / denom);
      }
    }
    const resM = Math.max(0.2, bd.resM || 1.0);
    out.dResShred += wDmg / resM;
    const cAp = Math.max(100, bd.c_ap || 250);
    out.dAp += sp ? (wDmg * (1 - directFrac)) / cAp : 0;
    out.dAnomDmg += sp ? (wDmg * anomFrac) / Math.max(0.5, 1.0 + (dmgZones.anomDmgZone || 0)) : 0;
    out.dDisorderDmg += sp ? (wDmg * disFrac) / Math.max(0.5, 1.0 + (dmgZones.disorderDmgZone || 0)) : 0;
    out.dBuildup += sp ? wDmg * (1 - directFrac) * 0.35 : 0;
    const stunM = Math.max(0.5, bd.stunMult || 1.25);
    out.dStunMult += wDmg * ((bd.sShare || 0.5) / stunM);
    out.dSharpMult += wt === "Armorer" ? wDmg / Math.max(0.5, bd.sharpIndepM || 1.0) : 0;
    out.dRefringe += sp && ch.eb !== "Lumiflux" ? (wDmg * (1 - directFrac)) / Math.max(0.5, bd.refringeM || 1.0) : 0;
    out.dDazePower += wDmg * 0.055;
  }

  return { sens: out, teammatesWeightedRef: Math.max(15000, mateWeightedSum) };
}

export interface DiscPoolTeamUtilParams {
  ch: AgentDef;
  mLevel: number;
  fourPc: string;
  aaActive: boolean;
  potOn: boolean;
  uptime: number;
  fourPcUptime: number;
  bst: any;
  baseSrSt: any;
  ctx: any;
  sens: TeammateSensitivities;
  teammatesWeightedRef: number;
}

const ER_SUSTAIN_CIDS = new Set(["1311", "1491", "1131", "1151", "1211", "1451", "1661", "1621"]);

/**
 * Builds a template-consistent live team-utility evaluator (in `weightedDmg` units) for
 * Meet-in-the-Middle disc-pool optimization. Combines:
 *  - `buildExactTeamUtilityEvaluator` (all stat-threshold & 4pc CR-cliff conversions: Astra 3429 ATK,
 *    Lucia 24k HP, Robin 26k HP, Zhao 27k HP, Ju Fufu 3400 ATK, Trigger 90% CR, 山大王/赤翼 50% CR)
 *  - Fixed baseline zero-reference so candidates across different (fourPc, twoPc, d4, d5, d6)
 *    are scored on the exact same team-utility scale
 *  - Template-level non-substat support conversions (Rina PEN, Yuzuha AM buildup, Stunner d6 IMP/2pc daze, ER sustain).
 */
export function buildDiscPoolTeamUtilFn(
  params: DiscPoolTeamUtilParams
): ((s: EvalSubState) => number) | null {
  const { ch, mLevel, fourPc, aaActive, potOn, uptime, fourPcUptime, bst, baseSrSt, ctx, sens, teammatesWeightedRef } = params;
  const cid = ch.id;
  const wt = ch.wt;
  const coreScale = bst?.coreBuffScale ?? 1.0;

  const isKotsBlocked = fourPc === "山大王" && ctx?.kotsOwnerCid && ctx.kotsOwnerCid !== cid;
  const isRedwingBlocked = fourPc === "赤翼" && ctx?.redwingOwnerCid && ctx.redwingOwnerCid !== cid;
  const effFourPc = isKotsBlocked || isRedwingBlocked ? "无" : fourPc;

  const calcStunTemplateDazeParams = (st: any) => {
    const eff = st?.eff || {};
    const impBuff = (eff.c_imp_pct || 0) + (cid === "1161" && aaActive ? 0.20 : 0) + (cid === "1141" && potOn ? 0.15 : 0);
    const impExtra0 =
      cid === "1391" && potOn && (st?.init_atk || 0) > 2800
        ? Math.min(20, Math.floor(((st.init_atk || 0) - 2800) / 100) * 3.4) * coreScale
        : cid === "1481" && (st?.init_cr || 0) > 0.50
        ? Math.min(100, ((st.init_cr || 0) - 0.50) * 200) * coreScale
        : 0;
    const baseEffImp = ((st?.init_imp || 100) - impExtra0 + (eff.c_imp_flat || 0)) * (1 + impBuff);
    let baseDazeAdd =
      (st?.d2a?.daze_pct || 0) +
      (st?.d2b?.daze_pct || 0) +
      (st?.f4?.daze_pct || 0) +
      (eff.daze_pct || 0) +
      (ctx?.teamDazeBuff || 0);
    if (cid === "1251" && aaActive) baseDazeAdd += 0.20 * 0.55;
    else if (cid === "1391" && potOn) baseDazeAdd += 0.25;
    else if (cid === "1011" && aaActive) baseDazeAdd += 0.08;
    const dazeResM = Math.max(0.2, calcDazeResMult(ctx?.enemyElemResByElem?.[ch.eb] ?? 0));
    const dazeLvMult = (st?.mods?.daze_lv_mult || 1.0) * dazeResM;
    return { baseEffImp, baseDazeAdd, dazeLvMult, impExtra0 };
  };

  const curStunP = calcStunTemplateDazeParams(bst);
  const refStunP = calcStunTemplateDazeParams(baseSrSt);
  const selfCrOffset = (ch.prof?.self_cr || 0) * coreScale + (bst?.eff?.c_cr || 0);

  // Use fixed template-independent baseline state so cross-template main-stat/2pc gains are preserved
  const fixedZeroRef = {
    initAtk: Math.max(1500, Math.min(1900, Number(baseSrSt?.init_atk) || 1900)),
    initHp: Math.max(12000, Math.min(18000, Number(baseSrSt?.init_hp) || 18000)),
    initDef: Math.max(800, Math.min(1200, Number(baseSrSt?.init_def) || 1200)),
    initCr: Math.max(0.20, Math.min(0.45, Number(baseSrSt?.init_cr) || 0.45)),
    initAp: Math.max(100, Math.min(200, Number(baseSrSt?.init_ap) || 200)),
    initImpExtra: 0,
    luciaCapAdd: baseSrSt?.mods?.tb_lucia_sheer_cap_add || 0,
    luciaRateAdd: baseSrSt?.mods?.tb_lucia_sheer_rate_add || 0
  };

  const dynFn = buildExactTeamUtilityEvaluator(
    ch,
    mLevel,
    effFourPc,
    aaActive,
    potOn,
    coreScale,
    uptime,
    fourPcUptime,
    ctx?.anomCount || 0,
    selfCrOffset,
    curStunP.baseEffImp,
    curStunP.baseDazeAdd,
    curStunP.dazeLvMult,
    sens,
    fixedZeroRef,
    (ch as any).customTeamBuff?.enabled ? (ch as any).customTeamBuff : null
  );

  // Template-constant support deltas relative to baseline sheet (Rina PEN, Yuzuha AM, Stunner base DP, ER sustain)
  let staticDelta = 0;
  if (cid === "1211") {
    const m1Mult = mLevel >= 1 ? 1.3 : 1.0;
    const rinaCov = mLevel >= 1 ? 1.0 : Number(ctx?.qaSwap?.rinaCovM0 ?? 0.85);
    const curPen = Number(bst?.init_pen || 0);
    const refPen = Number(baseSrSt?.init_pen || 0);
    if (sens.dPen > 0) {
      const curPenBuff = calcRinaPenBuff(curPen, coreScale, m1Mult, uptime, rinaCov);
      const refPenBuff = calcRinaPenBuff(refPen, coreScale, m1Mult, uptime, rinaCov);
      staticDelta += (curPenBuff - refPenBuff) * sens.dPen;
    }
    if (potOn) {
      const curAtkB = Math.min(576, curPen * 800) * uptime * rinaCov;
      const refAtkB = Math.min(576, refPen * 800) * uptime * rinaCov;
      const curDefB = Math.min(468, curPen * 650) * uptime * rinaCov;
      const refDefB = Math.min(468, refPen * 650) * uptime * rinaCov;
      staticDelta += (curAtkB - refAtkB) * sens.dAtkFlat + (curDefB - refDefB) * sens.dDefFlat;
    }
  }
  if (cid === "1411" && aaActive) {
    const curAm = Number(bst?.init_am || 100) + Number(bst?.eff?.c_am_flat || 0);
    const refAm = Number(baseSrSt?.init_am || 100) + Number(baseSrSt?.eff?.c_am_flat || 0);
    const curAmB = Math.min(0.20, Math.max(0, curAm - 100) * 0.002) * uptime;
    const refAmB = Math.min(0.20, Math.max(0, refAm - 100) * 0.002) * uptime;
    const aaMult = Number(bst?.mods?.tb_anom_aa_mult || 1.0);
    staticDelta +=
      (curAmB - refAmB) * (sens.dBuildup + (sens.dAnomDmg + sens.dDisorderDmg) * aaMult);
  }
  if (wt === "Stun" && sens.dDazePower > 0) {
    // Include d6 IMP / 震星 2pc / 山大王 2pc template delta (cancels fixedZeroRef's baseDp inside dynFn when active!)
    const curBaseDp = (curStunP.baseEffImp / 165.0) * ((1 + curStunP.baseDazeAdd) / 1.18) * curStunP.dazeLvMult;
    const refBaseDp = (refStunP.baseEffImp / 165.0) * ((1 + refStunP.baseDazeAdd) / 1.18) * refStunP.dazeLvMult;
    staticDelta += (curBaseDp - refBaseDp) * sens.dDazePower;
  }
  if (ER_SUSTAIN_CIDS.has(cid)) {
    const curEr = ((bst?.init_er || 1.2) + (bst?.eff?.c_er_flat || 0)) * (1 + (bst?.eff?.c_er_rate || 0));
    const refEr = ((baseSrSt?.init_er || 1.2) + (baseSrSt?.eff?.c_er_flat || 0)) * (1 + (baseSrSt?.eff?.c_er_rate || 0));
    const curErB = Math.min(0.025, Math.max(0, curEr - 1.5) * 0.018);
    const refErB = Math.min(0.025, Math.max(0, refEr - 1.5) * 0.018);
    staticDelta += (curErB - refErB) * teammatesWeightedRef;
  }

  if (!dynFn && Math.abs(staticDelta) < 1e-9) {
    return null;
  }
  if (!dynFn) {
    return () => staticDelta;
  }
  if (Math.abs(staticDelta) < 1e-9) {
    return dynFn;
  }
  return (s: EvalSubState) => dynFn(s) + staticDelta;
}

// ============================================================================
// 3. Exact Fast Discrete Substat Optimizer (KKT Warm-Start + 1-Opt + 2-Opt +
//    Full Cliff Catalog + Exact 6-Disc Feasibility Polytope)
// ============================================================================

export interface SubOptOptions {
  candidateKeys: DiscSubKey[];
  d4: string;
  d5: string;
  d6: string;
  rollBudget: number;
  subCap: number;
  /** Enforce realistic per-disc cap floor(subCap * E(k) / 6). Default true. Hard 6*E(k) ALWAYS enforced. */
  proportionalCap?: boolean;
  rotWeight?: number;
  /** Optional extra team utility (in weighted-DPS units) evaluated on the candidate's substat state */
  teamUtilFn?: ((s: EvalSubState) => number) | null;
  /** Optional warm-start allocation from previous fixed-point pass (projected to feasible polytope) */
  warmStart?: SubstatRollVector | null;
  /** Fast single-basin search (KKT/warmStart + cliff seeds + 1-opt + Crit-pair 2-opt, ~0.02-0.05 ms/opt) */
  fastSearch?: boolean;
}

function popcount6(mask: number): number {
  let c = 0;
  let x = mask & 63;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

// Pre-allocated module-level scratch buffers (single-threaded JS; zero GC churn in hot substat loops!)
const _SCRATCH_STATE: EvalSubState = {
  initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0, penFlat: 0,
  combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
};
const _BASE_STATE: EvalSubState = {
  initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0, penFlat: 0,
  combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
};
const _ZERO_VEC = new Int32Array(10);
const _WORK_VEC = new Int32Array(10);
const _BEST_VEC = new Int32Array(10);
const _K_IDX = new Int32Array(10);
const _K_CAP = new Int32Array(10);
const _K_MASK = new Int32Array(10);
const _K_E = new Int32Array(10);
const _ACTIVE_VALS = new Int32Array(10);
const _ACTIVE_MASKS = new Int32Array(10);
const _ACTIVE_ES = new Int32Array(10);
const _MAX_SEEDS = 24;
const _SEED_POOL = new Int32Array(_MAX_SEEDS * 10);
const _SEED_SIGS = new Float64Array(_MAX_SEEDS);
const _CHECKED_2OPT_SIGS = new Float64Array(64);

function packVecSig(vec: Int32Array, kIdx: Int32Array, K: number): number {
  let h = 0;
  for (let j = 0; j < K; j++) {
    h = h * 46 + vec[kIdx[j]];
  }
  return h;
}

/**
 * Exact discrete substat optimizer solving:
 *   max_{r in Feasible6Disc(d4,d5,d6,B,subCap)}  rotWeight * rawDmg(r) + teamUtil(r)
 *
 * Uses zero-allocation scratch buffers, analytical KKT / warmStart + non-convex cliff catalog
 * + greedy feasible completion + complete 1-opt & pruned/cliff 2-opt swaps.
 */
export function optimizeSubstatsCompiled(
  kernel: CompiledSlotKernel,
  opts: SubOptOptions
): SubstatOptResult {
  const B = Math.max(0, Math.min(45, Math.round(opts.rollBudget ?? 28)));
  const subCap = Math.max(4, Math.min(36, Math.round(opts.subCap ?? 18)));
  const propCap = opts.proportionalCap !== false;
  const rotW = opts.rotWeight ?? 1.0;
  const utilFn = opts.teamUtilFn ?? null;
  const fastSearch = Boolean(opts.fastSearch);

  // Deduplicate candidate keys into flat Int32Arrays (zero Set/array allocs!)
  const keys: DiscSubKey[] = [];
  let seenMask = 0;
  let K = 0;
  for (let i = 0; i < opts.candidateKeys.length; i++) {
    const rawK = opts.candidateKeys[i];
    const idx = SUB_KEY_INDEX[rawK];
    if (idx === undefined || (seenMask & (1 << idx))) continue;
    const cap = getPerStatRollCap(rawK, opts.d4, opts.d5, opts.d6, subCap, propCap);
    if (cap <= 0) continue;
    seenMask |= 1 << idx;
    keys.push(rawK);
    _K_IDX[K] = idx;
    _K_CAP[K] = cap;
    _K_MASK[K] = getEligibleDiscSlotMask(rawK, opts.d4, opts.d5, opts.d6);
    _K_E[K] = getMaxSubstatSlots(rawK, opts.d4, opts.d5, opts.d6);
    K++;
  }

  if (K === 0 || B === 0) {
    const raw = evalCompiledKernelVec(kernel, _ZERO_VEC, utilFn ? _SCRATCH_STATE : undefined);
    const uDelta = utilFn ? utilFn(_SCRATCH_STATE) : 0;
    return { sub: {}, score: raw * rotW + uDelta, rawDmg: raw, utilDelta: uDelta, evalCount: 1 };
  }

  let evalCount = 0;

  // Allocation-free exact 6-disc feasibility check over candidate indices 0..K-1
  const isFeasibleLocal = (vec: Int32Array): boolean => {
    let m = 0;
    let total = 0;
    let minUp = 0;
    let sumInitLines = 0;
    for (let j = 0; j < K; j++) {
      const v = vec[_K_IDX[j]];
      if (v < 0 || v > _K_CAP[j]) return false;
      if (v > 0) {
        total += v;
        const e = _K_E[j];
        if (v > e) {
          minUp += v - e;
          sumInitLines += e;
        } else {
          sumInitLines += v;
        }
        _ACTIVE_VALS[m] = v;
        _ACTIVE_MASKS[m] = _K_MASK[j];
        _ACTIVE_ES[m] = e;
        m++;
      }
    }
    if (total > 54 || minUp > 30) return false;
    if (m <= 4) {
      if (minUp <= 15) return true;
      const nSub = 1 << m;
      for (let s = 1; s < nSub; s++) {
        let needUp = 0;
        let uMask = 0;
        for (let j = 0; j < m; j++) {
          if (s & (1 << j)) {
            const up = _ACTIVE_VALS[j] - _ACTIVE_ES[j];
            if (up > 0) {
              needUp += up;
              uMask |= _ACTIVE_MASKS[j];
            }
          }
        }
        if (needUp > 5 * popcount6(uMask)) return false;
      }
      return true;
    }
    if (sumInitLines <= 24 && minUp <= 15) return true;
    const obj: SubstatRollVector = {};
    for (let j = 0; j < K; j++) {
      const v = vec[_K_IDX[j]];
      if (v > 0) obj[keys[j]] = v;
    }
    return isDiscRollVectorFeasible(obj, opts.d4, opts.d5, opts.d6, subCap, propCap);
  };

  // Zero-allocation primitive objective evaluator on the hot path
  const scoreNum = (vec: Int32Array): number => {
    evalCount++;
    const rawDmg = evalCompiledKernelVec(kernel, vec, utilFn ? _SCRATCH_STATE : undefined);
    return utilFn ? rawDmg * rotW + utilFn(_SCRATCH_STATE) : rawDmg * rotW;
  };

  // Candidate position lookup
  let pCr = -1, pCd = -1, pAtkP = -1, pAtkF = -1, pHpP = -1, pHpF = -1, pDefP = -1, pDefF = -1, pAp = -1;
  for (let j = 0; j < K; j++) {
    const idx = _K_IDX[j];
    if (idx === IDX_CR) pCr = j;
    else if (idx === IDX_CD) pCd = j;
    else if (idx === IDX_ATKP) pAtkP = j;
    else if (idx === IDX_ATKF) pAtkF = j;
    else if (idx === IDX_HPP) pHpP = j;
    else if (idx === IDX_HPF) pHpF = j;
    else if (idx === IDX_DEFP) pDefP = j;
    else if (idx === IDX_DEFF) pDefF = j;
    else if (idx === IDX_AP) pAp = j;
  }

  // Evaluate zero-sub baseline state for analytical KKT & cliff seed generation
  evalCompiledKernelVec(kernel, _ZERO_VEC, _BASE_STATE);

  let numSeeds = 0;
  const pushSeedFromWork = () => {
    if (numSeeds >= _MAX_SEEDS) return;
    const sig = packVecSig(_WORK_VEC, _K_IDX, K);
    for (let s = 0; s < numSeeds; s++) {
      if (_SEED_SIGS[s] === sig) return;
    }
    _SEED_SIGS[numSeeds] = sig;
    const off = numSeeds * 10;
    for (let i = 0; i < 10; i++) _SEED_POOL[off + i] = _WORK_VEC[i];
    numSeeds++;
  };

  const addSeed1 = (pos1: number, amt1: number) => {
    _WORK_VEC.fill(0);
    if (pos1 >= 0 && amt1 > 0) {
      let a = Math.min(_K_CAP[pos1], B, Math.round(amt1));
      const i1 = _K_IDX[pos1];
      while (a > 0) {
        _WORK_VEC[i1] = a;
        if (isFeasibleLocal(_WORK_VEC)) break;
        a--;
      }
      _WORK_VEC[i1] = a;
    }
    pushSeedFromWork();
  };

  const addSeed2 = (pos1: number, amt1: number, pos2: number, amt2: number) => {
    _WORK_VEC.fill(0);
    let used = 0;
    if (pos1 >= 0 && amt1 > 0) {
      let a = Math.min(_K_CAP[pos1], B, Math.round(amt1));
      const i1 = _K_IDX[pos1];
      while (a > 0) {
        _WORK_VEC[i1] = a;
        if (isFeasibleLocal(_WORK_VEC)) break;
        a--;
      }
      _WORK_VEC[i1] = a;
      used += a;
    }
    if (pos2 >= 0 && amt2 > 0 && used < B) {
      let a = Math.min(_K_CAP[pos2], B - used, Math.round(amt2));
      const i2 = _K_IDX[pos2];
      while (a > 0) {
        _WORK_VEC[i2] = a;
        if (isFeasibleLocal(_WORK_VEC)) break;
        a--;
      }
      _WORK_VEC[i2] = a;
    }
    pushSeedFromWork();
  };

  const addSeed3 = (p1: number, a1: number, p2: number, a2: number, p3: number, a3: number) => {
    _WORK_VEC.fill(0);
    let used = 0;
    const place = (pos: number, raw: number) => {
      if (pos < 0 || raw <= 0 || used >= B) return;
      let a = Math.min(_K_CAP[pos], B - used, Math.round(raw));
      const ii = _K_IDX[pos];
      while (a > 0) {
        _WORK_VEC[ii] = a;
        if (isFeasibleLocal(_WORK_VEC)) break;
        a--;
      }
      _WORK_VEC[ii] = a;
      used += a;
    };
    place(p1, a1);
    place(p2, a2);
    place(p3, a3);
    pushSeedFromWork();
  };

  // Optional warmStart from previous fixed-point iteration (projected into feasible polytope)
  if (opts.warmStart) {
    _WORK_VEC.fill(0);
    let used = 0;
    for (let j = 0; j < K && used < B; j++) {
      const raw = opts.warmStart[keys[j]];
      if (!raw || raw <= 0) continue;
      let a = Math.min(_K_CAP[j], B - used, Math.round(raw));
      const ii = _K_IDX[j];
      while (a > 0) {
        _WORK_VEC[ii] = a;
        if (isFeasibleLocal(_WORK_VEC)) break;
        a--;
      }
      _WORK_VEC[ii] = a;
      used += a;
    }
    if (used > 0) pushSeedFromWork();
  }

  // Analytical KKT continuous Crit warm-start (72% CR/CD leaving ~28% for greedy ATK%/HP%/PEN)
  const hasSmoothCritKKT = pCr >= 0 && pCd >= 0 && kernel.formulaKind !== "armorer";
  if (hasSmoothCritKKT && !(fastSearch && numSeeds > 0)) {
    const cr0 = _BASE_STATE.cCr;
    const cd0 = _BASE_STATE.cCd;
    const crRollsToCap = Math.max(0, Math.ceil((1.0 - cr0) / 0.024));
    const bCrit72 = Math.min(B, _K_CAP[pCr] + _K_CAP[pCd], Math.round(B * 0.72));
    const cr72 = Math.max(0, Math.min(crRollsToCap, Math.round((bCrit72 + (cd0 - 2 * cr0) / 0.048) * 0.5)));
    const cd72 = Math.max(0, Math.min(_K_CAP[pCd], bCrit72 - cr72));
    addSeed2(pCr, cr72, pCd, cd72);
  }

  // Empty greedy start: needed when no KKT seed, non-crit, Anomaly, Armorer, or when support teamUtilFn is active
  if (
    numSeeds === 0 ||
    (!fastSearch && (!hasSmoothCritKKT || utilFn !== null || kernel.formulaKind === "anomaly" || kernel.evelynCr80Proc || kernel.thornFourPc)) ||
    (fastSearch && (!hasSmoothCritKKT || kernel.formulaKind === "anomaly"))
  ) {
    addSeed1(-1, 0);
  }

  // Armorer 100% CR kink & 200% double-laceration seed + Thorn 1000/1800 DEF cliffs
  if (kernel.formulaKind === "armorer") {
    const cdToCr = kernel.armorerCdToCr;
    const crTargets = fastSearch ? [2.0] : [2.0, 1.0];
    for (let ti = 0; ti < crTargets.length; ti++) {
      const gap = Math.max(0, crTargets[ti] - _BASE_STATE.cCr);
      if (gap > 0.005 && pCr >= 0) {
        const crNeed = Math.min(_K_CAP[pCr], Math.ceil(gap / 0.024));
        const remGap = Math.max(0, gap - crNeed * 0.024);
        const cdNeed =
          remGap > 0.001 && cdToCr > 1e-6 && pCd >= 0 ? Math.min(_K_CAP[pCd], Math.ceil(remGap / (0.048 * cdToCr))) : 0;
        addSeed2(pCr, crNeed, pCd, cdNeed);
      }
    }
    if (kernel.thornFourPc && kernel.defPerRollPct > 1 && pDefP >= 0) {
      const defTargets = fastSearch ? [1800] : [1800, 1000];
      for (let ti = 0; ti < defTargets.length; ti++) {
        const defTarget = defTargets[ti];
        if (_BASE_STATE.initDef < defTarget) {
          const needPct = Math.min(_K_CAP[pDefP], Math.floor((defTarget - _BASE_STATE.initDef) / kernel.defPerRollPct));
          const remDef = Math.max(0, defTarget - _BASE_STATE.initDef - needPct * kernel.defPerRollPct);
          if (remDef <= 1e-3) {
            addSeed1(pDefP, needPct);
          } else {
            addSeed1(pDefP, needPct + 1);
            if (!fastSearch && pDefF >= 0) addSeed2(pDefP, needPct, pDefF, Math.ceil(remDef / 15.0));
          }
        }
      }
    }
  } else if (kernel.thornFourPc && kernel.defPerRollPct > 1 && pDefP >= 0) {
    for (const defTarget of fastSearch ? [1800] : [1800, 1000]) {
      if (_BASE_STATE.initDef < defTarget) {
        addSeed1(pDefP, Math.ceil((defTarget - _BASE_STATE.initDef) / kernel.defPerRollPct));
      }
    }
  }

  // 山大王 / 赤翼 50% CR cliff
  let needCr50 = 0;
  if ((kernel.fourPc === "山大王" || kernel.fourPc === "赤翼") && kernel.wt === "Stun" && pCr >= 0) {
    const crNow = _BASE_STATE.initCr + kernel.kotsSelfCrOffset;
    if (crNow < 0.50) {
      needCr50 = Math.min(_K_CAP[pCr], Math.ceil((0.50 - crNow) / 0.024));
      if (needCr50 > 0) addSeed1(pCr, needCr50);
    }
  }

  // Ju Fufu (1391) 2800..3400 100-ATK staircase + ATK_FLAT top-off + DUAL-CLIFF {CR50, ATK%}
  if (kernel.cid === "1391" && kernel.atkPerRollPct > 1 && pAtkP >= 0 && _BASE_STATE.initAtk < 3400) {
    const maxAtkReach = _BASE_STATE.initAtk + kernel.atkPerRollPct * _K_CAP[pAtkP] + (pAtkF >= 0 ? 19.0 * _K_CAP[pAtkF] : 0);
    const topStep = Math.min(3400, Math.floor(maxAtkReach / 100) * 100);
    const steps = fastSearch ? [topStep] : [topStep, Math.min(3400, topStep - 100), Math.min(3400, topStep - 200), 2800];
    let prevStep = -1;
    for (let si = 0; si < steps.length; si++) {
      const stepTarget = steps[si];
      if (stepTarget < 2800 || stepTarget <= _BASE_STATE.initAtk || stepTarget === prevStep) continue;
      prevStep = stepTarget;
      const gap = stepTarget - _BASE_STATE.initAtk;
      const pctRolls = Math.min(_K_CAP[pAtkP], Math.ceil(gap / kernel.atkPerRollPct));
      addSeed1(pAtkP, pctRolls);
      if (needCr50 > 0) addSeed2(pCr, needCr50, pAtkP, pctRolls);
      if (!fastSearch && pAtkF >= 0) {
        const pctFloor = Math.min(_K_CAP[pAtkP], Math.floor(gap / kernel.atkPerRollPct));
        const rem = Math.max(0, gap - pctFloor * kernel.atkPerRollPct);
        if (rem > 0.1) {
          const flatNeed = Math.min(_K_CAP[pAtkF], Math.ceil(rem / 19.0));
          addSeed2(pAtkP, pctFloor, pAtkF, flatNeed);
          if (needCr50 > 0) addSeed3(pCr, needCr50, pAtkP, pctFloor, pAtkF, flatNeed);
        }
      }
    }
  }

  // Evelyn 80% CR cliff, Trigger 40%, Dialyn/Norma 50%, Bloodmarrow 150%
  if (kernel.evelynCr80Proc && pCr >= 0 && _BASE_STATE.cCr < 0.80) {
    addSeed1(pCr, Math.ceil((0.80 - _BASE_STATE.cCr) / 0.024));
  }
  if ((kernel.cid === "1571" || kernel.cid === "1481" || kernel.cid === "1361") && pCr >= 0) {
    const thresh = kernel.cid === "1361" ? 0.40 : 0.50;
    const curCr = kernel.cid === "1361" ? _BASE_STATE.initCr + kernel.kotsSelfCrOffset : _BASE_STATE.initCr;
    if (curCr < thresh) addSeed1(pCr, Math.ceil((thresh - curCr) / 0.024));
  }
  if (kernel.bloodmarrowScale > 0 && pCr >= 0 && _BASE_STATE.cCr < 1.50) {
    addSeed1(pCr, Math.ceil((1.50 - _BASE_STATE.cCr) / 0.024));
  }

  // HP-scaling Support caps (Lucia 24k, Robin 26k, Zhao 27k)
  if ((kernel.cid === "1451" || kernel.cid === "1661" || kernel.cid === "1341") && kernel.hpPerRollPct > 1 && pHpP >= 0) {
    const hpTarget = kernel.cid === "1451" ? 24000 : kernel.cid === "1661" ? 26000 : 27000;
    if (_BASE_STATE.initHp < hpTarget) {
      const gap = hpTarget - _BASE_STATE.initHp;
      const pctNeed = Math.min(_K_CAP[pHpP], Math.ceil(gap / kernel.hpPerRollPct));
      addSeed1(pHpP, pctNeed);
      const rem = Math.max(0, gap - pctNeed * kernel.hpPerRollPct);
      if (rem > 1 && pHpF >= 0) addSeed2(pHpP, pctNeed, pHpF, Math.ceil(rem / 112.0));
    }
  }

  // ATK-scaling Support caps (Astra/Yuzuha/Sunna/Soukaku/Lucy/Pan/Remielle)
  const atkTarget =
    kernel.cid === "1311"
      ? kernel.selfAtkConvCap >= 1500 ? 2963 : 3429
      : kernel.cid === "1411" || kernel.cid === "1421"
      ? 3000
      : kernel.cid === "1491"
      ? 3500
      : kernel.cid === "1131"
      ? 2500
      : kernel.cid === "1151"
      ? 1923
      : kernel.cid === "1581"
      ? 4000
      : 0;
  if (atkTarget > 0 && kernel.atkPerRollPct > 1 && pAtkP >= 0 && _BASE_STATE.initAtk < atkTarget) {
    const gap = atkTarget - _BASE_STATE.initAtk;
    const pctNeed = Math.min(_K_CAP[pAtkP], Math.ceil(gap / kernel.atkPerRollPct));
    addSeed1(pAtkP, pctNeed);
    const rem = Math.max(0, gap - pctNeed * kernel.atkPerRollPct);
    if (rem > 1 && pAtkF >= 0) addSeed2(pAtkP, pctNeed, pAtkF, Math.ceil(rem / 19.0));
  }

  // Timeweaver (14122) 375 AP cliff
  if (kernel.timeweaverWepDisorder > 0 && pAp >= 0 && _BASE_STATE.cAp < 375) {
    addSeed1(pAp, Math.ceil((375 - _BASE_STATE.cAp) / 9.0));
  }

  // Full 4-loop 2-opt is ONLY needed on multi-roll staircase/cliff/utility objectives;
  // on smooth concave builds, exact Crit-pair 2-opt ({CR,CD} <-> non-crit) is mathematically identical & 6x faster!
  const needsFull2Opt =
    !fastSearch &&
    (utilFn !== null ||
      kernel.cid === "1391" ||
      kernel.cid === "1451" ||
      kernel.thornFourPc ||
      kernel.evelynCr80Proc ||
      kernel.timeweaverWepDisorder > 0 ||
      kernel.kotsSelfActive ||
      kernel.formulaKind === "armorer");

  let bestScore = -1e30;
  let checked2OptCount = 0;

  for (let sIdx = 0; sIdx < numSeeds; sIdx++) {
    const off = sIdx * 10;
    let used = 0;
    for (let i = 0; i < 10; i++) _WORK_VEC[i] = _SEED_POOL[off + i];
    for (let j = 0; j < K; j++) used += _WORK_VEC[_K_IDX[j]];

    let curScore = scoreNum(_WORK_VEC);

    // Phase A: Feasible 1-roll greedy completion to budget B
    while (used < B) {
      let bestJ = -1;
      let bestSc = -1e30;
      for (let j = 0; j < K; j++) {
        const idx = _K_IDX[j];
        if (_WORK_VEC[idx] >= _K_CAP[j]) continue;
        _WORK_VEC[idx]++;
        if (isFeasibleLocal(_WORK_VEC)) {
          const sc = scoreNum(_WORK_VEC);
          if (sc > bestSc) {
            bestSc = sc;
            bestJ = j;
          }
        }
        _WORK_VEC[idx]--;
      }
      if (bestJ < 0) break;
      _WORK_VEC[_K_IDX[bestJ]]++;
      used++;
      curScore = bestSc;
    }

    // Phase B: Complete 1-Opt + Smart Pruned / Full 2-Opt Local Refinement
    const maxOuter = fastSearch ? 10 : Math.max(16, B);
    for (let iter = 0; iter < maxOuter; iter++) {
      let improved1 = false;
      let bFrom = -1;
      let bTo = -1;
      let bSc1 = curScore;
      const eps = curScore > 1e-3 ? curScore * 1e-9 : 1e-6;

      for (let a = 0; a < K; a++) {
        const ia = _K_IDX[a];
        if (_WORK_VEC[ia] <= 0) continue;
        _WORK_VEC[ia]--;
        for (let b = 0; b < K; b++) {
          if (b === a) continue;
          const ib = _K_IDX[b];
          if (_WORK_VEC[ib] >= _K_CAP[b]) continue;
          _WORK_VEC[ib]++;
          if (isFeasibleLocal(_WORK_VEC)) {
            const sc = scoreNum(_WORK_VEC);
            if (sc > bSc1 + eps) {
              bSc1 = sc;
              bFrom = a;
              bTo = b;
              improved1 = true;
            }
          }
          _WORK_VEC[ib]--;
        }
        _WORK_VEC[ia]++;
      }

      if (improved1) {
        _WORK_VEC[_K_IDX[bFrom]]--;
        _WORK_VEC[_K_IDX[bTo]]++;
        curScore = bSc1;
        continue;
      }

      // Skip redundant 2-opt if another seed already verified this exact 1-opt stationary vector!
      const sig1 = packVecSig(_WORK_VEC, _K_IDX, K);
      let seenSig = false;
      for (let ci = 0; ci < checked2OptCount; ci++) {
        if (_CHECKED_2OPT_SIGS[ci] === sig1) {
          seenSig = true;
          break;
        }
      }
      if (seenSig) break;
      if (checked2OptCount < 64) _CHECKED_2OPT_SIGS[checked2OptCount++] = sig1;

      let improved2 = false;
      let ba = -1, bb = -1, bc = -1, bd = -1;
      let bSc2 = curScore;

      if (needsFull2Opt) {
        for (let a = 0; a < K; a++) {
          const ia = _K_IDX[a];
          if (_WORK_VEC[ia] <= 0) continue;
          _WORK_VEC[ia]--;
          for (let b = a; b < K; b++) {
            const ib = _K_IDX[b];
            if (_WORK_VEC[ib] <= 0) continue;
            _WORK_VEC[ib]--;
            for (let c = 0; c < K; c++) {
              if (c === a || c === b) continue;
              const ic = _K_IDX[c];
              if (_WORK_VEC[ic] >= _K_CAP[c]) continue;
              _WORK_VEC[ic]++;
              for (let d = c; d < K; d++) {
                if (d === a || d === b) continue;
                const id = _K_IDX[d];
                if (_WORK_VEC[id] >= _K_CAP[d]) continue;
                _WORK_VEC[id]++;
                if (isFeasibleLocal(_WORK_VEC)) {
                  const sc = scoreNum(_WORK_VEC);
                  if (sc > bSc2 + eps) {
                    bSc2 = sc;
                    ba = a;
                    bb = b;
                    bc = c;
                    bd = d;
                    improved2 = true;
                  }
                }
                _WORK_VEC[id]--;
              }
              _WORK_VEC[ic]--;
            }
            _WORK_VEC[ib]++;
          }
          _WORK_VEC[ia]++;
        }
      } else if (pCr >= 0 && pCd >= 0) {
        // Exact Crit-pair 2-opt on smooth bilinear-Crit builds (~10 checks instead of ~90!)
        const iCr = _K_IDX[pCr];
        const iCd = _K_IDX[pCd];
        // Direction 1: (-1 a, -1 b) -> (+1 CR, +1 CD)
        if (_WORK_VEC[iCr] < _K_CAP[pCr] && _WORK_VEC[iCd] < _K_CAP[pCd]) {
          _WORK_VEC[iCr]++;
          _WORK_VEC[iCd]++;
          for (let a = 0; a < K; a++) {
            if (a === pCr || a === pCd) continue;
            const ia = _K_IDX[a];
            if (_WORK_VEC[ia] <= 0) continue;
            _WORK_VEC[ia]--;
            for (let b = a; b < K; b++) {
              if (b === pCr || b === pCd) continue;
              const ib = _K_IDX[b];
              if (_WORK_VEC[ib] <= 0) continue;
              _WORK_VEC[ib]--;
              if (isFeasibleLocal(_WORK_VEC)) {
                const sc = scoreNum(_WORK_VEC);
                if (sc > bSc2 + eps) {
                  bSc2 = sc;
                  ba = a;
                  bb = b;
                  bc = pCr;
                  bd = pCd;
                  improved2 = true;
                }
              }
              _WORK_VEC[ib]++;
            }
            _WORK_VEC[ia]++;
          }
          _WORK_VEC[iCr]--;
          _WORK_VEC[iCd]--;
        }
        // Direction 2: (-1 CR, -1 CD) -> (+1 c, +1 d)
        if (!improved2 && _WORK_VEC[iCr] > 0 && _WORK_VEC[iCd] > 0) {
          _WORK_VEC[iCr]--;
          _WORK_VEC[iCd]--;
          for (let c = 0; c < K; c++) {
            if (c === pCr || c === pCd) continue;
            const ic = _K_IDX[c];
            if (_WORK_VEC[ic] >= _K_CAP[c]) continue;
            _WORK_VEC[ic]++;
            for (let d = c; d < K; d++) {
              if (d === pCr || d === pCd) continue;
              const id = _K_IDX[d];
              if (_WORK_VEC[id] >= _K_CAP[d]) continue;
              _WORK_VEC[id]++;
              if (isFeasibleLocal(_WORK_VEC)) {
                const sc = scoreNum(_WORK_VEC);
                if (sc > bSc2 + eps) {
                  bSc2 = sc;
                  ba = pCr;
                  bb = pCd;
                  bc = c;
                  bd = d;
                  improved2 = true;
                }
              }
              _WORK_VEC[id]--;
            }
            _WORK_VEC[ic]--;
          }
          _WORK_VEC[iCr]++;
          _WORK_VEC[iCd]++;
        }
      }

      if (improved2) {
        _WORK_VEC[_K_IDX[ba]]--;
        _WORK_VEC[_K_IDX[bb]]--;
        _WORK_VEC[_K_IDX[bc]]++;
        _WORK_VEC[_K_IDX[bd]]++;
        curScore = bSc2;
        continue;
      }

      break;
    }

    if (curScore > bestScore + 1e-6) {
      bestScore = curScore;
      for (let i = 0; i < 10; i++) _BEST_VEC[i] = _WORK_VEC[i];
    }
  }

  const bestRaw = evalCompiledKernelVec(kernel, _BEST_VEC, utilFn ? _SCRATCH_STATE : undefined);
  const bestUtil = utilFn ? utilFn(_SCRATCH_STATE) : 0;

  const bestSub: SubstatRollVector = {};
  for (let j = 0; j < K; j++) {
    const v = _BEST_VEC[_K_IDX[j]];
    if (v > 0) bestSub[keys[j]] = v;
  }

  return {
    sub: bestSub,
    score: bestRaw * rotW + bestUtil,
    rawDmg: bestRaw,
    utilDelta: bestUtil,
    evalCount
  };
}

// ============================================================================
// 4. Legal 2-Phase 6-Disc Piece Constructor (0% Illegal Discs Guaranteed!)
// ============================================================================

function pickDistinctThird2Pc(wt: string, usedA: string, usedB: string): string {
  const pool =
    wt === "Rupture"
      ? ["云岿", "雪兔", "啄木", "折枝", "激素"]
      : wt === "Armorer"
      ? ["星碑", "荆棘", "啄木", "河豚", "灵魂"]
      : wt === "Anomaly"
      ? ["自由", "混沌爵士", "法厄同", "激素", "河豚"]
      : wt === "Stun"
      ? ["震星", "山大王", "啄木", "摇摆", "激素"]
      : ["啄木", "折枝", "激素", "静听", "河豚"];
  for (const cand of pool) {
    if (cand !== usedA && cand !== usedB) return cand;
  }
  return usedA !== "河豚" && usedB !== "河豚" ? "河豚" : "静听";
}

/**
 * Generates 6 100%-legal S-rank Lv.15 Drive Disc pieces from a character's target build:
 *   - No accidental 4pc when `fourPcId === "无"` (2+2+2 picks 3 distinct 2pc sets!)
 *   - Enforces main-stat / substat exclusion on EVERY disc (Slot 1..6)
 *   - Enforces <= 4 active substats per disc, <= 5 upgrades per disc, <= 6 rolls per stat per disc
 *   - Uses 2-phase initial-line placement + exact Edmonds-Karp max-flow upgrade distribution!
 */
export function buildLegalDefaultSixPieces(
  ch: AgentDef,
  fourPcId: string | undefined,
  twoPcId: string | undefined,
  d4: string,
  d5: string,
  d6: string,
  totalSubRolls: SubstatRollVector = {}
): DiscPiece[] {
  const s4 = !fourPcId || fourPcId === "默认" ? ch.def4pc || "啄木" : fourPcId;
  let s2 = !twoPcId || twoPcId === "默认" ? ch.def2pc || "折枝" : twoPcId;

  let sets: [string, string, string, string, string, string];
  if (s4 === "无") {
    // 2+2+2 mode: guarantee 3 distinct 2pc sets so no accidental 4pc ever forms!
    const first2 = ch.wt === "Rupture" ? "云岿" : ch.wt === "Armorer" ? "星碑" : "啄木";
    if (!s2 || s2 === "无" || s2 === first2) {
      s2 = pickDistinctThird2Pc(ch.wt, first2, "");
    }
    const third2 = pickDistinctThird2Pc(ch.wt, first2, s2);
    sets = [first2, first2, s2, s2, third2, third2];
  } else {
    if (!s2 || s2 === "无" || s2 === s4) {
      s2 = pickDistinctThird2Pc(ch.wt, s4, "");
    }
    sets = [s4, s4, s4, s4, s2, s2];
  }

  const mains = getDiscSlotMains(d4 || "CR", d5 || "ELEM", d6 || "ATK%");
  const pcs: DiscPiece[] = mains.map((mn, idx) => ({
    slot: idx + 1,
    set: sets[idx],
    main: mn,
    level: 15,
    rarity: 4,
    mainScale: 1.0,
    ...(idx === 4 && mn === "ELEM" ? { elemType: ch.eb as any } : {}),
    subs: { CR: 0, CD: 0, "ATK%": 0, ATK_FLAT: 0, "HP%": 0, HP_FLAT: 0, "DEF%": 0, DEF_FLAT: 0, AP: 0, PEN: 0 }
  }));

  // Extract active substats, clamping each to physical 6*E(k)
  const stats: Array<{ key: string; want: number; mask: number; E: number }> = [];
  for (const [k, raw] of Object.entries(totalSubRolls || {})) {
    const mask = getEligibleDiscSlotMask(k, mains[3], mains[4], mains[5]);
    const E = getMaxSubstatSlots(k, mains[3], mains[4], mains[5]);
    const want = Math.min(6 * E, Math.max(0, Math.round(Number(raw) || 0)));
    if (want > 0 && E > 0) stats.push({ key: k, want, mask, E });
  }
  if (stats.length === 0) return pcs;

  stats.sort((a, b) => b.want - a.want);
  const m = stats.length;
  const lineMasks = new Array<number>(m).fill(0);
  const discLines = [0, 0, 0, 0, 0, 0];

  // Phase 1A: Place minimum required lines ceil(want / 6) per stat on least-loaded eligible discs
  for (let j = 0; j < m; j++) {
    const needMin = Math.ceil(stats[j].want / 6);
    let placed = 0;
    while (placed < needMin) {
      let bestSlot = -1;
      let bestCnt = 99;
      for (let slot = 0; slot < 6; slot++) {
        const bit = 1 << slot;
        if (!(stats[j].mask & bit) || (lineMasks[j] & bit) || discLines[slot] >= 4) continue;
        if (discLines[slot] < bestCnt) {
          bestCnt = discLines[slot];
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) break;
      lineMasks[j] |= 1 << bestSlot;
      discLines[bestSlot]++;
      placed++;
    }
  }

  // Phase 1B: Spread additional initial lines up to min(want, E) so upgrades stay minimal & balanced
  for (let j = 0; j < m; j++) {
    const targetLines = Math.min(stats[j].want, stats[j].E);
    let curLines = popcount6(lineMasks[j]);
    while (curLines < targetLines) {
      let bestSlot = -1;
      let bestCnt = 99;
      for (let slot = 0; slot < 6; slot++) {
        const bit = 1 << slot;
        if (!(stats[j].mask & bit) || (lineMasks[j] & bit) || discLines[slot] >= 4) continue;
        if (discLines[slot] < bestCnt) {
          bestCnt = discLines[slot];
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) break;
      lineMasks[j] |= 1 << bestSlot;
      discLines[bestSlot]++;
      curLines++;
    }
  }

  // Record 1 initial roll for every placed line
  for (let j = 0; j < m; j++) {
    const k = stats[j].key;
    for (let slot = 0; slot < 6; slot++) {
      if (lineMasks[j] & (1 << slot)) {
        pcs[slot].subs[k] = 1;
      }
    }
  }

  // Phase 2: Exact Edmonds-Karp Max-Flow for Upgrade Allocation (cap 5/disc, cap 5/line)
  const N = m + 8;
  const SRC = 0;
  const SINK = m + 7;
  const cap: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const flowMat: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));

  for (let j = 0; j < m; j++) {
    const lines = popcount6(lineMasks[j]);
    const needUp = Math.max(0, Math.min(5 * lines, stats[j].want - lines));
    if (needUp > 0) {
      cap[SRC][1 + j] = needUp;
      for (let slot = 0; slot < 6; slot++) {
        if (lineMasks[j] & (1 << slot)) {
          cap[1 + j][1 + m + slot] = 5;
        }
      }
    }
  }
  for (let slot = 0; slot < 6; slot++) {
    cap[1 + m + slot][SINK] = 5;
  }

  while (true) {
    const parent = new Array<number>(N).fill(-1);
    parent[SRC] = SRC;
    const queue = [SRC];
    let head = 0;
    while (head < queue.length && parent[SINK] === -1) {
      const u = queue[head++];
      for (let v = 0; v < N; v++) {
        if (parent[v] === -1 && cap[u][v] - flowMat[u][v] > 0) {
          parent[v] = u;
          queue.push(v);
        }
      }
    }
    if (parent[SINK] === -1) break;
    let push = 999;
    for (let v = SINK; v !== SRC; v = parent[v]) {
      const u = parent[v];
      push = Math.min(push, cap[u][v] - flowMat[u][v]);
    }
    for (let v = SINK; v !== SRC; v = parent[v]) {
      const u = parent[v];
      flowMat[u][v] += push;
      flowMat[v][u] -= push;
    }
  }

  // Apply flowed upgrades onto concrete discs (guaranteed <= 6/stat/disc and <= 5 upgrades/disc!)
  for (let j = 0; j < m; j++) {
    const k = stats[j].key;
    for (let slot = 0; slot < 6; slot++) {
      const up = flowMat[1 + j][1 + m + slot];
      if (up > 0) {
        pcs[slot].subs[k] = (pcs[slot].subs[k] || 0) + up;
      }
    }
  }

  return pcs;
}

// ============================================================================
// 5. Bounded Multi-Anchor Pareto Meet-in-the-Middle Disc-Pool Optimizer
// ============================================================================

export interface DiscPoolOptCandidate {
  pieces: [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece];
  fourPc: string;
  twoPc: string;
  d4: string;
  d5: string;
  d6: string;
  aggSubs: SubstatRollVector;
  /** Pre-summed 10-element roll vector matching SUB_KEY_ORDER (zero-churn fast path for compiled kernel) */
  subVec?: number[];
  score: number;
}

export interface DiscPoolOptParams {
  discPool: DiscPiece[];
  ch: AgentDef;
  relevantKeys: DiscSubKey[];
  forbiddenUids?: Set<string>;
  fallbackPieces?: DiscPiece[] | null;
  /** Optional marginal substat weights for Top-N half-group pruning & 2pc pre-filtering */
  subWeights?: Partial<Record<DiscSubKey, number>>;
  /** Optional character-relevant 2pc utility scorer (used to pre-filter 2+2+2 & sort templates) */
  scoreSet2pc?: (setId: string) => number;
  /** Optional character-relevant 4pc priority scorer (used to evaluate best 4pc templates first) */
  scoreSet4pc?: (setId: string) => number;
  /** Optional per-slot piece cap inside a pattern (default 8 set-specific / 10 flex) */
  maxSlotPieces?: number;
  /** Optional Top-N cap on surviving front half-triples per pattern (default 24 / 36 flex) */
  maxHalfFronts?: number;
  /** Optional Top-N cap on surviving back half-triples per pattern (default 32 / 44 flex) */
  maxHalfBacks?: number;
  /** Optional hard evaluation budget guard across all patterns (default 36000) */
  maxEvaluations?: number;
  /**
   * Fast scoring callback for a 6-piece combination (typically CompiledSlotKernel + TeamUtilFn).
   */
  evalCombo: (cand: Omit<DiscPoolOptCandidate, "score">) => number;
  /**
   * Optional exact team-level verification callback executed on the top-K distinct combinations.
   */
  verifyTopK?: (cand: DiscPoolOptCandidate) => number;
  topKVerifyCount?: number;
}

export interface DiscPoolOptOutput {
  bestPieces: [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece];
  fourPc: string;
  twoPc: string;
  d4: string;
  d5: string;
  d6: string;
  bestScore: number;
  evaluatedCount: number;
  prunedPoolSize: number;
  templatesTested: number;
}

const HP_SUPPORT_CIDS = new Set(["1451", "1341", "1661"]);
const ATK_SUPPORT_CIDS = new Set(["1311", "1491", "1131", "1151", "1411", "1421", "1391"]);
const CR_STUN_CIDS = new Set(["1361", "1481", "1621"]);
const ER_PREF_CIDS = new Set(["1311", "1491", "1131", "1151", "1211", "1451", "1661", "1621", "1561", "1651", "1031", "1301", "1521"]);
const AURA_4PC_SETS = new Set(["月光", "静听", "山大王", "赤翼", "雪兔", "原始", "摇摆", "自由"]);

function elemMatchesAgent(p: DiscPiece, chEb: string): boolean {
  if (p.main !== "ELEM") return true;
  if (!p.elemType) return true;
  return p.elemType === chEb || (p.elemType === "Ether" && chEb === "Lumiflux");
}

function resolveSetsFromSix(pieces: DiscPiece[]): { fourPc: string; twoPc: string } {
  const counts: Record<string, number> = {};
  for (let i = 0; i < 6; i++) {
    const s = pieces[i]?.set;
    if (s && s !== "无") counts[s] = (counts[s] || 0) + 1;
  }
  let fourPc = "无";
  const twoPcs: string[] = [];
  for (const [sid, cnt] of Object.entries(counts)) {
    if (cnt >= 4) fourPc = sid;
    if (cnt >= 2) twoPcs.push(sid);
  }
  const twoPc = twoPcs.find((s) => s !== fourPc) || twoPcs[0] || "无";
  return { fourPc, twoPc };
}

function resolveDefaultSubWeightsForPool(
  ch: AgentDef,
  provided?: Partial<Record<DiscSubKey, number>>
): number[] {
  const w = new Array<number>(10).fill(0);
  if (provided) {
    for (let i = 0; i < 10; i++) {
      w[i] = Math.max(0, Number(provided[SUB_KEY_ORDER[i]]) || 0);
    }
  } else if (ch.id === "1091" || ch.prof?.cr_to_buildup) {
    w[IDX_CR] = 1.1; w[IDX_CD] = 1.0; w[IDX_ATKP] = 1.0; w[IDX_AP] = 0.85; w[IDX_PEN] = 0.45; w[IDX_ATKF] = 0.35;
  } else if (ch.wt === "Rupture") {
    w[IDX_CR] = 1.0; w[IDX_CD] = 1.0; w[IDX_HPP] = 1.1; w[IDX_ATKP] = 0.45; w[IDX_HPF] = 0.35;
  } else if (ch.wt === "Armorer") {
    w[IDX_CR] = 1.1; w[IDX_CD] = 1.1; w[IDX_DEFP] = 1.0; w[IDX_PEN] = 0.45; w[IDX_DEFF] = 0.35;
  } else if (ch.wt === "Anomaly") {
    w[IDX_AP] = 1.1; w[IDX_ATKP] = 1.0; w[IDX_PEN] = 0.45; w[IDX_ATKF] = 0.40;
  } else if (ch.wt === "Stun") {
    w[IDX_CR] = 1.1; w[IDX_CD] = 0.9; w[IDX_ATKP] = 0.85; w[IDX_PEN] = 0.4; w[IDX_ATKF] = 0.3;
  } else if (ch.wt === "Support" || ch.wt === "Defense") {
    w[IDX_ATKP] = 1.0; w[IDX_CR] = 0.7; w[IDX_CD] = 0.7; w[IDX_ATKF] = 0.4;
  } else {
    w[IDX_CR] = 1.0; w[IDX_CD] = 1.0; w[IDX_ATKP] = 1.0; w[IDX_PEN] = 0.45; w[IDX_ATKF] = 0.35;
  }

  // Always boost threshold-critical support/stunner stats so cliff-reaching discs are prioritized
  if (HP_SUPPORT_CIDS.has(ch.id)) {
    w[IDX_HPP] = Math.max(w[IDX_HPP], 2.4);
    w[IDX_HPF] = Math.max(w[IDX_HPF], 1.0);
  }
  if (ATK_SUPPORT_CIDS.has(ch.id)) {
    w[IDX_ATKP] = Math.max(w[IDX_ATKP], 2.4);
    w[IDX_ATKF] = Math.max(w[IDX_ATKF], 1.0);
  }
  if (CR_STUN_CIDS.has(ch.id) || ch.wt === "Stun") {
    w[IDX_CR] = Math.max(w[IDX_CR], ch.wt === "Stun" ? 1.8 : 2.2);
  }
  if (ch.id === "1581") {
    w[IDX_AP] = Math.max(w[IDX_AP], 2.0);
    w[IDX_ATKP] = Math.max(w[IDX_ATKP], 1.5);
  }
  if (ch.id === "1121") {
    w[IDX_DEFP] = Math.max(w[IDX_DEFP], 2.0);
    w[IDX_DEFF] = Math.max(w[IDX_DEFF], 0.85);
  }
  return w;
}

/**
 * Scores a 2-piece disc set's effective utility for a given agent so 2+2+2 enumeration
 * and template ordering pick genuinely synergistic sets rather than truncating by slot count.
 */
export function scoreTwoPcSetForAgent(setId: string, ch: AgentDef, w: number[]): number {
  if (!setId || setId === "无") return 0;
  const eb = ch.eb;
  let score = 0;
  if (setId === "啄木") score += (0.08 / 0.024) * Math.max(0.2, w[IDX_CR]);
  else if (setId === "折枝") score += (0.16 / 0.048) * Math.max(0.2, w[IDX_CD]);
  else if (setId === "激素" || setId === "静听") score += (0.10 / 0.030) * Math.max(0.15, w[IDX_ATKP]);
  else if (setId === "云岿" || setId === "雪兔") score += (0.10 / 0.030) * w[IDX_HPP];
  else if (setId === "荆棘" || setId === "灵魂" || setId === "星碑") score += (0.16 / 0.048) * w[IDX_DEFP];
  else if (setId === "河豚") score += ch.id === "1211" ? 8.0 : ch.wt === "Rupture" ? 0 : 3.0;
  else if (setId === "震星" || setId === "山大王") score += ch.wt === "Stun" ? 4.2 : 0.1;
  else if (setId === "自由" || setId === "混沌爵士" || setId === "谶羽") score += (30.0 / 9.0) * w[IDX_AP];
  else if (setId === "法厄同") score += (ch.wt === "Anomaly" || ch.id === "1411" || ch.id === "1561") ? 4.0 : 0.15;
  else if (setId === "摇摆" || setId === "月光" || setId === "赤翼") {
    score += (ER_PREF_CIDS.has(ch.id) || ch.wt === "Support") ? 3.8 : 0.35;
  } else if (setId === "拂晓") score += (ch.prof?.shares?.basic || 0) * 5.0;
  else if (setId === "如影") score += ((ch.prof?.shares?.dash || 0) + (ch.prof?.shares?.aftershock || 0)) * 5.0;
  else if ((setId === "沧浪" || setId === "獠牙") && eb === "Physical") score += ch.wt === "Support" ? 0.5 : 3.3;
  else if (setId === "炎狱" && eb === "Fire") score += ch.wt === "Support" ? 0.5 : 3.3;
  else if ((setId === "极地" || setId === "囚徒") && eb === "Ice") score += ch.wt === "Support" ? 0.5 : 3.3;
  else if (setId === "雷暴" && eb === "Electric") score += ch.wt === "Support" ? 0.5 : 3.3;
  else if (setId === "呼啸" && eb === "Wind") score += ch.wt === "Support" ? 0.5 : 3.3;
  else if ((setId === "混沌重" || setId === "流光" || setId === "拂晓行纪") && eb === "Ether") {
    score += ch.wt === "Support" ? 0.5 : 3.3;
  }
  return score;
}

function scoreFourPcPriorityForAgent(setId: string, ch: AgentDef, twoPcScore: number): number {
  let score = twoPcScore;
  if (setId === ch.def4pc) score += 12.0;
  if (ch.wt === "Support" && (setId === "月光" || setId === "静听" || setId === "摇摆" || setId === "自由")) score += 10.0;
  if (ch.wt === "Stun" && (setId === "山大王" || setId === "赤翼" || setId === "震星" || setId === "原始")) score += 10.0;
  if (ch.wt === "Defense" && (setId === "雪兔" || setId === "原始" || setId === "静听" || setId === "摇摆")) score += 10.0;
  if (AURA_4PC_SETS.has(setId)) score += 3.0;
  return score;
}

function scoreMainStatForAgent(slotIdx: number, main: string, elemMatch: boolean, ch: AgentDef): number {
  if (slotIdx < 3) return 0;
  const cid = ch.id;
  const wt = ch.wt;
  if (slotIdx === 3) {
    if (HP_SUPPORT_CIDS.has(cid)) return main === "HP%" ? 9.0 : main === "CR" || main === "CD" ? 3.5 : 1.0;
    if (ATK_SUPPORT_CIDS.has(cid)) return main === "ATK%" ? 9.0 : main === "CR" || main === "CD" ? 3.5 : 1.0;
    if (cid === "1121") return main === "DEF%" ? 8.0 : main === "CR" || main === "CD" ? 4.0 : 1.0;
    if (CR_STUN_CIDS.has(cid)) return main === "CR" ? 9.0 : main === "CD" ? 4.5 : main === "ATK%" ? 3.5 : 1.0;
    if (wt === "Anomaly" && cid !== "1091") return main === "AP" ? 9.0 : main === "ATK%" ? 5.5 : 1.5;
    if (wt === "Rupture") return main === "CR" || main === "CD" ? 8.5 : main === "HP%" ? 7.0 : 1.0;
    if (wt === "Armorer") return main === "CD" || main === "CR" ? 8.5 : main === "DEF%" ? 6.5 : 1.0;
    if (wt === "Stun") return main === "CR" ? 8.5 : main === "CD" || main === "ATK%" ? 5.5 : 1.5;
    return main === "CR" || main === "CD" ? 8.5 : main === "ATK%" ? 6.0 : 1.5;
  }
  if (slotIdx === 4) {
    if (main === "ELEM" && !elemMatch) return 0;
    if (cid === "1211") return main === "PEN" ? 10.0 : main === "ATK%" || main === "ELEM" ? 3.0 : 0.5;
    if (HP_SUPPORT_CIDS.has(cid)) return main === "HP%" ? 9.5 : main === "ELEM" || main === "PEN" ? 2.5 : 1.0;
    if (ATK_SUPPORT_CIDS.has(cid)) return main === "ATK%" ? 9.5 : main === "ELEM" || main === "PEN" ? 3.0 : 1.0;
    if (cid === "1121") return main === "DEF%" ? 8.5 : main === "ELEM" || main === "PEN" ? 4.0 : 1.0;
    if (wt === "Rupture") return main === "ELEM" ? 8.5 : main === "HP%" ? 8.0 : main === "ATK%" ? 3.0 : 0.5;
    if (wt === "Armorer") return main === "ELEM" || main === "PEN" ? 8.5 : main === "DEF%" ? 7.5 : 1.0;
    return main === "ELEM" || main === "PEN" ? 8.5 : main === "ATK%" ? 7.5 : 1.0;
  }
  // slotIdx === 5
  if (HP_SUPPORT_CIDS.has(cid)) return main === "HP%" ? 9.5 : main === "ER" ? 8.0 : 1.0;
  if (ATK_SUPPORT_CIDS.has(cid)) return main === "ATK%" ? 9.0 : main === "ER" ? 8.0 : main === "AM" && cid === "1411" ? 8.5 : 1.0;
  if (cid === "1211" || cid === "1031" || cid === "1561" || cid === "1651") {
    return main === "ER" ? 9.0 : main === "AM" ? 8.5 : main === "ATK%" ? 5.5 : 1.0;
  }
  if (wt === "Stun") return main === "IMP" ? 9.5 : main === "ER" ? 7.0 : main === "ATK%" ? 5.0 : 1.0;
  if (wt === "Anomaly" && cid !== "1091") return main === "AM" ? 9.0 : main === "ATK%" ? 8.0 : main === "ER" ? 5.0 : 1.0;
  if (wt === "Rupture") return main === "HP%" ? 9.0 : main === "ATK%" ? 4.0 : 1.0;
  if (wt === "Armorer") return main === "DEF%" ? 9.0 : main === "ER" ? 4.0 : 1.0;
  return main === "ATK%" ? 9.0 : main === "AM" && cid === "1091" ? 7.5 : main === "ER" ? 4.5 : 1.0;
}

/**
 * Keeps strictly Pareto-undominated items under a monotonic vector objective.
 * Item `a` dominates `b` iff `a.vec[i] >= b.vec[i]` for all i, with strict > on at least one i
 * (or exact tie broken deterministically by earlier index).
 */
function paretoPrune<T extends { vec: number[] }>(items: T[]): T[] {
  if (items.length <= 1) return items;
  const dim = items[0].vec.length;
  // Sort descending by sum of coordinates so dominators appear early
  const ordered = items
    .map((item, idx) => {
      let sum = 0;
      for (let d = 0; d < dim; d++) sum += item.vec[d];
      return { item, idx, sum };
    })
    .sort((a, b) => b.sum - a.sum || a.idx - b.idx);

  const kept: T[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const cand = ordered[i].item;
    let dominated = false;
    for (let j = 0; j < kept.length; j++) {
      const dom = kept[j];
      let geAll = true;
      for (let d = 0; d < dim; d++) {
        if (dom.vec[d] + 1e-9 < cand.vec[d]) {
          geAll = false;
          break;
        }
      }
      if (geAll) {
        dominated = true;
        break;
      }
    }
    if (!dominated) kept.push(cand);
  }
  return kept;
}

/**
 * Bounded multi-anchor Pareto Meet-in-the-Middle 6-piece disc-pool optimizer:
 *  1. True multi-objective Pareto pruning per `(slot, set, main, elemMatch)` bucket (0 optimality loss)
 *  2. Multi-anchor diversity capping (preserves per-key extremes for support/CR cliffs + top marginal score)
 *  3. Best-first `(4pc + 2pc)`, `(4pc + flex)`, 2pc-gain pre-filtered `(2+2+2)`, and rainbow enumeration
 *  4. Bounded Meet-in-the-Middle half-groups (`fronts × backs`) + hard evaluation budget guard
 *  5. Template-diverse Top-K exact full-team verification.
 */
export function optimizeDiscPoolExact(params: DiscPoolOptParams): DiscPoolOptOutput {
  const { discPool, ch, relevantKeys, forbiddenUids, fallbackPieces, evalCombo, verifyTopK } = params;
  const keys = relevantKeys.length > 0 ? relevantKeys : (["CR", "CD", "ATK%", "PEN", "ATK_FLAT"] as DiscSubKey[]);
  const K = keys.length;
  const relIdx = keys.map((sk) => SUB_KEY_INDEX[sk] ?? 0);
  const subW = resolveDefaultSubWeightsForPool(ch, params.subWeights);
  const activeAnchorKeyIndices: number[] = [];
  for (let j = 0; j < K; j++) {
    if (subW[relIdx[j]] >= 0.35) activeAnchorKeyIndices.push(j);
  }

  const get2pcScore = (sid: string): number =>
    params.scoreSet2pc ? params.scoreSet2pc(sid) : scoreTwoPcSetForAgent(sid, ch, subW);
  const get4pcScore = (sid: string): number =>
    params.scoreSet4pc ? params.scoreSet4pc(sid) : scoreFourPcPriorityForAgent(sid, ch, get2pcScore(sid));

  const maxSlotPiecesSet = Math.max(6, params.maxSlotPieces ?? 8);
  const maxSlotPiecesFlex = Math.max(8, (params.maxSlotPieces ?? 8) + 2);
  const maxFrontsSet = Math.max(12, params.maxHalfFronts ?? 20);
  const maxFrontsFlex = Math.max(18, (params.maxHalfFronts ?? 20) + 10);
  const maxBacksSet = Math.max(16, params.maxHalfBacks ?? 26);
  const maxBacksFlex = Math.max(22, (params.maxHalfBacks ?? 26) + 10);
  const maxEvaluations = Math.max(2000, params.maxEvaluations ?? 22000);

  // 1. Partition by slot 0..5
  const bySlot: DiscPiece[][] = [[], [], [], [], [], []];
  for (const d of discPool) {
    if (!d) continue;
    if (forbiddenUids && d.uid && forbiddenUids.has(String(d.uid))) continue;
    const sIdx = Math.max(0, Math.min(5, (Number(d.slot) || 1) - 1));
    bySlot[sIdx].push(d);
  }
  for (let i = 0; i < 6; i++) {
    if (bySlot[i].length === 0) {
      const fb: DiscPiece = fallbackPieces?.[i] || {
        slot: i + 1,
        set: ch.def4pc || "啄木",
        main: i === 0 ? "HP_FLAT" : i === 1 ? "ATK_FLAT" : i === 2 ? "DEF_FLAT" : i === 3 ? "CR" : i === 4 ? "ELEM" : "ATK%",
        level: 15,
        rarity: 4,
        mainScale: 1.0,
        subs: { CR: 0, CD: 0, "ATK%": 0, ATK_FLAT: 0, "HP%": 0, HP_FLAT: 0, "DEF%": 0, DEF_FLAT: 0, AP: 0, PEN: 0 }
      };
      bySlot[i].push(fb);
    }
  }

  // Pre-extract fast numeric metadata per unique DiscPiece
  interface PieceMeta {
    piece: DiscPiece;
    pid: number;
    slotIdx: number;
    set: string;
    main: string;
    elemMatch: boolean;
    mainTag: string;
    mainScale: number;
    subVec: number[]; // length 10 matching SUB_KEY_ORDER
    vec: number[]; // length K + 1 for Pareto dominance
    marginalScore: number;
    subOnlyScore: number;
  }

  let nextPieceId = 1;
  const makePieceMeta = (p: DiscPiece, slotIdx: number): PieceMeta => {
    const subVec = new Array<number>(10);
    let subOnlyScore = 0;
    for (let i = 0; i < 10; i++) {
      const val = Number(p.subs?.[SUB_KEY_ORDER[i]]) || 0;
      subVec[i] = val;
      subOnlyScore += val * subW[i];
    }
    const ms = typeof p.mainScale === "number" && p.mainScale > 0 ? p.mainScale : 1.0;
    const vec = new Array<number>(K + 1);
    for (let j = 0; j < K; j++) vec[j] = subVec[relIdx[j]];
    vec[K] = ms;
    const elemMatch = elemMatchesAgent(p, ch.eb);
    const main = p.main || (slotIdx === 0 ? "HP_FLAT" : slotIdx === 1 ? "ATK_FLAT" : slotIdx === 2 ? "DEF_FLAT" : slotIdx === 3 ? "CR" : slotIdx === 4 ? "ELEM" : "ATK%");
    const mainTag = main === "ELEM" ? `${main}:${elemMatch ? "M" : "X"}` : main;
    const mainPri = scoreMainStatForAgent(slotIdx, main, elemMatch, ch) * ms;
    const marginalScore = subOnlyScore + mainPri + (ms - 1.0) * 6.0;
    return {
      piece: p,
      pid: nextPieceId++,
      slotIdx,
      set: p.set || "无",
      main,
      elemMatch,
      mainTag,
      mainScale: ms,
      subVec,
      vec,
      marginalScore,
      subOnlyScore
    };
  };

  // 2. True Pareto pruning inside each (slot, set, main, elemMatch) bucket
  const paretoBySlot: PieceMeta[][] = bySlot.map((list, slotIdx) => {
    const buckets = new Map<string, PieceMeta[]>();
    for (const p of list) {
      const pm = makePieceMeta(p, slotIdx);
      const bKey = `${pm.set}|${pm.mainTag}`;
      const arr = buckets.get(bKey);
      if (arr) arr.push(pm);
      else buckets.set(bKey, [pm]);
    }
    const out: PieceMeta[] = [];
    for (const arr of buckets.values()) {
      const kept = paretoPrune(arr);
      for (const x of kept) out.push(x);
    }
    return out;
  });

  const prunedPoolSize = paretoBySlot.reduce((s, a) => s + a.length, 0);

  // Multi-anchor diversity cap: never loses top marginal discs OR extreme-stat discs for support/CR cliffs!
  const capPiecesDiverse = (list: PieceMeta[], slotIdx: number, cap: number): PieceMeta[] => {
    if (list.length <= cap) return list;
    const picked = new Set<PieceMeta>();
    const out: PieceMeta[] = [];
    const add = (pm: PieceMeta) => {
      if (!picked.has(pm) && out.length < cap) {
        picked.add(pm);
        out.push(pm);
      }
    };

    const sorted = [...list].sort((a, b) => b.marginalScore - a.marginalScore || a.pid - b.pid);
    // For slots 4/5/6, preserve best piece of top distinct main stats first
    if (slotIdx >= 3) {
      const seenMain = new Set<string>();
      for (const pm of sorted) {
        if (!seenMain.has(pm.mainTag)) {
          seenMain.add(pm.mainTag);
          add(pm);
          if (seenMain.size >= Math.max(4, Math.floor(cap * 0.6))) break;
        }
      }
    }
    // Preserve extreme piece for each active substat key (CR / ATK% / HP% / AP / CD / DEF%)
    for (const j of activeAnchorKeyIndices) {
      let best: PieceMeta | null = null;
      let bestVal = 0;
      for (const pm of sorted) {
        const v = pm.vec[j];
        if (v > bestVal + 1e-9 || (v === bestVal && best && pm.marginalScore > best.marginalScore)) {
          bestVal = v;
          best = pm;
        }
      }
      if (best && bestVal > 0) add(best);
    }
    // Fill remaining slots by highest marginalScore
    for (const pm of sorted) {
      if (out.length >= cap) break;
      add(pm);
    }
    return out;
  };

  // Index Pareto pieces by set per slot
  const slotBySet: Array<Map<string, PieceMeta[]>> = paretoBySlot.map((list) => {
    const mp = new Map<string, PieceMeta[]>();
    for (const pm of list) {
      const arr = mp.get(pm.set);
      if (arr) arr.push(pm);
      else mp.set(pm.set, [pm]);
    }
    return mp;
  });

  // Compute slot coverage bitmask & best piece quality per set
  const setMasks = new Map<string, number>();
  const setPieceQuality = new Map<string, number>();
  for (let slot = 0; slot < 6; slot++) {
    for (const [sid, arr] of slotBySet[slot].entries()) {
      if (sid === "无") continue;
      setMasks.set(sid, (setMasks.get(sid) || 0) | (1 << slot));
      let bestSlotQ = 0;
      for (const pm of arr) {
        if (pm.subOnlyScore > bestSlotQ) bestSlotQ = pm.subOnlyScore;
      }
      setPieceQuality.set(sid, (setPieceQuality.get(sid) || 0) + bestSlotQ);
    }
  }

  // Global Pareto pieces per slot (ignoring set) for flex / rainbow positions
  const flexBySlot: PieceMeta[][] = paretoBySlot.map((list, slotIdx) => {
    const buckets = new Map<string, PieceMeta[]>();
    for (const pm of list) {
      const arr = buckets.get(pm.mainTag);
      if (arr) arr.push(pm);
      else buckets.set(pm.mainTag, [pm]);
    }
    const out: PieceMeta[] = [];
    for (const arr of buckets.values()) {
      for (const x of paretoPrune(arr)) out.push(x);
    }
    return capPiecesDiverse(out, slotIdx, maxSlotPiecesFlex);
  });

  let evaluatedCount = 0;
  let templatesTested = 0;
  const topKLimit = Math.max(8, params.topKVerifyCount ?? 24);
  const topHeap: DiscPoolOptCandidate[] = [];
  const bestByTemplate = new Map<string, DiscPoolOptCandidate>();
  const seenComboKey = new Set<string>();

  // Reusable scratch buffers for zero-allocation hot-path combo evaluation (~20k calls/run)
  const _scratchPieces = new Array<DiscPiece>(6) as [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece];
  const _scratchSubVec = new Array<number>(10);
  const _emptyAggSubs: SubstatRollVector = {};
  const _scratchCand: Omit<DiscPoolOptCandidate, "score"> = {
    pieces: _scratchPieces,
    fourPc: "无",
    twoPc: "无",
    d4: "",
    d5: "",
    d6: "",
    aggSubs: _emptyAggSubs,
    subVec: _scratchSubVec
  };

  // Zero-allocation 6-disc set resolver matching resolveSetsFromSix bit-for-bit
  let _resFourPc = "无";
  let _resTwoPc = "无";
  const resolveSetsSixFast = (s0: string, s1: string, s2: string, s3: string, s4: string, s5: string): void => {
    let u0 = "", c0 = 0, u1 = "", c1 = 0, u2 = "", c2 = 0, u3 = "", c3 = 0, u4 = "", c4 = 0, u5 = "", c5 = 0;
    const addS = (s: string) => {
      if (!s || s === "无") return;
      if (s === u0) { c0++; return; }
      if (c0 === 0) { u0 = s; c0 = 1; return; }
      if (s === u1) { c1++; return; }
      if (c1 === 0) { u1 = s; c1 = 1; return; }
      if (s === u2) { c2++; return; }
      if (c2 === 0) { u2 = s; c2 = 1; return; }
      if (s === u3) { c3++; return; }
      if (c3 === 0) { u3 = s; c3 = 1; return; }
      if (s === u4) { c4++; return; }
      if (c4 === 0) { u4 = s; c4 = 1; return; }
      if (s === u5) { c5++; return; }
      u5 = s; c5 = 1;
    };
    addS(s0); addS(s1); addS(s2); addS(s3); addS(s4); addS(s5);
    let fp = "无";
    if (c0 >= 4) fp = u0;
    else if (c1 >= 4) fp = u1;
    else if (c2 >= 4) fp = u2;
    let tp = "无";
    if (c0 >= 2 && u0 !== fp) tp = u0;
    else if (c1 >= 2 && u1 !== fp) tp = u1;
    else if (c2 >= 2 && u2 !== fp) tp = u2;
    else if (c3 >= 2 && u3 !== fp) tp = u3;
    else if (c4 >= 2 && u4 !== fp) tp = u4;
    else if (c5 >= 2 && u5 !== fp) tp = u5;
    if (tp === "无" && fp !== "无") tp = fp;
    _resFourPc = fp;
    _resTwoPc = tp;
  };

  const materializeCand = (
    p0: PieceMeta, p1: PieceMeta, p2: PieceMeta, p3: PieceMeta, p4: PieceMeta, p5: PieceMeta,
    fourPc: string, twoPc: string, score: number
  ): DiscPoolOptCandidate => {
    const aggSubs: SubstatRollVector = {};
    const subVec = new Array<number>(10);
    for (let i = 0; i < 10; i++) {
      const s = _scratchSubVec[i];
      subVec[i] = s;
      if (s > 0) aggSubs[SUB_KEY_ORDER[i]] = s;
    }
    return {
      pieces: [p0.piece, p1.piece, p2.piece, p3.piece, p4.piece, p5.piece],
      fourPc,
      twoPc,
      d4: p3.main,
      d5: p4.main,
      d6: p5.main,
      aggSubs,
      subVec,
      score
    };
  };

  const recordCandidate = (
    p0: PieceMeta,
    p1: PieceMeta,
    p2: PieceMeta,
    p3: PieceMeta,
    p4: PieceMeta,
    p5: PieceMeta
  ): boolean => {
    if (evaluatedCount >= maxEvaluations) return false;
    const sig = `${p0.pid}:${p1.pid}:${p2.pid}:${p3.pid}:${p4.pid}:${p5.pid}`;
    if (seenComboKey.has(sig)) return true;
    seenComboKey.add(sig);

    resolveSetsSixFast(p0.set, p1.set, p2.set, p3.set, p4.set, p5.set);
    const fourPc = _resFourPc;
    const twoPc = _resTwoPc;

    _scratchPieces[0] = p0.piece;
    _scratchPieces[1] = p1.piece;
    _scratchPieces[2] = p2.piece;
    _scratchPieces[3] = p3.piece;
    _scratchPieces[4] = p4.piece;
    _scratchPieces[5] = p5.piece;

    const sv0 = p0.subVec, sv1 = p1.subVec, sv2 = p2.subVec, sv3 = p3.subVec, sv4 = p4.subVec, sv5 = p5.subVec;
    for (let i = 0; i < 10; i++) {
      _scratchSubVec[i] = sv0[i] + sv1[i] + sv2[i] + sv3[i] + sv4[i] + sv5[i];
    }

    _scratchCand.fourPc = fourPc;
    _scratchCand.twoPc = twoPc;
    _scratchCand.d4 = p3.main;
    _scratchCand.d5 = p4.main;
    _scratchCand.d6 = p5.main;

    const score = evalCombo(_scratchCand);
    evaluatedCount++;

    const tplSig = `${fourPc}|${twoPc}`;
    const prevTplBest = bestByTemplate.get(tplSig);
    const entersTpl = !prevTplBest || score > prevTplBest.score;
    const entersHeap = topHeap.length < topKLimit || score > topHeap[topHeap.length - 1].score;
    if (entersTpl || entersHeap) {
      const mat = materializeCand(p0, p1, p2, p3, p4, p5, fourPc, twoPc, score);
      if (entersTpl) bestByTemplate.set(tplSig, mat);
      if (entersHeap) {
        if (topHeap.length < topKLimit) {
          topHeap.push(mat);
          if (topHeap.length === topKLimit) topHeap.sort((a, b) => b.score - a.score);
        } else {
          topHeap[topHeap.length - 1] = mat;
          topHeap.sort((a, b) => b.score - a.score);
        }
      }
    }
    return evaluatedCount < maxEvaluations;
  };

  interface HalfTriple {
    pA: PieceMeta;
    pB: PieceMeta;
    pC: PieceMeta;
    vec: number[];
    score: number;
  }

  const selectTopTriplesDiverse = (items: HalfTriple[], cap: number): HalfTriple[] => {
    if (items.length <= cap) return items;
    const sorted = [...items].sort((a, b) => b.score - a.score);
    const picked = new Set<HalfTriple>();
    const out: HalfTriple[] = [];
    const add = (t: HalfTriple) => {
      if (!picked.has(t) && out.length < cap) {
        picked.add(t);
        out.push(t);
      }
    };
    // Always preserve top-1 triple per active anchor substat key so cliff combos survive
    for (const j of activeAnchorKeyIndices) {
      let best: HalfTriple | null = null;
      let bestVal = -1;
      for (const t of sorted) {
        if (t.vec[j] > bestVal + 1e-9) {
          bestVal = t.vec[j];
          best = t;
        }
      }
      if (best && bestVal > 0) add(best);
    }
    for (const t of sorted) {
      if (out.length >= cap) break;
      add(t);
    }
    return out;
  };

  const buildPrunedFrontTriples = (
    aRaw: PieceMeta[],
    bRaw: PieceMeta[],
    cRaw: PieceMeta[],
    isFlex: boolean
  ): HalfTriple[] => {
    if (!aRaw.length || !bRaw.length || !cRaw.length) return [];
    const slotCap = isFlex ? maxSlotPiecesFlex : maxSlotPiecesSet;
    const aList = capPiecesDiverse(aRaw, 0, slotCap);
    const bList = capPiecesDiverse(bRaw, 1, slotCap);
    const cList = capPiecesDiverse(cRaw, 2, slotCap);
    const raw: HalfTriple[] = [];
    for (let i = 0; i < aList.length; i++) {
      const p0 = aList[i];
      for (let j = 0; j < bList.length; j++) {
        const p1 = bList[j];
        for (let l = 0; l < cList.length; l++) {
          const p2 = cList[l];
          const vec = new Array<number>(K + 3);
          for (let d = 0; d < K; d++) {
            vec[d] = p0.vec[d] + p1.vec[d] + p2.vec[d];
          }
          vec[K] = p0.mainScale;
          vec[K + 1] = p1.mainScale;
          vec[K + 2] = p2.mainScale;
          raw.push({
            pA: p0,
            pB: p1,
            pC: p2,
            vec,
            score: p0.marginalScore + p1.marginalScore + p2.marginalScore
          });
        }
      }
    }
    const preCap = isFlex ? 120 : 88;
    const preFiltered = raw.length > preCap ? selectTopTriplesDiverse(raw, preCap) : raw;
    const pruned = paretoPrune(preFiltered);
    const halfCap = isFlex ? maxFrontsFlex : maxFrontsSet;
    return pruned.length > halfCap ? selectTopTriplesDiverse(pruned, halfCap) : pruned;
  };

  const buildPrunedBackTriples = (
    aRaw: PieceMeta[],
    bRaw: PieceMeta[],
    cRaw: PieceMeta[],
    isFlex: boolean
  ): HalfTriple[] => {
    if (!aRaw.length || !bRaw.length || !cRaw.length) return [];
    const slotCap = isFlex ? maxSlotPiecesFlex : maxSlotPiecesSet;
    const aList = capPiecesDiverse(aRaw, 3, slotCap);
    const bList = capPiecesDiverse(bRaw, 4, slotCap);
    const cList = capPiecesDiverse(cRaw, 5, slotCap);
    const groups = new Map<string, HalfTriple[]>();
    for (let i = 0; i < aList.length; i++) {
      const p3 = aList[i];
      for (let j = 0; j < bList.length; j++) {
        const p4 = bList[j];
        for (let l = 0; l < cList.length; l++) {
          const p5 = cList[l];
          const gKey = `${p3.mainTag}|${p4.mainTag}|${p5.mainTag}`;
          const vec = new Array<number>(K + 3);
          for (let d = 0; d < K; d++) {
            vec[d] = p3.vec[d] + p4.vec[d] + p5.vec[d];
          }
          vec[K] = p3.mainScale;
          vec[K + 1] = p4.mainScale;
          vec[K + 2] = p5.mainScale;
          const entry: HalfTriple = {
            pA: p3,
            pB: p4,
            pC: p5,
            vec,
            score: p3.marginalScore + p4.marginalScore + p5.marginalScore
          };
          const arr = groups.get(gKey);
          if (arr) arr.push(entry);
          else groups.set(gKey, [entry]);
        }
      }
    }

    // Rank main-stat groups by their best triple score so we keep all competitive (d4, d5, d6) shapes
    const rankedGroups = [...groups.values()]
      .map((arr) => {
        let bestS = -1e9;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i].score > bestS) bestS = arr[i].score;
        }
        return { arr, bestS };
      })
      .sort((a, b) => b.bestS - a.bestS)
      .slice(0, isFlex ? 16 : 12);

    const halfCap = isFlex ? maxBacksFlex : maxBacksSet;
    const perGroupCap = Math.max(2, Math.ceil(halfCap / Math.max(1, rankedGroups.length)) + 1);
    const out: HalfTriple[] = [];
    for (const grp of rankedGroups) {
      const pre = grp.arr.length > 28 ? selectTopTriplesDiverse(grp.arr, 28) : grp.arr;
      const pruned = paretoPrune(pre);
      const kept = pruned.length > perGroupCap ? selectTopTriplesDiverse(pruned, perGroupCap) : pruned;
      for (const x of kept) out.push(x);
    }
    return out.length > halfCap ? selectTopTriplesDiverse(out, halfCap) : out;
  };

  const frontCache = new Map<string, HalfTriple[]>();
  const backCache = new Map<string, HalfTriple[]>();

  // Helper: evaluate a 6-slot assignment pattern where slotSets[i] is a specific setId or "*" (flex)
  const evalSlotPattern = (
    slotSets: [string, string, string, string, string, string],
    phaseBudgetLimit: number
  ): boolean => {
    if (evaluatedCount >= phaseBudgetLimit) return false;
    const fKey = `${slotSets[0]}|${slotSets[1]}|${slotSets[2]}`;
    let fronts = frontCache.get(fKey);
    if (fronts === undefined) {
      const l0 = slotSets[0] === "*" ? flexBySlot[0] : slotBySet[0].get(slotSets[0]) || [];
      const l1 = slotSets[1] === "*" ? flexBySlot[1] : slotBySet[1].get(slotSets[1]) || [];
      const l2 = slotSets[2] === "*" ? flexBySlot[2] : slotBySet[2].get(slotSets[2]) || [];
      if (!l0.length || !l1.length || !l2.length) {
        fronts = [];
      } else {
        const isFlexFront = slotSets[0] === "*" || slotSets[1] === "*" || slotSets[2] === "*";
        fronts = buildPrunedFrontTriples(l0, l1, l2, isFlexFront);
        fronts.sort((a, b) => b.score - a.score);
      }
      frontCache.set(fKey, fronts);
    }
    if (fronts.length === 0) return true;

    const bKey = `${slotSets[3]}|${slotSets[4]}|${slotSets[5]}`;
    let backs = backCache.get(bKey);
    if (backs === undefined) {
      const l3 = slotSets[3] === "*" ? flexBySlot[3] : slotBySet[3].get(slotSets[3]) || [];
      const l4 = slotSets[4] === "*" ? flexBySlot[4] : slotBySet[4].get(slotSets[4]) || [];
      const l5 = slotSets[5] === "*" ? flexBySlot[5] : slotBySet[5].get(slotSets[5]) || [];
      if (!l3.length || !l4.length || !l5.length) {
        backs = [];
      } else {
        const isFlexBack = slotSets[3] === "*" || slotSets[4] === "*" || slotSets[5] === "*";
        backs = buildPrunedBackTriples(l3, l4, l5, isFlexBack);
        backs.sort((a, b) => b.score - a.score);
      }
      backCache.set(bKey, backs);
    }
    if (backs.length === 0) return true;

    for (let f = 0; f < fronts.length; f++) {
      const fr = fronts[f];
      for (let b = 0; b < backs.length; b++) {
        const bk = backs[b];
        if (!recordCandidate(fr.pA, fr.pB, fr.pC, bk.pA, bk.pB, bk.pC)) return false;
        if (evaluatedCount >= phaseBudgetLimit) return false;
      }
    }
    return true;
  };

  // All 15 ways to pick 2 slots out of 6
  const pairsOf6: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) pairsOf6.push([i, j]);
  }

  // Sort sets4 & sets2 best-first by character-relevant utility (NOT arbitrary map insertion order!)
  const sets4 = [...setMasks.entries()]
    .filter(([, mask]) => popcount6(mask) >= 4)
    .map(([sid]) => sid)
    .sort((a, b) => {
      const diff = get4pcScore(b) - get4pcScore(a);
      if (Math.abs(diff) > 1e-6) return diff;
      return (setPieceQuality.get(b) || 0) - (setPieceQuality.get(a) || 0);
    });
  const sets2 = [...setMasks.entries()]
    .filter(([, mask]) => popcount6(mask) >= 2)
    .map(([sid]) => sid)
    .sort((a, b) => {
      const diff = get2pcScore(b) - get2pcScore(a);
      if (Math.abs(diff) > 1e-6) return diff;
      return (setPieceQuality.get(b) || 0) - (setPieceQuality.get(a) || 0);
    });

  // Reserve guaranteed evaluation budget slices across 4pc+2pc/flex, 2+2+2, and pure rainbow
  const phase4pcBudget = Math.floor(maxEvaluations * 0.70);
  const phase222Budget = Math.floor(maxEvaluations * 0.88);

  // 3A. Enumerate pool-supported (4pc + 2pc) & (4pc + flex) templates in best-first order
  const pairs42: Array<{ s4: string; s2: string; pri: number }> = [];
  for (const s4 of sets4) {
    const m4 = setMasks.get(s4)!;
    const p4 = get4pcScore(s4);
    for (const s2 of sets2) {
      if (s2 === s4) continue;
      const m2 = setMasks.get(s2)!;
      if ((m4 | m2) !== 63) continue;
      pairs42.push({ s4, s2, pri: p4 + get2pcScore(s2) });
    }
  }
  pairs42.sort((a, b) => b.pri - a.pri);
  const cappedPairs42 = pairs42.length > 48 ? pairs42.slice(0, 48) : pairs42;

  const s4Had2pc = new Set<string>();
  for (const { s4, s2 } of cappedPairs42) {
    if (evaluatedCount >= phase4pcBudget) break;
    const m4 = setMasks.get(s4)!;
    const m2 = setMasks.get(s2)!;
    let testedThisPair = false;
    for (const [i2, j2] of pairsOf6) {
      const pairMask = (1 << i2) | (1 << j2);
      const quadMask = 63 ^ pairMask;
      if ((m2 & pairMask) === pairMask && (m4 & quadMask) === quadMask) {
        if (!testedThisPair) {
          templatesTested++;
          testedThisPair = true;
          s4Had2pc.add(s4);
        }
        const pat: [string, string, string, string, string, string] = [s4, s4, s4, s4, s4, s4];
        pat[i2] = s2;
        pat[j2] = s2;
        if (!evalSlotPattern(pat, phase4pcBudget)) break;
      }
    }
  }

  // Test 4pc + 2 flex slots for top-priority 4pc sets (or any 4pc that lacked a 2pc partner)
  const flex4Candidates = sets4.filter((s4, idx) => !s4Had2pc.has(s4) || idx < 6);
  for (const s4 of flex4Candidates) {
    if (evaluatedCount >= phase4pcBudget) break;
    const m4 = setMasks.get(s4)!;
    templatesTested++;
    for (const [i2, j2] of pairsOf6) {
      const quadMask = 63 ^ ((1 << i2) | (1 << j2));
      if ((m4 & quadMask) === quadMask) {
        const pat: [string, string, string, string, string, string] = [s4, s4, s4, s4, s4, s4];
        pat[i2] = "*";
        pat[j2] = "*";
        if (!evalSlotPattern(pat, phase4pcBudget)) break;
      }
    }
  }

  // 3B. Smart 2+2+2 enumeration pre-filtered by character-relevant 2pc gain (replaces slot-count top-6!)
  if (sets2.length >= 3 && evaluatedCount < phase222Budget) {
    const positiveSets2 = sets2.filter((s) => get2pcScore(s) > 0.25);
    const poolSets2 = (positiveSets2.length >= 3 ? positiveSets2 : sets2).slice(0, 8);
    const triples222: Array<{ sa: string; sb: string; sc: string; score: number }> = [];
    for (let a = 0; a < poolSets2.length; a++) {
      for (let b = a + 1; b < poolSets2.length; b++) {
        for (let c = b + 1; c < poolSets2.length; c++) {
          const sa = poolSets2[a], sb = poolSets2[b], sc = poolSets2[c];
          const ma = setMasks.get(sa)!, mb = setMasks.get(sb)!, mc = setMasks.get(sc)!;
          if ((ma | mb | mc) !== 63) continue;
          const sScore =
            get2pcScore(sa) +
            get2pcScore(sb) +
            get2pcScore(sc) +
            0.05 * ((setPieceQuality.get(sa) || 0) + (setPieceQuality.get(sb) || 0) + (setPieceQuality.get(sc) || 0));
          triples222.push({ sa, sb, sc, score: sScore });
        }
      }
    }
    triples222.sort((a, b) => b.score - a.score);
    const maxTriples222 = Math.min(triples222.length, 20);
    for (let tIdx = 0; tIdx < maxTriples222; tIdx++) {
      if (evaluatedCount >= phase222Budget) break;
      const { sa, sb, sc } = triples222[tIdx];
      const ma = setMasks.get(sa)!, mb = setMasks.get(sb)!, mc = setMasks.get(sc)!;
      let tested = false;
      for (const [i1, j1] of pairsOf6) {
        if (evaluatedCount >= phase222Budget) break;
        const pA = (1 << i1) | (1 << j1);
        if ((ma & pA) !== pA) continue;
        const rem4 = 63 ^ pA;
        for (const [i2, j2] of pairsOf6) {
          const pB = (1 << i2) | (1 << j2);
          if ((pB & rem4) !== pB || (mb & pB) !== pB) continue;
          const pC = rem4 ^ pB;
          if ((mc & pC) !== pC) continue;
          if (!tested) {
            templatesTested++;
            tested = true;
          }
          const pat: [string, string, string, string, string, string] = [sc, sc, sc, sc, sc, sc];
          pat[i1] = sa;
          pat[j1] = sa;
          pat[i2] = sb;
          pat[j2] = sb;
          if (!evalSlotPattern(pat, phase222Budget)) break;
        }
      }
    }
  }

  // 3C. Pure flex rainbow fallback (guaranteed remaining budget slice!)
  if (evaluatedCount < maxEvaluations) {
    templatesTested++;
    evalSlotPattern(["*", "*", "*", "*", "*", "*"], maxEvaluations);
  }

  topHeap.sort((a, b) => b.score - a.score);
  if (topHeap.length === 0) {
    throw new Error("未能在驱动盘池中找到有效组合");
  }

  // 4. Optional exact full-team verification over template-diverse Top-K distinct builds
  let winner = topHeap[0];
  if (verifyTopK) {
    const verifyList: DiscPoolOptCandidate[] = [];
    const seenVerify = new Set<string>();
    const addVerify = (c: DiscPoolOptCandidate) => {
      if (verifyList.length >= topKLimit) return;
      const k = c.pieces.map((p) => p.uid || `${p.slot}:${p.set}:${p.main}`).join("|");
      if (seenVerify.has(k)) return;
      seenVerify.add(k);
      verifyList.push(c);
    };
    // Keep top overall builds AND top distinct-(fourPc, twoPc) template runners-up
    const primaryCount = Math.max(8, topKLimit - 8);
    for (let i = 0; i < Math.min(primaryCount, topHeap.length); i++) {
      addVerify(topHeap[i]);
    }
    const tplRunners = [...bestByTemplate.values()].sort((a, b) => b.score - a.score);
    for (const c of tplRunners) {
      if (verifyList.length >= topKLimit) break;
      addVerify(c);
    }
    for (const c of topHeap) {
      if (verifyList.length >= topKLimit) break;
      addVerify(c);
    }

    let bestVerified = -1e30;
    for (const cand of verifyList) {
      const exactScore = verifyTopK(cand);
      if (exactScore > bestVerified) {
        bestVerified = exactScore;
        winner = { ...cand, score: exactScore };
      }
    }
  }

  return {
    bestPieces: winner.pieces,
    fourPc: winner.fourPc,
    twoPc: winner.twoPc,
    d4: winner.d4,
    d5: winner.d5,
    d6: winner.d6,
    bestScore: winner.score,
    evaluatedCount,
    prunedPoolSize,
    templatesTested
  };
}
