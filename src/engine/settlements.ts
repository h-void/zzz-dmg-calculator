// ============================================================================
// ZZZ v3.4 Authentic Settlement Damage Formulas (Pure Engine Helpers)
// ============================================================================
// Covers:
// 1. Hugo (1291) 「决算 (Totalize)」 Remaining-Stun Dynamic MV & Daze Refund
// 2. Sunbringer (1601) 「燎源 (Genesis Flare)」 & 「烬痕 → 烬灭」 Snapshot True-DMG Settlement
//    (Core 60% qualifying moves + 40% all-squad Maim + M2×1.35 + M4 180s CD + M6 Ult-only +80%)
// 3. Claret (1611) & Armorer 「残痕 → 毁伤 / 痛击 (Maim)」 Mindscape Scaling
// 4. Abloom (异放) Per-Element Bar Scaling Ratios (Vivian / Aria / Promia / Velina / Phoenix)
// 5. Squad Anomaly Settlement Modifiers:
//    - Yanagi (1221) Core Passive: +250% additive Disorder Base MV for ALL squad Disorders
//    - Alice (1401) Core Passive: +18%/s (up to +180%) additive Physical-underlay Disorder MV
//    - Jane Doe (1261) Core Passive (Gnawed): teamwide Physical Assault CRIT + M2 +50% CD / 15% DEF Ign
// 6. Polarity Disorder (极性紊乱) Official AP² & Per-Agent Detonation Multipliers
// 7. Wind (风) 「风化 / 污染 / 涡流」 Single-Active Contamination & Underlay-Coupled Vortex Settlement
// 8. Lumiflux (流明 / Remielle 1581) 「折光 / 虚耀 / 耀化」 Underlay-Coupled Luminize Settlement
// ============================================================================

import { calcMiasmaAwareDefMult, calcResMult } from "./formulas";
import type { MiasmaParams } from "../types";

export type SettlementAnomalyBar =
  | "Physical"
  | "HonedEdge"
  | "Fire"
  | "GenesisFlare"
  | "Ice"
  | "Frost"
  | "Electric"
  | "Ether"
  | "AuricInk"
  | "Wind"
  | "Lumiflux";

// ----------------------------------------------------------------------------
// 1. Hugo (1291) Totalize ("决算") Official Formula
// ----------------------------------------------------------------------------
// Base bonus: +1000% MV
// Remaining Stun tRem <= 5s:       +280% per second (up to +1400%)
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
// M4: First 聚锋 boosts next 燃灯/二段大 「烬痕」 accumulation by +65% —
//     180s CD in Investigation Zone / Deadly Assault (1 boosted cast per 180s fight).
// M6: After 2nd Ult 「烬灭」, free special 「燃灯·永昼之炬」 triggers an extra Emberburst
//     equal to 80% of the Embermark accumulated BY THAT 2ND ULTIMATE ALONE (not the whole
//     pool and NOT teammate Maim!).
// ----------------------------------------------------------------------------

export const SUNBRINGER_M0_REF_JINMIE_RATIO = 0.414; // 0.59*0.60 + 0.15*0.40 at default shares
export const SUNBRINGER_M0_BASE_NORM = 1.0 / (1.0 + SUNBRINGER_M0_REF_JINMIE_RATIO);

export interface SunbringerJinmieProfile {
  coreRecordRate: number;         // 0.60 at Core F
  maimRecordRate: number;         // 0.40 at Core F
  otherRecordRate: number;        // 0 at M0-M1, 0.30 at M2+
  jinhenMult: number;             // 1.0 at M0-M1, 1.35 at M2+
  m4CoreBoost: number;            // 1.0 at M0-M3, ~1.0253 in 180s DA (180s CD)
  m6DetonationMult: number;       // Effective ratio on self Jinmie (1.0 at M0-M5, ~1.12 at M6)
  m6UltOnlyExtraRatio: number;    // Extra self Jinmie ratio purely from 80% of 2nd Ult Embermark
  coreRecordShare: number;        // Fraction of non-Jinmie damage on core-recorded moves
  maimShare: number;              // Fraction of non-Jinmie damage on Maim
  otherDirectShare: number;       // Fraction of non-Jinmie damage on other direct moves
  selfJinmieRatio: number;        // Self Jinmie DMG / (DirectSharp + Maim)
  teammateMaimRecordRate: number; // Effective Jinmie ratio on Armorer teammates' Maim DMG (M6 does NOT multiply this)
  baseNorm: number;               // Normalization factor preserving M0 single-Armorer calibration
}

export function calcSunbringerJinmieProfile(
  mLevel: number,
  coreBuffScale: number,
  shares: Record<string, number> = {},
  fightDurSec = 180
): SunbringerJinmieProfile {
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(coreBuffScale) || 1.0));

  const maimShare = Math.max(0, Math.min(0.45, Number(shares.maim ?? 0.15)));
  const directShare = Math.max(0.05, 1.0 - maimShare);

  // Normalize non-Maim shares defensively so basic+dash+ex+chain+ult sum <= directShare (#8 C2 consistency)
  const rawMainSum =
    (Number(shares.basic) || 0) +
    (Number(shares.dash) || 0) +
    (Number(shares.ex) || 0) +
    (Number(shares.chain) || 0) +
    (Number(shares.ult) || 0);
  const normScale = rawMainSum > directShare + 1e-4 ? directShare / rawMainSum : 1.0;

  const effBasic = (Number(shares.basic) || 0) * normScale;
  const effEx = (Number(shares.ex) || 0) * normScale;
  const effUlt = (Number(shares.ult) || 0) * normScale;

  // Qualifying core-recorded skills: 聚锋 (~40% of basic) + 链齿/旗令强化E + 一段大/二段大
  const rawCoreShare = effBasic * 0.40 + effEx + effUlt;
  const coreRecordShare = Math.max(0.10, Math.min(directShare, rawCoreShare));
  const otherDirectShare = Math.max(0, directShare - coreRecordShare);

  const coreRecordRate = 0.60 * cScale;
  const maimRecordRate = 0.40 * cScale;
  const otherRecordRate = mc >= 2 ? 0.30 : 0.0;
  const jinhenMult = mc >= 2 ? 1.35 : 1.0;

  // M4: +65% Embermark on one Torch/2nd Ult cast (~35% of one cycle's core moves), 180s CD in DA
  const cyclesPerCd = Math.max(1.0, Math.min(12.0, (Number(fightDurSec) || 180) / 20.0));
  const m4CoreBoost = mc >= 4 ? 1.0 + (0.65 * 0.35) / cyclesPerCd : 1.0;

  const baseSelfRecorded =
    (coreRecordShare * coreRecordRate * m4CoreBoost +
      otherDirectShare * otherRecordRate +
      maimShare * maimRecordRate) *
    jinhenMult;

  // M6: Extra Emberburst = 80% of Embermark accumulated by the 2nd Ult ("This Wish, Shall Reshape the World") ONLY
  const ult2Share = Math.min(coreRecordShare, Math.max(0.05, effUlt * 0.55));
  const ult2Recorded = ult2Share * coreRecordRate * m4CoreBoost * jinhenMult;
  const m6UltOnlyExtraRatio = mc >= 6 ? 0.80 * ult2Recorded : 0.0;

  const selfJinmieRatio = baseSelfRecorded + m6UltOnlyExtraRatio;
  const m6DetonationMult = baseSelfRecorded > 1e-6 ? selfJinmieRatio / baseSelfRecorded : 1.0;

  // Teammate Maim feeds 40% × M2(1.35) into Embermark; M6 does NOT double-detonate teammate Maim
  const teammateMaimRecordRate = maimRecordRate * jinhenMult;

  return {
    coreRecordRate,
    maimRecordRate,
    otherRecordRate,
    jinhenMult,
    m4CoreBoost,
    m6DetonationMult,
    m6UltOnlyExtraRatio,
    coreRecordShare,
    maimShare,
    otherDirectShare,
    selfJinmieRatio,
    teammateMaimRecordRate,
    baseNorm: SUNBRINGER_M0_BASE_NORM
  };
}

/**
 * Sunbringer (1601) Void Hunter derivative Fire attribute: 「燎源 (Genesis Flare)」.
 * - Independent Anomaly Buildup gauge from standard Fire (never dilutes regular Fire Burn snapshots
 *   and can independently trigger Disorder with Fire Burn or Vortex with Wind).
 * - One-time instant Fire Anomaly burst (1000% ATK) instead of 10s Burn DoT.
 * - Applying Genesis Flare Burn accumulates a small amount of Gash on the enemy (20s CD),
 *   feeding into Sunbringer's Gash -> Maim -> Wishfire -> Embermark -> Emberburst loop.
 */
export interface GenesisFlareProfile {
  bar: "GenesisFlare";
  parentElem: "Fire";
  isInstantBurst: boolean;
  baseBurstMv: number;        // 10.00 (1000% ATK one-time burst)
  gashCooldownSec: number;    // 20.0s official CD
  estGashProcsPerCycle: number;
  m1GashBuildupBonus: number; // +10% Gash Buildup Rate at M1+
}

export function calcGenesisFlareProfile(
  mLevel = 0,
  cycleSec = 18.0
): GenesisFlareProfile {
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  const cyc = Math.max(8.0, Number(cycleSec) || 18.0);
  return {
    bar: "GenesisFlare",
    parentElem: "Fire",
    isInstantBurst: true,
    baseBurstMv: 10.0,
    gashCooldownSec: 20.0,
    estGashProcsPerCycle: Math.min(1.0, cyc / 20.0),
    m1GashBuildupBonus: mc >= 1 ? 0.10 : 0.0
  };
}

// ----------------------------------------------------------------------------
// 3. Claret (1611) Core Maim ("痛击") Mindscape Multipliers
// ----------------------------------------------------------------------------
// Note: In live ZZZ v3.2+, Armorer Maim scales with the triggering combat skill's
// level (Lv.1–16, including M3/M5 +2/+4), NOT Core Passive level (#5 H3).
// ----------------------------------------------------------------------------

export function calcClaretMaimMult(mLevel: number): number {
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  let mult = 1.0;
  if (mc >= 1) mult *= 1.30; // M1: Maim DMG multiplier increased to 130%
  if (mc >= 6) mult *= 1.54; // M6: Chain & Ult heavy hits trigger extra free Maim
  return mult;
}

// ----------------------------------------------------------------------------
// 4. Abloom ("异放") Per-Element Bar Scaling Ratios & Underlay Scaling
// ----------------------------------------------------------------------------
// Official live v3.4 Core F Abloom ratios per 10 AP (Vivian) × single-instance/tick Anomaly MV:
//   Fire / GenesisFlare (Burn tick 50% × 4.00% = 2.000) -> 0.889 (baseline reference)
//   Electric (Shock tick 125% × 1.60% = 2.000)          -> 0.889
//   Ether / AuricInk (Corruption 62.5% × 3.07% = 1.919) -> 0.853
//   Physical / HonedEdge (Assault 713% × 0.37% = 2.638) -> 1.173 (plus Jane Gnawed Crit!)
//   Ice / Frost (Shatter 500% × 0.54% = 2.700)          -> 1.200
//   Wind (Windswept 1250% × 0.16% = 2.000)              -> 0.889
//   Lumiflux (not an enemy aura; safe fallback)         -> 0.889
//
// Official live v3.4 Core F Aria (1501) ratios per 10 initial AM × single-instance/tick MV:
//   Fire 50×17.9%=8.95, Electric 125×7.2%=9.00, Ether 62.5×13.8%=8.625,
//   Physical 713×1.25%=8.91, Ice 500×1.8%=9.00, Wind 1250×0.7%=8.75 (near-uniform ~8.95).
//   Plus Aria gets +50% Abloom DMG ratio against Stunned targets!
// ----------------------------------------------------------------------------

export const ABLOOM_BAR_FACTORS: Record<SettlementAnomalyBar, number> = {
  Physical: 1.173,
  HonedEdge: 1.173,
  Ice: 1.200,
  Frost: 1.200,
  Fire: 0.889,
  GenesisFlare: 0.889,
  Electric: 0.889,
  Ether: 0.853,
  AuricInk: 0.853,
  Wind: 0.889,
  Lumiflux: 0.889
};

export const ARIA_ABLOOM_BAR_FACTORS: Record<SettlementAnomalyBar, number> = {
  Physical: 0.885,
  HonedEdge: 0.885,
  Ice: 0.894,
  Frost: 0.894,
  Fire: 0.889,
  GenesisFlare: 0.889,
  Electric: 0.894,
  Ether: 0.857,
  AuricInk: 0.857,
  Wind: 0.875,
  Lumiflux: 0.889
};

export function calcAbloomBarFactor(triggerCid: string, underlayBar: SettlementAnomalyBar): number {
  if (triggerCid === "1501") {
    return ARIA_ABLOOM_BAR_FACTORS[underlayBar] ?? 0.889;
  }
  return ABLOOM_BAR_FACTORS[underlayBar] ?? 0.889;
}

/**
 * Aria (1501) Core Passive: when triggering Abloom on a Stunned target,
 * the Abloom DMG ratio is increased by +50% (1.5x).
 */
export function calcAriaAbloomStunMult(stunShare: number): number {
  const s = Math.max(0, Math.min(1.0, Number(stunShare) || 0));
  return 1.0 + 0.50 * s;
}

// ----------------------------------------------------------------------------
// 5. Squad-Wide Anomaly Settlement Modifiers (Yanagi / Alice / Jane Doe)
// ----------------------------------------------------------------------------

function resolveMemberCoreScale(m: any): number {
  const lv = Number(m?.cfg?.coreLv ?? m?.coreLv ?? 6);
  const clamped = Math.max(0, Math.min(6, Math.round(lv)));
  return 0.45 + (clamped / 6.0) * 0.55;
}

/**
 * Yanagi (1221) Core Passive: after using EX Special Attack, increases the Base DMG
 * multiplier of ALL squad Disorders by +250% (+2.50 in 100% ATK units, additive to 450% base)
 * for 15s (scaled by Yanagi's Core Passive level).
 */
export function calcYanagiSquadDisorderMvBonus(activeMembers: any[]): number {
  for (const m of activeMembers || []) {
    if (m?.ch?.id === "1221") {
      const cScale = resolveMemberCoreScale(m);
      const up = Number(m?.uptime ?? 1.0);
      return 2.50 * cScale * Math.max(0, Math.min(1.0, up));
    }
  }
  return 0;
}

/**
 * Alice (1401) Core Passive: increases Disorder Base DMG multiplier triggered off
 * a Physical (or HonedEdge) Anomaly by +18% per remaining second, up to +180% (+1.80).
 */
export function calcAlicePhysicalDisorderMvBonus(
  activeMembers: any[],
  underlayBar: SettlementAnomalyBar,
  tRemSec: number
): number {
  if (underlayBar !== "Physical" && underlayBar !== "HonedEdge") return 0;
  for (const m of activeMembers || []) {
    if (m?.ch?.id === "1401") {
      const cScale = resolveMemberCoreScale(m);
      const rem = Math.max(0, Math.min(10.0, Number(tRemSec) || 0));
      return Math.min(1.80, rem * 0.18) * cScale;
    }
  }
  return 0;
}

export interface JaneGnawedCritInfo {
  active: boolean;
  cr: number;
  cd: number;
  expectedMult: number;
  defIgnore: number; // 0.15 at Jane M2+ on Gnawed enemies for ALL squad Assaults
}

/**
 * Jane Doe (1261) Core Passive (Insight / Gnawed state):
 * - Applies teamwide to ANY squad Physical Assault (Assault, Polarized Assault, Physical Abloom, Physical Vortex).
 * - Base CR = 40% + 0.16% * Jane_AP (caps at 100% at 375 AP), scaled by Core Passive level.
 * - Base CD = 50% (+50% at Jane M2+ teamwide; Potential Awakening +30% CD applies ONLY to Jane herself!).
 * - Jane M2 also grants 15% DEF Ignore to all squad Assaults against Gnawed targets.
 */
export function calcJaneGnawedAssaultCrit(
  janeAp: number,
  janeMLevel = 0,
  coreScale = 1.0,
  isJaneSelf = false,
  potAwakening = true
): JaneGnawedCritInfo {
  const ap = Math.max(0, Number(janeAp) || 0);
  const mc = Math.max(0, Math.min(6, Math.round(Number(janeMLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(coreScale) || 1.0));
  const cr = Math.min(1.0, Math.max(0, (0.40 + ap * 0.0016) * cScale));
  const cd = 0.50 + (mc >= 2 ? 0.50 : 0) + (isJaneSelf && potAwakening ? 0.30 : 0);
  return {
    active: true,
    cr,
    cd,
    expectedMult: 1.0 + cr * cd,
    defIgnore: mc >= 2 ? 0.15 : 0
  };
}

export function calcSquadJaneGnawedCrit(
  activeMembers: any[],
  potAwakening = true,
  targetCid?: string,
  combatApByCid?: Record<string, number>
): JaneGnawedCritInfo {
  for (const m of activeMembers || []) {
    if (m?.ch?.id !== "1261") continue;
    const st = m.sheet || {};
    const mLv = Number(m.m ?? m.cfg?.m ?? 0);
    const cScale = resolveMemberCoreScale(m);
    const janeAp =
      combatApByCid?.["1261"] !== undefined
        ? Number(combatApByCid["1261"])
        : Number(st.init_ap || m.ch.ap || 114) +
          Number(st.f4?.c_ap || 0) +
          Number(st.eff?.c_ap || 0);
    return calcJaneGnawedAssaultCrit(janeAp, mLv, cScale, targetCid === "1261", potAwakening);
  }
  return { active: false, cr: 0, cd: 0, expectedMult: 1.0, defIgnore: 0 };
}

// ----------------------------------------------------------------------------
// 6. Polarity Disorder ("极性紊乱") Official AP² & Per-Agent Detonation Scaling
// ----------------------------------------------------------------------------

export interface PolarityDisorderCalc {
  mv: number;        // In 100% ATK units (equivalent MV at underlayAtk)
  mvPct: number;     // Rounded integer percent (e.g. 553)
  ratio: number;     // Fraction of original Disorder base MV
  apFlatBase: number;// Additional AP-scaled Base DMG (e.g. 3200% * Yanagi AP) before AP/100
  ratioLabel: string;
}

/**
 * Yanagi (1221) official EX/Ult Polarity Disorder AP-scaled Base DMG bonus:
 * 3200% of Yanagi's Anomaly Proficiency (at Lv.12), added to Base DMG before AP/100
 * so Polarity Disorder scales quadratically in AP!
 */
export function calcYanagiPolarityApBonus(actorAp: number, skillLvMult = 1.0): number {
  const ap = Math.max(0, Number(actorAp) || 0);
  const sLv = Math.max(0.5, Number(skillLvMult) || 1.0);
  return 32.0 * ap * sLv;
}

export function calcPolarityDisorderFromBase(
  cid: string,
  baseDisorderMv: number,
  mLevel = 0,
  actorAp = 360,
  underlayAtk = 3200,
  skillLvMult = 1.0
): PolarityDisorderCalc {
  const safeBase = Math.max(4.5, Number(baseDisorderMv) || 11.5);
  const safeAtk = Math.max(1000, Number(underlayAtk) || 3200);
  const safeAp = Math.max(90, Number(actorAp) || 360);
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));

  if (cid === "1221") {
    // Official Yanagi Polarity Disorder (NGA 2.0 §3.4.1 / Prydwen):
    //   Base DMG = UnderlayATK * BaseDisorderMV * ratio + 3200% * Yanagi_AP
    //   ratio = 15% (M0-M1), 20%+15%*1~2 thrusts ≈ 35% (M2-M5), up to 4 halved-cost thrusts ≈ 65% (M6)
    const ratio = mc >= 6 ? 0.65 : mc >= 2 ? 0.35 : 0.15;
    const apFlatBase = calcYanagiPolarityApBonus(safeAp, skillLvMult);
    const flatEquiv = apFlatBase / safeAtk;
    const mv = safeBase * ratio + flatEquiv;
    return {
      mv,
      mvPct: Math.round(mv * 100),
      ratio,
      apFlatBase,
      ratioLabel:
        mc >= 6
          ? "柳·极性紊乱(M6 65%+3200%精通)"
          : mc >= 2
          ? "柳·极性紊乱(M2 35%+3200%精通)"
          : "柳·极性紊乱(15%+3200%精通)"
    };
  }
  if (cid === "1401") {
    // Alice: Polarized Assault triggers a full 100% Disorder (ICD-free)
    const mv = safeBase * 1.0;
    return {
      mv,
      mvPct: Math.round(mv * 100),
      ratio: 1.0,
      apFlatBase: 0,
      ratioLabel: "爱丽丝·极性强击紊乱(100%)"
    };
  }
  if (cid === "1511") {
    // Nangong Yu: 25% Polarity Disorder per Dance Prowess stack (2 stacks per Stun)
    const mv = safeBase * 0.25;
    return {
      mv,
      mvPct: Math.round(mv * 100),
      ratio: 0.25,
      apFlatBase: 0,
      ratioLabel: "南宫羽·极性紊乱(25%)"
    };
  }
  if (cid === "1651") {
    // Kafka: Hold Basic/Ult 90% Polarity Disorder + EX/Electric Arc AP-scaled procs (avg ~75%, M4 ~85%)
    const ratio = mc >= 4 ? 0.85 : 0.75;
    const apFlatBase = 5.0 * safeAp * Math.max(0.5, Number(skillLvMult) || 1.0);
    const mv = safeBase * ratio + (apFlatBase * 0.35) / safeAtk;
    return {
      mv,
      mvPct: Math.round(mv * 100),
      ratio,
      apFlatBase,
      ratioLabel: `卡芙卡·雷涌极性紊乱(${Math.round(ratio * 100)}%+精通)`
    };
  }
  const mv = safeBase * 0.5;
  return {
    mv,
    mvPct: Math.round(mv * 100),
    ratio: 0.5,
    apFlatBase: 0,
    ratioLabel: "极性紊乱(50%)"
  };
}

// ----------------------------------------------------------------------------
// 7. Wind ("风": 风化 Windswept / 污染 Contamination / 涡流 Vortex) Settlements
// ----------------------------------------------------------------------------
// Verified live ZZZ v3.0-v3.4 mechanics:
// - Windswept (风化): instant 1250% ATK Wind Anomaly burst; aura lasts 30s (+20s Roxy AA = 50s).
//   Windswept is NOT consumed when triggering Vortex!
// - Contamination (污染/浸染): Independent multiplicative Direct DMG% zone (+10% Tempest Coef,
//   +8% Roxy AA = +18%). Applies ONLY to Direct DMG (Standard/Sheer/Sharp/Maim), NEVER Anomaly/Vortex!
//   Wind agents ALWAYS receive full windUptime; non-Wind elements share ONE active Contamination
//   slot at a time (so multi-element non-Wind shares sum to <= windUptime!).
// - Vortex (涡流): Replaces Disorder whenever Windswept combines with another non-Wind non-Lumiflux
//   Anomaly (3.0s ICD). Finalizes the non-Wind Anomaly into AoE Anomaly DMG of that non-Wind element:
//     * Uses the non-Wind underlay Virtual Agent stats (ATK/AP/DMG%/PEN/Lv) & underlay Element RES.
//     * Uses the Anomaly DMG% bucket (+ Velina AA +10%, sig 14156 +14~22%, M2 +15%) — NEVER disorder_dmg!
//     * Inherits Jane Doe's teamwide Gnawed Physical Assault CRIT & M2 15% DEF Ignore on Physical underlay.
//     * Velina M1: +20% All-Attribute RES Ignore on Vortex, +20% Wind RES Ignore on Windswept.
//     * Velina Core Passive Windbite: consumes 2 stacks for +150% additive Vortex MV (Lv.F).
// ----------------------------------------------------------------------------

export const WIND_BASE_TEMPEST_COEF = 0.10;
export const ROXY_AA_TEMPEST_BONUS = 0.08;
export const WINDSWEPT_BASE_MV = 12.50;
export const VORTEX_ICD_SEC = 3.0;
export const REF_VORTEX_MV = 11.50;
export const VELINA_WINDSWEPT_SHARE = 0.45; // Fraction of Velina's sp.anom (0.60) settled as Windswept (1250%)
export const VELINA_VORTEX_SHARE = 0.55;    // Fraction of Velina's sp.anom (0.60) settled as Vortex

export interface WindContaminationShareResult {
  tempestCoef: number;                          // 0.10 (+ 0.08 if Roxy AA active)
  windUptime: number;                           // Clamped [0, 1]
  windDirectBonus: number;                      // windUptime * tempestCoef (always full for Wind)
  shareByElem: Record<string, number>;          // Wind -> windUptime; non-Wind elems sum <= windUptime; Lumiflux -> 0
  directDmgBonusByElem: Record<string, number>; // shareByElem[elem] * tempestCoef
  primaryContamElem: string | null;             // Highest-weight non-Wind element (or null)
  nonWindShareSum: number;                      // Guaranteed <= windUptime
}

/**
 * Computes single-active Wind Contamination uptime weights across elements.
 * - Wind agents always receive full `windUptime`.
 * - Non-Wind non-Lumiflux elements split `windUptime` proportionally to their buildup weight
 *   (because ZZZ Contamination holds strictly ONE non-Wind element at a time), so their shares
 *   and Direct DMG% bonuses sum to `<= windUptime` and `<= windUptime * tempestCoef`.
 * - Lumiflux receives 0 (Luminize does not benefit from Contamination Direct DMG%).
 */
export function calcWindContaminationShares(
  windUptime: number,
  elemBuildupByParentElem: Record<string, number>,
  roxyAaActive = false
): WindContaminationShareResult {
  const up = Math.max(0, Math.min(1.0, Number(windUptime) || 0));
  const tempestCoef = WIND_BASE_TEMPEST_COEF + (roxyAaActive ? ROXY_AA_TEMPEST_BONUS : 0);
  const shareByElem: Record<string, number> = {
    Wind: up,
    Lumiflux: 0
  };
  const directDmgBonusByElem: Record<string, number> = {
    Wind: up * tempestCoef,
    Lumiflux: 0
  };

  if (up <= 1e-6) {
    return {
      tempestCoef,
      windUptime: 0,
      windDirectBonus: 0,
      shareByElem,
      directDmgBonusByElem,
      primaryContamElem: null,
      nonWindShareSum: 0
    };
  }

  const allNonWind: Array<[string, number]> = [];
  for (const [elem, rawVal] of Object.entries(elemBuildupByParentElem || {})) {
    if (elem === "Wind" || elem === "Lumiflux") continue;
    const v = Number(rawVal) || 0;
    if (v > 0.05) allNonWind.push([elem, v]);
  }
  const strongNonWind = allNonWind.filter(([, v]) => v >= 0.15);
  const chosen = strongNonWind.length > 0 ? strongNonWind : allNonWind;

  let totalW = 0;
  let bestElem: string | null = null;
  let bestW = -1;
  for (const [elem, v] of chosen) {
    totalW += v;
    if (v > bestW) {
      bestW = v;
      bestElem = elem;
    }
  }

  let nonWindShareSum = 0;
  if (totalW > 1e-6) {
    for (const [elem, v] of chosen) {
      const share = up * (v / totalW);
      shareByElem[elem] = share;
      directDmgBonusByElem[elem] = share * tempestCoef;
      nonWindShareSum += share;
    }
  }

  return {
    tempestCoef,
    windUptime: up,
    windDirectBonus: up * tempestCoef,
    shareByElem,
    directDmgBonusByElem,
    primaryContamElem: bestElem,
    nonWindShareSum
  };
}

export interface WindVortexProfileInput {
  cid: string;
  mLevel: number;
  coreBuffScale: number;
  aaActive: boolean;
  vortexActive: boolean;
  underlayBar: SettlementAnomalyBar | null;
  underlayVortexMv: number;
  /** Caller's general Anomaly DMG% zone (already includes f4, tb.anom_dmg, stage.anom_dmg, and for Velina AA +10% & M2 +15%) */
  anomDmgZone: number;
  /** Caller's eff.dmg_vortex (for Velina: sig 14156 +14~22% + M2 +15%) */
  effDmgVortex?: number;
  /** Extra Vortex DMG% from stage/buffs not already in anomDmgZone or effDmgVortex */
  extraVortexDmg?: number;
  /** Squad Velina metadata (so non-Wind Vortex partners inherit Velina's squad Vortex buffs cleanly) */
  velinaInSquad?: boolean;
  velinaMLevel?: number;
  velinaCoreScale?: number;
  velinaAaActive?: boolean;
  velinaWepVortexDmg?: number;
}

export interface WindVortexProfile {
  vortexActive: boolean;
  /** Share of sp.anom settled as Windswept (0.45 for Velina w/ Vortex partner, 1.0 otherwise) */
  windsweptShareOfAnom: number;
  /** Share of sp.anom settled as Vortex (0.55 for Velina w/ Vortex partner, 0.0 otherwise) */
  vortexShareOfAnom: number;
  /** Velina Core Passive Windbite average additive Vortex MV bonus (Lv.F: +0.50 M0-M1, +0.75 M2-M5, +1.00 M6) */
  windbiteAvgMvBonus: number;
  /** Final Vortex MV in 100% ATK units (underlayVortexMv + windbiteAvgMvBonus) */
  effectiveVortexMv: number;
  /** Normalized Vortex MV scale (= effectiveVortexMv / REF_VORTEX_MV) */
  vortexMvScale: number;
  /** Extra sig Windswept DMG% to add on top of Velina's anomDmgZone (no M2 double-count) */
  windsweptAnomZoneBonus: number;
  /** Total Anomaly/Vortex DMG% zone for Vortex (strictly excludes disorder_dmg, no M2/AA double-count) */
  vortexTotalAnomZone: number;
  /** Velina M1 exact 20% All-Attribute RES Ignore applied onto underlay element RES during Vortex */
  vortexResIgnore: number;
  /** Velina M1 exact +6% delta upgrading defaults.ts 14% proxy -> exact 20% Wind RES Ignore on Windswept */
  windsweptResIgnoreDelta: number;
  /** Velina M6 Windswept refresh bonus (1.08 on Windswept share; main M6 cadence is in proc_mult) */
  windsweptRefreshMult: number;
  /** Solo Wind penalty when Velina has no non-Wind Anomaly partner */
  soloWindPenalty: number;
}

export function calcWindVortexProfile(params: WindVortexProfileInput): WindVortexProfile {
  const isVelina = params.cid === "1561";
  const mc = Math.max(0, Math.min(6, Math.round(Number(params.mLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(params.coreBuffScale) || 1.0));
  const velInSquad = isVelina || Boolean(params.velinaInSquad);
  const velM = isVelina ? mc : Math.max(0, Math.min(6, Math.round(Number(params.velinaMLevel) || 0)));
  const velCore = isVelina ? cScale : Math.max(0.4, Math.min(1.0, Number(params.velinaCoreScale) || 1.0));
  const velAa = isVelina ? Boolean(params.aaActive) : Boolean(params.velinaAaActive);

  const rawAnomZone = Math.max(0, Number(params.anomDmgZone) || 0);
  const rawEffVortex = Math.max(0, Number(params.effDmgVortex) || 0);
  const extraVortex = Math.max(0, Number(params.extraVortexDmg) || 0);

  // Strip Velina M2 (+0.15) from effDmgVortex because defaults.ts puts 0.15 in BOTH mods.dmg_anom and mods.dmg_vortex!
  const velM2AlreadyInAnom = isVelina && mc >= 2 ? 0.15 : 0.0;
  const sigVortexOnly = isVelina ? Math.max(0, rawEffVortex - velM2AlreadyInAnom) : rawEffVortex;

  // Squad-wide Velina Vortex DMG% for non-Wind partners (Prydwen: AA +10%, M2 +15%, sig 14156 +14~22%)
  const squadVelinaVortexBonus =
    !isVelina && velInSquad
      ? (velAa ? 0.10 : 0) + (velM >= 2 ? 0.15 : 0) + Math.max(0, Number(params.velinaWepVortexDmg) || 0)
      : 0;

  const windsweptAnomZoneBonus = isVelina ? sigVortexOnly : 0;
  const vortexTotalAnomZone = rawAnomZone + sigVortexOnly + squadVelinaVortexBonus + extraVortex;

  // Velina Core Passive Windbite: +150% additive MV at Lv.F when consuming 2 stacks
  // M0-M1: ~1/3 Vortexes (+0.50); M2-M5 (+1 stack/5s on Windswept): ~1/2 (+0.75); M6 (refunds 1 stack): ~2/3 (+1.00)
  const windbiteAvgMvBonus =
    velInSquad && params.vortexActive
      ? (velM >= 6 ? 1.00 : velM >= 2 ? 0.75 : 0.50) * velCore
      : 0;

  const baseVortexMv = params.vortexActive ? Math.max(0, Number(params.underlayVortexMv) || 0) : 0;
  const effectiveVortexMv = baseVortexMv > 0 ? baseVortexMv + windbiteAvgMvBonus : 0;
  const vortexMvScale = effectiveVortexMv > 0 ? effectiveVortexMv / REF_VORTEX_MV : 0;

  const vortexActive = Boolean(params.vortexActive && effectiveVortexMv > 0);
  const windsweptShareOfAnom = isVelina && vortexActive ? VELINA_WINDSWEPT_SHARE : 1.0;
  const vortexShareOfAnom = isVelina && vortexActive ? VELINA_VORTEX_SHARE : 0.0;

  // Velina M1: +20% All-Attribute RES Ignore on Vortex; +20% Wind RES Ignore on Windswept
  const vortexResIgnore = velInSquad && velM >= 1 ? 0.20 : 0.0;
  const windsweptResIgnoreDelta = isVelina && mc >= 1 ? 0.06 : 0.0;
  const windsweptRefreshMult = isVelina && mc >= 6 ? 1.08 : 1.0;
  const soloWindPenalty = isVelina && !vortexActive ? 0.42 : 1.0;

  return {
    vortexActive,
    windsweptShareOfAnom,
    vortexShareOfAnom,
    windbiteAvgMvBonus,
    effectiveVortexMv,
    vortexMvScale,
    windsweptAnomZoneBonus,
    vortexTotalAnomZone,
    vortexResIgnore,
    windsweptResIgnoreDelta,
    windsweptRefreshMult,
    soloWindPenalty
  };
}

export interface WindVortexSettlementInput {
  profile: WindVortexProfile;
  /** Underlay Virtual Agent base power WITHOUT DEF or RES: ATK*(AP/100)*AnomLvMult*(1+underlayDMG%) */
  underlayBaseNoDefRes: number;
  underlayElemRes: number;
  underlayResIgn: number;
  underlayDefShred: number;
  underlayPenRatio: number;
  underlayPenFlat: number;
  underlayLv: number;
  /** Live Jane Gnawed Assault CRIT on Physical/HonedEdge underlay (1.0 for other elements) */
  underlayJaneCritMult: number;
  /** Live Jane M2 15% DEF Ignore on Physical/HonedEdge underlay (0 for other elements) */
  underlayJaneDefIgn: number;
  /** Live Phoenix Seared Anomaly CRIT */
  phoenixCritMult: number;
  /** Live Lumiflux Refringe multiplier (1 + tb.refringe_mult) */
  refringeMult: number;
  /** Anomaly frequency factor (amFactor) */
  amFactor: number;
  dmgTakenMult: number;
  stunMult: number;
  anomTakenMult: number;
  enemyDef: number;
  miasma?: MiasmaParams | null;
}

export interface WindVortexSettlementResult {
  vortexDmg: number;
  vortexDefM: number;
  vortexResM: number;
  vortexCritM: number;
  vortexDmgZoneMult: number;
}

/**
 * Evaluates authentic Wind Vortex settlement damage using the finalized non-Wind underlay
 * Virtual Agent snapshot, underlay element RES (+ Velina M1 20% All-RES Ignore),
 * underlay DEF (+ Jane M2 15% DEF Ignore on Physical), Vortex DMG% (Anomaly bucket,
 * strictly excluding disorder_dmg), and Jane/Phoenix Anomaly CRIT.
 */
export function calcWindVortexSettlementDmg(
  params: WindVortexSettlementInput
): WindVortexSettlementResult {
  const { profile } = params;
  if (!profile.vortexActive || params.underlayBaseNoDefRes <= 0 || profile.vortexMvScale <= 0) {
    return {
      vortexDmg: 0,
      vortexDefM: 1.0,
      vortexResM: 1.0,
      vortexCritM: 1.0,
      vortexDmgZoneMult: 1.0
    };
  }

  const vortexDefM = calcMiasmaAwareDefMult({
    enemyDef: params.enemyDef,
    defShred: Math.max(0, params.underlayDefShred) + Math.max(0, params.underlayJaneDefIgn),
    penRatio: params.underlayPenRatio,
    penFlat: params.underlayPenFlat,
    agentLv: params.underlayLv,
    miasma: params.miasma
  });

  // Replace Velina's 0.04 tb_res_shred proxy on underlay RES if needed — keep underlayResIgn + exact 0.20 M1 RES Ignore
  const vortexResM = calcResMult(
    params.underlayElemRes,
    (Number(params.underlayResIgn) || 0) + profile.vortexResIgnore
  );

  const vortexCritM = Math.max(
    1.0,
    Number(params.underlayJaneCritMult) || 1.0,
    Number(params.phoenixCritMult) || 1.0
  );
  const vortexDmgZoneMult = Math.max(0, (1.0 + profile.vortexTotalAnomZone) * Math.max(0, params.dmgTakenMult));

  const vortexDmg =
    params.underlayBaseNoDefRes *
    vortexDefM *
    vortexResM *
    vortexDmgZoneMult *
    Math.max(0, params.stunMult) *
    vortexCritM *
    Math.max(0.5, params.refringeMult) *
    Math.max(0.1, params.amFactor) *
    0.45 *
    profile.vortexMvScale *
    Math.max(0, params.anomTakenMult);

  return {
    vortexDmg,
    vortexDefM,
    vortexResM,
    vortexCritM,
    vortexDmgZoneMult
  };
}

// ----------------------------------------------------------------------------
// 8. Lumiflux ("流明" / Remielle 1581: 折光 Refringe / 虚耀 Voidflare / 耀化 Luminize)
// ----------------------------------------------------------------------------
// Verified live ZZZ v3.1-v3.4 mechanics (Prydwen, Mobalytics, empirical testing):
// - Lumiflux has NO standard DoT / Disorder bar; Remielle applies 4-node Lumiflux Buildup.
// - Refringe Coefficient: (0.02% * Remielle_AP + (10% if 3 Anomaly)) * coreScale + (20% if M2).
// - Voidflare (up to 3 stored): captures teammate's Refringed Anomaly Effect Strength
//   (Virtual Agent ATK, AP, DMG%, PEN%, Flat PEN, Lv, underlay MV, Element RES, Refringe) —
//   explicitly EXCLUDING Jane's Physical Assault CRIT (Luminize is NOT Assault DMG!).
// - Luminize: detonates stored Voidflares scaled by:
//     * Remielle Core Passive AP multiplier: (1 + 0.002 * AP * coreScale) / 1.70
//     * Remielle general Anomaly DMG% (e.g. sig 14158 +20%, Feathered Fate 4pc +15%, team Anom DMG%)
//     * Remielle M1: ignores 50% of target's All-Attribute RES on Luminize!
//     * Remielle M2: +20% Refringe Coefficient AND Anomaly agents ignore 15% DEF vs Prismatic!
//     * Remielle M3/M5: Basic/Assist/Ult Lv.+2 -> Luminize skill multiplier (+6.25% / +12.5%)
//     * Remielle M4: multiplicative +12% Luminize DMG multiplier!
//     * Remielle M6: Enhanced Basic triggers Luminize twice (+ 4th-hit 3×25% Special Voidflares)
//     * Completely INVARIANT to Remielle's own PEN%, Flat PEN, Elemental DMG%, and ATK (above buff cap)!
// ----------------------------------------------------------------------------

export const REF_LUMINIZE_UNDERLAY_MV = 11.50;
export const REF_LUMINIZE_BASE_AP = 350.0;
export const REF_REMIELLE_MATE_BUILDUP = 5.5;
export const REMIELLE_M1_LUMINIZE_RES_IGN = 0.50;
export const REMIELLE_M2_PRISMATIC_DEF_IGN = 0.15;
export const REMIELLE_M4_LUMINIZE_MULT = 1.12;

export interface LumifluxRefringeResult {
  refringeCoef: number;
  refringeMult: number;
  baseIntercept: number; // 1 + (anomBonus * cScale) + m2Bonus
  apSlope: number;       // 0.0002 * cScale
}

export function calcLumifluxRefringeMult(
  remielleAp: number,
  anomMemberCount: number,
  mLevel = 0,
  coreBuffScale = 1.0
): LumifluxRefringeResult {
  const ap = Math.max(0, Number(remielleAp) || 0);
  const mc = Math.max(0, Math.min(6, Math.round(Number(mLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(coreBuffScale) || 1.0));
  const anomBonus = Number(anomMemberCount) >= 3 ? 0.10 : 0.0;
  const m2Bonus = mc >= 2 ? 0.20 : 0.0;
  const apSlope = 0.0002 * cScale;
  const baseIntercept = 1.0 + anomBonus * cScale + m2Bonus;
  const refringeCoef = apSlope * ap + anomBonus * cScale + m2Bonus;
  return {
    refringeCoef,
    refringeMult: 1.0 + refringeCoef,
    baseIntercept,
    apSlope
  };
}

/**
 * Teammate Anomaly buildup cadence factor feeding Remielle's 4-node Refringe -> 3-Voidflare cycle.
 * Normalized to 1.0 at standard dual-Anomaly teammate buildup (`REF_REMIELLE_MATE_BUILDUP = 5.5`),
 * depending strictly on teammates' buildup (never Remielle's own ATK/PEN/ELEM).
 */
export function calcLumifluxCadenceFactor(teammateBuildupTotal: number): number {
  const b = Math.max(0, Number(teammateBuildupTotal) || 0);
  if (b <= 1e-6) return 0.55;
  const ratio = b / REF_REMIELLE_MATE_BUILDUP;
  const k = 1.5;
  const raw = (ratio * (1.0 + k)) / (1.0 + ratio * k);
  return Math.max(0.60, Math.min(1.25, raw));
}

export interface LumifluxLuminizeProfileInput {
  remielleAp: number;
  mLevel: number;
  coreBuffScale: number;
  anomMemberCount: number;
  /** Remielle's general Anomaly DMG% zone (from f4, sig 14158 +20%, tb.anom_dmg, stage.anom_dmg, mods.dmg_anom) */
  anomDmgZone: number;
  /** Remielle's skill-level Luminize multiplier (mods.rem_lum_mult: 1.0 M0-M2, 1.0625 M3-M4, 1.125 M5-M6) */
  remLumSkillMult: number;
  dmgTakenMult: number;
  stunMult: number;
  phoenixCritMult: number;
  anomTakenMult: number;
  enemyDef: number;
  miasma?: MiasmaParams | null;
  /** Stored teammate Voidflare snapshot from anomalyEngine.luminizeContext */
  storedUnderlayBaseNoDefRes: number; // Already includes mvRatio * snapshotRefringeMult
  storedUnderlayElemRes: number;      // Weighted underlay enemy elemental RES (-1..1)
  storedUnderlayResIgn: number;       // Weighted underlay RES shred/ignore from teammates/stage (EXCLUDING Remielle M1)
  storedUnderlayDefShred: number;     // Weighted underlay DEF shred/ignore EXCLUDING Remielle M2's 15% team shred!
  storedUnderlayPenRatio: number;     // Weighted underlay PEN Ratio (0..1)
  storedUnderlayPenFlat: number;      // Weighted underlay Flat PEN
  storedUnderlayLv: number;           // Weighted underlay Level (1..60)
  refringeCadenceFactor: number;      // From calcLumifluxCadenceFactor
  /** Remielle's AP when luminizeContext was built (for exact live AP Refringe scaling during substat optimization!) */
  refSnapshotAp?: number;
}

export interface LumifluxLuminizeProfile {
  refringeCoef: number;
  refringeMult: number;
  liveRefringeScale: number;
  luminizeApMult: number;
  luminizeResIgn: number;       // 0.50 at M1+, 0 at M0
  luminizeResM: number;         // calcResMult(storedUnderlayElemRes, storedUnderlayResIgn + luminizeResIgn)
  luminizeDefIgn: number;       // 0.15 at M2+, 0 at M0-M1 (applied cleanly ONCE!)
  luminizeDefM: number;         // calcMiasmaAwareDefMult on stored underlay + luminizeDefIgn
  effectiveAnomDmgZone: number; // anomDmgZone with M4 0.12 stripped (to avoid double-counting m4LuminizeMult)
  m4LuminizeMult: number;       // 1.12 multiplicative at M4+, 1.0 at M0-M3
  cadenceFactor: number;
  luminizeDmg: number;
  /** Exact IEEE-754 polynomial coefficients `luminizeDmg(ap) = apPolyC0 + ap * (apPolyC1 + ap * apPolyC2)`
   *  for zero-branch 3-FLOP evaluation inside substatOptimizer.ts compiled kernels (< 1e-14 parity!) */
  apPolyC0: number;
  apPolyC1: number;
  apPolyC2: number;
}

/**
 * Computes Remielle (1581)'s authentic Lumiflux Luminize settlement damage and exact
 * AP polynomial coefficients for zero-drift compiled substat kernel parity.
 */
export function calcLumifluxLuminizeProfile(
  params: LumifluxLuminizeProfileInput
): LumifluxLuminizeProfile {
  const ap = Math.max(0, Number(params.remielleAp) || 0);
  const mc = Math.max(0, Math.min(6, Math.round(Number(params.mLevel) || 0)));
  const cScale = Math.max(0.4, Math.min(1.0, Number(params.coreBuffScale) || 1.0));
  const anomCnt = Math.max(1, Math.round(Number(params.anomMemberCount) || 1));

  const liveRef = calcLumifluxRefringeMult(ap, anomCnt, mc, cScale);
  const snapAp = params.refSnapshotAp !== undefined && params.refSnapshotAp > 0 ? params.refSnapshotAp : ap;
  const snapRef = calcLumifluxRefringeMult(snapAp, anomCnt, mc, cScale);
  const liveRefringeScale = snapRef.refringeMult > 1e-6 ? liveRef.refringeMult / snapRef.refringeMult : 1.0;

  // Core Passive: +0.2% Luminize skill multiplier per AP (normalized against 350 AP Core F = 1.70)
  const apDenom = 1.0 + 0.002 * REF_LUMINIZE_BASE_AP; // 1.70
  const apLumSlope = 0.002 * cScale;
  const luminizeApMult = (1.0 + apLumSlope * ap) / apDenom;

  // M1: Ignores 50% of target's All-Attribute RES on Luminize (applied directly onto Voidflare's element RES!)
  const luminizeResIgn = mc >= 1 ? REMIELLE_M1_LUMINIZE_RES_IGN : 0.0;
  const luminizeResM = calcResMult(
    params.storedUnderlayElemRes,
    (Number(params.storedUnderlayResIgn) || 0) + luminizeResIgn
  );

  // M2: Anomaly agents ignore 15% DEF vs Prismatic (applied cleanly ONCE onto underlay DEF shred excl. Rem M2!)
  const luminizeDefIgn = mc >= 2 ? REMIELLE_M2_PRISMATIC_DEF_IGN : 0.0;
  const luminizeDefM = calcMiasmaAwareDefMult({
    enemyDef: params.enemyDef,
    defShred: Math.max(0, Number(params.storedUnderlayDefShred) || 0) + luminizeDefIgn,
    penRatio: params.storedUnderlayPenRatio,
    penFlat: params.storedUnderlayPenFlat,
    agentLv: params.storedUnderlayLv,
    miasma: params.miasma
  });

  // M4: Multiplicative +12% Luminize DMG multiplier (strip 0.12 from anomDmgZone where defaults.ts placed it)
  const m4LuminizeMult = mc >= 4 ? REMIELLE_M4_LUMINIZE_MULT : 1.0;
  const rawAnomZone = Math.max(0, Number(params.anomDmgZone) || 0);
  const effectiveAnomDmgZone = Math.max(0, rawAnomZone - (mc >= 4 ? 0.12 : 0.0));

  const cadenceFactor = Math.max(0.3, Number(params.refringeCadenceFactor) || 1.0);
  const skillMult = Math.max(0.5, Number(params.remLumSkillMult) || 1.0);
  const baseNoRefringe =
    snapRef.refringeMult > 1e-6
      ? Math.max(0, Number(params.storedUnderlayBaseNoDefRes) || 0) / snapRef.refringeMult
      : 0;

  // Constant prefactor with respect to Remielle's live AP:
  const kConst =
    baseNoRefringe *
    luminizeDefM *
    luminizeResM *
    (1.0 + effectiveAnomDmgZone) *
    m4LuminizeMult *
    Math.max(0, params.dmgTakenMult) *
    Math.max(0, params.stunMult) *
    Math.max(1.0, Number(params.phoenixCritMult) || 1.0) *
    skillMult *
    cadenceFactor *
    0.55 *
    Math.max(0, params.anomTakenMult) /
    apDenom;

  // Exact quadratic polynomial in live AP:
  //   kConst * (baseIntercept + apSlope * ap) * (1.0 + apLumSlope * ap)
  const apPolyC0 = kConst * liveRef.baseIntercept;
  const apPolyC1 = kConst * (liveRef.baseIntercept * apLumSlope + liveRef.apSlope);
  const apPolyC2 = kConst * (liveRef.apSlope * apLumSlope);
  const luminizeDmg = apPolyC0 + ap * (apPolyC1 + ap * apPolyC2);

  return {
    refringeCoef: liveRef.refringeCoef,
    refringeMult: liveRef.refringeMult,
    liveRefringeScale,
    luminizeApMult,
    luminizeResIgn,
    luminizeResM,
    luminizeDefIgn,
    luminizeDefM,
    effectiveAnomDmgZone,
    m4LuminizeMult,
    cadenceFactor,
    luminizeDmg,
    apPolyC0,
    apPolyC1,
    apPolyC2
  };
}

