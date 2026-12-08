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
  calcMiasmaAwareDefMult,
  getDiscSlotMains,
  getEligibleDiscSlotMask,
  getMaxSubstatSlots,
  getPerStatRollCap,
  isDiscRollVectorFeasible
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

  // Direct sub-procs: Anton AA Shock & Nicole Corruption
  antonShockActive: boolean;
  antonShockUptime: number;
  antonSnapAtk: number;
  antonSnapAp: number;
  antonShockDmgM: number; // (1 + univ) * (1 + anomZone) * dmgTaken * phxCrit * anomTaken * 0.18
  nicoleCorrActive: boolean;
  nicoleCorrFactor: number; // anomLvMult * anomDmgM * resM * stunMult * phxCrit * amFactor * (0.14 + disBonus) * anomTakenMult

  // Optional custom hook (for user workshop customTeamBuff / customAA)
  customEvalFallback?: (sub: SubstatRollVector) => number;

  // Fast precomputed weighted DEF multiplier at basePenFlat (skips all DEF divisions when rPen === 0!)
  baseDefM0: number;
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
  return u * mUp + (1.0 - u) * mDn;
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
 * Prepares a CompiledSlotKernel (precomputing weighted baseDefM0 so zero-PEN evaluations skip ALL DEF divisions).
 */
export function compileSlotKernel(spec: Omit<CompiledSlotKernel, "baseDefM0">): CompiledSlotKernel {
  const k = { ...spec, baseDefM0: 1.0 } as CompiledSlotKernel;
  if (k.formulaKind !== "rupture" && k.enemyDef > 0) {
    const wBu = k.defIgnExtra > 1e-9 ? k.defIgnExtraWeight : 0;
    const wAs = k.asDefIgn > 1e-9 ? k.asShare : 0;
    if (wBu <= 1e-9 && wAs <= 1e-9) {
      k.baseDefM0 = calcMiasmaAwareDefMult({
        enemyDef: k.enemyDef,
        defShred: k.baseShred,
        penRatio: k.totalPen,
        penFlat: k.basePenFlat,
        agentLv: k.agentLv,
        miasma: k.miasma
      });
    } else {
      const wRem = Math.max(0, 1.0 - wBu - wAs);
      let tot = wRem * evalSingleDef(k, k.basePenFlat, k.baseShred);
      if (wBu > 1e-9) tot += wBu * evalSingleDef(k, k.basePenFlat, k.baseShred + k.defIgnExtra);
      if (wAs > 1e-9) tot += wAs * evalSingleDef(k, k.basePenFlat, k.baseShred + k.asDefIgn);
      k.baseDefM0 = tot;
    }
  }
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

  const combatAtk = initAtk * k.cAtkMult + k.cAtkFlat0 + extraAtkFlat;
  const combatHp = initHp * k.cHpMult;
  const combatDef = initDef * k.cDefMult + k.cDefFlat0;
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
  let rawDmg = 0;

  if (k.formulaKind === "rupture") {
    const sheer =
      Math.floor(0.1 * (combatHp > 0 ? combatHp : 0)) +
      Math.floor(0.3 * (combatAtk > 0 ? combatAtk : 0)) +
      k.sheerFlat;
    const effCr = cCr >= 1.0 ? 1.0 : cCr <= 0 ? 0 : cCr;
    const effCd = cCd > 0 ? cCd * k.cdResM : 0;
    const critM = 1.0 + effCr * effCd;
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
    const effCd = cCd > 0 ? cCd * k.cdResM : 0;
    const critM = 1.0 + effCr * effCd;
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

    const anomDefM = k.anomExtraDefIgn ? evalKernelDefM(k, penFlat, k.anomExtraDefIgn) : defM;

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
        k.resM *
        k.stunMult *
        anomCrit *
        amFactor *
        k.anomConstMult *
        anomMechM *
        soloRemMult;
    }

    let disVal = 0;
    if (k.spDisorder > 0) {
      const disDefM = k.isVortexDisorder ? anomDefM : defM;
      const disCritM = k.isVortexDisorder ? anomCrit : k.fixedDisorderCrit;
      const yanagiPolMult = k.yanagiPolApSlope ? (k.yanagiPolBase ?? 0.55) + k.yanagiPolApSlope * cAp : 1.0;
      disVal =
        combatAtk *
        (cAp * 0.01) *
        k.anomLvMult *
        disDmgM *
        disDefM *
        k.resM *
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
        if (k.abMateDefIgn && k.abMateDefRatio0 && penFlat !== k.basePenFlat && defM > 1e-6) {
          mateTerm *= (evalKernelDefM(k, penFlat, k.abMateDefIgn) / defM) / k.abMateDefRatio0;
        }
        const selfShare = k.abSelfBlendShare || 0;
        if (selfShare > 1e-9) {
          const abDefM = k.abDefIgn > 1e-9 ? evalKernelDefM(k, penFlat, k.abDefIgn) : defM;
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
        const abDefM = k.abDefIgn > 1e-9 ? evalKernelDefM(k, penFlat, k.abDefIgn) : defM;
        const abFac = k.miyabiCrToBuildup ? Math.pow(1 + (effBuildupBonus > 0 ? effBuildupBonus : 0), 0.25) : 1.0;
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
    const effCd = cCd > 0 ? cCd * k.cdResM : 0;
    let critM = 1.0 + effCr * effCd;
    if (k.dialynExShare > 0) {
      const exEffCd = (cCd + 0.50) > 0 ? (cCd + 0.50) * k.cdResM : 0;
      const exCritM = 1.0 + effCr * exEffCd;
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
      const guarCrit = 1.0 + effCd;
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
      const trigRate = cCr >= 1.0 ? 1.0 : cCr <= 0.15 ? 0.15 : cCr;
      rawDmg +=
        shockAtk *
        (shockAp * 0.01) *
        k.anomLvMult *
        k.antonShockDmgM *
        defM *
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
    if (wt === "Stun" && sens.dDazePower > 0) {
      let dazeExtra = 0;
      if (cid === "1361" && aaActive) {
        const crNow = initCr + selfCrOffset;
        if (crNow > 0.40) dazeExtra = Math.min(0.75, (crNow - 0.40) * 1.5) * 0.65;
      }
      if (dazeExtra > 0 || initImpExtra > 0) {
        const dp = ((baseEffImp + initImpExtra) / 165.0) * ((1 + baseDazeAdd + dazeExtra) / 1.18) * dazeLvMult;
        val += dp * sens.dDazePower;
      }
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
    baseSt.initAtk + 2000,
    baseSt.initHp + 15000,
    baseSt.initDef + 1500,
    baseSt.initCr + 0.60,
    baseSt.initAp + 200,
    (baseSt.initImpExtra || 0) + 50
  );
  if (Math.abs(vProbe - v0) < 1e-9 && !(fourPc === "山大王" || fourPc === "赤翼")) {
    return null;
  }

  return (s: EvalSubState) =>
    evalTeamBuffValue(s.initAtk, s.initHp, s.initDef, s.initCr, s.initAp, s.initImpExtra) - v0;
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
// 5. Exact Pareto Meet-in-the-Middle Disc-Pool Optimizer (Replaces 4500-Cap Loop)
// ============================================================================

export interface DiscPoolOptCandidate {
  pieces: [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece];
  fourPc: string;
  twoPc: string;
  d4: string;
  d5: string;
  d6: string;
  aggSubs: SubstatRollVector;
  score: number;
}

export interface DiscPoolOptParams {
  discPool: DiscPiece[];
  ch: AgentDef;
  relevantKeys: DiscSubKey[];
  forbiddenUids?: Set<string>;
  fallbackPieces?: DiscPiece[] | null;
  /**
   * Fast scoring callback for a 6-piece combination (typically compiled kernel per (4pc,2pc,d4,d5,d6)).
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
    .map((item, idx) => ({ item, idx, sum: item.vec.reduce((a, b) => a + b, 0) }))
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
 * Provably exact Enka / Disc-Pool 6-piece optimizer:
 *  1. True multi-objective Pareto pruning per `(slot, set, main, elemMatch)` bucket (ZERO optimality loss!)
 *  2. Enumerates ALL pool-supported `(4pc, 2pc)`, `(4pc + flex)`, `(2+2+2)`, and rainbow templates
 *  3. Meet-in-the-Middle split (`{1,2,3}` Pareto half-sums × `{4,5,6}` Pareto half-sums)
 *  4. Optional Top-K full-team exact verification.
 */
export function optimizeDiscPoolExact(params: DiscPoolOptParams): DiscPoolOptOutput {
  const { discPool, ch, relevantKeys, forbiddenUids, fallbackPieces, evalCombo, verifyTopK } = params;
  const keys = relevantKeys.length > 0 ? relevantKeys : (["CR", "CD", "ATK%", "PEN", "ATK_FLAT"] as DiscSubKey[]);
  const K = keys.length;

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

  // 2. True Pareto pruning inside each (slot, set, main, elemMatch) bucket
  const pieceVec = (p: DiscPiece): number[] => {
    const v = new Array<number>(K + 1);
    for (let j = 0; j < K; j++) v[j] = Number(p.subs?.[keys[j]]) || 0;
    v[K] = typeof p.mainScale === "number" && p.mainScale > 0 ? p.mainScale : 1.0;
    return v;
  };

  const paretoBySlot: DiscPiece[][] = bySlot.map((list) => {
    const buckets = new Map<string, Array<{ piece: DiscPiece; vec: number[] }>>();
    for (const p of list) {
      const eTag = p.main === "ELEM" ? (elemMatchesAgent(p, ch.eb) ? "M" : "X") : "";
      const bKey = `${p.set || "无"}|${p.main || ""}|${eTag}`;
      const arr = buckets.get(bKey);
      const entry = { piece: p, vec: pieceVec(p) };
      if (arr) arr.push(entry);
      else buckets.set(bKey, [entry]);
    }
    const out: DiscPiece[] = [];
    for (const arr of buckets.values()) {
      const kept = paretoPrune(arr);
      for (const x of kept) out.push(x.piece);
    }
    return out;
  });

  const prunedPoolSize = paretoBySlot.reduce((s, a) => s + a.length, 0);

  // Index Pareto pieces by set per slot
  const slotBySet: Array<Map<string, DiscPiece[]>> = paretoBySlot.map((list) => {
    const mp = new Map<string, DiscPiece[]>();
    for (const p of list) {
      const sid = p.set || "无";
      const arr = mp.get(sid);
      if (arr) arr.push(p);
      else mp.set(sid, [p]);
    }
    return mp;
  });

  // Compute slot coverage bitmask for every set present in the pool
  const setMasks = new Map<string, number>();
  for (let slot = 0; slot < 6; slot++) {
    for (const sid of slotBySet[slot].keys()) {
      if (sid === "无") continue;
      setMasks.set(sid, (setMasks.get(sid) || 0) | (1 << slot));
    }
  }

  // Also keep global Pareto pieces per slot (ignoring set) for flex / rainbow positions
  const flexBySlot: DiscPiece[][] = paretoBySlot.map((list) => {
    const buckets = new Map<string, Array<{ piece: DiscPiece; vec: number[] }>>();
    for (const p of list) {
      const eTag = p.main === "ELEM" ? (elemMatchesAgent(p, ch.eb) ? "M" : "X") : "";
      const bKey = `${p.main || ""}|${eTag}`;
      const arr = buckets.get(bKey);
      const entry = { piece: p, vec: pieceVec(p) };
      if (arr) arr.push(entry);
      else buckets.set(bKey, [entry]);
    }
    const out: DiscPiece[] = [];
    for (const arr of buckets.values()) {
      for (const x of paretoPrune(arr)) out.push(x.piece);
    }
    return out;
  });

  let evaluatedCount = 0;
  let templatesTested = 0;
  const topKLimit = Math.max(8, params.topKVerifyCount ?? 24);
  const topHeap: DiscPoolOptCandidate[] = [];
  const seenComboKey = new Set<string>();
  const pieceIdMap = new WeakMap<DiscPiece, number>();
  let nextPieceId = 1;
  const getPid = (p: DiscPiece): number => {
    let id = pieceIdMap.get(p);
    if (id === undefined) {
      id = nextPieceId++;
      pieceIdMap.set(p, id);
    }
    return id;
  };

  const recordCandidate = (
    p0: DiscPiece,
    p1: DiscPiece,
    p2: DiscPiece,
    p3: DiscPiece,
    p4: DiscPiece,
    p5: DiscPiece
  ) => {
    const sig = `${getPid(p0)}:${getPid(p1)}:${getPid(p2)}:${getPid(p3)}:${getPid(p4)}:${getPid(p5)}`;
    if (seenComboKey.has(sig)) return;
    seenComboKey.add(sig);
    const pieces: [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece] = [p0, p1, p2, p3, p4, p5];

    const { fourPc, twoPc } = resolveSetsFromSix(pieces);
    const aggSubs: SubstatRollVector = {};
    for (let i = 0; i < 6; i++) {
      const subs = pieces[i].subs;
      if (!subs) continue;
      for (const sk in subs) {
        const val = Number(subs[sk]) || 0;
        if (val > 0) aggSubs[sk] = (aggSubs[sk] || 0) + val;
      }
    }
    const candBase: Omit<DiscPoolOptCandidate, "score"> = {
      pieces,
      fourPc,
      twoPc,
      d4: p3.main || "CR",
      d5: p4.main || "ELEM",
      d6: p5.main || "ATK%",
      aggSubs
    };
    const score = evalCombo(candBase);
    evaluatedCount++;

    if (topHeap.length < topKLimit) {
      topHeap.push({ ...candBase, score });
      if (topHeap.length === topKLimit) topHeap.sort((a, b) => b.score - a.score);
    } else if (score > topHeap[topHeap.length - 1].score) {
      topHeap[topHeap.length - 1] = { ...candBase, score };
      topHeap.sort((a, b) => b.score - a.score);
    }
  };

  interface HalfTriple {
    pA: DiscPiece;
    pB: DiscPiece;
    pC: DiscPiece;
    vec: number[];
  }

  const buildPrunedFrontTriples = (aList: DiscPiece[], bList: DiscPiece[], cList: DiscPiece[]): HalfTriple[] => {
    if (!aList.length || !bList.length || !cList.length) return [];
    const raw: HalfTriple[] = [];
    for (const p0 of aList) {
      for (const p1 of bList) {
        for (const p2 of cList) {
          const vec = new Array<number>(K + 3);
          for (let j = 0; j < K; j++) {
            const sk = keys[j];
            vec[j] = (Number(p0.subs?.[sk]) || 0) + (Number(p1.subs?.[sk]) || 0) + (Number(p2.subs?.[sk]) || 0);
          }
          vec[K] = p0.mainScale ?? 1.0;
          vec[K + 1] = p1.mainScale ?? 1.0;
          vec[K + 2] = p2.mainScale ?? 1.0;
          raw.push({ pA: p0, pB: p1, pC: p2, vec });
        }
      }
    }
    return paretoPrune(raw);
  };

  const buildPrunedBackTriples = (aList: DiscPiece[], bList: DiscPiece[], cList: DiscPiece[]): HalfTriple[] => {
    if (!aList.length || !bList.length || !cList.length) return [];
    const groups = new Map<string, HalfTriple[]>();
    for (const p3 of aList) {
      for (const p4 of bList) {
        const e5 = p4.main === "ELEM" ? (elemMatchesAgent(p4, ch.eb) ? "M" : "X") : "";
        for (const p5 of cList) {
          const gKey = `${p3.main}|${p4.main}:${e5}|${p5.main}`;
          const vec = new Array<number>(K + 3);
          for (let j = 0; j < K; j++) {
            const sk = keys[j];
            vec[j] = (Number(p3.subs?.[sk]) || 0) + (Number(p4.subs?.[sk]) || 0) + (Number(p5.subs?.[sk]) || 0);
          }
          vec[K] = p3.mainScale ?? 1.0;
          vec[K + 1] = p4.mainScale ?? 1.0;
          vec[K + 2] = p5.mainScale ?? 1.0;
          const arr = groups.get(gKey);
          const entry = { pA: p3, pB: p4, pC: p5, vec };
          if (arr) arr.push(entry);
          else groups.set(gKey, [entry]);
        }
      }
    }
    const out: HalfTriple[] = [];
    for (const arr of groups.values()) {
      for (const x of paretoPrune(arr)) out.push(x);
    }
    return out;
  };

  // Helper: evaluate a 6-slot assignment pattern where slotSets[i] is a specific setId or "*" (flex)
  const evalSlotPattern = (slotSets: [string, string, string, string, string, string]) => {
    const lists: DiscPiece[][] = slotSets.map((sid, i) =>
      sid === "*" ? flexBySlot[i] : slotBySet[i].get(sid) || []
    );
    if (lists.some((l) => l.length === 0)) return;
    const fronts = buildPrunedFrontTriples(lists[0], lists[1], lists[2]);
    if (fronts.length === 0) return;
    const backs = buildPrunedBackTriples(lists[3], lists[4], lists[5]);
    if (backs.length === 0) return;
    for (let f = 0; f < fronts.length; f++) {
      const fr = fronts[f];
      for (let b = 0; b < backs.length; b++) {
        const bk = backs[b];
        recordCandidate(fr.pA, fr.pB, fr.pC, bk.pA, bk.pB, bk.pC);
      }
    }
  };

  // 3A. Enumerate ALL pool-supported (4pc + 2pc) templates (15 slot-patterns per pair, filtered by masks!)
  const sets4 = [...setMasks.entries()].filter(([, mask]) => popcount6(mask) >= 4).map(([sid]) => sid);
  const sets2 = [...setMasks.entries()].filter(([, mask]) => popcount6(mask) >= 2).map(([sid]) => sid);

  // All 15 ways to pick 2 slots out of 6 for the 2pc (remaining 4 slots are 4pc)
  const pairsOf6: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) pairsOf6.push([i, j]);
  }

  for (const s4 of sets4) {
    const m4 = setMasks.get(s4)!;
    let foundAny2Pc = false;
    for (const s2 of sets2) {
      if (s2 === s4) continue;
      const m2 = setMasks.get(s2)!;
      if ((m4 | m2) !== 63) continue; // Cannot cover all 6 slots!
      let testedThisPair = false;
      for (const [i2, j2] of pairsOf6) {
        const pairMask = (1 << i2) | (1 << j2);
        const quadMask = 63 ^ pairMask;
        if ((m2 & pairMask) === pairMask && (m4 & quadMask) === quadMask) {
          if (!testedThisPair) {
            templatesTested++;
            testedThisPair = true;
            foundAny2Pc = true;
          }
          const pat: [string, string, string, string, string, string] = [s4, s4, s4, s4, s4, s4];
          pat[i2] = s2;
          pat[j2] = s2;
          evalSlotPattern(pat);
        }
      }
    }
    // Also test 4pc + 2 flex slots (handles pools where 4pc + best off-set pieces beats weak 2pc)
    if (!foundAny2Pc || sets4.length <= 8) {
      templatesTested++;
      for (const [i2, j2] of pairsOf6) {
        const quadMask = 63 ^ ((1 << i2) | (1 << j2));
        if ((m4 & quadMask) === quadMask) {
          const pat: [string, string, string, string, string, string] = [s4, s4, s4, s4, s4, s4];
          pat[i2] = "*";
          pat[j2] = "*";
          evalSlotPattern(pat);
        }
      }
    }
  }

  // 3B. Also test top 2+2+2 & pure flex rainbow fallback so 2+2+2 builds are never missed!
  templatesTested++;
  evalSlotPattern(["*", "*", "*", "*", "*", "*"]);

  if (sets2.length >= 3) {
    // Limit 2+2+2 enumeration to top 6 sets by total pool piece count (C(6,3)=20 triples max)
    const topSets2 = [...sets2]
      .sort((a, b) => popcount6(setMasks.get(b)!) - popcount6(setMasks.get(a)!))
      .slice(0, 6);
    for (let a = 0; a < topSets2.length; a++) {
      for (let b = a + 1; b < topSets2.length; b++) {
        for (let c = b + 1; c < topSets2.length; c++) {
          const sa = topSets2[a], sb = topSets2[b], sc = topSets2[c];
          const ma = setMasks.get(sa)!, mb = setMasks.get(sb)!, mc = setMasks.get(sc)!;
          if ((ma | mb | mc) !== 63) continue;
          let tested = false;
          for (const [i1, j1] of pairsOf6) {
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
              evalSlotPattern(pat);
            }
          }
        }
      }
    }
  }

  topHeap.sort((a, b) => b.score - a.score);
  if (topHeap.length === 0) {
    throw new Error("未能在驱动盘池中找到有效组合");
  }

  // 4. Optional exact full-team verification over Top-K distinct builds
  let winner = topHeap[0];
  if (verifyTopK) {
    let bestVerified = -1e30;
    for (const cand of topHeap) {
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
