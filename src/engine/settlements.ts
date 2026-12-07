// ============================================================================
// ZZZ v3.4 Authentic Settlement Damage Formulas (Pure, Zero-Dependency Helpers)
// ============================================================================
// Covers:
// 1. Sunbringer (1601) 「烬痕 → 烬灭」 Snapshot Recorded True-DMG Settlement
//    (Core 60% qualifying moves + 40% all-squad Maim + M2/M4/M6 + Dual-Armorer)
// 2. Claret (1611) & Armorer 「残痕 → 毁伤 / 痛击 (Maim)」 Core Settlement
// 3. Hugo (1291) 「决算 (Totalize)」 Remaining-Stun Dynamic MV & Daze Refund
// 4. Abloom (异放) Per-Element Bar Scaling Ratios (Vivian / Aria / Promia / etc.)
// 5. Polarity Disorder (极性紊乱) Per-Agent Timeline Detonation Multipliers
// ============================================================================

export type SettlementAnomalyBar =
  | "Physical"
  | "Fire"
  | "Ice"
  | "Frost"
  | "Electric"
  | "Ether"
  | "Wind"
  | "Lumiflux";

// ----------------------------------------------------------------------------
// 1. Hugo (1291) Totalize ("决算") Official Formula
// ----------------------------------------------------------------------------
// Base bonus: +1000% MV
// Remaining Stun tRem <= 5s:      +280% per second (up to +1400%)
// Remaining Stun 5s < tRem <= 15s: +100% per second (up to +1000%)
// Hard cap: +3400% MV (at tRem >= 15s)
// Daze refund: 5% max Daze per remaining second, capped at 25% (at tRem >= 5s)
// ----------------------------------------------------------------------------

export const REF_HUGO_TOTALIZE_REM_SEC = 10.5;
export const REF_HUGO_TOTALIZE_MV_PCT = 2950; // 1000 + 5*280 + 5.5*100

export function calcHugoTotalizeMvPct(tRemSec: number): number {
  const rem = Math.max(0, Math.min(15.0, Number(tRemSec) || 0));
  const tier1 = Math.min(5.0, rem) * 280.0;
  const tier2 = Math.max(0, rem - 5.0) * 100.0;
  return Math.min(3400.0, 1000.0 + tier1 + tier2);
}

export function calcHugoTotalizeDazeRefundRatio(tRemSec: number): number {
  const rem = Math.max(0, Number(tRemSec) || 0);
  return Math.min(0.25, rem * 0.05);
}

// ----------------------------------------------------------------------------
// 2. Sunbringer (1601) 「烬痕 → 烬灭」 Official Core & Mindscape Formula
// ----------------------------------------------------------------------------
// Core Passive (Lv.F):
//   - 「执旌·聚锋」「焚夜·长暗终焉」「燃灯·永昼之炬」「一段大」「二段大」:
//     record 60% of actual damage dealt into 「烬痕」.
//   - All-squad 「毁伤 (Maim)」:
//     record 40% of actual damage dealt into 「烬痕」 (includes Armorer teammates!).
//   - 「烬灭」 detonation clears all 「烬痕」 and directly deducts equal HP (true DMG).
// M2: Other sharp skills also record 30% 「烬痕」; all 「烬痕」 buildup ×1.35.
// M4: First 聚锋 boosts next EX/Ult 「烬痕」 accumulation by +65% (cycle avg ×1.0975).
// M6: After Ult 「烬灭」, free special 「燃灯·永昼之炬」 triggers an extra 80% 「烬痕」 burst.
// ----------------------------------------------------------------------------

export const SUNBRINGER_M0_REF_JINMIE_RATIO = 0.414; // 0.59*0.60 + 0.15*0.40 at default shares
export const SUNBRINGER_M0_BASE_NORM = 1.0 / (1.0 + SUNBRINGER_M0_REF_JINMIE_RATIO);

export interface SunbringerJinmieProfile {
  coreRecordRate: number;        // 0.60 at Core F
  maimRecordRate: number;        // 0.40 at Core F
  otherRecordRate: number;       // 0 at M0-M1, 0.30 at M2+
  jinhenMult: number;            // 1.0 at M0-M1, 1.35 at M2+
  m4CoreBoost: number;           // 1.0 at M0-M3, 1.0975 at M4+
  m6DetonationMult: number;      // 1.0 at M0-M5, 1.336 at M6
  coreRecordShare: number;       // Fraction of non-Jinmie damage on core-recorded moves
  maimShare: number;             // Fraction of non-Jinmie damage on Maim
  otherDirectShare: number;      // Fraction of non-Jinmie damage on other direct moves
  selfJinmieRatio: number;       // Self Jinmie DMG / (DirectSharp + Maim)
  teammateMaimRecordRate: number;// Effective Jinmie ratio on Armorer teammates' Maim DMG
  baseNorm: number;              // Normalization factor preserving M0 single-Armorer calibration
}

export function calcSunbringerJinmieProfile(
  mLevel: number,
  coreBuffScale: number,
  shares: Record<string, number> = {}
): SunbringerJinmieProfile {
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(coreBuffScale) || 1.0));

  const maimShare = Math.max(0, Math.min(0.45, Number(shares.maim ?? 0.15)));
  const directShare = Math.max(0.05, 1.0 - maimShare);
  // Qualifying core-recorded skills: 聚锋 (~40% of basic) + 链齿/旗令强化E + 一段大/二段大
  const rawCoreShare = (Number(shares.basic) || 0) * 0.40 + (Number(shares.ex) || 0) + (Number(shares.ult) || 0);
  const coreRecordShare = Math.max(0.10, Math.min(directShare, rawCoreShare));
  const otherDirectShare = Math.max(0, directShare - coreRecordShare);

  const coreRecordRate = 0.60 * cScale;
  const maimRecordRate = 0.40 * cScale;
  const otherRecordRate = mc >= 2 ? 0.30 : 0.0;
  const jinhenMult = mc >= 2 ? 1.35 : 1.0;
  const m4CoreBoost = mc >= 4 ? 1.0975 : 1.0;
  const m6DetonationMult = mc >= 6 ? 1.336 : 1.0;

  const rawSelfRecord =
    coreRecordShare * coreRecordRate * m4CoreBoost +
    otherDirectShare * otherRecordRate +
    maimShare * maimRecordRate;

  const selfJinmieRatio = rawSelfRecord * jinhenMult * m6DetonationMult;
  const teammateMaimRecordRate = maimRecordRate * jinhenMult * m6DetonationMult;

  return {
    coreRecordRate,
    maimRecordRate,
    otherRecordRate,
    jinhenMult,
    m4CoreBoost,
    m6DetonationMult,
    coreRecordShare,
    maimShare,
    otherDirectShare,
    selfJinmieRatio,
    teammateMaimRecordRate,
    baseNorm: SUNBRINGER_M0_BASE_NORM
  };
}

// ----------------------------------------------------------------------------
// 3. Claret (1611) Core Maim ("痛击") Mindscape Multipliers
// ----------------------------------------------------------------------------

export function calcClaretMaimMult(mLevel: number): number {
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  let mult = 1.0;
  if (mc >= 1) mult *= 1.30; // M1: Maim DMG multiplier increased to 130%
  if (mc >= 6) mult *= 1.54; // M6: Chain & Ult heavy hits trigger extra free Maim
  return mult;
}

// ----------------------------------------------------------------------------
// 4. Abloom ("异放") Per-Element Bar Scaling Ratios
// ----------------------------------------------------------------------------
// Product of official Core F Abloom % per 10 AP × single-proc/tick Anomaly MV,
// normalized against reference 4.50 so cross-element differences are authentic:
//   Physical (Assault 713% × 0.75% = 5.35) -> 1.189 (plus Jane Crit!)
//   Ice/Frost (Shatter 500% × 1.08% = 5.40) -> 1.200
//   Fire (Burn tick 50% × 8.00% = 4.00)     -> 0.889 (plus Phione Crit!)
//   Electric (Shock tick 125% × 3.20% = 4.00) -> 0.889
//   Ether (Corruption tick 62.5% × 6.15% = 3.84) -> 0.854
//   Lumiflux (Luminize tick 135% × 3.07% = 4.15) -> 0.922
//   Wind (Wind Erosion 1150% × 0.32% = 3.68) -> 0.818
// ----------------------------------------------------------------------------

export const ABLOOM_BAR_FACTORS: Record<SettlementAnomalyBar, number> = {
  Physical: 1.189,
  Ice: 1.200,
  Frost: 1.200,
  Fire: 0.889,
  Electric: 0.889,
  Ether: 0.854,
  Lumiflux: 0.922,
  Wind: 0.818
};

// ----------------------------------------------------------------------------
// 5. Polarity Disorder ("极性紊乱") Timeline Detonation Scaling
// ----------------------------------------------------------------------------

export interface PolarityDisorderCalc {
  mv: number;        // In 100% ATK units
  mvPct: number;     // Rounded integer percent (e.g. 875)
  ratioLabel: string;
}

export function calcPolarityDisorderFromBase(
  cid: string,
  baseDisorderMv: number,
  mLevel = 0
): PolarityDisorderCalc {
  const safeBase = Math.max(4.5, Number(baseDisorderMv) || 11.5);
  if (cid === "1221") {
    // Yanagi: 15% of original Disorder + 3200% AP-scaled flat bonus (M2+ scales higher)
    const ratio = mLevel >= 2 ? 0.24 : 0.15;
    const flatEquiv = mLevel >= 2 ? 4.4 : 3.2;
    const mv = safeBase * ratio + flatEquiv + safeBase * 0.22;
    return { mv, mvPct: Math.round(mv * 100), ratioLabel: mLevel >= 2 ? "柳·极性紊乱(M2强化)" : "柳·极性紊乱(15%+精通直算)" };
  }
  if (cid === "1401") {
    // Alice: Polarity Assault triggers full-scale Polarity Disorder
    const mv = safeBase * 1.0;
    return { mv, mvPct: Math.round(mv * 100), ratioLabel: "爱丽丝·极性强击紊乱(100%)" };
  }
  if (cid === "1511") {
    // Nangong Yu: 25% Polarity Disorder
    const mv = safeBase * 0.25;
    return { mv, mvPct: Math.round(mv * 100), ratioLabel: "南宫羽·极性紊乱(25%)" };
  }
  if (cid === "1651") {
    // Kafka: high-frequency Lightning Surge Polarity Disorder (~75% base, M4 +60% chain proc)
    const ratio = mLevel >= 4 ? 0.85 : 0.75;
    const mv = safeBase * ratio;
    return { mv, mvPct: Math.round(mv * 100), ratioLabel: `卡芙卡·雷涌极性紊乱(${Math.round(ratio * 100)}%)` };
  }
  const mv = safeBase * 0.5;
  return { mv, mvPct: Math.round(mv * 100), ratioLabel: "极性紊乱(50%)" };
}
