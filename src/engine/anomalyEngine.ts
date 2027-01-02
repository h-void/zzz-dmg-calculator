// ============================================================================
// ZZZ v3.4 Authentic Anomaly, Disorder (t_rem), Vortex, Lumiflux Refringe/Luminize,
// Genesis Flare, Virtual-Agent Snapshot Dilution & Secondary Debuff Engine
// ============================================================================
// Models all 11 Anomaly Bars in Zenless Zone Zero v3.4:
//   - Physical     (强击 Assault):       713% Instant + 10s Flinch (+7.5% Daze) [+5s Jane Gnawed]
//   - HonedEdge    (凛刃·强击):           713% Instant + 10s Flinch (separate bar from Physical!)
//   - Fire         (灼烧 Burn):          50% × 20 ticks (0.5s, 10s = 1000%) [+3s Burnice AA, +2s Phoenix M2]
//   - GenesisFlare (燎源·焚爆):           1000% Instant Fire Burst + Gash buildup (20s CD, separate bar from Fire!)
//   - Ice          (碎冰 Shatter):       500% Instant + 10s Frostbite (+10% CRIT DMG) [+3s Promia AA]
//   - Frost        (霜灼·破):            1500% Instant + 20s Frostbite (+10% CD) + Icefire (+20% Buildup)
//   - Electric     (感电 Shock):         125% × 10 ticks (1.0s, 10s = 1250%) [+3s Rina AA / Kafka]
//   - Ether        (侵蚀 Corruption):    62.5% × 20 ticks (0.5s, 10s = 1250%) [+3s Aria AA]
//   - AuricInk     (玄墨·侵蚀):           62.5% × 20 ticks (0.5s, 10s = 1250%, separate bar from Ether!)
//   - Wind         (风化·涡流):           1250% Instant Windswept + 30s single-active Contamination (+10% DirectDMG%, +8% Roxy AA; +20s Roxy AA);
//                                        triggers VORTEX (NOT Disorder!) when combined with another Anomaly.
//   - Lumiflux     (流明·折光):           Non-standard 4-node Refringe pool (NO DoT / NO Disorder bar!);
//                                        amplifies teammate Anomalies via Refringe & stores Voidflares for Luminize.
// ============================================================================

import { calcAnomLevelMult } from "./constants";
import {
  calcBuildupResMult,
  calcMiasmaAwareDefMult,
  calcResMult,
  resolveCoreBuffScale,
  resolveMiasmaParams
} from "./formulas";
import {
  ABLOOM_BAR_FACTORS,
  REF_LUMINIZE_UNDERLAY_MV,
  REF_VORTEX_MV,
  WINDSWEPT_BASE_MV,
  calcAbloomBarFactor,
  calcAlicePhysicalDisorderMvBonus,
  calcLumifluxCadenceFactor,
  calcLumifluxRefringeMult,
  calcSquadJaneGnawedCrit,
  calcWindContaminationShares,
  calcYanagiSquadDisorderMvBonus,
  type JaneGnawedCritInfo
} from "./settlements";
import type { ConvergedMemberCombatStats, VirtualAgentSnapshot } from "../types";

export type AnomalyBarCode =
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

export type AnomalyParentElem = "Physical" | "Fire" | "Ice" | "Electric" | "Ether" | "Wind" | "Lumiflux";

export interface AnomalyBarSpec {
  bar: AnomalyBarCode;
  parentElem: AnomalyParentElem;
  zhName: string;
  debuffZh: string;
  kind: "instant" | "dot";
  baseTotalMv: number;        // In 100% ATK units (e.g. 7.13 = 713%, 12.50 = 1250%)
  tickIntervalSec: number;    // 0 for instant; 0.5 or 1.0 for DoT
  tickMv: number;             // Per-tick MV for DoT, 0 for Instant
  disorderTickSec: number;    // Tick step used by Disorder settlement (1.0s or 0.5s)
  disorderTickMv: number;     // MV added per remaining tick in Disorder (4.50 + floor(t_rem / step) * disorderTickMv)
  baseDurSec: number;         // Base anomaly / secondary debuff duration (Frost=20s, Wind=30s, others=10s)
  baseGauge: number;          // Base anomaly buildup threshold (Physical/HonedEdge=1200, others=1000)
  canTriggerDisorder: boolean;// False for Wind (triggers Vortex) and Lumiflux (Refringe pool)
  triggersVortex?: boolean;   // True for Wind
  isRefringePool?: boolean;   // True for Lumiflux
  gashCooldownSec?: number;   // 20s CD for Sunbringer GenesisFlare Burn -> Gash buildup
}

/**
 * Reference Disorder MV (1150% ATK = 11.50, corresponding to 7s remaining Burn / standard Disorder baseline)
 * used to preserve calibration with character mvScale while introducing exact per-element physics.
 */
export const REF_DISORDER_MV = 11.50;
export const DISORDER_BASE_MV = 4.50;
export const DISORDER_ICD_SEC = 3.0;
export const ANOMALY_TAX_PER_PROC = 0.02; // Official +2% buildup threshold increase per repeated trigger on same bar
export const ANOMALY_TAX_MAX_MULT = 1.20;

export const ANOMALY_BAR_SPECS: Record<AnomalyBarCode, AnomalyBarSpec> = {
  Physical: {
    bar: "Physical",
    parentElem: "Physical",
    zhName: "强击",
    debuffZh: "畏缩(+7.5%失衡值)",
    kind: "instant",
    baseTotalMv: 7.13,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.075, // 450% + floor(t_rem) * 7.5%
    baseDurSec: 10.0,
    baseGauge: 1200,
    canTriggerDisorder: true
  },
  HonedEdge: {
    bar: "HonedEdge",
    parentElem: "Physical",
    zhName: "凛刃·强击",
    debuffZh: "独立物理条·畏缩(+7.5%失衡)",
    kind: "instant",
    baseTotalMv: 7.13,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.075,
    baseDurSec: 10.0,
    baseGauge: 1200,
    canTriggerDisorder: true
  },
  Fire: {
    bar: "Fire",
    parentElem: "Fire",
    zhName: "灼烧",
    debuffZh: "灼烧持续跳伤",
    kind: "dot",
    baseTotalMv: 10.00,
    tickIntervalSec: 0.5,
    tickMv: 0.50,
    disorderTickSec: 0.5,
    disorderTickMv: 0.50, // 450% + floor(t_rem / 0.5) * 50%
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  GenesisFlare: {
    bar: "GenesisFlare",
    parentElem: "Fire",
    zhName: "燎源·焚爆",
    debuffZh: "独立火条·瞬爆焚火(20sCD附加残痕积蓄)",
    kind: "instant",
    baseTotalMv: 10.00,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.075, // Instant anomaly Disorder scaling (450% + floor(t_rem) * 7.5%)
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true,
    gashCooldownSec: 20.0
  },
  Ice: {
    bar: "Ice",
    parentElem: "Ice",
    zhName: "碎冰",
    debuffZh: "霜寒(+10%暴伤)",
    kind: "instant",
    baseTotalMv: 5.00,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.075, // 450% + floor(t_rem) * 7.5%
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  Frost: {
    bar: "Frost",
    parentElem: "Ice",
    zhName: "霜灼·破",
    debuffZh: "20s霜寒(+10%暴伤)·冰焰(+20%积蓄)",
    kind: "instant",
    baseTotalMv: 15.00,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.075, // 450% + floor(20 - t_elapsed) * 7.5% (up to 600%!)
    baseDurSec: 20.0,      // Official ZZZ Frostbite (烈霜霜寒) duration is 20s, NOT 10s (#5 H2)
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  Electric: {
    bar: "Electric",
    parentElem: "Electric",
    zhName: "感电",
    debuffZh: "感电间歇跳伤",
    kind: "dot",
    baseTotalMv: 12.50,
    tickIntervalSec: 1.0,
    tickMv: 1.25,
    disorderTickSec: 1.0,
    disorderTickMv: 1.25, // 450% + floor(t_rem) * 125%
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  Ether: {
    bar: "Ether",
    parentElem: "Ether",
    zhName: "侵蚀",
    debuffZh: "侵蚀受击跳伤",
    kind: "dot",
    baseTotalMv: 12.50,
    tickIntervalSec: 0.5,
    tickMv: 0.625,
    disorderTickSec: 0.5,
    disorderTickMv: 0.625, // 450% + floor(t_rem / 0.5) * 62.5%
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  AuricInk: {
    bar: "AuricInk",
    parentElem: "Ether",
    zhName: "玄墨·侵蚀",
    debuffZh: "独立以太条·玄墨侵蚀",
    kind: "dot",
    baseTotalMv: 12.50,
    tickIntervalSec: 0.5,
    tickMv: 0.625,
    disorderTickSec: 0.5,
    disorderTickMv: 0.625,
    baseDurSec: 10.0,
    baseGauge: 1000,
    canTriggerDisorder: true
  },
  Wind: {
    bar: "Wind",
    parentElem: "Wind",
    zhName: "风化·涡流",
    debuffZh: "污染(+10%独立直伤区，单元素生效)·触发涡流(非紊乱)",
    kind: "instant",
    baseTotalMv: WINDSWEPT_BASE_MV, // Verified live ZZZ 1250% ATK instant Windswept burst
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.0,
    baseDurSec: 30.0, // Windswept aura base 30s (+20s = 50s with Roxy AA)
    baseGauge: 1000,
    canTriggerDisorder: false,
    triggersVortex: true
  },
  Lumiflux: {
    bar: "Lumiflux",
    parentElem: "Lumiflux",
    zhName: "流明·折光",
    debuffZh: "4节点流明槽·折光增幅队友异常并蓄虚耀耀化",
    kind: "instant",
    baseTotalMv: 0.0,
    tickIntervalSec: 0,
    tickMv: 0,
    disorderTickSec: 1.0,
    disorderTickMv: 0.0,
    baseDurSec: 0.0,
    baseGauge: 1000,
    canTriggerDisorder: false,
    isRefringePool: true
  }
};

export function resolveAgentAnomalyBar(ch: any): AnomalyBarCode {
  const cid = String(ch?.id || "");
  if (cid === "1091") return "Frost";        // Miyabi: Frost (烈霜)
  if (cid === "1371") return "AuricInk";     // Yixuan: Auric Ink (玄墨)
  if (cid === "1431") return "HonedEdge";    // Ye Shunguang: Honed Edge (凛刃)
  if (cid === "1601") return "GenesisFlare"; // Sunbringer: Genesis Flare (燎源)
  const raw = String(ch?.anomBar || ch?.eb || "Physical");
  if (raw in ANOMALY_BAR_SPECS) return raw as AnomalyBarCode;
  return "Physical";
}

export function resolveBarParentElem(bar: AnomalyBarCode): AnomalyParentElem {
  return ANOMALY_BAR_SPECS[bar]?.parentElem || "Physical";
}

/**
 * Per-trigger Anomaly Buildup Threshold Escalation ("Anomaly Tax"):
 * Each repeated proc of the SAME attribute anomaly on the same enemy permanently
 * increases that attribute's buildup threshold by +2% (capped at 1.20x).
 */
export function calcAnomalyTaxThresholdMult(priorProcCount: number): number {
  const n = Math.max(0, Math.floor(Number(priorProcCount) || 0));
  return Math.min(ANOMALY_TAX_MAX_MULT, 1.0 + n * ANOMALY_TAX_PER_PROC);
}

/**
 * Average Anomaly Tax threshold multiplier over a full fight of `fightDurSec` seconds
 * given `procsPerCycle` procs per `cycleSec` rotation.
 */
export function calcAvgFightAnomalyTax(
  procsPerCycle: number,
  cycleSec = 18.0,
  fightDurSec = 180.0
): number {
  const totalProcs = Math.max(1, Math.round(Math.max(0.2, procsPerCycle) * (Math.max(20, fightDurSec) / Math.max(8, cycleSec))));
  let sum = 0;
  for (let k = 0; k < totalProcs; k++) {
    sum += calcAnomalyTaxThresholdMult(k);
  }
  return sum / totalProcs;
}

/**
 * Authentic rate-vs-3.0s-ICD Anomaly frequency factor normalized to 1.0 at baseline
 * (`AM = 130`, `buildupRate = 0`, `buildupResMult = 1.0`, `anomResScale = 1.0`, `taxMult = 1.0`).
 * Replaces the arbitrary fractional exponent `AM^0.55 * (1+buildup)^0.45`:
 *   rawRate = (floor(AM) / 130) * (1 + buildupRate) * buildupResMult / (anomResScale * taxMult)
 *   rateFactor = rawRate * (1 + icdOverhead) / (1 + rawRate * icdOverhead)
 */
export function calcAnomalyRateFactor(
  combatAm: number,
  buildupRate: number,
  buildupResMult: number,
  anomResScale = 1.0,
  taxMult = 1.0,
  icdOverhead = 0.24
): number {
  const am = Math.max(40, Math.floor(Number(combatAm) || 100));
  const rateMult = Math.max(0.1, 1.0 + (Number(buildupRate) || 0));
  const resMult = Math.max(0.05, Number(buildupResMult) || 0);
  const denom = Math.max(0.3, (Number(anomResScale) || 1.0) * Math.max(1.0, Number(taxMult) || 1.0));
  const rawRate = (am / 130.0) * rateMult * resMult / denom;
  const k = Math.max(0.05, Number(icdOverhead) || 0.24);
  return (rawRate * (1.0 + k)) / (1.0 + rawRate * k);
}

/**
 * Computes element-scoped Anomaly duration extensions from active squad kits (#8 C6, #5 H6):
 * - Jane Doe (1261) Core Passive (Gnawed) -> Physical Flinch +5.0s
 * - Burnice (1171) AA                     -> Fire Burn +3.0s
 * - Phoenix (1641) M2                     -> Fire Burn +2.0s (stacks additively with Burnice!)
 * - Rina (1211) AA                        -> Electric Shock +3.0s
 * - Kafka (1651) Hold Basic               -> Electric Shock +3.0s (capped total +6.0s)
 * - Aria (1501) AA                        -> Ether Corruption +3.0s (Vivian 1331 removed!)
 * - Promia (1541) AA                      -> Ice Frostbite +3.0s
 * - Roxy (1621) AA                        -> Wind Windswept +20.0s (30s -> 50s)
 */
export function computeBarDurationExtMap(activeMembers: any[]): Record<AnomalyBarCode, number> {
  const ext: Record<AnomalyBarCode, number> = {
    Physical: 0,
    HonedEdge: 0,
    Fire: 0,
    GenesisFlare: 0,
    Ice: 0,
    Frost: 0,
    Electric: 0,
    Ether: 0,
    AuricInk: 0,
    Wind: 0,
    Lumiflux: 0
  };
  for (const m of activeMembers || []) {
    const cid = m?.ch?.id;
    if (!cid) continue;
    const aa = Boolean(m?.aa?.active);
    const mLv = Number(m?.m ?? m?.cfg?.m ?? 0);

    // Core Passive / Mindscape extensions (do NOT require AA)
    if (cid === "1261") {
      ext.Physical += 5.0; // Jane Gnawed extends Flinch by +5s
      ext.HonedEdge += 5.0;
    }
    if (cid === "1641" && mLv >= 2) {
      ext.Fire += 2.0; // Phoenix M2 extends Fire Burn by +2s
    }
    if (cid === "1651") {
      ext.Electric = Math.min(6.0, ext.Electric + 3.0); // Kafka Hold Basic extends Electric Shock by +3s
    }

    if (!aa) continue;
    if (cid === "1171") ext.Fire += 3.0;
    else if (cid === "1211") ext.Electric = Math.min(6.0, ext.Electric + 3.0);
    else if (cid === "1501") ext.Ether += 3.0; // Only Aria extends Corruption (NOT Vivian 1331!)
    else if (cid === "1541") ext.Ice += 3.0;
    else if (cid === "1621") ext.Wind += 20.0; // Roxy AA extends Windswept aura +20s
  }
  return ext;
}

/**
 * Exact ZZZ Disorder MV (in 100% ATK units) when detonating an active underlay anomaly
 * with `tRemSec` seconds remaining on the enemy, plus optional additive base MV bonuses
 * (Yanagi +2.50 squad Disorder MV, Alice +min(1.80, 0.18 * tRem) on Physical).
 */
export function calcAuthenticDisorderMv(
  underlayBar: AnomalyBarCode,
  tRemSec: number,
  durExtSec = 0,
  extraBaseMv = 0
): number {
  const spec = ANOMALY_BAR_SPECS[underlayBar] || ANOMALY_BAR_SPECS.Physical;
  if (!spec.canTriggerDisorder) return 0;
  const maxDur = spec.baseDurSec + Math.max(0, durExtSec);
  const clampedRem = Math.max(0, Math.min(maxDur, tRemSec));
  const step = Math.max(0.25, spec.disorderTickSec || 1.0);
  const ticksLeft = Math.floor((clampedRem + 1e-6) / step);
  return DISORDER_BASE_MV + Math.max(0, Number(extraBaseMv) || 0) + ticksLeft * spec.disorderTickMv;
}

/**
 * Wind Vortex ("涡流") finalized AoE Anomaly DMG MV (in 100% ATK units).
 * Triggered instead of Disorder whenever Windswept combines with another Attribute Anomaly;
 * finalizes the non-Wind Anomaly into AoE Anomaly DMG of that non-Wind attribute.
 * Verified live v3.0-v3.4 MVs:
 * - DoT bars (Burn / Shock / Corruption / AuricInk): 450% + remaining DoT ticks
 * - Physical / HonedEdge (Assault Vortex): 1100% (v3.0 live adjustment; inherits Jane Gnawed CRIT!)
 * - Ice (Shatter Vortex) & GenesisFlare (instant Fire): 1000%
 * - Frost (Miyabi): 550% (intentionally weak Vortex synergy since Frostbite is 20s & wants Disorder)
 */
export function calcAuthenticVortexMv(
  otherBar: AnomalyBarCode,
  tRemSec: number,
  durExtSec = 0
): number {
  const spec = ANOMALY_BAR_SPECS[otherBar] || ANOMALY_BAR_SPECS.Physical;
  if (spec.isRefringePool || spec.triggersVortex) return 0;
  if (spec.kind === "dot" && spec.tickIntervalSec > 0) {
    const maxDur = spec.baseDurSec + Math.max(0, durExtSec);
    const clampedRem = Math.max(0, Math.min(maxDur, tRemSec));
    const ticksLeft = Math.floor((clampedRem + 1e-6) / spec.tickIntervalSec);
    return 4.50 + ticksLeft * spec.tickMv;
  }
  if (spec.bar === "Physical" || spec.bar === "HonedEdge") return 11.00;
  if (spec.bar === "Frost") return 5.50;
  // Ice (Shatter) & GenesisFlare (instant Fire burst)
  return 10.00;
}

/**
 * Computes effective own-bar Anomaly MV & multiplier relative to the character's baseline bar:
 * - Accounts for scoped DoT tick extensions (e.g. Burnice +3s Fire, Phoenix M2 +2s Fire, Rina +3s Shock).
 * - Accounts for Solo DoT Early-Overwrite tick loss when a DoT anomaly (Fire/Electric/Ether/AuricInk)
 *   is re-triggered before expiration WITHOUT a Disorder/Vortex partner, whereas Instant anomalies
 *   (Assault, Shatter, Frostburn, GenesisFlare, Windswept) frontload 100% MV immediately with zero overwrite loss.
 */
export function evalOwnAnomalyRealization(
  bar: AnomalyBarCode,
  durExtSec: number,
  amFactor: number,
  canDisorderOrVortex: boolean,
  cid?: string
): {
  spec: AnomalyBarSpec;
  fullAnomMv: number;
  realizedAnomMv: number;
  anomRealizationMult: number;
  overwriteLossPct: number;
} {
  const spec = ANOMALY_BAR_SPECS[bar] || ANOMALY_BAR_SPECS.Physical;
  const totalDur = spec.baseDurSec + Math.max(0, durExtSec);
  const fullAnomMv =
    spec.kind === "dot" && spec.tickIntervalSec > 0
      ? Math.round(totalDur / spec.tickIntervalSec) * spec.tickMv
      : spec.baseTotalMv;

  // Instant anomalies (Assault, Shatter, Frostburn, GenesisFlare, Windswept) and Lumiflux have zero overwrite loss
  if (spec.kind === "instant" || spec.isRefringePool || cid === "1581") {
    return {
      spec,
      fullAnomMv,
      realizedAnomMv: fullAnomMv,
      anomRealizationMult: 1.0,
      overwriteLossPct: 0
    };
  }

  // In a Disorder/Vortex team, remaining DoT ticks are settled into Disorder/Vortex rather than lost!
  if (canDisorderOrVortex) {
    const extGain = 1.0 + (fullAnomMv / Math.max(1e-6, spec.baseTotalMv) - 1.0) * 0.55;
    return {
      spec,
      fullAnomMv,
      realizedAnomMv: spec.baseTotalMv * extGain,
      anomRealizationMult: extGain,
      overwriteLossPct: 0
    };
  }

  // Solo / Mono-element DoT without Disorder: re-applying DoT every `procIntervalSec` overwrites unfinished ticks
  const estProcIntervalSec = Math.max(4.5, 8.2 / Math.max(0.65, amFactor));
  if (estProcIntervalSec >= totalDur) {
    const extMult = fullAnomMv / Math.max(1e-6, spec.baseTotalMv);
    return {
      spec,
      fullAnomMv,
      realizedAnomMv: fullAnomMv,
      anomRealizationMult: extMult,
      overwriteLossPct: 0
    };
  }

  const ticksRealized = Math.max(1, Math.floor((estProcIntervalSec + 1e-6) / spec.tickIntervalSec));
  const realizedAnomMv = ticksRealized * spec.tickMv;
  const overwriteLossPct = Math.max(0, 1.0 - realizedAnomMv / Math.max(1e-6, fullAnomMv));
  const anomRealizationMult = Math.max(0.58, realizedAnomMv / Math.max(1e-6, spec.baseTotalMv));

  return {
    spec,
    fullAnomMv,
    realizedAnomMv,
    anomRealizationMult,
    overwriteLossPct
  };
}

export interface SlotAnomalyTelemetry {
  bar: AnomalyBarCode;
  barZh: string;
  kind: "instant" | "dot";
  baseAnomMvPct: number;       // e.g. 713, 1000, 1250, 1500
  realizedAnomMvPct: number;
  anomRealizationMult: number;
  overwriteLossPct: number;
  underlayBar: AnomalyBarCode | null;
  underlayBarZh: string;
  effRemSec: number;
  disorderMvPct: number;       // e.g. 1325, 1450, 503
  disorderScaleMult: number;   // Normalized against REF_DISORDER_MV (11.50)
  icdClampMult: number;        // <= 1.0 if 3.0s Disorder ICD is exceeded
  snapshotPurity: number;      // 1.0 = zero teammate dilution; < 1.0 = diluted by low-AP/DMG%/PEN same-bar teammate
  dilutionMult: number;        // Effective multiplier on own Anomaly proc due to full Virtual Agent blend
  dilutedBy: string | null;
  reactionKind?: "disorder" | "vortex" | "refringe" | "none";
  anomalyTaxMult?: number;     // Average per-proc Anomaly Tax threshold escalation (>= 1.0)
  abloomUnderlayBar?: AnomalyBarCode | null;
  abloomUnderlayZh?: string;
  abloomSourceName?: string;
  abloomScaleMult?: number;
  abloomInheritsJaneCrit?: boolean;
  // Wind Vortex & Lumiflux Luminize & GenesisFlare extended telemetry
  vortexUnderlayBar?: AnomalyBarCode | null;
  vortexUnderlayZh?: string;
  vortexMvPct?: number;
  vortexInheritsJaneCrit?: boolean;
  luminizeUnderlayBar?: AnomalyBarCode | null;
  luminizeUnderlayZh?: string;
  luminizeRefringeMult?: number;
  luminizeResIgn?: number;
  luminizeDefIgn?: number;
  isGenesisFlare?: boolean;
}

export interface BarSnapshotInfo extends VirtualAgentSnapshot {
  bar: AnomalyBarCode;
  parentElem: AnomalyParentElem;
  blendedAnomDmgZone: number;
  blendedDisorderBasePower: number;
  blendedDefM: number;
  blendedResM: number;
  blendedAnomLvMult: number;
  buildupResMult: number;
  avgTaxMult: number;
  /** Weighted enemy DEF shred/ignore active on this bar */
  blendedDefShred: number;
  /** Weighted enemy DEF shred/ignore EXCLUDING Remielle M2's 15% team shred (prevents double-count in Luminize!) */
  blendedDefShredExclRemM2: number;
  /** Weighted enemy Elemental RES shred/ignore active on this bar */
  blendedResIgn: number;
  /** Weighted enemy Elemental RES shred/ignore EXCLUDING Velina M1's 4% team proxy (prevents double-count in Vortex!) */
  blendedResIgnExclVelM1: number;
  /** Base enemy Elemental RES for this bar's parent element (-1..1) */
  elemRes: number;
  /** Official bar base total MV in 100% ATK units (e.g. 12.50 Shock/Corruption/Windswept, 10.00 Burn/GenesisFlare, 7.13 Assault, 5.00 Shatter) */
  baseTotalMv: number;
}

export interface ElectricShockSnapshot {
  shockUptime: number;
  shockAtk: number;
  shockAp: number;
  shockDmgBonus: number;
  shockDefM: number;
  shockSourceName: string;
  shockLeadCid: string;
}

export interface WindContaminationContext {
  active: boolean;
  windUptime: number;
  /** Base Tempest Coefficient (0.10 + 0.08 if Roxy AA active = 0.18) */
  tempestCoef: number;
  /** Independent multiplicative Direct DMG% bonus for Wind (full windUptime * tempestCoef; backwards-compatible) */
  directDmgBonus: number;
  /** True when Wind pairs with at least one non-Wind non-Lumiflux Anomaly bar -> Vortex instead of Disorder */
  vortexActive: boolean;
  contaminatedBars: AnomalyBarCode[];
  contaminatedElems: AnomalyParentElem[];
  /** Single-active buildup-weighted Contamination uptime share by parent element:
   *  Wind -> full windUptime; non-Wind non-Lumiflux elements sum <= windUptime; Lumiflux -> 0 */
  contaminatedShareByElem: Record<string, number>;
  /** Effective independent Direct DMG% bonus by parent element (= contaminatedShareByElem[elem] * tempestCoef) */
  directDmgBonusByElem: Record<string, number>;
  /** Highest-weight non-Wind contaminating element (or null if mono-Wind) */
  primaryContamElem: AnomalyParentElem | null;
  /** Squad-wide Velina (1561) metadata for Vortex settlement */
  velinaInSquad: boolean;
  velinaMLevel: number;
  velinaCoreScale: number;
  velinaAaActive: boolean;
  velinaWepVortexDmg: number;
  /** True when dedicated Wind application (e.g. Velina, buildup >= 0.60) intercepts non-Wind Anomalies into Vortex */
  windBlocksDisorder: boolean;
}

export interface WindVortexUnderlayContext {
  active: boolean;
  underlayBar: AnomalyBarCode | null;
  underlayBarZh: string;
  underlayElem: AnomalyParentElem | null;
  /** Weighted underlay Virtual Agent power WITHOUT RES: ATK * (AP/100) * LvMult * (1+DMG%) * DefM */
  underlayPower: number;
  /** Weighted underlay Virtual Agent power WITHOUT DEF or RES: ATK * (AP/100) * LvMult * (1+DMG%) */
  underlayBaseNoDefRes: number;
  underlayDefM: number;
  underlayResM: number;
  underlayElemRes: number;
  underlayResIgn: number;
  underlayDefShred: number;
  underlayPenRatio: number;
  underlayPenFlat: number;
  underlayLv: number;
  underlayVortexMv: number;
  underlayScaleMult: number;
  /** Live Jane Gnawed Assault CRIT inherited when Physical/HonedEdge underlay triggers Vortex */
  underlayJaneCritMult: number;
  /** Live Jane M2 15% DEF Ignore inherited when Physical/HonedEdge underlay triggers Vortex */
  underlayJaneDefIgn: number;
  underlaySourceName: string;
  underlayBuildupTotal: number;
}

export interface LumifluxLuminizeContext {
  active: boolean;
  remielleCid: string | null;
  remielleAp: number;
  remielleMLevel: number;
  remielleCoreScale: number;
  anomMemberCount: number;
  /** Refringe multiplier applied to teammate Anomalies: 1 + (0.0002*AP + (0.10 if 3 Anom))*coreScale + (0.20 if M2) */
  refringeMult: number;
  /** Backwards-compatible weighted teammate Refringed Virtual Agent power (includes underlay MV ratio!) */
  storedUnderlayPower: number;
  storedUnderlayAtk: number;
  storedUnderlayAp: number;
  storedUnderlayDmgBonus: number;
  storedUnderlayDefM: number;
  storedUnderlayResM: number;
  storedUnderlayBar: AnomalyBarCode | null;
  storedUnderlaySourceName: string;
  /** Core Passive Luminize multiplier scaling with Remielle's AP ((1 + 0.002 * AP * coreScale) / 1.70) */
  luminizeApMult: number;
  /** Weighted underlay Anomaly MV in 100% ATK units (e.g. 12.50 Corruption/Windswept, 10.00 Burn, 7.13 Assault, 5.00 Shatter) */
  storedUnderlayAvgMv: number;
  /** Normalized underlay MV ratio (= storedUnderlayAvgMv / REF_LUMINIZE_UNDERLAY_MV) */
  storedUnderlayMvRatio: number;
  /** Weighted underlay Virtual Agent power WITHOUT DEF or RES: ATK*(AP/100)*AnomLvMult*(1+DMG%)*mvRatio*refringeMult */
  storedUnderlayBaseNoDefRes: number;
  /** Weighted underlay base enemy elemental RES (-1..1) for live Remielle M1 50% All-RES Ignore */
  storedUnderlayElemRes: number;
  /** Weighted underlay RES shred/ignore from teammates/stage (EXCLUDING Remielle M1) */
  storedUnderlayResIgn: number;
  /** Weighted underlay DEF shred/ignore EXCLUDING Remielle M2's 15% team shred (prevents double-count!) */
  storedUnderlayDefShred: number;
  /** Weighted underlay PEN Ratio (0..1) */
  storedUnderlayPenRatio: number;
  /** Weighted underlay Flat PEN */
  storedUnderlayPenFlat: number;
  /** Weighted underlay Virtual Agent level (1..60) */
  storedUnderlayLv: number;
  /** Jane Gnawed CRIT on Physical underlay (telemetry only — excluded from live Luminize per ZZZ mechanics!) */
  storedUnderlayJaneCrit: number;
  /** Teammate Anomaly buildup cadence factor feeding Remielle's 4-node Refringe -> 3-Voidflare loop */
  refringeCadenceFactor: number;
  /** Total non-Lumiflux teammate buildup units feeding Refringe */
  teammateBuildupTotal: number;
}

export interface DisorderUnderlayContext {
  active: boolean;
  /** Fraction of Disorder resolved on own bar (1.0 mono-element, 0.50 Yanagi/Nangong/Kafka w/ partner, 0.0 cross-bar) */
  selfShare: number;
  /** Weighted Virtual Agent Disorder base power of replaced teammate bars (ATK*(AP/100)*Lv*(1+UnivDMG%)*DefM*UnderlayResM) */
  mateWeightedPower: number;
  /** Same power paired bar-by-bar with authentic MV scale (uMv / REF_DISORDER_MV) */
  mateWeightedMvScaledPower: number;
  mateWeightedResM: number;
  mateWeightedDefM: number;
  primaryUnderlayBar: AnomalyBarCode | null;
  rawAnalyticalMvScale?: number;
}

export interface AbloomUnderlayContext {
  /** Fraction of Ablooms triggered off own bar (scales AP^2 for Vivian) vs teammate bar (1 - selfShare) */
  selfShare: number;
  selfBarFactor: number;
  /** Weighted Virtual Agent Anomaly power of teammate underlays (ATK * AP/100 * LvMult * (1+DMG%) * (1+AnomZone) * defM * resM) */
  mateWeightedPower: number;
  mateWeightedBarFactor: number;
  matePrimaryBar: AnomalyBarCode | null;
  matePrimarySourceName: string;
  /** Live Jane Gnawed CRIT multiplier inherited on Physical/HonedEdge underlay */
  mateJaneCritMult: number;
  /** Live Jane M2 DEF Ignore (0.15) inherited on Physical/HonedEdge underlay */
  mateJaneDefIgn: number;
  /** Underlay Virtual Agent DEF parameters for accurate teammate-side Abloom DEF Ignore scaling */
  mateWeightedDefShred: number;
  mateWeightedPenRatio: number;
  mateWeightedPenFlat: number;
  mateWeightedLv: number;
  mateWeightedDefM: number;
  /** Effective bar factor normalized around 0.889 baseline */
  barFactorNorm: number;
}

export interface TeamAnomalyContext {
  barDurExt: Record<AnomalyBarCode, number>;
  barBuildupWeights: Record<string, Array<{ cid: string; name: string; share: number; power: number }>>;
  barSnapshots: Record<string, BarSnapshotInfo>;
  shockSnapshot: ElectricShockSnapshot;
  squadJaneCrit: JaneGnawedCritInfo;
  yanagiDisorderMvBonus: number;
  windContext: WindContaminationContext;
  luminizeContext: LumifluxLuminizeContext;
  frostbiteUptime: number; // +10% CRIT DMG taken (Ice 10s / Frost 20s)
  flinchUptime: number;    // +7.5% Daze taken (Physical / HonedEdge 10s + 5s Jane)
  icefireUptime: number;   // +20% Anomaly Buildup (Frost - Miyabi)
  /** Combined probability [0..0.98] that the target is afflicted by at least one Attribute Anomaly */
  anyAnomalyUptime: number;
  /** Estimated total Attribute Anomaly triggers across all active bars per rotation cycle */
  totalAnomProcsPerCycle: number;
  /** Expected average stack count [0..3.85] for Weeping Gemini (13008) between Stun recoveries */
  geminiAvgStacks: number;
  estDisordersPerCycle: number;
  icdClamped: boolean;
  icdClampMult: number;
  perChar: Record<string, {
    bar: AnomalyBarCode;
    parentElem: AnomalyParentElem;
    buildupResMult: number;
    avgTaxMult: number;
    reactionKind: "disorder" | "vortex" | "refringe" | "none";
    snapshotPurity: number;
    dilutionMult: number;
    dilutedBy: string | null;
    primaryUnderlayBar: AnomalyBarCode | null;
    underlayDisorderMv: number;
    underlayEffRemSec: number;
    disorderScaleMult: number;
    disorderUnderlay: DisorderUnderlayContext;
    abloomUnderlayBar: AnomalyBarCode;
    abloomUnderlayZh: string;
    abloomSourceName: string;
    abloomScaleMult: number;
    abloomInheritsJaneCrit: boolean;
    abloomUnderlay: AbloomUnderlayContext;
    vortexUnderlay: WindVortexUnderlayContext;
  }>;
  diagnostics: string[];
}

function resolveMemberCoreScale(m: any): number {
  return resolveCoreBuffScale(m?.cfg?.coreLv ?? m?.coreLv ?? 6);
}

/**
 * Evaluates squad-wide Anomaly buildup pools, full Virtual Agent snapshot dilution
 * (`ATK`, `AP`, `DMG%`, `PEN%`, `Flat PEN`, `Lv` — #5 H1), Elemental RES & Freedom Blues
 * Buildup RES multiplication + per-proc Anomaly Tax (#5 C8), Frost 20s duration (#5 H2),
 * Wind Windswept/Contamination DirectDMG% & Vortex (#5 C4), Lumiflux Refringe/Voidflare/Luminize (#5 C4),
 * underlay Virtual Agent Abloom inheritance (#5 C5), Yanagi +250% & Alice +180% Disorder MVs (#5 H6),
 * and teamwide Jane Gnawed Assault CRIT (#5 H6, #8 C6).
 */
export function computeTeamAnomalyContext(
  activeMembers: any[],
  env: any,
  qaSwap: any,
  freedomBluesElems: Set<string>,
  bangboo: any,
  combatStatsByCid?: Record<string, ConvergedMemberCombatStats>
): TeamAnomalyContext {
  const barDurExt = computeBarDurationExtMap(activeMembers);
  const diagnostics: string[] = [];
  const potOnGlobal = env?.potAwakening !== false;
  const miasma = resolveMiasmaParams(env);
  const enemyDef = Math.max(0, Number(env?.enemyDef ?? 953));
  const fallbackEnemyRes = Number(env?.enemyRes ?? 0);
  const anomResScale = Math.max(0.5, Number(env?.anomThresholdScale) || 1.0);
  const cycleSec = Math.max(8.0, Number(qaSwap?.cycleSec) || 18.0);
  const fightDurSec = Math.max(30.0, Number(env?.bossRoomMods?.fightDurSec ?? env?.fightDurSec ?? 180.0));

  const getElemRes = (elem: string): number => {
    const raw = env?.elemResMap?.[elem];
    return raw !== undefined ? Number(raw) : fallbackEnemyRes;
  };

  // Squad-level Buildup RES Shred & Wind/Lumiflux metadata
  const velMember = (activeMembers || []).find((m) => m?.ch?.id === "1561");
  const hasVelina = Boolean(velMember);
  const velinaAa = Boolean(velMember?.aa?.active);
  const velinaMLevel = velMember ? Number(velMember?.m ?? velMember?.cfg?.m ?? 0) : 0;
  const velinaCoreScale = velMember ? resolveMemberCoreScale(velMember) : 1.0;
  const velinaM1Uptime = velMember && velinaMLevel >= 1 ? (velMember?.uptime ?? 1.0) : 0;
  const velinaWepVortexDmg = (() => {
    if (!velMember) return 0;
    const rawEffV = Number(velMember?.sheet?.eff?.dmg_vortex);
    if (Number.isFinite(rawEffV) && rawEffV > 0) {
      return Math.max(0, rawEffV - (velinaMLevel >= 2 ? 0.15 : 0));
    }
    const wid = velMember?.w?.id || velMember?.cfg?.wid;
    if (wid === "14156") {
      const r = Math.max(1, Math.min(5, Number(velMember?.ref ?? velMember?.cfg?.ref ?? 1)));
      return 0.14 + (r - 1) * 0.02;
    }
    return 0;
  })();
  const remMember = (activeMembers || []).find((m) => m?.ch?.id === "1581");
  const remMLevel = remMember ? Number(remMember?.m ?? remMember?.cfg?.m ?? 0) : 0;
  const remCoreScale = remMember ? resolveMemberCoreScale(remMember) : 1.0;
  const remM2Uptime = remMember && remMLevel >= 2 ? (remMember?.uptime ?? 1.0) : 0;

  const velinaBuildupResShred = hasVelina ? (velinaAa ? 0.14 : 0.07) : 0;
  const hasGraceM2 = (activeMembers || []).some((m) => m?.ch?.id === "1181" && Number(m?.m ?? m?.cfg?.m ?? 0) >= 2);
  const hasSethAa = (activeMembers || []).some((m) => m?.ch?.id === "1271" && m?.aa?.active);
  const hasRoxyAa = (activeMembers || []).some((m) => m?.ch?.id === "1621" && m?.aa?.active);
  const hasAriaM1 = (activeMembers || []).some((m) => m?.ch?.id === "1501" && Number(m?.m ?? m?.cfg?.m ?? 0) >= 1);

  const calcSquadBuildupResShredForElem = (parentElem: AnomalyParentElem, extraShred = 0): number => {
    let shred = Number(extraShred) || 0;
    if (freedomBluesElems?.has(parentElem)) shred += 0.20;
    if (velinaBuildupResShred > 0 && parentElem !== "Lumiflux") shred += velinaBuildupResShred;
    if (hasGraceM2 && parentElem === "Electric") shred += 0.085;
    if (hasSethAa && parentElem !== "Lumiflux") shred += 0.20;
    if (hasAriaM1 && parentElem === "Ether") shred += 0.10;
    return shred;
  };

  // Yanagi +250% squad Disorder MV bonus
  const yanagiDisorderMvBonus = calcYanagiSquadDisorderMvBonus(activeMembers);

  // Resolve combat AP map for Jane Gnawed CRIT calculation
  const combatApByCid: Record<string, number> = {};
  if (combatStatsByCid) {
    for (const [k, v] of Object.entries(combatStatsByCid)) {
      if (v && Number.isFinite(v.combatAp)) combatApByCid[k] = v.combatAp;
    }
  }
  const squadJaneCrit = calcSquadJaneGnawedCrit(activeMembers, potOnGlobal, undefined, combatApByCid);

  // 1. Resolve each member's converged combat stats, Buildup output, and Virtual Agent Snapshot stats
  interface MemberAnomEntry {
    m: any;
    cid: string;
    bar: AnomalyBarCode;
    parentElem: AnomalyParentElem;
    buildupUnits: number;
    buildupResMult: number;
    nonDiluting: boolean;
    estAtk: number;
    estAp: number;
    estDmgBonus: number;
    estAnomDmgZone: number;
    estPenRatio: number;
    estPenFlat: number;
    estDefShred: number;
    estDefShredExclRemM2: number;
    estResIgn: number;
    estResIgnExclVelM1: number;
    elemRes: number;
    agentLv: number;
    anomLvMult: number;
    estDefM: number;
    estResM: number;
    baseAnomPower: number; // Full Virtual Agent power WITHOUT live enemy CRIT debuffs
  }

  const memberBuildup: MemberAnomEntry[] = [];
  const barTotals: Record<string, number> = {};
  const barDilutingTotals: Record<string, number> = {};

  for (const m of activeMembers || []) {
    const ch = m.ch;
    const st = m.sheet;
    if (!ch || !st) continue;
    const cid = ch.id;
    const bar = resolveAgentAnomalyBar(ch);
    const parentElem = resolveBarParentElem(bar);
    const cs: ConvergedMemberCombatStats | undefined = combatStatsByCid?.[cid] ?? m.combatStats;
    const cScale = resolveMemberCoreScale(m);
    const potOn =
      m?.cfg?.potOverride === "on"
        ? true
        : m?.cfg?.potOverride === "off"
        ? false
        : potOnGlobal;

    // Lumiflux (Remielle 1581) does NOT accumulate a standard Elemental Anomaly bar!
    const isRefringeAgent = bar === "Lumiflux" || Boolean(ANOMALY_BAR_SPECS[bar]?.isRefringePool);

    // Base rotation buildup output by role & kit
    const roleBase = isRefringeAgent
      ? 0.0
      : ch.wt === "Anomaly"
      ? (cid === "1091" ? 1.35 : 1.25)
      : cid === "1411"
      ? 0.92 // Yuzuha off-field dyed buildup (non-diluting)
      : cid === "1511"
      ? 0.95 // Nangong Yu Anomaly-Stunner
      : cid === "1621"
      ? 1.05 // Roxy high-buildup Wind Stunner
      : cid === "1031" || cid === "1131" || cid === "1271"
      ? 0.55
      : cid === "1431"
      ? 0.15 // Ye Shunguang Honed Edge (minimal regular anomaly buildup)
      : ch.wt === "Support" || ch.wt === "Stun" || ch.wt === "Defense"
      ? 0.42
      : 0.48;

    // Combat AM (uses converged stats if provided; otherwise applies full kit ER->AM & Pot AM conversions!)
    let am = cs ? cs.combatAm : (st.init_am || ch.am || 100) + (st.eff?.c_am_flat || 0);
    if (!cs) {
      const initEr = Number(st.init_er || ch.er || 1.2);
      if (cid === "1651" && m.aa?.active && initEr > 1.2) {
        am += Math.min(140, Math.floor((initEr - 1.2 + 1e-9) / 0.12) * 10); // Kafka AA: +10 AM per 0.12 ER above 1.2 (cap +140)
      } else if (cid === "1561" && initEr > 1.2) {
        am += Math.min(84, (initEr - 1.2) * 50) * cScale;   // Velina ER -> AM (+84 max!)
      }
      if (potOn && cid === "1171" && initEr >= 1.8) am += Math.min(25, ((initEr - 1.8) / 0.1) * 2.5); // Burnice Pot: +2.5 AM per 0.1 ER above 1.8 (cap +25)
      if (potOn && cid === "1331") am += 18; // Vivian Pot +18 AM
    }

    // Additive Buildup Rate% (strictly separate from Buildup RES Shred!)
    let buildupRate = cs ? cs.buildupRate : (st.eff?.buildup || 0);
    if (!cs) {
      const bbB = bangboo?.elemBuildup?.[parentElem] || 0;
      const aaB = m.aa?.active
        ? cid === "1171"
          ? 0.45
          : cid === "1221"
          ? 0.35
          : cid === "1261" || cid === "1541"
          ? 0.30
          : cid === "1511" || cid === "1561"
          ? 0.15
          : cid === "1621"
          ? 0.30
          : 0
        : 0;
      const miyabiCrB = ch.prof?.cr_to_buildup
        ? Math.min(0.80, Math.max(0, Number(st.init_cr || 0.05) + Number(st.f4?.c_cr || 0) + Number(st.eff?.c_cr || 0)))
        : 0;
      const vivPotB = potOn && cid === "1331" ? 0.28 : 0;
      buildupRate += aaB + bbB + miyabiCrB + vivPotB;
    }

    // Multiplicative Buildup RES zone: 1 - enemyElemRes + buildupResShred (#5 C8)
    const elemRes = cs ? cs.enemyElemRes : getElemRes(parentElem);
    const buildupResShred = cs
      ? Math.max(cs.buildupResShred, calcSquadBuildupResShredForElem(parentElem, 0))
      : calcSquadBuildupResShredForElem(parentElem, 0);
    const buildupResMult = isRefringeAgent ? 1.0 : calcBuildupResMult(elemRes, buildupResShred);

    const buildupMult =
      (Math.floor(Math.max(40, am)) / 115.0) *
      Math.max(0.1, 1.0 + buildupRate) *
      buildupResMult *
      (m.uptime ?? 1.0);
    const buildupUnits = isRefringeAgent ? 0.0 : Math.max(0.02, roleBase * buildupMult);

    // Ukinami Yuzuha (1411) Sweet Scare buildup explicitly does NOT dilute teammate Anomaly snapshots
    const nonDiluting = cid === "1411" || isRefringeAgent;

    // Full Virtual Agent stats: ATK, AP, Universal DMG%, Anomaly DMG%, PEN Ratio, Flat PEN, Level (#5 H1, #8 C6)
    const agentLv = Math.max(1, Math.min(60, Math.round(Number(cs?.agentLv ?? m.cfg?.agentLv ?? 60))));
    const anomLvMult = calcAnomLevelMult(agentLv);

    const estAtk = cs
      ? Math.max(100, cs.combatAtk)
      : Math.max(
          100,
          (st.init_atk || 2400) * (1.0 + (ch.prof?.self_catk || 0) * cScale + (st.f4?.c_atk || 0) + (st.eff?.c_atk || 0))
        );

    let estAp = cs
      ? Math.max(50, cs.combatAp)
      : Math.max(
          50,
          (st.init_ap || ch.ap || 120) +
            (ch.prof?.self_ap || 0) * cScale +
            (st.f4?.c_ap || 0) +
            (st.eff?.c_ap || 0)
        );
    if (!cs) {
      // AM -> AP conversions for Alice (1401) & Promia (1541) when combatStats not yet passed
      if (cid === "1401" && am > 140) estAp += (am - 140) * 1.6 * cScale;
      if (ch.prof?.am_to_ap && Array.isArray(ch.prof.am_to_ap)) {
        const [thr, ratio] = ch.prof.am_to_ap;
        if (am > thr) estAp += (am - thr) * ratio * cScale;
      }
    }

    const estDmgBonus = cs
      ? Math.max(0, cs.dmgBonus)
      : Math.max(
          0,
          (st.d2a?.dmg_elem || 0) +
            (st.d2b?.dmg_elem || 0) +
            (st.m_elem || 0) +
            (ch.prof?.self_elem || 0) * cScale +
            (ch.prof?.self_dmg || 0) * cScale +
            (st.f4?.dmg_all || 0) +
            (st.f4?.dmg_elem || 0) +
            (st.eff?.dmg_all || 0)
        );

    const estAnomDmgZone = cs
      ? Math.max(0, cs.anomDmgZone || 0)
      : Math.max(
          0,
          (st.f4?.dmg_anom || 0) +
            (ch.prof?.self_anom || 0) * cScale +
            (st.eff?.dmg_anom || 0)
        );

    const estPenRatio = cs ? Math.min(1.0, Math.max(0, cs.penRatio)) : Math.min(1.0, Math.max(0, Number(st.init_pen || 0)));
    const estPenFlat = cs ? Math.max(0, cs.penFlat) : Math.max(0, Number(st.s_pen_flat || 0));
    const estDefShred = cs ? Math.max(0, cs.defShred) : 0;
    const estResIgn = cs ? Number(cs.resIgn || 0) : 0;

    // Strip Remielle M2's 15% team DEF shred & Velina M1's 4% team RES proxy from converged teammate snapshots
    // so Luminize M2 (15% DEF Ign) & Vortex M1 (20% RES Ign) apply cleanly ONCE without double-counting!
    const remM2ShredInItem =
      cs && remM2Uptime > 0 && cid !== "1581" && (ch.wt === "Anomaly" || Boolean(ch.prof?.anom_split))
        ? 0.15 * remM2Uptime
        : 0;
    const estDefShredExclRemM2 = Math.max(0, estDefShred - remM2ShredInItem);
    const velM1ResInItem = cs && velinaM1Uptime > 0 && cid !== "1561" ? 0.04 * velinaM1Uptime : 0;
    const estResIgnExclVelM1 = Math.max(0, estResIgn - velM1ResInItem);

    const estDefM = calcMiasmaAwareDefMult({
      enemyDef,
      defShred: estDefShred,
      penRatio: estPenRatio,
      penFlat: estPenFlat,
      agentLv,
      miasma
    });
    const estResM = calcResMult(elemRes, estResIgn);

    // Full Virtual Agent Anomaly power (includes underlay anomDmgZone; WITHOUT live enemy CRIT debuffs!)
    const baseAnomPower = Math.max(
      100,
      estAtk * (estAp / 100.0) * anomLvMult * (1.0 + estDmgBonus) * (1.0 + estAnomDmgZone) * estDefM
    );

    memberBuildup.push({
      m,
      cid,
      bar,
      parentElem,
      buildupUnits,
      buildupResMult,
      nonDiluting,
      estAtk,
      estAp,
      estDmgBonus,
      estAnomDmgZone,
      estPenRatio,
      estPenFlat,
      estDefShred,
      estDefShredExclRemM2,
      estResIgn,
      estResIgnExclVelM1,
      elemRes,
      agentLv,
      anomLvMult,
      estDefM,
      estResM,
      baseAnomPower
    });

    if (!isRefringeAgent) {
      barTotals[bar] = (barTotals[bar] || 0) + buildupUnits;
      if (!nonDiluting) {
        barDilutingTotals[bar] = (barDilutingTotals[bar] || 0) + buildupUnits;
      }
    }
  }

  // Include Bangboo elemental buildup (in ZZZ 1.0+, Bangboo buildup does NOT dilute agent Virtual Agent snapshots!)
  if (bangboo?.elemBuildup) {
    for (const [eb, val] of Object.entries(bangboo.elemBuildup)) {
      if ((Number(val) || 0) > 0 && eb in ANOMALY_BAR_SPECS && eb !== "Lumiflux") {
        const bRes = calcBuildupResMult(getElemRes(eb), calcSquadBuildupResShredForElem(eb as AnomalyParentElem, 0));
        barTotals[eb] = (barTotals[eb] || 0) + Number(val) * 0.85 * bRes;
      }
    }
  }

  // Per-bar average Anomaly Tax escalation over `fightDurSec`, plus squad-wide Anomaly uptime & Weeping Gemini stack ramp
  const barAvgTax: Record<string, number> = {};
  let noAnomalyProb = 1.0;
  let totalAnomProcsPerCycle = 0;
  for (const [bKey, totVal] of Object.entries(barTotals)) {
    const sp = ANOMALY_BAR_SPECS[bKey as AnomalyBarCode];
    const gaugeRatio = (sp?.baseGauge || 1000) / 1000.0;
    const realProcs = totVal > 0.05 ? (totVal / (gaugeRatio * anomResScale)) * (cycleSec / 16.0) : 0;
    const estProcsPerCycle = Math.max(0.2, realProcs);
    barAvgTax[bKey] = calcAvgFightAnomalyTax(estProcsPerCycle, cycleSec, fightDurSec);
    if (realProcs > 0) {
      totalAnomProcsPerCycle += realProcs;
      const barDur = (sp?.baseDurSec || 10.0) + (barDurExt[bKey as AnomalyBarCode] || 0);
      const barUp = Math.min(0.96, (realProcs * barDur) / Math.max(10.0, cycleSec));
      noAnomalyProb *= (1 - barUp);
    }
  }
  const anyAnomalyUptime = Math.min(0.98, Math.max(0, 1 - noAnomalyProb));
  // Weeping Gemini (13008): +1 stack per squad Attribute Anomaly proc (max 4), resets when enemy recovers from Stun.
  // Non-Stunner squads recover from Stun significantly less frequently (~1.65x cycle window vs ~1.15x with a Stunner).
  const hasStunnerInSquad = activeMembers.some((m) => m.ch?.wt === "Stun");
  const procsBetweenStunResets = totalAnomProcsPerCycle * (hasStunnerInSquad ? 1.15 : 1.65);
  let geminiAvgStacks = 0;
  if (procsBetweenStunResets > 0.05) {
    const n = procsBetweenStunResets;
    // Exact continuous step-function average: 0 stacks on [0, 0.5], k stacks on [k-0.5, k+0.5], 4 stacks on [3.5, n]
    if (n >= 3.5) {
      geminiAvgStacks = 4.0 - 8.0 / n;
    } else if (n > 0.5) {
      const u = n - 0.5;
      const k = Math.floor(u);
      const rem = u - k;
      const area = (k * (k + 1)) / 2 + (k + 1) * rem;
      geminiAvgStacks = area / n;
    } else {
      geminiAvgStacks = 0.35;
    }
    geminiAvgStacks = Math.min(3.85, Math.max(0.35, geminiAvgStacks));
  }

  // 2. Secondary Anomaly Debuff Uptimes (Frostbite +10% CD, Flinch +7.5% Daze, Icefire +20% Buildup, Windswept/Contamination)
  const iceTotal = (barTotals.Ice || 0) + (barTotals.Frost || 0);
  const frostTotal = barTotals.Frost || 0;
  const physTotal = (barTotals.Physical || 0) + (barTotals.HonedEdge || 0);
  const elecTotal = barTotals.Electric || 0;
  const windTotal = barTotals.Wind || 0;

  // Frostbite duration: 20s when Frost (Miyabi) is active, 10s + ext for Ice (#5 H2)
  const frostbiteDur =
    frostTotal >= 0.25
      ? ANOMALY_BAR_SPECS.Frost.baseDurSec + barDurExt.Frost
      : ANOMALY_BAR_SPECS.Ice.baseDurSec + barDurExt.Ice;
  const frostbiteUptime =
    iceTotal > 0.05
      ? Math.min(0.98, Math.max(0.18, (iceTotal / (1.05 * anomResScale)) * (frostbiteDur / 14.5)))
      : 0;

  // Flinch duration: 10s + Jane +5s Gnawed = 15s (#5 H6)
  const flinchDur = ANOMALY_BAR_SPECS.Physical.baseDurSec + Math.max(barDurExt.Physical, barDurExt.HonedEdge);
  const flinchUptime =
    physTotal > 0.05
      ? Math.min(0.96, Math.max(0.16, (physTotal / (1.22 * anomResScale)) * (flinchDur / 14.5)))
      : 0;

  const icefireUptime =
    frostTotal > 0.05
      ? Math.min(0.96, Math.max(0.35, (frostTotal / (1.00 * anomResScale)) * (10.0 / 13.5)))
      : 0;

  // Wind Windswept / Single-Active Contamination context (#5 C4, #34)
  const windDur = ANOMALY_BAR_SPECS.Wind.baseDurSec + barDurExt.Wind; // 30s base, 50s with Roxy AA
  const windUptime =
    windTotal > 0.08
      ? Math.min(0.98, Math.max(0.45, (windTotal / (0.85 * anomResScale)) * (windDur / 24.0)))
      : 0;
  const nonWindNonLumiBars = Object.entries(barTotals)
    .filter(([b, v]) => b !== "Wind" && b !== "Lumiflux" && v >= 0.20)
    .map(([b]) => b as AnomalyBarCode);
  const contaminatedElems = Array.from(
    new Set(nonWindNonLumiBars.map((b) => resolveBarParentElem(b)))
  );
  // Sum buildup by parent element (GenesisFlare->Fire, Frost->Ice, AuricInk->Ether, HonedEdge->Physical)
  // so single-active Contamination shares sum strictly to <= windUptime across non-Wind elements!
  const elemBuildupByParentElem: Record<string, number> = {};
  for (const [bKey, v] of Object.entries(barTotals)) {
    const pe = resolveBarParentElem(bKey as AnomalyBarCode);
    elemBuildupByParentElem[pe] = (elemBuildupByParentElem[pe] || 0) + (Number(v) || 0);
  }
  const contamShares = calcWindContaminationShares(windUptime, elemBuildupByParentElem, hasRoxyAa);
  const windBlocksDisorder = windTotal >= 0.60 && nonWindNonLumiBars.length >= 1;
  const windContext: WindContaminationContext = {
    active: windTotal > 0.08,
    windUptime,
    tempestCoef: contamShares.tempestCoef,
    directDmgBonus: contamShares.windDirectBonus,
    vortexActive: windTotal >= 0.25 && nonWindNonLumiBars.length >= 1,
    contaminatedBars: nonWindNonLumiBars,
    contaminatedElems,
    contaminatedShareByElem: contamShares.shareByElem,
    directDmgBonusByElem: contamShares.directDmgBonusByElem,
    primaryContamElem: (contamShares.primaryContamElem as AnomalyParentElem | null) ?? null,
    velinaInSquad: hasVelina,
    velinaMLevel,
    velinaCoreScale,
    velinaAaActive: velinaAa,
    velinaWepVortexDmg,
    windBlocksDisorder
  };

  // 3. Disorder Frequency & 3.0s Disorder ICD Check (EXCLUDES Wind & Lumiflux, and suppressed when dedicated Wind blocks Disorder!)
  const distinctDisorderBars = Object.entries(barTotals).filter(
    ([b, v]) => Boolean(ANOMALY_BAR_SPECS[b as AnomalyBarCode]?.canTriggerDisorder) && v >= 0.35
  );
  let estDisordersPerCycle = 0;
  if (distinctDisorderBars.length >= 2 && !windBlocksDisorder) {
    const sortedBars = distinctDisorderBars.map(([, v]) => v).sort((a, b) => b - a);
    const secondAndRest = sortedBars.slice(1).reduce((s, v) => s + v, 0);
    estDisordersPerCycle = Math.min(sortedBars[0] * 1.45, secondAndRest * 1.35) / anomResScale;
  }

  const maxIcdDisorders = Math.max(1.0, cycleSec / (DISORDER_ICD_SEC + 0.25));
  let icdClamped = false;
  let icdClampMult = 1.0;

  const tlIcdHits = Number(qaSwap?.timelineDisorderIcdHits) || 0;
  if (tlIcdHits > 0) {
    icdClamped = true;
    icdClampMult = Math.max(0.65, 1.0 - tlIcdHits * 0.16);
    diagnostics.push(
      `[紊乱3.0s冷却吞伤] 当前实轴存在 ${tlIcdHits} 次 <3.0s 连续异色异常引爆，触发绝区零【3.0秒紊乱内置CD】导致紊乱结算被吞，建议拉开双异常爆发间隔`
    );
  } else if (estDisordersPerCycle > maxIcdDisorders) {
    icdClamped = true;
    icdClampMult = Math.max(0.72, maxIcdDisorders / estDisordersPerCycle);
    diagnostics.push(
      `[紊乱3.0s冷却上限] 当前高频积蓄预计每轮触发 ${estDisordersPerCycle.toFixed(1)} 次紊乱，超出 ${cycleSec.toFixed(1)}s 实轴的 3.0s 内置CD物理上限(${maxIcdDisorders.toFixed(1)}次)，溢出部分已按真实冷却折算`
    );
  }

  // 4. Per-Bar Full Virtual Agent Snapshot Blending ("虚拟代理人" — #5 H1)
  const barBuildupWeights: Record<string, Array<{ cid: string; name: string; share: number; power: number }>> = {};
  const barSnapAccum: Record<
    string,
    {
      atkSum: number;
      apSum: number;
      dmgSum: number;
      anomDmgZoneSum: number;
      penRatioSum: number;
      penFlatSum: number;
      defShredSum: number;
      defShredExclRemM2Sum: number;
      resIgnSum: number;
      resIgnExclVelM1Sum: number;
      resMultSum: number;
      lvSum: number;
      buildupResSum: number;
      hasAnomAgent: boolean;
      bestShare: number;
      leadCid: string;
      leadName: string;
    }
  > = {};

  for (const item of memberBuildup) {
    if (item.nonDiluting || item.buildupUnits <= 0) continue;
    const tot = Math.max(1e-6, barDilutingTotals[item.bar] || item.buildupUnits);
    const share = item.buildupUnits / tot;
    if (!barBuildupWeights[item.bar]) barBuildupWeights[item.bar] = [];
    barBuildupWeights[item.bar].push({
      cid: item.cid,
      name: item.m.ch.n,
      share,
      power: item.baseAnomPower
    });

    if (!barSnapAccum[item.bar]) {
      barSnapAccum[item.bar] = {
        atkSum: 0,
        apSum: 0,
        dmgSum: 0,
        anomDmgZoneSum: 0,
        penRatioSum: 0,
        penFlatSum: 0,
        defShredSum: 0,
        defShredExclRemM2Sum: 0,
        resIgnSum: 0,
        resIgnExclVelM1Sum: 0,
        resMultSum: 0,
        lvSum: 0,
        buildupResSum: 0,
        hasAnomAgent: false,
        bestShare: -1,
        leadCid: item.cid,
        leadName: item.m.ch.n
      };
    }
    const acc = barSnapAccum[item.bar];
    acc.atkSum += share * item.estAtk;
    acc.apSum += share * item.estAp;
    acc.dmgSum += share * item.estDmgBonus;
    acc.anomDmgZoneSum += share * item.estAnomDmgZone;
    acc.penRatioSum += share * item.estPenRatio;
    acc.penFlatSum += share * item.estPenFlat;
    acc.defShredSum += share * item.estDefShred;
    acc.defShredExclRemM2Sum += share * item.estDefShredExclRemM2;
    acc.resIgnSum += share * item.estResIgn;
    acc.resIgnExclVelM1Sum += share * item.estResIgnExclVelM1;
    acc.resMultSum += share * item.estResM;
    acc.lvSum += share * item.agentLv;
    acc.buildupResSum += share * item.buildupResMult;
    if (item.m.ch.wt === "Anomaly" || item.m.ch.prof?.anom_split) acc.hasAnomAgent = true;
    if (share > acc.bestShare) {
      acc.bestShare = share;
      acc.leadCid = item.cid;
      acc.leadName = item.m.ch.n;
    }
  }

  const barSnapshots: Record<string, BarSnapshotInfo> = {};
  for (const [bKey, acc] of Object.entries(barSnapAccum)) {
    const bar = bKey as AnomalyBarCode;
    const parentElem = resolveBarParentElem(bar);
    const barSpec = ANOMALY_BAR_SPECS[bar];
    const elemRes = getElemRes(parentElem);
    const blendedLv = Math.max(1, Math.min(60, Math.floor(acc.lvSum + 1e-6)));
    const blendedAnomLvMult = calcAnomLevelMult(blendedLv);
    const blendedDefM = calcMiasmaAwareDefMult({
      enemyDef,
      defShred: acc.defShredSum,
      penRatio: acc.penRatioSum,
      penFlat: acc.penFlatSum,
      agentLv: blendedLv,
      miasma
    });
    const blendedResM = Math.max(0.0, acc.resMultSum);
    // Virtual Agent Disorder base power (excludes anomDmgZone — ZZZ Disorder uses universal DMG% + disorderDmgZone only!)
    const blendedDisorderBasePower = Math.max(
      100,
      acc.atkSum * (acc.apSum / 100.0) * blendedAnomLvMult * (1.0 + acc.dmgSum) * blendedDefM
    );
    // Exact Virtual Agent Anomaly/Abloom damage power (includes underlay anomDmgZone!)
    const blendedBasePower = Math.max(
      100,
      blendedDisorderBasePower * (1.0 + acc.anomDmgZoneSum)
    );
    const isPhysBar = bar === "Physical" || bar === "HonedEdge";
    const hasJaneOnBar = isPhysBar && squadJaneCrit.active;

    barSnapshots[bar] = {
      bar,
      parentElem,
      totalBuildup: barTotals[bar] || 0,
      blendedAtk: acc.atkSum,
      blendedAp: acc.apSum,
      blendedDmgBonus: acc.dmgSum,
      blendedAnomDmgZone: acc.anomDmgZoneSum,
      blendedPenRatio: acc.penRatioSum,
      blendedPenFlat: acc.penFlatSum,
      blendedLv,
      blendedAnomLvMult,
      blendedDefM,
      blendedResM,
      blendedDefShred: acc.defShredSum,
      blendedDefShredExclRemM2: acc.defShredExclRemM2Sum,
      blendedResIgn: acc.resIgnSum,
      blendedResIgnExclVelM1: acc.resIgnExclVelM1Sum,
      elemRes,
      baseTotalMv: barSpec?.baseTotalMv ?? 10.0,
      buildupResMult: acc.buildupResSum || calcBuildupResMult(elemRes, calcSquadBuildupResShredForElem(parentElem, 0)),
      avgTaxMult: barAvgTax[bar] || 1.0,
      blendedBasePower,
      blendedDisorderBasePower,
      blendedFullPower: blendedBasePower, // JaneCrit is live enemy debuff, NOT baked into Virtual Agent!
      blendedJaneCrit: hasJaneOnBar ? squadJaneCrit.expectedMult : 1.0,
      hasJaneCrit: hasJaneOnBar,
      hasAnomAgent: acc.hasAnomAgent,
      leadCid: acc.leadCid,
      leadName: acc.leadName
    };
  }

  // 5. Lumiflux (Remielle 1581) Refringe & Voidflare -> Luminize Context (#5 C4, #34)
  const remEntry = memberBuildup.find((x) => x.cid === "1581");
  const anomMemberCount = (activeMembers || []).filter((m) => m?.ch?.wt === "Anomaly").length;
  let luminizeContext: LumifluxLuminizeContext = {
    active: false,
    remielleCid: null,
    remielleAp: 0,
    remielleMLevel: 0,
    remielleCoreScale: 1.0,
    anomMemberCount,
    refringeMult: 1.0,
    storedUnderlayPower: 0,
    storedUnderlayAtk: 0,
    storedUnderlayAp: 0,
    storedUnderlayDmgBonus: 0,
    storedUnderlayDefM: 1.0,
    storedUnderlayResM: 1.0,
    storedUnderlayBar: null,
    storedUnderlaySourceName: "",
    luminizeApMult: 1.0,
    storedUnderlayAvgMv: 0,
    storedUnderlayMvRatio: 1.0,
    storedUnderlayBaseNoDefRes: 0,
    storedUnderlayElemRes: 0,
    storedUnderlayResIgn: 0,
    storedUnderlayDefShred: 0,
    storedUnderlayPenRatio: 0,
    storedUnderlayPenFlat: 0,
    storedUnderlayLv: 60,
    storedUnderlayJaneCrit: 1.0,
    refringeCadenceFactor: 1.0,
    teammateBuildupTotal: 0
  };
  if (remEntry) {
    const remAp = remEntry.estAp;
    const remM = remMLevel;
    const refRes = calcLumifluxRefringeMult(remAp, anomMemberCount, remM, remCoreScale);
    const refringeMult = refRes.refringeMult;

    let vfWeightSum = 0;
    let vfPowerSum = 0;
    let vfBaseNoDefResSum = 0;
    let vfMvSum = 0;
    let vfAtkSum = 0;
    let vfApSum = 0;
    let vfDmgSum = 0;
    let vfDefSum = 0;
    let vfResSum = 0;
    let vfElemResSum = 0;
    let vfResIgnSum = 0;
    let vfDefShredSum = 0;
    let vfPenRatioSum = 0;
    let vfPenFlatSum = 0;
    let vfLvSum = 0;
    let vfJaneCritSum = 0;
    let bestVfW = -1;
    let primaryVfBar: AnomalyBarCode | null = null;
    let primaryVfName = "";

    const hasMateAnom = Object.values(barSnapshots).some((bs) => bs.bar !== "Lumiflux" && bs.hasAnomAgent && bs.totalBuildup >= 0.35);
    for (const bs of Object.values(barSnapshots)) {
      if (bs.bar === "Lumiflux" || bs.totalBuildup < 0.20) continue;
      if (hasMateAnom && !bs.hasAnomAgent) continue;
      const w = bs.totalBuildup;
      const barMv = Math.max(3.5, bs.baseTotalMv || 10.0);
      const mvRatio = barMv / REF_LUMINIZE_UNDERLAY_MV;
      // Underlay Virtual Agent base power WITHOUT DEF or RES, WITH underlay MV ratio & Refringe!
      const baseNoDefRes =
        Math.max(100, bs.blendedAtk * (bs.blendedAp / 100.0) * bs.blendedAnomLvMult * (1.0 + bs.blendedDmgBonus)) *
        mvRatio *
        refringeMult;
      const storedPower = bs.blendedBasePower * Math.max(0.2, bs.blendedResM) * mvRatio * refringeMult;

      vfWeightSum += w;
      vfPowerSum += w * storedPower;
      vfBaseNoDefResSum += w * baseNoDefRes;
      vfMvSum += w * barMv;
      vfAtkSum += w * bs.blendedAtk;
      vfApSum += w * bs.blendedAp;
      vfDmgSum += w * bs.blendedDmgBonus;
      vfDefSum += w * bs.blendedDefM;
      vfResSum += w * bs.blendedResM;
      vfElemResSum += w * bs.elemRes;
      vfResIgnSum += w * bs.blendedResIgn;
      // Use blendedDefShredExclRemM2 so Remielle M2 (15% DEF Ignore) is applied cleanly ONCE in Luminize!
      vfDefShredSum += w * bs.blendedDefShredExclRemM2;
      vfPenRatioSum += w * bs.blendedPenRatio;
      vfPenFlatSum += w * bs.blendedPenFlat;
      vfLvSum += w * bs.blendedLv;
      vfJaneCritSum += w * bs.blendedJaneCrit;
      if (w > bestVfW) {
        bestVfW = w;
        primaryVfBar = bs.bar;
        primaryVfName = bs.leadName;
      }
    }

    // Core Passive Luminize AP scaling (+0.2% per AP * coreScale, normalized against 350 AP = 1.70 baseline)
    const luminizeApMult = (1.0 + 0.002 * remAp * remCoreScale) / (1.0 + 0.002 * 350);
    const avgMv = vfWeightSum > 0 ? vfMvSum / vfWeightSum : 0;
    const avgMvRatio = avgMv > 0 ? avgMv / REF_LUMINIZE_UNDERLAY_MV : 1.0;
    const lumThreshM = Math.pow(1.0 / Math.max(0.5, anomResScale), 0.35);
    const refringeCadenceFactor = calcLumifluxCadenceFactor(vfWeightSum / Math.max(0.5, anomResScale)) * lumThreshM;

    luminizeContext = {
      active: vfWeightSum > 0,
      remielleCid: "1581",
      remielleAp: remAp,
      remielleMLevel: remM,
      remielleCoreScale: remCoreScale,
      anomMemberCount,
      refringeMult,
      storedUnderlayPower: vfWeightSum > 0 ? vfPowerSum / vfWeightSum : 0,
      storedUnderlayAtk: vfWeightSum > 0 ? vfAtkSum / vfWeightSum : 0,
      storedUnderlayAp: vfWeightSum > 0 ? vfApSum / vfWeightSum : 0,
      storedUnderlayDmgBonus: vfWeightSum > 0 ? vfDmgSum / vfWeightSum : 0,
      storedUnderlayDefM: vfWeightSum > 0 ? vfDefSum / vfWeightSum : 0.4545,
      storedUnderlayResM: vfWeightSum > 0 ? vfResSum / vfWeightSum : 1.0,
      storedUnderlayBar: primaryVfBar,
      storedUnderlaySourceName: primaryVfName,
      luminizeApMult,
      storedUnderlayAvgMv: avgMv,
      storedUnderlayMvRatio: avgMvRatio,
      storedUnderlayBaseNoDefRes: vfWeightSum > 0 ? vfBaseNoDefResSum / vfWeightSum : 0,
      storedUnderlayElemRes: vfWeightSum > 0 ? vfElemResSum / vfWeightSum : 0,
      storedUnderlayResIgn: vfWeightSum > 0 ? vfResIgnSum / vfWeightSum : 0,
      storedUnderlayDefShred: vfWeightSum > 0 ? vfDefShredSum / vfWeightSum : 0,
      storedUnderlayPenRatio: vfWeightSum > 0 ? vfPenRatioSum / vfWeightSum : 0,
      storedUnderlayPenFlat: vfWeightSum > 0 ? vfPenFlatSum / vfWeightSum : 0,
      storedUnderlayLv: vfWeightSum > 0 ? Math.max(1, Math.min(60, Math.round(vfLvSum / vfWeightSum))) : 60,
      storedUnderlayJaneCrit: vfWeightSum > 0 ? vfJaneCritSum / vfWeightSum : 1.0,
      refringeCadenceFactor,
      teammateBuildupTotal: vfWeightSum
    };
  }

  // 6. Electric Shock Snapshot (for Anton 1111 AA: every 4 crits triggers 45% of active Shock damage)
  const elecSnap = barSnapshots.Electric;
  const shockDur = ANOMALY_BAR_SPECS.Electric.baseDurSec + (barDurExt.Electric || 0);
  const shockUptime =
    elecTotal > 0.05
      ? Math.min(0.95, Math.max(0.20, (elecTotal / (1.02 * anomResScale)) * (shockDur / 13.5)))
      : 0;
  const shockSnapshot: ElectricShockSnapshot = {
    shockUptime,
    shockAtk: elecSnap?.blendedAtk || 0,
    shockAp: elecSnap?.blendedAp || 0,
    shockDmgBonus: elecSnap?.blendedDmgBonus || 0,
    shockDefM: elecSnap?.blendedDefM || 0.4545,
    shockSourceName: elecSnap?.leadName || "",
    shockLeadCid: elecSnap?.leadCid || ""
  };

  const swapDisBonus = Number(qaSwap?.disorderBonusSec) || 0;
  const baseRemSec = Math.max(0, Number(env?.disorderSec ?? 7.0) + swapDisBonus);

  // 7. Per-Character Anomaly, Disorder/Vortex, Dilution, Underlay Abloom, and Underlay Vortex Context
  const perChar: TeamAnomalyContext["perChar"] = {};
  for (const item of memberBuildup) {
    const { cid, bar, parentElem, baseAnomPower, m, buildupResMult } = item;
    const contributors = barBuildupWeights[bar] || [];
    const barSnap = barSnapshots[bar];
    const avgTaxMult = barAvgTax[bar] || 1.0;

    // 7a. Full Virtual Agent Snapshot Dilution (NO artificial 0.74 clamp! #5 H1)
    let snapshotPurity = 1.0;
    let dilutionMult = 1.0;
    let dilutedBy: string | null = null;

    if (!item.nonDiluting && contributors.length >= 2 && barSnap) {
      let worstMate: { name: string; share: number; ratio: number } | null = null;
      for (const c of contributors) {
        if (c.cid === cid) {
          snapshotPurity = c.share;
        } else {
          const ratio = c.power / Math.max(1, baseAnomPower);
          if (ratio < 0.75 && c.share >= 0.12 && (!worstMate || c.share * (1 - ratio) > worstMate.share * (1 - worstMate.ratio))) {
            worstMate = { name: c.name, share: c.share, ratio };
          }
        }
      }
      // Exact ratio of Virtual Agent blended power to pure self Anomaly power (only penalize downward dilution)
      const rawRatio = barSnap.blendedBasePower / Math.max(1, baseAnomPower);
      dilutionMult = rawRatio < 1.0 ? Math.max(0.25, rawRatio) : 1.0;

      if (worstMate && dilutionMult < 0.92 && (m.ch.wt === "Anomaly" || m.ch.prof?.anom_split)) {
        dilutedBy = worstMate.name;
        if (m.idx === 0 || m.ch.wt === "Anomaly") {
          diagnostics.push(
            `[同属性染色稀释] ${m.ch.n}(${ANOMALY_BAR_SPECS[bar].zhName}) 与低精通/低增伤队友【${worstMate.name}】共用异常条，${worstMate.name}分摊约 ${(worstMate.share * 100).toFixed(0)}% 积蓄导致虚拟代理人快照稀释 -${((1 - dilutionMult) * 100).toFixed(1)}%`
          );
        }
      }
    }

    // 7b. Underlay Disorder / Vortex MV across OTHER active bars (EXCLUDING Lumiflux!)
    let reactionKind: "disorder" | "vortex" | "refringe" | "none" = "none";
    let otherWeightSum = 0;
    let weightedUnderlayMv = 0;
    let weightedRemSec = 0;
    let primaryUnderlayBar: AnomalyBarCode | null = null;
    let bestOtherVal = 0;

    let disorderUnderlay: DisorderUnderlayContext = {
      active: false,
      selfShare: 1.0,
      mateWeightedPower: 0,
      mateWeightedMvScaledPower: 0,
      mateWeightedResM: item.estResM,
      mateWeightedDefM: item.estDefM,
      primaryUnderlayBar: null
    };

    if (bar === "Lumiflux") {
      reactionKind = luminizeContext.active ? "refringe" : "none";
      primaryUnderlayBar = luminizeContext.storedUnderlayBar;
    } else if (bar === "Wind") {
      // Wind triggers VORTEX (NOT Disorder!) with any non-Wind non-Lumiflux Anomaly bar (#5 C4)
      for (const [uBarStr, uVal] of Object.entries(barTotals)) {
        const uBar = uBarStr as AnomalyBarCode;
        if (uBar === "Wind" || uBar === "Lumiflux" || uVal < 0.15) continue;
        const uSpec = ANOMALY_BAR_SPECS[uBar];
        const uExt = barDurExt[uBar] || 0;
        const uRem = Math.min(uSpec.baseDurSec + uExt, Math.max(0, baseRemSec + uExt));
        const vMv = calcAuthenticVortexMv(uBar, uRem, uExt);
        otherWeightSum += uVal;
        weightedUnderlayMv += uVal * vMv;
        weightedRemSec += uVal * uRem;
        if (uVal > bestOtherVal) {
          bestOtherVal = uVal;
          primaryUnderlayBar = uBar;
        }
      }
      reactionKind = otherWeightSum > 0 ? "vortex" : "none";
    } else {
      // Standard Anomaly bar: if dedicated Wind (e.g. Velina, windBlocksDisorder) is active, Windswept
      // stays up for 30s and intercepts non-Wind Anomalies into Vortex instead of Disorder!
      let disorderWeightSum = 0;
      let disorderMvSum = 0;
      let disorderRemSum = 0;
      let disorderSnapWeight = 0;
      let disorderMatePowerSum = 0;
      let disorderMateMvScaledPowerSum = 0;
      let disorderMateResMSum = 0;
      let disorderMateDefMSum = 0;
      let disorderMateRawMvScaleSum = 0;
      let bestDisVal = 0;
      let bestDisBar: AnomalyBarCode | null = null;

      if (!windBlocksDisorder) {
        for (const [uBarStr, uVal] of Object.entries(barTotals)) {
          const uBar = uBarStr as AnomalyBarCode;
          if (uBar === bar || uBar === "Lumiflux" || uVal < 0.15) continue;
          const uSpec = ANOMALY_BAR_SPECS[uBar];
          if (!uSpec?.canTriggerDisorder) continue; // Wind triggers Vortex, not Disorder!
          const uExt = barDurExt[uBar] || 0;
          // Use authentic per-bar baseDurSec (20s for Frost, 10s for others!) (#5 H2)
          const uMaxDur = uSpec.baseDurSec + uExt;
          const uRem = Math.min(uMaxDur, Math.max(0, (uBar === "Frost" ? Math.max(baseRemSec, 14.0) : baseRemSec) + uExt));
          const extraMv = yanagiDisorderMvBonus + calcAlicePhysicalDisorderMvBonus(activeMembers, uBar, uRem);
          const uMv = calcAuthenticDisorderMv(uBar, uRem, uExt, extraMv);
          const uMvScale = Math.max(0.35, Math.min(2.00, uMv / REF_DISORDER_MV));
          disorderWeightSum += uVal;
          disorderMvSum += uVal * uMv;
          disorderRemSum += uVal * uRem;
          const uSnap = barSnapshots[uBar];
          if (uSnap) {
            const uPow = uSnap.blendedDisorderBasePower * Math.max(0.0, uSnap.blendedResM);
            disorderSnapWeight += uVal;
            disorderMatePowerSum += uVal * uPow;
            disorderMateMvScaledPowerSum += uVal * uPow * uMvScale;
            disorderMateResMSum += uVal * Math.max(0.0, uSnap.blendedResM);
            disorderMateDefMSum += uVal * uSnap.blendedDefM;
            disorderMateRawMvScaleSum += uVal * uMvScale;
          }
          if (uVal > bestDisVal) {
            bestDisVal = uVal;
            bestDisBar = uBar;
          }
        }
      }

      if (disorderWeightSum > 0) {
        reactionKind = "disorder";
        otherWeightSum = disorderWeightSum;
        weightedUnderlayMv = disorderMvSum;
        weightedRemSec = disorderRemSum;
        primaryUnderlayBar = bestDisBar;
        if (disorderSnapWeight > 0) {
          const isSelfPol = cid === "1221" || cid === "1511" || cid === "1651";
          disorderUnderlay = {
            active: true,
            selfShare: isSelfPol ? 0.50 : 0.0,
            mateWeightedPower: disorderMatePowerSum / disorderSnapWeight,
            mateWeightedMvScaledPower: disorderMateMvScaledPowerSum / disorderSnapWeight,
            mateWeightedResM: disorderMateResMSum / disorderSnapWeight,
            mateWeightedDefM: disorderMateDefMSum / disorderSnapWeight,
            primaryUnderlayBar: bestDisBar,
            rawAnalyticalMvScale: disorderMateRawMvScaleSum / disorderSnapWeight
          };
        }
      } else if (windTotal >= 0.25) {
        // Partnered with Wind (or Velina intercepting into Vortex) -> Vortex reaction
        reactionKind = "vortex";
        const ownSpec = ANOMALY_BAR_SPECS[bar];
        const ownExt = barDurExt[bar] || 0;
        const ownRem = Math.min(ownSpec.baseDurSec + ownExt, Math.max(0, baseRemSec + ownExt));
        otherWeightSum = windTotal;
        weightedUnderlayMv = windTotal * calcAuthenticVortexMv(bar, ownRem, ownExt);
        weightedRemSec = windTotal * ownRem;
        primaryUnderlayBar = "Wind";
      }
    }

    const ownSpec = ANOMALY_BAR_SPECS[bar];
    const ownExt = barDurExt[bar] || 0;
    const ownMaxDur = ownSpec.baseDurSec + ownExt;
    const ownFallbackRem = Math.min(ownMaxDur, Math.max(0, (bar === "Frost" ? Math.max(baseRemSec, 14.0) : baseRemSec) + ownExt));
    const ownExtraMv = yanagiDisorderMvBonus + calcAlicePhysicalDisorderMvBonus(activeMembers, bar, ownFallbackRem);

    let underlayDisorderMv =
      otherWeightSum > 0
        ? weightedUnderlayMv / otherWeightSum
        : ownSpec.canTriggerDisorder
        ? calcAuthenticDisorderMv(bar, ownFallbackRem, ownExt, ownExtraMv)
        : 0;
    let underlayEffRemSec = otherWeightSum > 0 ? weightedRemSec / otherWeightSum : ownFallbackRem;

    // Only override with timelineDisorderAvgMv when timeline recorded genuine regular (non-Polarity) Disorders,
    // preventing pure-Polarity timelines from double-adding Yanagi's +250% base MV onto already-scaled Polarity MVs!
    const tlRegularDisCount = Math.max(
      0,
      (Number(qaSwap?.timelineDisorderCount) || 0) - (Number(qaSwap?.timelinePolarityDisorderCount) || 0)
    );
    const hasTimelineDisorders = Boolean(qaSwap?.timelineDisorderAvgMv && tlRegularDisCount > 0 && otherWeightSum > 0);
    if (hasTimelineDisorders && reactionKind === "disorder") {
      underlayDisorderMv = qaSwap.timelineDisorderAvgMv + yanagiDisorderMvBonus;
      underlayEffRemSec = qaSwap.timelineDisorderAvgRemSec ?? underlayEffRemSec;
    }

    // Polarity Disorder agents (Yanagi 1221, Nangong Yu 1511, Kafka 1651):
    // - Do NOT include Alice (1401): Alice's Polarized Assault detonates teammates' anomalies at 100%, NOT self-Physical! (#8 C6)
    // - Do NOT overwrite exact timeline Disorder MV when timeline already simulated regular Disorders! (#8 C6)
    const isSelfBarPolAgent = cid === "1221" || cid === "1511" || cid === "1651";
    let effectiveDisMv = underlayDisorderMv;
    if (isSelfBarPolAgent && !hasTimelineDisorders && reactionKind !== "vortex") {
      const ownPolMv = calcAuthenticDisorderMv(bar, ownFallbackRem, ownExt, ownExtraMv);
      effectiveDisMv = otherWeightSum > 0 ? 0.50 * ownPolMv + 0.50 * underlayDisorderMv : ownPolMv;
    }

    // Authentic linear Disorder MV scaling (eliminates artificial low-MV 0.40+0.60*r floor that inflated Physical/Ice +51%!)
    const rawDisRatio = effectiveDisMv / REF_DISORDER_MV;
    const disorderScaleMult =
      effectiveDisMv <= 0 ? 0 : Math.max(0.35, Math.min(2.00, rawDisRatio));

    if (
      hasTimelineDisorders &&
      disorderUnderlay.active &&
      disorderUnderlay.rawAnalyticalMvScale &&
      disorderUnderlay.rawAnalyticalMvScale > 1e-6
    ) {
      const tlRatio = Math.max(0.35, Math.min(2.00, underlayDisorderMv / REF_DISORDER_MV));
      disorderUnderlay.mateWeightedMvScaledPower *= tlRatio / disorderUnderlay.rawAnalyticalMvScale;
    }

    // 7c. Wind Vortex Underlay Virtual Agent Coupling (#34)
    // Vortex finalizes the NON-WIND Anomaly into AoE Anomaly DMG of that non-Wind element,
    // inheriting its Virtual Agent stats, Element RES, Vortex MV, and Jane Gnawed CRIT on Physical!
    let vortexUnderlay: WindVortexUnderlayContext = {
      active: false,
      underlayBar: null,
      underlayBarZh: "",
      underlayElem: null,
      underlayPower: 0,
      underlayBaseNoDefRes: 0,
      underlayDefM: 1.0,
      underlayResM: 1.0,
      underlayElemRes: 0,
      underlayResIgn: 0,
      underlayDefShred: 0,
      underlayPenRatio: 0,
      underlayPenFlat: 0,
      underlayLv: 60,
      underlayVortexMv: 0,
      underlayScaleMult: 0,
      underlayJaneCritMult: 1.0,
      underlayJaneDefIgn: 0,
      underlaySourceName: "",
      underlayBuildupTotal: 0
    };

    if (reactionKind === "vortex") {
      if (bar === "Wind") {
        const hasMateAnomForVortex = Object.values(barSnapshots).some(
          (bs) => bs.bar !== "Wind" && bs.bar !== "Lumiflux" && bs.hasAnomAgent && bs.totalBuildup >= 0.30
        );
        let vwSum = 0;
        let vPowSum = 0;
        let vBaseNoDefResSum = 0;
        let vDefMSum = 0;
        let vResMSum = 0;
        let vElemResSum = 0;
        let vResIgnSum = 0;
        let vDefShredSum = 0;
        let vPenRatioSum = 0;
        let vPenFlatSum = 0;
        let vLvSum = 0;
        let vMvSum = 0;
        let vJaneCritSum = 0;
        let vJaneDefIgnSum = 0;
        let bestVW = -1;
        let bestVBar: AnomalyBarCode | null = null;
        let bestVElem: AnomalyParentElem | null = null;
        let bestVSrc = "";

        for (const bs of Object.values(barSnapshots)) {
          if (bs.bar === "Wind" || bs.bar === "Lumiflux" || bs.totalBuildup < 0.15) continue;
          if (hasMateAnomForVortex && !bs.hasAnomAgent) continue;
          const w = bs.totalBuildup;
          const uSpec = ANOMALY_BAR_SPECS[bs.bar];
          const uExt = barDurExt[bs.bar] || 0;
          const uRem = Math.min(uSpec.baseDurSec + uExt, Math.max(0, baseRemSec + uExt));
          const vMv = calcAuthenticVortexMv(bs.bar, uRem, uExt);
          const baseNoDefRes = Math.max(
            100,
            bs.blendedAtk * (bs.blendedAp / 100.0) * bs.blendedAnomLvMult * (1.0 + bs.blendedDmgBonus)
          );
          const isPhysU = bs.bar === "Physical" || bs.bar === "HonedEdge";
          const janeCritU = isPhysU && squadJaneCrit.active ? squadJaneCrit.expectedMult : 1.0;
          const janeDefIgnU = isPhysU && squadJaneCrit.active ? squadJaneCrit.defIgnore : 0;

          vwSum += w;
          vPowSum += w * bs.blendedBasePower;
          vBaseNoDefResSum += w * baseNoDefRes;
          vDefMSum += w * bs.blendedDefM;
          vResMSum += w * bs.blendedResM;
          vElemResSum += w * bs.elemRes;
          vResIgnSum += w * bs.blendedResIgnExclVelM1;
          vDefShredSum += w * bs.blendedDefShred;
          vPenRatioSum += w * bs.blendedPenRatio;
          vPenFlatSum += w * bs.blendedPenFlat;
          vLvSum += w * bs.blendedLv;
          vMvSum += w * vMv;
          vJaneCritSum += w * janeCritU;
          vJaneDefIgnSum += w * janeDefIgnU;
          if (w > bestVW) {
            bestVW = w;
            bestVBar = bs.bar;
            bestVElem = bs.parentElem;
            bestVSrc = bs.leadName;
          }
        }
        if (vwSum > 0 && bestVBar) {
          const avgMv = vMvSum / vwSum;
          vortexUnderlay = {
            active: true,
            underlayBar: bestVBar,
            underlayBarZh: ANOMALY_BAR_SPECS[bestVBar]?.zhName || bestVBar,
            underlayElem: bestVElem,
            underlayPower: vPowSum / vwSum,
            underlayBaseNoDefRes: vBaseNoDefResSum / vwSum,
            underlayDefM: vDefMSum / vwSum,
            underlayResM: vResMSum / vwSum,
            underlayElemRes: vElemResSum / vwSum,
            underlayResIgn: vResIgnSum / vwSum,
            underlayDefShred: vDefShredSum / vwSum,
            underlayPenRatio: vPenRatioSum / vwSum,
            underlayPenFlat: vPenFlatSum / vwSum,
            underlayLv: Math.max(1, Math.min(60, Math.round(vLvSum / vwSum))),
            underlayVortexMv: avgMv,
            underlayScaleMult: avgMv / REF_VORTEX_MV,
            underlayJaneCritMult: vJaneCritSum / vwSum,
            underlayJaneDefIgn: vJaneDefIgnSum / vwSum,
            underlaySourceName: bestVSrc,
            underlayBuildupTotal: vwSum
          };
        }
      } else if (barSnap && bar !== "Lumiflux") {
        // Non-Wind agent partnered with Wind: their OWN non-Wind bar is finalized into Vortex!
        const ownVortexMv = calcAuthenticVortexMv(bar, ownFallbackRem, ownExt);
        const baseNoDefRes = Math.max(
          100,
          barSnap.blendedAtk * (barSnap.blendedAp / 100.0) * barSnap.blendedAnomLvMult * (1.0 + barSnap.blendedDmgBonus)
        );
        const isPhysOwn = bar === "Physical" || bar === "HonedEdge";
        vortexUnderlay = {
          active: true,
          underlayBar: bar,
          underlayBarZh: ANOMALY_BAR_SPECS[bar]?.zhName || bar,
          underlayElem: parentElem,
          underlayPower: barSnap.blendedBasePower,
          underlayBaseNoDefRes: baseNoDefRes,
          underlayDefM: barSnap.blendedDefM,
          underlayResM: barSnap.blendedResM,
          underlayElemRes: barSnap.elemRes,
          underlayResIgn: barSnap.blendedResIgnExclVelM1,
          underlayDefShred: barSnap.blendedDefShred,
          underlayPenRatio: barSnap.blendedPenRatio,
          underlayPenFlat: barSnap.blendedPenFlat,
          underlayLv: barSnap.blendedLv,
          underlayVortexMv: ownVortexMv,
          underlayScaleMult: ownVortexMv / REF_VORTEX_MV,
          underlayJaneCritMult: isPhysOwn && squadJaneCrit.active ? squadJaneCrit.expectedMult : 1.0,
          underlayJaneDefIgn: isPhysOwn && squadJaneCrit.active ? squadJaneCrit.defIgnore : 0,
          underlaySourceName: barSnap.leadName,
          underlayBuildupTotal: barSnap.totalBuildup
        };
      }
    }

    // 7d. Cross-Teammate Abloom Underlay Virtual Agent Coupling (#5 C5)
    // Abloom resolves an extra instance of the active underlay Anomaly using the UNDERLAY Virtual Agent's
    // ATK, AP, DMG%, PEN Ratio, Flat PEN, and Level — NOT the Abloom triggerer's own ATK/DMG%/PEN!
    let selfWeight = 0;
    let mateWeight = 0;
    let matePowerSum = 0;
    let mateFactorSum = 0;
    let mateJaneCritSum = 0;
    let mateJaneDefIgnSum = 0;
    let mateDefShredSum = 0;
    let matePenRatioSum = 0;
    let matePenFlatSum = 0;
    let mateLvSum = 0;
    let mateDefMSum = 0;
    let bestMateW = -1;
    let matePrimaryBar: AnomalyBarCode | null = null;
    let matePrimarySourceName = "";

    let abWeightSum = 0;
    let abScoreSum = 0;
    let abBestW = -1;
    let abloomUnderlayBar: AnomalyBarCode = bar;
    let abloomSourceName = m.ch.n;
    let abloomInheritsJaneCrit = false;

    const selfBarFactor = calcAbloomBarFactor(cid, bar);
    const hasOtherAnomBar = Object.values(barSnapshots).some(
      (bs) => bs.bar !== bar && bs.bar !== "Lumiflux" && bs.hasAnomAgent && bs.totalBuildup >= 0.45
    );

    for (const bs of Object.values(barSnapshots)) {
      if (bs.bar === "Lumiflux" || bs.totalBuildup < 0.25) continue;
      if (bs.bar !== bar && !bs.hasAnomAgent && hasOtherAnomBar) continue;

      const w = bs.totalBuildup * (bs.bar === bar ? (hasOtherAnomBar ? 0.35 : 1.0) : 1.0);
      const barFactor = calcAbloomBarFactor(cid, bs.bar);
      const isPhysUnderlay = bs.bar === "Physical" || bs.bar === "HonedEdge";
      // Jane's teamwide Gnawed Assault CRIT (and M2 15% DEF ignore) applies to Physical Abloom!
      const janeInheritMult = isPhysUnderlay && squadJaneCrit.active ? squadJaneCrit.expectedMult : 1.0;
      const janeInheritDefIgn = isPhysUnderlay && squadJaneCrit.active ? squadJaneCrit.defIgnore : 0;
      if (janeInheritMult > 1.02 && cid !== "1261") abloomInheritsJaneCrit = true;

      if (bs.bar === bar) {
        selfWeight += w;
      } else {
        mateWeight += w;
        const mateBarPower = bs.blendedBasePower * Math.max(0.0, bs.blendedResM);
        matePowerSum += w * mateBarPower;
        mateFactorSum += w * barFactor;
        mateJaneCritSum += w * janeInheritMult;
        mateJaneDefIgnSum += w * janeInheritDefIgn;
        mateDefShredSum += w * bs.blendedDefShred;
        matePenRatioSum += w * bs.blendedPenRatio;
        matePenFlatSum += w * bs.blendedPenFlat;
        mateLvSum += w * bs.blendedLv;
        mateDefMSum += w * bs.blendedDefM;
        if (w > bestMateW) {
          bestMateW = w;
          matePrimaryBar = bs.bar;
          matePrimarySourceName = bs.leadName;
        }
      }

      // Authentic full underlay power ratio (no artificial 0.72+0.28 damping!)
      const ownRefPower = Math.max(100, baseAnomPower * Math.max(0.2, item.estResM));
      const snapRatio = bs.bar === bar ? 1.0 : (bs.blendedBasePower * Math.max(0.0, bs.blendedResM)) / ownRefPower;
      const clampedSnapRatio = Math.max(0.25, Math.min(2.50, snapRatio));
      const barScore = (barFactor / 0.889) * clampedSnapRatio * (cid === "1261" ? 1.0 : janeInheritMult);

      abWeightSum += w;
      abScoreSum += w * barScore;
      if (w > abBestW) {
        abBestW = w;
        abloomUnderlayBar = bs.bar;
        abloomSourceName = bs.leadName;
      }
    }

    const totalAbW = selfWeight + mateWeight;
    const selfShare = totalAbW > 0 ? selfWeight / totalAbW : 1.0;
    const mateWeightedPower = mateWeight > 0 ? matePowerSum / mateWeight : 0;
    const mateWeightedBarFactor = mateWeight > 0 ? mateFactorSum / mateWeight : selfBarFactor;
    const mateJaneCritMult = mateWeight > 0 ? mateJaneCritSum / mateWeight : 1.0;
    const mateJaneDefIgn = mateWeight > 0 ? mateJaneDefIgnSum / mateWeight : 0;
    const mateWeightedDefShred = mateWeight > 0 ? mateDefShredSum / mateWeight : item.estDefShred;
    const mateWeightedPenRatio = mateWeight > 0 ? matePenRatioSum / mateWeight : item.estPenRatio;
    const mateWeightedPenFlat = mateWeight > 0 ? matePenFlatSum / mateWeight : item.estPenFlat;
    const mateWeightedLv = mateWeight > 0 ? Math.max(1, Math.min(60, Math.round(mateLvSum / mateWeight))) : item.agentLv;
    const mateWeightedDefM = mateWeight > 0 ? Math.max(0.05, mateDefMSum / mateWeight) : item.estDefM;
    const barFactorNorm =
      (selfShare * selfBarFactor + (1.0 - selfShare) * mateWeightedBarFactor) / 0.889;

    const rawAbloomScale = abWeightSum > 0 ? abScoreSum / abWeightSum : selfBarFactor / 0.889;
    const abloomScaleMult = Math.max(0.45, Math.min(2.20, rawAbloomScale));

    perChar[cid] = {
      bar,
      parentElem,
      buildupResMult,
      avgTaxMult,
      reactionKind,
      snapshotPurity,
      dilutionMult,
      dilutedBy,
      primaryUnderlayBar,
      underlayDisorderMv: effectiveDisMv,
      underlayEffRemSec,
      disorderScaleMult: disorderScaleMult * (reactionKind === "disorder" ? icdClampMult : 1.0),
      disorderUnderlay,
      abloomUnderlayBar,
      abloomUnderlayZh: ANOMALY_BAR_SPECS[abloomUnderlayBar]?.zhName || ANOMALY_BAR_SPECS[bar].zhName,
      abloomSourceName,
      abloomScaleMult,
      abloomInheritsJaneCrit,
      abloomUnderlay: {
        selfShare,
        selfBarFactor,
        mateWeightedPower,
        mateWeightedBarFactor,
        matePrimaryBar,
        matePrimarySourceName,
        mateJaneCritMult,
        mateJaneDefIgn,
        mateWeightedDefShred,
        mateWeightedPenRatio,
        mateWeightedPenFlat,
        mateWeightedLv,
        mateWeightedDefM,
        barFactorNorm
      },
      vortexUnderlay
    };
  }

  return {
    barDurExt,
    barBuildupWeights,
    barSnapshots,
    shockSnapshot,
    squadJaneCrit,
    yanagiDisorderMvBonus,
    windContext,
    luminizeContext,
    frostbiteUptime,
    flinchUptime,
    icefireUptime,
    anyAnomalyUptime,
    totalAnomProcsPerCycle,
    geminiAvgStacks,
    estDisordersPerCycle,
    icdClamped,
    icdClampMult,
    perChar,
    diagnostics
  };
}
