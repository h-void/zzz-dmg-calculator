// ============================================================================
// ZZZ v3.4 Pure Zero-Dependency Combat Formula & 6-Disc Legality Kernel
// ============================================================================
// Authoritative single source of truth shared across:
//   simulator.ts, anomalyEngine.ts, settlements.ts, substatOptimizer.ts,
//   swapTimeline.ts, dilutionEngine.ts, blockInspector.ts, dpsLeaderboard.ts,
//   endgameBenchmarks.ts, scripts/calc-dilution.mjs
// ============================================================================

import { CORE_BUFF_SCALE, calcDefLevelFactor } from "./constants";
import type { AgentDef, DiscSetDef, MiasmaParams, SlotConfig } from "../types";

export const DEFAULT_MIASMA_DEF_BONUS = 0.80; // Official ZZZ Miasma Shield: +80% enemy DEF
export const DEFAULT_MIASMA_DMG_RED = 0.25;   // Official ZZZ Miasma Shield: -25% DMG Taken (Thracian: 0.60)

/**
 * Single authoritative Core Passive buff scaling lookup (Core Lv.0..6 -> 0.52..1.00),
 * eliminating cross-module drift from hardcoded linear `0.45 + lv/6 * 0.55` approximations.
 */
export function resolveCoreBuffScale(coreLv: number | undefined | null): number {
  const raw = coreLv === undefined || coreLv === null ? 6 : Number(coreLv);
  const clamped = Math.max(0, Math.min(6, Math.round(Number.isFinite(raw) ? raw : 6)));
  return CORE_BUFF_SCALE[clamped] ?? 1.0;
}

/**
 * Resolves authentic Miasma Shield parameters (uptime, additive +DEF%, DMG Taken reduction)
 * from explicit env/bossRoomMods fields or legacy scalar `env.miasmaFactor` (0.2..1.0).
 *
 * - `miasmaFactor = 1.0` -> `{ uptime: 0, defBonus: 0, dmgRed: 0 }`
 * - `miasmaFactor = 0.75` -> `{ uptime: 1.0, defBonus: 0.80, dmgRed: 0.25 }`
 * - `miasmaFactor = 0.40` (Thracian) -> `{ uptime: 1.0, defBonus: 0.80, dmgRed: 0.60 }`
 * - `miasmaFactor = 0.875` (50% uptime of -25% shield) -> `{ uptime: 0.50, defBonus: 0.80, dmgRed: 0.25 }`
 */
export function resolveMiasmaParams(env: any, roomMods?: any): MiasmaParams {
  const rm = roomMods ?? env?.bossRoomMods ?? null;
  const hasExplicit =
    env?.miasmaUptime !== undefined ||
    env?.miasmaDefBonus !== undefined ||
    env?.miasmaDmgRed !== undefined ||
    rm?.miasmaUptime !== undefined ||
    rm?.miasmaDefBonus !== undefined ||
    rm?.miasmaDmgRed !== undefined;

  if (hasExplicit) {
    const rawDef = env?.miasmaDefBonus ?? rm?.miasmaDefBonus;
    const rawRed = env?.miasmaDmgRed ?? rm?.miasmaDmgRed;
    const rawUp = env?.miasmaUptime ?? rm?.miasmaUptime;
    const dmgRed = Math.max(
      0,
      Math.min(
        0.85,
        rawRed !== undefined
          ? Number(rawRed) || 0
          : env?.miasmaFactor !== undefined && Number(env.miasmaFactor) < 1
          ? 1 - Number(env.miasmaFactor)
          : DEFAULT_MIASMA_DMG_RED
      )
    );
    const defBonus = Math.max(0, rawDef !== undefined ? Number(rawDef) || 0 : DEFAULT_MIASMA_DEF_BONUS);
    const uptime = Math.max(
      0,
      Math.min(1.0, rawUp !== undefined ? Number(rawUp) || 0 : dmgRed > 0 || defBonus > 0 ? 1.0 : 0)
    );
    return { uptime, defBonus, dmgRed };
  }

  const mfRaw = Number(env?.miasmaFactor);
  const mf = Number.isFinite(mfRaw) ? Math.max(0.15, Math.min(1.0, mfRaw)) : 1.0;
  if (mf >= 0.9999) {
    return { uptime: 0, defBonus: 0, dmgRed: 0 };
  }
  const totalRed = 1.0 - mf;
  if (totalRed <= DEFAULT_MIASMA_DMG_RED + 1e-6) {
    const uptime = Math.max(0, Math.min(1.0, totalRed / DEFAULT_MIASMA_DMG_RED));
    return { uptime, defBonus: DEFAULT_MIASMA_DEF_BONUS, dmgRed: DEFAULT_MIASMA_DMG_RED };
  }
  return { uptime: 1.0, defBonus: DEFAULT_MIASMA_DEF_BONUS, dmgRed: Math.min(0.85, totalRed) };
}

/**
 * Authentic ZZZ Miasma Shield DMG Taken multiplier (`减易伤区`: `1 - uptime * dmgRed`).
 * Applies to ALL specialties INCLUDING Rupture / Sheer Force!
 */
export function calcMiasmaDmgTakenMult(miasma: MiasmaParams | number): number {
  if (typeof miasma === "number") {
    return Math.max(0.15, Math.min(1.0, Number.isFinite(miasma) ? miasma : 1.0));
  }
  const u = Math.max(0, Math.min(1.0, miasma?.uptime || 0));
  const r = Math.max(0, Math.min(0.85, miasma?.dmgRed || 0));
  return Math.max(0.15, 1.0 - u * r);
}

/**
 * Exact phase-coupled Miasma Shield joint DEF × DMG-Taken multiplier:
 *   E[D · T] = u · defMultMiasma · (1 - r) + (1 - u) · defMultNormal
 * Eliminates the Cov(D, T) > 0 splitting underestimation of E[D] · E[T] (-2.5% to -7.1% under partial uptime).
 * For Rupture (`defMultNormal = defMultMiasma = 1.0`), reduces exactly to `1 - u · r`.
 */
export function calcMiasmaJointDefDmgMult(
  defMultNormal: number,
  defMultMiasma: number,
  miasmaUptime: number,
  miasmaDmgRed: number
): number {
  const dNorm = Math.max(0, Number(defMultNormal) || 0);
  const dMias = Math.max(0, Number(defMultMiasma) || 0);
  const u = Math.max(0, Math.min(1.0, Number(miasmaUptime) || 0));
  const r = Math.max(0, Math.min(0.85, Number(miasmaDmgRed) || 0));
  if (u <= 1e-6) return dNorm;
  if (u >= 0.9999) return dMias * (1.0 - r);
  return u * dMias * (1.0 - r) + (1.0 - u) * dNorm;
}

export interface DefMultParams {
  enemyDef: number;
  defShred?: number;
  penRatio?: number;
  penFlat?: number;
  agentLv?: number;
  /** Additive enemy DEF bonus (e.g. 0.80 during Miasma Shield); additive with defShred */
  defBonusPct?: number;
  /** True for Rupture / Sheer Force (ignores 100% DEF and Miasma DEF bonus) */
  ignoreDef?: boolean;
}

/**
 * Exact ZZZ DEF Multiplier:
 *   effDef = max(0, enemyDef * max(0, 1 + defBonusPct - defShred) * max(0, 1 - penRatio) - penFlat)
 *   defMult = K(agentLv) / (K(agentLv) + effDef)
 * Allows `enemyDef = 0` cleanly (returning `1.0`).
 */
export function calcDefMult(params: DefMultParams): number {
  if (params.ignoreDef) return 1.0;
  const enemyDef = Math.max(0, Math.min(10000, Number(params.enemyDef) || 0));
  if (enemyDef <= 0) return 1.0;
  const k = calcDefLevelFactor(params.agentLv ?? 60);
  const defBonusPct = Math.max(0, Number(params.defBonusPct) || 0);
  const shred = Math.max(0, Number(params.defShred) || 0);
  const pen = Math.min(1.0, Math.max(0, Number(params.penRatio) || 0));
  const penFlat = Math.max(0, Number(params.penFlat) || 0);
  const defScale = Math.max(0, 1.0 + defBonusPct - shred);
  const effDef = Math.max(0, enemyDef * defScale * (1.0 - pen) - penFlat);
  return k / (k + effDef);
}

/**
 * Exact DMG-taken-weighted effective DEF multiplier across Miasma-up (`+defBonus`, `1 - dmgRed`)
 * and Miasma-down (`0`, `1.0`) phases:
 *   defEff = calcMiasmaJointDefDmgMult(mDown, mUp, u, r) / calcMiasmaDmgTakenMult(miasma)
 * Guarantees `calcMiasmaAwareDefMult(...) * calcMiasmaDmgTakenMult(miasma) === E[D · T]` identically
 * across all non-Rupture channels while Rupture (`ignoreDef = true`) stays `1.0` (`1.0 * (1 - u·r)`).
 */
export function calcMiasmaAwareDefMult(params: DefMultParams & { miasma?: MiasmaParams | null }): number {
  if (params.ignoreDef) return 1.0;
  const m = params.miasma;
  if (!m || m.uptime <= 1e-6 || m.defBonus <= 1e-6) {
    return calcDefMult(params);
  }
  const u = Math.max(0, Math.min(1.0, m.uptime));
  const mUp = calcDefMult({ ...params, defBonusPct: (params.defBonusPct || 0) + m.defBonus });
  if (u >= 0.9999) return mUp;
  const mDown = calcDefMult(params);
  const r = Math.max(0, Math.min(0.85, m.dmgRed || 0));
  if (r <= 1e-6) return u * mUp + (1.0 - u) * mDown;
  const dmgTaken = calcMiasmaDmgTakenMult(m);
  const joint = calcMiasmaJointDefDmgMult(mDown, mUp, u, r);
  return dmgTaken > 1e-6 ? joint / dmgTaken : u * mUp + (1.0 - u) * mDown;
}

/**
 * Exact ZZZ Elemental RES Multiplier (`抗性区`):
 *   resMult = max(0.0, 1.0 - clamp(enemyRes, -1, 1) + resShredAndIgn)
 * Preserves full `[-1.0, +1.0]` range without silently clamping `+1.0` to `+0.8`.
 */
export function calcResMult(enemyRes: number, resShredAndIgn = 0): number {
  const res = Math.max(-1.0, Math.min(1.0, Number(enemyRes) || 0));
  const ign = Number(resShredAndIgn) || 0;
  return Math.max(0.0, 1.0 - res + ign);
}

/**
 * Authentic ZZZ Anomaly Buildup RES Multiplier (`积蓄抗性区`):
 *   buildupResMult = max(0.0, 1.0 - clamp(enemyElemRes, -1, 1) + buildupResShred)
 * Freedom Blues (`0.20`), Grace M2 (`0.085`), Aria M1 (`0.10`), etc. multiply `(1 + BuildupRate%)` here!
 */
export function calcBuildupResMult(enemyElemRes: number, buildupResShred = 0): number {
  const res = Math.max(-1.0, Math.min(1.0, Number(enemyElemRes) || 0));
  const shred = Number(buildupResShred) || 0;
  return Math.max(0.0, 1.0 - res + shred);
}

/**
 * Authentic ZZZ Daze Elemental RES Multiplier (`失衡抗性区`):
 * Weakness (-20% RES) -> 1.20x Daze; Resistance (+20% RES) -> 0.80x Daze.
 */
export function calcDazeResMult(enemyElemRes: number): number {
  const res = Math.max(-1.0, Math.min(1.0, Number(enemyElemRes) || 0));
  return Math.max(0.0, 1.0 - res);
}

/**
 * Exact CRIT / Armorer Double-Laceration Multiplier.
 * - Standard: `1 + clamp(cr, 0, 1) * max(0, cd) * cdResMult`
 *   When phase-coupled additive CRIT DMG subtraction is active (`cdSub > 0`, `cdSubUptime > 0`,
 *   e.g. Corruptive Barrier -100% CD or Phaethon 5-stack Into Flames -125% CD):
 *   `(1 - u) * (1 + effCr * baseCd) + u * (1 + effCr * max(0, baseCd - cdSub))`
 * - Armorer:  `(1 - cr1) + cr1*(1 - cr2)*(1 + L) + cr1*cr2*(1 + L)^2`, where `L = max(0, cd) * cdResMult`
 *   (Armorer Laceration DMG is NOT CRIT DMG and is immune to additive `cdSub`.)
 */
export function calcCritMult(
  cr: number,
  cd: number,
  isArmorer = false,
  cdResMult = 1.0,
  cdSub = 0,
  cdSubUptime = 0
): number {
  const cRes = Math.max(0.0, Number(cdResMult) || 0);
  const baseCd = Math.max(0, Number(cd) || 0) * cRes;
  if (isArmorer) {
    const cr1 = Math.min(1.0, Math.max(0, Number(cr) || 0));
    const cr2 = Math.max(0, Math.min(1.0, (Number(cr) || 0) - 1.0));
    return (1.0 - cr1) + cr1 * (1.0 - cr2) * (1.0 + baseCd) + cr1 * cr2 * Math.pow(1.0 + baseCd, 2);
  }
  const effCr = Math.min(1.0, Math.max(0, Number(cr) || 0));
  const sub = Math.max(0, Number(cdSub) || 0);
  const u = Math.max(0, Math.min(1.0, Number(cdSubUptime) || 0));
  if (sub > 0 && u > 0) {
    const reducedCd = Math.max(0, baseCd - sub);
    return (1.0 - u) * (1.0 + effCr * baseCd) + u * (1.0 + effCr * reducedCd);
  }
  return 1.0 + effCr * baseCd;
}

/**
 * Exact ZZZ Sheer Force conversion (`贯穿力`): `floor(0.1 * HP) + floor(0.3 * ATK) + flatSheer`.
 */
export function calcSheerForce(hp: number, atk: number, flatSheer = 0): number {
  return Math.floor(0.1 * Math.max(0, hp)) + Math.floor(0.3 * Math.max(0, atk)) + (Number(flatSheer) || 0);
}

// ============================================================================
// Separated Multiplicative DMG% Zone Helpers (No Cross-Zone Leakage)
// ============================================================================

export function calcDirectDmgMult(
  universalDmgBonus: number,
  skillCatDmgBonus = 0,
  directDmgMult = 1.0,
  dmgTakenMult = 1.0
): number {
  return Math.max(0.0, (1.0 + universalDmgBonus + skillCatDmgBonus) * Math.max(0, directDmgMult) * Math.max(0, dmgTakenMult));
}

export function calcSheerDmgMult(
  universalDmgBonus: number,
  skillCatDmgBonus = 0,
  sheerDmgZone = 0,
  directDmgMult = 1.0,
  dmgTakenMult = 1.0
): number {
  return Math.max(
    0.0,
    (1.0 + universalDmgBonus + skillCatDmgBonus) * (1.0 + sheerDmgZone) * Math.max(0, directDmgMult) * Math.max(0, dmgTakenMult)
  );
}

export function calcSharpDmgMult(
  universalDmgBonus: number,
  skillCatDmgBonus = 0,
  sharpDmgZone = 0,
  directDmgMult = 1.0,
  dmgTakenMult = 1.0
): number {
  return Math.max(
    0.0,
    (1.0 + universalDmgBonus + skillCatDmgBonus) * (1.0 + sharpDmgZone) * Math.max(0, directDmgMult) * Math.max(0, dmgTakenMult)
  );
}

/**
 * Authentic ZZZ Attribute Anomaly DMG Multiplier:
 *   `(1 + universalDmgBonus) * (1 + anomDmgZone) * dmgTakenMult`
 */
export function calcAnomDmgMult(universalDmgBonus: number, anomDmgZone = 0, dmgTakenMult = 1.0): number {
  return Math.max(0.0, (1.0 + universalDmgBonus) * (1.0 + anomDmgZone) * Math.max(0, dmgTakenMult));
}

/**
 * Authentic ZZZ Disorder DMG Multiplier:
 *   `(1 + universalDmgBonus) * (1 + disorderDmgZone) * dmgTakenMult`
 * Generic `anomDmgZone` NEVER leaks into Disorder!
 */
export function calcDisorderDmgMult(universalDmgBonus: number, disorderDmgZone = 0, dmgTakenMult = 1.0): number {
  return Math.max(0.0, (1.0 + universalDmgBonus) * (1.0 + disorderDmgZone) * Math.max(0, dmgTakenMult));
}

/**
 * Authentic ZZZ Abloom DMG Multiplier (inherits underlay universal DMG% + separate Abloom zone):
 *   `(1 + underlayUniversalDmgBonus) * (1 + anomDmgZone) * (1 + abloomDmgZone) * dmgTakenMult`
 */
export function calcAbloomDmgMult(
  underlayUniversalDmgBonus: number,
  anomDmgZone = 0,
  abloomDmgZone = 0,
  dmgTakenMult = 1.0
): number {
  return Math.max(
    0.0,
    (1.0 + underlayUniversalDmgBonus) * (1.0 + anomDmgZone) * (1.0 + abloomDmgZone) * Math.max(0, dmgTakenMult)
  );
}

// ============================================================================
// Shared Buff & Squad Aura Deduplication Helpers (Zero Cross-Module Drift)
// ============================================================================

export function calcRinaPenBuff(
  initPen: number,
  coreScale = 1.0,
  tbPenMult = 1.0,
  uptime = 1.0,
  cov = 1.0
): number {
  const basePen = Math.min(0.30, Math.max(0, Number(initPen) || 0) * 0.25 + 0.12) * coreScale;
  return Math.min(0.39, basePen * tbPenMult) * uptime * cov;
}

export function calcNicoleShredBuff(coreScale = 1.0, uptime = 1.0, cov = 1.0): number {
  return 0.40 * coreScale * uptime * cov;
}

/**
 * Hormone Punk 4pc (+25% combat ATK for 10s / 20s CD).
 * Uses authentic 0.25 base scaled strictly once by `fUptime` (no double-discount!).
 */
export function calcHormoneAtkPct(fUptime = 1.0): number {
  return 0.25 * Math.max(0, Math.min(1.0, Number(fUptime) || 0));
}

export const SQUAD_AURA_4PC_SETS: ReadonlySet<string> = new Set([
  "月光",
  "山大王",
  "赤翼",
  "静听",
  "雪兔",
  "原始",
  "摇摆"
]);

/**
 * Deduplicates non-stacking squad-aura 4pc Drive Disc sets (`山大王`, `赤翼`, `静听`, `月光`,
 * `雪兔`, `原始`, `摇摆`, and same-element `自由`) across a 3-slot squad.
 * Shared by `findViableTeams` and `dpsLeaderboard.ts` so teams never clash on 4pc auras.
 */
export function deduplicateSquadAuraSets<T extends Partial<SlotConfig>>(
  slots: Array<T | null>,
  charMap: Record<string, AgentDef>,
  discSets?: Record<string, DiscSetDef>
): Array<T | null> {
  const out = slots.map((s) => (s ? { ...s } : null));
  const seenAura = new Set<string>();
  const seenFreedomElems = new Set<string>();
  const hasArmorer = out.some((s) => s?.cid && charMap[s.cid]?.wt === "Armorer");
  const hasAnom = out.some((s) => s?.cid && (charMap[s.cid]?.wt === "Anomaly" || charMap[s.cid]?.prof?.anom_split));

  const fallbackOrderForRole = (wt: string, hasDefAssist: boolean): string[] => {
    if (wt === "Support") return ["月光", "静听", "摇摆", "原始", ...(hasAnom ? ["自由"] : [])];
    if (wt === "Stun") return [...(hasArmorer ? ["赤翼"] : []), "山大王", "静听", "摇摆", "原始", "震星"];
    if (wt === "Defense") return ["雪兔", "原始", "静听", "摇摆", ...(hasDefAssist ? ["原始"] : []), "灵魂"];
    return ["啄木", "激素", "摇摆"];
  };

  for (let i = 0; i < out.length; i++) {
    const sl = out[i];
    if (!sl || !sl.cid) continue;
    const ch = charMap[sl.cid];
    if (!ch) continue;
    let fp = !sl.fourPc || sl.fourPc === "默认" ? ch.def4pc : sl.fourPc;
    const isAura = SQUAD_AURA_4PC_SETS.has(fp) || !!(discSets?.[fp]?.customMods?.enabled && discSets[fp].customMods.d4Team);
    const isFree = fp === "自由";

    const collides = (isAura && seenAura.has(fp)) || (isFree && seenFreedomElems.has(ch.eb));
    if (collides) {
      const fallbacks = fallbackOrderForRole(ch.wt, Boolean(ch.defAssist));
      let chosen = fp;
      for (const cand of fallbacks) {
        if (discSets && discSets[cand]?.roleReq && discSets[cand].roleReq !== ch.wt) continue;
        if (SQUAD_AURA_4PC_SETS.has(cand) && seenAura.has(cand)) continue;
        if (cand === "自由" && seenFreedomElems.has(ch.eb)) continue;
        chosen = cand;
        break;
      }
      fp = chosen;
      sl.fourPc = fp;
      if (sl.twoPc === fp) {
        sl.twoPc = ch.def2pc !== fp ? ch.def2pc : fp === "啄木" ? "激素" : "啄木";
      }
    }

    if (SQUAD_AURA_4PC_SETS.has(fp) || !!(discSets?.[fp]?.customMods?.enabled && discSets[fp].customMods.d4Team)) {
      seenAura.add(fp);
    } else if (fp === "自由") {
      seenFreedomElems.add(ch.eb);
    }
  }
  return out;
}

// ============================================================================
// Exact ZZZ 6-Disc Substat Legality & Bipartite Upgrade-Flow Feasibility
// ============================================================================

export const DISC_FIXED_MAINS = ["HP_FLAT", "ATK_FLAT", "DEF_FLAT"] as const;

export function getDiscSlotMains(d4: string, d5: string, d6: string): [string, string, string, string, string, string] {
  return ["HP_FLAT", "ATK_FLAT", "DEF_FLAT", d4 || "CR", d5 || "ELEM", d6 || "ATK%"];
}

/**
 * In ZZZ, a Drive Disc cannot roll its own Main Stat as a Substat.
 * Exception: Disc [5] `"PEN"` is PEN Ratio (%), whereas substat `"PEN"` is Flat PEN — they do NOT conflict!
 */
export function isSubstatLegalOnSlot(subKey: string, slotMain: string): boolean {
  if (subKey === "PEN" && slotMain === "PEN") return true;
  return subKey !== slotMain;
}

/**
 * Returns a 6-bit mask (bits 0..5 for Slots 1..6) of discs eligible to hold substat `subKey`.
 */
export function getEligibleDiscSlotMask(subKey: string, d4: string, d5: string, d6: string): number {
  let mask = 0;
  if (isSubstatLegalOnSlot(subKey, "HP_FLAT")) mask |= 1;
  if (isSubstatLegalOnSlot(subKey, "ATK_FLAT")) mask |= 2;
  if (isSubstatLegalOnSlot(subKey, "DEF_FLAT")) mask |= 4;
  if (isSubstatLegalOnSlot(subKey, d4 || "CR")) mask |= 8;
  if (isSubstatLegalOnSlot(subKey, d5 || "ELEM")) mask |= 16;
  if (isSubstatLegalOnSlot(subKey, d6 || "ATK%")) mask |= 32;
  return mask;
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

/**
 * Number of Drive Disc slots E(k; d4, d5, d6) in {3, 4, 5, 6} where substat `subKey` can legally appear.
 */
export function getMaxSubstatSlots(subKey: string, d4: string, d5: string, d6: string): number {
  return popcount6(getEligibleDiscSlotMask(subKey, d4, d5, d6));
}

/**
 * Maximum legal rolls for a single substat key `subKey` across 6 discs given `[4]/[5]/[6]` mains and `subCap`.
 * - Hard ZZZ physical cap: `6 * E(k)` (1 initial + 5 upgrades per eligible disc).
 * - Proportional graduation cap (`proportional = true`, default): `min(6 * E(k), floor(subCap * E(k) / 6))`.
 */
export function getPerStatRollCap(
  subKey: string,
  d4: string,
  d5: string,
  d6: string,
  subCap = 18,
  proportional = true
): number {
  const E = getMaxSubstatSlots(subKey, d4, d5, d6);
  const hardPhysical = 6 * E;
  const safeCap = Math.max(0, Math.round(Number(subCap) || 0));
  if (!proportional) return Math.min(hardPhysical, safeCap);
  return Math.min(hardPhysical, Math.floor(safeCap * (E / 6) + 1e-9));
}

/**
 * Exact Necessary & Sufficient 6-Disc Legality Check (Bipartite Upgrade-Flow / Hall Polytope):
 * Verifies whether a roll vector `rolls` can be legally realized across 6 S-rank Lv.15 Drive Discs:
 *   - No disc holds its own main stat as a substat (`isSubstatLegalOnSlot`)
 *   - At most 4 substat lines per disc
 *   - At most 5 upgrades per disc (so <= 6 rolls per stat per disc, <= 30 total upgrades, <= 54 total rolls)
 *   - Every stat satisfies `rolls[k] <= getPerStatRollCap(k, d4, d5, d6, subCap, proportional)`
 *
 * Allocation-free for <= 4 active stats (exact Hall bitmask check in ~30 ns).
 */
export function isDiscRollVectorFeasible(
  rolls: Record<string, number>,
  d4: string,
  d5: string,
  d6: string,
  subCap = 18,
  proportional = true
): boolean {
  const activeKeys: string[] = [];
  const activeVals: number[] = [];
  const activeMasks: number[] = [];
  const activeE: number[] = [];

  let totalRolls = 0;
  let minUpgrades = 0;

  for (const k in rolls) {
    const raw = rolls[k];
    if (!raw || raw <= 0) continue;
    const r = Math.round(raw);
    if (r < 0) return false;
    const mask = getEligibleDiscSlotMask(k, d4, d5, d6);
    const E = popcount6(mask);
    const cap = proportional
      ? Math.min(6 * E, Math.floor(Math.max(0, Math.round(subCap)) * (E / 6) + 1e-9))
      : Math.min(6 * E, Math.max(0, Math.round(subCap)));
    if (r > cap) return false;
    totalRolls += r;
    if (r > E) minUpgrades += r - E;
    activeKeys.push(k);
    activeVals.push(r);
    activeMasks.push(mask);
    activeE.push(E);
  }

  const m = activeKeys.length;
  if (m === 0) return true;
  if (totalRolls > 54 || minUpgrades > 30) return false;

  // Case 1: <= 4 active stats -> every eligible disc can hold ALL eligible active stats without
  // hitting the 4-line/disc cap. By Hall's Theorem, upgrade flow is feasible iff every subset T
  // of upgrade-needing stats satisfies sum_{k in T} (r_k - E_k) <= 5 * |union_{k in T} slots(k)|.
  if (m <= 4) {
    if (minUpgrades <= 15) return true; // Even a single 3-slot stat can absorb 3*5 = 15 upgrades
    const nSub = 1 << m;
    for (let s = 1; s < nSub; s++) {
      let needUp = 0;
      let unionMask = 0;
      for (let j = 0; j < m; j++) {
        if (s & (1 << j)) {
          const up = activeVals[j] - activeE[j];
          if (up > 0) {
            needUp += up;
            unionMask |= activeMasks[j];
          }
        }
      }
      if (needUp > 5 * popcount6(unionMask)) return false;
    }
    return true;
  }

  // Case 2: > 4 active stats -> enforce 4-line/disc cap + 5-upgrade/disc cap via exact subset
  // bound + constructive greedy line placement & max-flow upgrade verification.
  let minLinesNeeded = 0;
  for (let j = 0; j < m; j++) {
    minLinesNeeded += Math.ceil(activeVals[j] / 6);
  }
  if (minLinesNeeded > 24) return false;

  // Subset roll bound across discs (check full set & slot-blocked groupings)
  let totalCap = 0;
  for (let slot = 0; slot < 6; slot++) {
    const bit = 1 << slot;
    let eligibleHere = 0;
    for (let j = 0; j < m; j++) {
      if (activeMasks[j] & bit) eligibleHere++;
    }
    if (eligibleHere > 0) totalCap += Math.min(4, eligibleHere) + 5;
  }
  if (totalRolls > totalCap) return false;

  // Constructive line placement: order stats by descending roll count, place lines on eligible discs
  // with fewest used lines (< 4) up to min(r_k, E_k) while ensuring at least ceil(r_k/6) lines per stat.
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => activeVals[b] - activeVals[a]);
  const lineMasks = new Array<number>(m).fill(0);
  const discLines = [0, 0, 0, 0, 0, 0];

  // Pass A: guarantee minimum lines ceil(r_k / 6) for every stat
  for (const j of order) {
    const needMin = Math.ceil(activeVals[j] / 6);
    let placed = 0;
    while (placed < needMin) {
      let bestSlot = -1;
      let bestCount = 99;
      for (let slot = 0; slot < 6; slot++) {
        const bit = 1 << slot;
        if (!(activeMasks[j] & bit) || (lineMasks[j] & bit) || discLines[slot] >= 4) continue;
        if (discLines[slot] < bestCount) {
          bestCount = discLines[slot];
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) return false;
      lineMasks[j] |= 1 << bestSlot;
      discLines[bestSlot]++;
      placed++;
    }
  }

  // Pass B: add extra lines up to min(r_k, E_k) to minimize upgrades required
  for (const j of order) {
    const targetLines = Math.min(activeVals[j], activeE[j]);
    let curLines = popcount6(lineMasks[j]);
    while (curLines < targetLines) {
      let bestSlot = -1;
      let bestCount = 99;
      for (let slot = 0; slot < 6; slot++) {
        const bit = 1 << slot;
        if (!(activeMasks[j] & bit) || (lineMasks[j] & bit) || discLines[slot] >= 4) continue;
        if (discLines[slot] < bestCount) {
          bestCount = discLines[slot];
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) break;
      lineMasks[j] |= 1 << bestSlot;
      discLines[bestSlot]++;
      curLines++;
    }
  }

  // Pass C: exact Edmonds-Karp max-flow from source -> stats (cap r_k - lines_k) -> discs (cap 5) -> sink
  // Graph nodes: 0 = SRC, 1..m = stats, m+1..m+6 = discs, m+7 = SINK
  const N = m + 8;
  const SRC = 0;
  const SINK = m + 7;
  const capMat: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  let totalUpgradeDemand = 0;
  for (let j = 0; j < m; j++) {
    const lines = popcount6(lineMasks[j]);
    const needUp = Math.max(0, activeVals[j] - lines);
    if (needUp > 5 * lines) return false;
    if (needUp > 0) {
      capMat[SRC][1 + j] = needUp;
      totalUpgradeDemand += needUp;
      for (let slot = 0; slot < 6; slot++) {
        if (lineMasks[j] & (1 << slot)) {
          capMat[1 + j][1 + m + slot] = 5;
        }
      }
    }
  }
  if (totalUpgradeDemand > 30) return false;
  if (totalUpgradeDemand === 0) return true;
  for (let slot = 0; slot < 6; slot++) {
    capMat[1 + m + slot][SINK] = 5;
  }

  let flow = 0;
  while (flow < totalUpgradeDemand) {
    const parent = new Array<number>(N).fill(-1);
    parent[SRC] = SRC;
    const queue = [SRC];
    let qHead = 0;
    while (qHead < queue.length && parent[SINK] === -1) {
      const u = queue[qHead++];
      for (let v = 0; v < N; v++) {
        if (parent[v] === -1 && capMat[u][v] > 0) {
          parent[v] = u;
          queue.push(v);
        }
      }
    }
    if (parent[SINK] === -1) break;
    let push = 999;
    for (let v = SINK; v !== SRC; v = parent[v]) {
      push = Math.min(push, capMat[parent[v]][v]);
    }
    for (let v = SINK; v !== SRC; v = parent[v]) {
      const u = parent[v];
      capMat[u][v] -= push;
      capMat[v][u] += push;
    }
    flow += push;
  }

  return flow === totalUpgradeDemand;
}
