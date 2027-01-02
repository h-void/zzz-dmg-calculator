import {
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  NON_LIM_S_CHARS,
  NON_LIM_S_WEPS,
  SC_CHARS,
  SC_WEPS,
  STAGE_BUFFS,
  WEP_LIST,
  customDB,
  deepClone,
  getRegistryVersion
} from "../data/store";
import {
  CORE_BUFF_SCALE,
  CORE_STAT_SCALE,
  SN_ZH,
  calcAnomLevelMult,
  calcBaseStatLvMult,
  calcDefLevelFactor
} from "./constants";
import {
  SQUAD_AURA_4PC_SETS,
  calcAbloomDmgMult,
  calcAnomDmgMult,
  calcBuildupResMult,
  calcCritMult,
  calcDazeResMult,
  calcDefMult,
  calcDirectDmgMult,
  calcDisorderDmgMult,
  calcHormoneAtkPct,
  calcMiasmaAwareDefMult,
  calcMiasmaDmgTakenMult,
  calcNicoleShredBuff,
  calcResMult,
  calcRinaPenBuff,
  calcSharpDmgMult,
  calcSheerDmgMult,
  calcSheerForce,
  deduplicateSquadAuraSets,
  getMaxSubstatSlots,
  getPerStatRollCap,
  isDiscRollVectorFeasible,
  resolveMiasmaParams
} from "./formulas";
import {
  ANOMALY_BAR_SPECS,
  type SlotAnomalyTelemetry,
  calcAnomalyRateFactor,
  computeBarDurationExtMap,
  computeTeamAnomalyContext,
  evalOwnAnomalyRealization,
  resolveAgentAnomalyBar,
  resolveBarParentElem
} from "./anomalyEngine";
import {
  REF_HUGO_TOTALIZE_MV_PCT,
  REF_HUGO_TOTALIZE_REM_SEC,
  type LumifluxLuminizeProfile,
  type WindVortexProfile,
  type WindVortexSettlementResult,
  calcAbloomBarFactor,
  calcAriaAbloomStunMult,
  calcClaretMaimMult,
  calcGenesisFlareProfile,
  calcHugoTotalizeDazeRefundRatio,
  calcHugoTotalizeMvPct,
  calcJaneGnawedAssaultCrit,
  calcLumifluxLuminizeProfile,
  calcLumifluxRefringeMult,
  calcSunbringerJinmieProfile,
  calcWindVortexProfile,
  calcWindVortexSettlementDmg,
  calcYanagiPolarityApBonus
} from "./settlements";
import { analyzeTimeline, evalSwapCancelEngine, generateSmartTimeline, makeDefaultSwapConfig, type SwapDazePhysicsOpts } from "./swapTimeline";
import { analyzeTeamGoldCost, formatTeamGoldTooltip } from "./goldCost";
import {
  type CompiledSlotKernel,
  type EvalSubState,
  IDX_AP,
  IDX_ATKP,
  IDX_CD,
  IDX_CR,
  IDX_DEFP,
  IDX_HPP,
  SUB_KEY_INDEX,
  buildExactTeamUtilityEvaluator,
  buildLegalDefaultSixPieces,
  compileSlotKernel,
  computeWeightedBaseDefM0,
  evalCompiledKernelVec,
  optimizeSubstatsCompiled
} from "./substatOptimizer";
import type {
  AgentDef,
  BangbooDef,
  ConvergedMemberCombatStats,
  DiscSubKey,
  GlobalBuildOptOptions,
  GlobalDiscOptResult,
  GlobalDiscOptSlotDiff,
  SlotConfig,
  SlotWeaponOptResult,
  TeammateSensitivities,
  WEngineDef,
  WeaponOptOptions
} from "../types";

export { analyzeTeamGoldCost, formatTeamGoldTooltip };

// ============================================================================
// Weapon Effects (Built-in + Full Custom Override/Additive Support)
// ============================================================================

function safeFiniteNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getDefaultBangbooStar(bb: BangbooDef | null | undefined): number {
  if (!bb || bb.id === "none") return 1;
  return bb.r === "A" ? 5 : 1;
}

export interface ScaledBangboo extends BangbooDef {
  star: number;
  sleepwalkerMult?: number;
  pompomMult?: number;
}

/**
 * Scales a Bangboo definition according to its star level (1★ ~ 5★).
 * Built-in S-rank entries are authored at ~3★ baseline (0.80×..1.20× across 1★..5★),
 * while built-in A-rank entries are authored at 5★ baseline (0.66×..1.00× across 1★..5★).
 */
export function resolveScaledBangboo(
  bb: BangbooDef | null | undefined,
  starInput?: number | null
): ScaledBangboo {
  const base = bb || BANGBOO_MAP.none;
  if (!base || base.id === "none") {
    return { ...(base || ({ id: "none", n: "不携带邦布", r: "-", elem: "Physical", camp: "通用", dazeBonus: 0, teamDmg: 0, teamAtkFlat: 0, teamAp: 0, teamSheer: 0, erFlat: 0, elemBuildup: {}, chainMv: 0, desc: "" } as BangbooDef)), star: 0 };
  }
  const defStar = getDefaultBangbooStar(base);
  const star = starInput !== undefined && starInput !== null
    ? Math.round(safeFiniteNum(starInput, 1, 5, defStar))
    : defStar;
  const isARank = base.r === "A";
  const statScale = isARank ? (0.66 + (star - 1) * 0.085) : (0.80 + (star - 1) * 0.10);
  const utilScale = isARank ? (0.70 + (star - 1) * 0.075) : (0.82 + (star - 1) * 0.09);

  const scaledBuildup: Record<string, number> = {};
  if (base.elemBuildup) {
    for (const [k, v] of Object.entries(base.elemBuildup)) {
      scaledBuildup[k] = Number(((Number(v) || 0) * utilScale).toFixed(4));
    }
  }

  let scaledTeamDmg = (base.teamDmg || 0) * statScale;
  if (base.id === "b_snap" && Math.abs((base.teamDmg || 0) - 0.085) < 1e-6) {
    scaledTeamDmg = 0.068 + (star - 1) * 0.008; // Authentic Snap 1★ 6.8% ~ 5★ 10.0%
  }

  const out: ScaledBangboo = {
    ...base,
    star,
    dazeBonus: Number(((base.dazeBonus || 0) * utilScale).toFixed(4)),
    teamDmg: Number(scaledTeamDmg.toFixed(4)),
    teamAtkFlat: Math.round((base.teamAtkFlat || 0) * statScale),
    teamAp: Math.round((base.teamAp || 0) * statScale),
    teamSheer: Math.round((base.teamSheer || 0) * statScale),
    erFlat: Number(((base.erFlat || 0) * statScale).toFixed(4)),
    elemBuildup: scaledBuildup,
    chainMv: Math.round((base.chainMv || 0) * statScale)
  };
  if (base.id === "b_sleepwalker") {
    out.sleepwalkerMult = 1 + 0.025 + (star - 1) * 0.00625; // 1★ +2.5% ~ 5★ +5.0%
  }
  if (base.id === "b_pompom") {
    out.pompomMult = 1 + 0.0075 + (star - 1) * 0.001875; // 1★ +0.75% ~ 5★ +1.5%
  }
  return out;
}

/**
 * W-Engines whose squad-wide team passive explicitly states
 * "Passive effects of the same name do not stack" / "Only one instance of this effect can exist in the same squad".
 */
export const SQUAD_UNIQUE_TEAM_WEPS = new Set<string>([
  "12004", "12005", "12006",
  "13002", "13103", "13113", "13115", "14002",
  "14107", "14116", "14121", "14125", "14131", "14134",
  "14136", "14139", "14141", "14145", "14148", "14149",
  "14151", "14156", "14157", "14158", "14162", "14166"
]);

export function isSquadUniqueTeamWep(w?: WEngineDef | null): boolean {
  if (!w) return false;
  if (SQUAD_UNIQUE_TEAM_WEPS.has(w.id)) return true;
  if (w.customMods && w.customMods.enabled) {
    const cm = w.customMods;
    return Boolean(
      cm.t_atk_pct || cm.t_hp_pct || cm.t_dmg || cm.t_cr || cm.t_cd ||
      cm.t_def_shred || cm.t_ap || cm.t_daze || cm.t_anom_dmg || cm.t_lac_dmg
    );
  }
  return false;
}

function computeTeamWepAuraStrength(eff: any, uptime = 1.0): number {
  if (!eff || eff.cross) return 0;
  const raw =
    (eff.t_dmg || 0) +
    (eff.t_atk_pct || 0) * 0.9 +
    (eff.t_hp_pct || 0) * 0.6 +
    (eff.t_cr || 0) * 1.4 +
    (eff.t_cd || 0) * 0.55 +
    (eff.t_ice_fire_cd || 0) * 0.55 +
    (eff.t_def_shred || 0) * 1.15 +
    (eff.t_ap || 0) / 400 +
    (eff.t_daze || 0) * 0.7 +
    (eff.t_anom_dmg || 0) +
    (eff.t_lac_dmg || 0) * 1.1 +
    (eff.t_decibel ? 0.035 * (eff.scale || 1) : 0);
  return raw * uptime;
}

/**
 * Picks the best non-limited / F2P (A-rank R5, or free story sig 14155 R5) W-Engine for an agent,
 * respecting element gates (e.g., 13103 Vault only triggers on Ether Supports) and avoiding colliding IDs.
 */
export function pickBestF2PWeaponForAgent(
  ch: AgentDef,
  wepMap: Record<string, WEngineDef> = SC_WEPS,
  avoidWids?: Set<string>
): { wid: string; ref: number } {
  const isOk = (wid: string) => Boolean(wepMap[wid] && !(avoidWids && avoidWids.has(wid)));
  // Free story M6+R5 S-rank signature (Pyrois 1551 -> 14155 日冕遗蜕)
  if (ch.id === "1551" && isOk("14155")) return { wid: "14155", ref: 5 };
  // A-rank agents prefer their own A-rank signature R5 unless it collides
  if (ch.r === "A" && ch.sig && wepMap[ch.sig]?.r === "A" && isOk(ch.sig)) {
    return { wid: ch.sig, ref: 5 };
  }
  // Specific Defense scaling matches
  if (ch.id === "1661" && isOk("13010")) return { wid: "13010", ref: 5 };
  if (ch.id === "1341" && isOk("13007")) return { wid: "13007", ref: 5 };
  if (ch.id === "1071" && isOk("13016")) return { wid: "13016", ref: 5 };

  let prefs: string[];
  if (ch.wt === "Support") {
    prefs = ch.eb === "Ether"
      ? ["13103", "13115", "13113", "13002"]
      : ch.eb === "Ice"
      ? ["13113", "13115", "13002"]
      : ["13115", "13113", "13002"];
  } else if (ch.wt === "Attack") {
    prefs = ["13015", "13004", "14001", "13013", "13001"];
  } else if (ch.wt === "Anomaly") {
    prefs = ["13008", "13009", "13128", "13003"];
  } else if (ch.wt === "Rupture") {
    prefs = ["13019", "13144", "13014", "13012"];
  } else if (ch.wt === "Armorer") {
    prefs = ["13022", "13021", "13017"];
  } else if (ch.wt === "Stun") {
    prefs = ["13005", "13006", "13020", "13101"];
  } else {
    prefs = ["13010", "13007", "13016", "13112", "13127"];
  }

  for (const wid of prefs) {
    if (isOk(wid)) return { wid, ref: 5 };
  }
  const anyA = Object.values(wepMap).find((w) => w.wt === ch.wt && w.r === "A" && isOk(w.id));
  if (anyA) return { wid: anyA.id, ref: 5 };
  const fallbackA = Object.values(wepMap).find((w) => w.wt === ch.wt && w.r === "A");
  if (fallbackA) return { wid: fallbackA.id, ref: 5 };
  const sig = wepMap[ch.sig];
  return { wid: sig ? sig.id : Object.keys(wepMap)[0], ref: sig?.r === "S" ? (sig.id === "14155" ? 5 : 1) : 5 };
}

/**
 * Deduplicates non-stacking squad-unique team-aura W-Engines across active slots
 * (parallel to deduplicateSquadAuraSets for 4pc sets), keeping the strongest/signature holder
 * and moving duplicate secondary holders to the best non-colliding A-rank alternative.
 */
export function deduplicateSquadUniqueWeapons<T extends Partial<SlotConfig> | null>(
  slots: T[],
  charMap: Record<string, AgentDef> = CHAR_MAP,
  wepMap: Record<string, WEngineDef> = SC_WEPS
): T[] {
  const out = slots.map((s) => (s ? { ...s } : s)) as T[];
  const groups = new Map<string, Array<{ idx: number; sl: Partial<SlotConfig>; ch: AgentDef; w: WEngineDef }>>();
  const usedUniqueWids = new Set<string>();

  for (let i = 0; i < out.length; i++) {
    const sl = out[i];
    if (!sl || !sl.cid || !charMap[sl.cid] || !sl.wid || !wepMap[sl.wid]) continue;
    const ch = charMap[sl.cid];
    const w = wepMap[sl.wid];
    if (!isSquadUniqueTeamWep(w)) continue;
    if (w.wt !== ch.wt && !sl.allowCrossWep) continue;
    usedUniqueWids.add(w.id);
    const list = groups.get(w.id) || [];
    list.push({ idx: i, sl, ch, w });
    groups.set(w.id, list);
  }

  groups.forEach((holders) => {
    if (holders.length < 2) return;
    const scored = holders.map((h) => {
      const ref = h.sl.ref || (h.w.r === "S" ? (h.w.id === "14155" ? 5 : 1) : 5);
      const rawEff = getWeaponEffects(h.ch, h.w, ref, {}, h.sl as any);
      return {
        ...h,
        strength: computeTeamWepAuraStrength(rawEff, h.sl.uptime ?? 1.0),
        isSig: h.w.id === h.ch.sig ? 1 : 0
      };
    });
    scored.sort((a, b) => {
      if (Math.abs(b.strength - a.strength) > 1e-6) return b.strength - a.strength;
      if (b.isSig !== a.isSig) return b.isSig - a.isSig;
      return a.idx - b.idx;
    });
    for (let k = 1; k < scored.length; k++) {
      const dup = scored[k];
      const rep = pickBestF2PWeaponForAgent(dup.ch, wepMap, usedUniqueWids);
      if (rep.wid && rep.wid !== dup.w.id) {
        (out[dup.idx] as Partial<SlotConfig>).wid = rep.wid;
        (out[dup.idx] as Partial<SlotConfig>).ref = rep.ref;
        if (isSquadUniqueTeamWep(wepMap[rep.wid])) usedUniqueWids.add(rep.wid);
      }
    }
  });

  return out;
}

export function getWeaponEffects(ch, w, refLevel = 1, ctx: any = {}, slotCfg = null) {
  const allowCross = !!(slotCfg && slotCfg.allowCrossWep);
  const cross = (w.wt !== ch.wt) && !allowCross;
  const rClamped = Math.round(safeFiniteNum(refLevel, 1, 5, 1));
  const rFrac = (rClamped - 1) / 4.0;
  const safeWepLv = safeFiniteNum(slotCfg?.wepLv, 1, 60, 60);
  const wepLvMult = safeWepLv !== 60 ? calcBaseStatLvMult(safeWepLv) : 1.0;
  const passiveUptime = safeFiniteNum(slotCfg?.wepUptime, 0, 1.0, 1.0);
  const scale = (w.r === "S" ? (1.0 + (rClamped - 1) * 0.15) : (0.625 + (rClamped - 1) * (0.375 / 4)));

  // Squad-unique team-aura ownership check: when 2+ teammates wear the same squad-unique team-buff W-Engine,
  // only the strongest holder activates the squad-wide aura (preventing double-counting on both teammates & self).
  const auraOwner = ctx?.teamWepAuraOwnerByWid?.[w.id];
  const auraActive = !auraOwner || auraOwner.cid === ch.id;

  const eff = {
    base_atk: (w.batk || 0) * wepLvMult,
    base_def: (w.bdef || 0) * wepLvMult,
    // Pure out-of-combat W-Engine secondary/advanced stat ONLY (passives MUST populate c_* in-combat fields!)
    init_atk: 0, init_hp: 0, init_def: 0, init_cr: 0, init_cd: 0, init_pen: 0,
    init_imp_pct: 0, init_imp_flat: 0, init_am_pct: 0, init_am_flat: 0, init_ap: 0, init_er_pct: 0,
    // In-combat passive stats (never leak into out-of-combat initial thresholds/conversions)
    c_atk: 0, c_hp_pct: 0, c_cr: 0, c_cd: 0, c_def: 0, c_pen: 0, c_sheer: 0, c_ap: 0, c_am_flat: 0,
    c_imp_pct: 0, c_imp_flat: 0, c_er_flat: 0, c_er_rate: 0,
    dmg_all: 0, dmg_basic: 0, dmg_dash: 0, dmg_ex: 0, dmg_ult: 0,
    dmg_sheer: 0, dmg_sheer_ex: 0, dmg_sheer_ult: 0,
    dmg_anom: 0, dmg_disorder: 0, wep_dmg_disorder: 0, dmg_abloom: 0, dmg_vortex: 0, dmg_sharp_mult: 0,
    bloodmarrow_rate: 0, big_cylinder_mult: 0, cannon_proc_bonus: 0,
    def_ign: 0, def_ign_bu: 0, res_ign: 0, res_ign_cu: 0, daze_pct: 0, buildup: 0, buildup_res_shred: 0,
    t_atk_pct: 0, t_hp_pct: 0, t_dmg: 0, t_cr: 0, t_cd: 0, t_def_shred: 0,
    t_ap: 0, t_daze: 0, t_anom_dmg: 0, t_ice_fire_cd: 0, t_lac_dmg: 0, t_decibel: false,
    cross, scale, dupAuraSuppressed: !auraActive
  };

  const sn = w.sn, sv = (w.sv || 0) * wepLvMult;
  if (sn === "ATK") eff.init_atk += sv;
  else if (sn === "HP") eff.init_hp += sv;
  else if (sn === "DEF") eff.init_def += sv;
  else if (sn === "CRIT Rate") eff.init_cr += sv;
  else if (sn === "CRIT DMG") eff.init_cd += sv;
  else if (sn === "PEN Ratio") eff.init_pen += sv;
  else if (sn === "Impact") eff.init_imp_pct += sv;
  else if (sn === "Anomaly Mastery") eff.init_am_pct += sv;
  else if (sn === "Anomaly Proficiency") eff.init_ap += sv;
  else if (sn === "Energy Regen") eff.init_er_pct += sv;

  // Snapshot pure out-of-combat W-Engine secondary stat (excludes all passive talents)
  (eff as any).subStatInit = {
    init_atk: eff.init_atk,
    init_hp: eff.init_hp,
    init_def: eff.init_def,
    init_cr: eff.init_cr,
    init_cd: eff.init_cd,
    init_pen: eff.init_pen,
    init_imp_pct: eff.init_imp_pct,
    init_am_pct: eff.init_am_pct,
    init_ap: eff.init_ap,
    init_er_pct: eff.init_er_pct
  };

  if (cross) return eff;

  // Exact R1..R5 linear interpolation helper; unconditional stat passives use useUptime=false
  const lerpR = (r1: number, r5: number, useUptime = true) =>
    (r1 + (r5 - r1) * rFrac) * (useUptime ? passiveUptime : 1.0);
  // Standard / v1.0-1.2 S-rank W-Engines scale 2.00x from R1 to R5 (+25% per rank)
  const s2x = (r1: number, useUptime = true) => lerpR(r1, r1 * 2.0, useUptime);
  const s = (v: number) => v * scale * passiveUptime;

  // Custom weapon passive override or new custom weapon (passive mods routed to in-combat stats)
  if (w.customMods && w.customMods.enabled) {
    const cm = w.customMods;
    const initToCombatMap: Record<string, string> = {
      init_atk: "c_atk",
      init_hp: "c_hp_pct",
      init_def: "c_def",
      init_cr: "c_cr",
      init_cd: "c_cd",
      init_pen: "c_pen",
      init_imp_pct: "c_imp_pct",
      init_imp_flat: "c_imp_flat",
      init_am_flat: "c_am_flat",
      init_ap: "c_ap",
      init_er_pct: "c_er_rate"
    };
    for (const [k, val] of Object.entries(cm)) {
      if (k === "enabled" || k === "replaceBuiltin" || typeof val !== "number") continue;
      if (!auraActive && k.startsWith("t_")) continue;
      const targetKey = initToCombatMap[k] || k;
      if ((eff as any)[targetKey] !== undefined) {
        (eff as any)[targetKey] += initToCombatMap[k] ? val * scale : s(val);
      }
    }
    if (cm.replaceBuiltin) return eff;
  }

  const prof = ch.prof || {}, cid = ch.id, wid = w.id, elem = ch.eb;
  const hasAs = !!prof.has_aftershock;
  const selfHasEv = !!prof.has_ether_veil;
  const losesHp = !!prof.loses_hp;
  const sh = prof.shares || {};
  const elemResSelf = ctx.enemyElemResByElem?.[elem] ?? 0;
  const squadAnomUp = ctx.anomCtx?.anyAnomalyUptime;
  const squadGeminiStacks = ctx.anomCtx?.geminiAvgStacks;

  // --- Attack S-rank ---
  if (wid === "14102") { if (elem === "Physical") eff.dmg_all += s2x(0.20, false); eff.dmg_all += s2x(prof.back_hit ? 0.25 : 0.125); }
  else if (wid === "14104") { const shb = (sh.basic || 0) + (sh.dash || 0); eff.c_atk += s2x(shb >= 0.45 ? 0.245 : 0.175); }
  else if (wid === "14119") { if (elem === "Ice") { eff.dmg_all += s2x(0.25, false); eff.c_cr += s2x((sh.dash || 0) > 0.05 ? 0.20 : 0.10); } }
  else if (wid === "14120") { eff.c_cr += lerpR(0.10, 0.16, false) + lerpR(0.10, 0.16); if (elem === "Electric") eff.dmg_dash += lerpR(0.40, 0.64); }
  else if (wid === "14124") { eff.c_cr += s2x(0.15, false); if (elem === "Ether") { eff.dmg_basic += s2x(0.35); eff.dmg_dash += s2x(0.35); } }
  else if (wid === "14129") { eff.c_cd += lerpR(0.45, 0.72, false); if (elem === "Ice") eff.def_ign += lerpR(0.25, 0.40) * (cid === "1291" ? 0.90 : 0.65); }
  else if (wid === "14130") { eff.c_cr += lerpR(0.20, 0.32, false); if (elem === "Fire" && hasAs) eff.def_ign += lerpR(0.30, 0.48); }
  else if (wid === "14132") { eff.c_cd += lerpR(0.50, 0.80, false); if (elem === "Fire") eff.res_ign_cu += lerpR(0.25, 0.40); }
  else if (wid === "14138") { eff.c_cd += lerpR(0.30, 0.48, false) + lerpR(0.30, 0.48); if (elem === "Electric") eff.dmg_all += lerpR(0.20, 0.32); }
  // 14143 Cloudcleave Radiance: Ether Veil buff triggers ONLY when the equipper activates Ether Veil (NOT teammate Veil!)
  else if (wid === "14143") { if (elem === "Physical") eff.res_ign += lerpR(0.20, 0.28, false); if (selfHasEv) { eff.dmg_all += lerpR(0.25, 0.40); eff.c_cd += lerpR(0.25, 0.40); } }
  else if (wid === "14146") { eff.c_cr += lerpR(0.15, 0.23, false); if (elem === "Electric") { eff.dmg_all += lerpR(0.25, 0.40); eff.def_ign_bu += lerpR(0.20, 0.32); } }
  else if (wid === "14152") { eff.c_cr += lerpR(0.25, 0.40, false); if (elem === "Electric") eff.def_ign += lerpR(0.28, 0.42) * (cid === "1521" ? 0.95 : 0.70); }
  else if (wid === "14155") { eff.c_cr += 0.20; if (cid === "1551") eff.res_ign += lerpR(0.16, 0.22); }
  else if (wid === "14159") { if (elem === "Ice") { eff.c_cd += lerpR(0.64, 1.024); eff.res_ign += lerpR(0.20, 0.32); } else { eff.c_cd += lerpR(0.32, 0.512); } }
  else if (wid === "14163") { eff.c_cr += lerpR(0.20, 0.32, false); eff.c_atk += lerpR(0.10, 0.16); if (elem === "Wind") eff.res_ign += lerpR(0.15, 0.24); }
  // --- Attack A-rank ---
  else if (wid === "13001") { eff.dmg_ult += s(0.72); }
  else if (wid === "13004") { eff.c_atk += s(0.192 * (prof.dodge_qa ? 1.0 : 0.85)); }
  else if (wid === "13013") { eff.c_atk += s(0.096); eff.dmg_ex += s(0.24); }
  else if (wid === "13015") { const anomUp = squadAnomUp ?? 0.50; eff.c_atk += s(0.096 + 0.096 * anomUp); }
  else if (wid === "13106") { eff.c_er_flat += s(0.72); if (elem === "Physical") eff.dmg_all += s(0.45 * (cid === "1061" ? 0.65 : 0.20)); }
  else if (wid === "13108") { if (elem === "Physical") eff.dmg_all += s(0.575 * (prof.ranged_6m ? 0.90 : 0.15)); }
  else if (wid === "13111") { if (elem === "Electric") { eff.dmg_basic += s(0.80 * 0.67); eff.dmg_dash += s(0.80 * 0.67); } }
  else if (wid === "14001") { eff.c_atk += s(0.12); eff.cannon_proc_bonus = lerpR(0.018, 0.024); }
  // --- Anomaly S-rank ---
  else if (wid === "14109") { eff.c_cd += lerpR(0.50, 0.80, false); if (elem === "Ice") eff.dmg_all += lerpR(0.40, 0.64); }
  else if (wid === "14117") { eff.c_er_flat += s2x(0.60); eff.dmg_all += s2x(cid === "1171" || cid === "1581" ? 0.35 : (cid === "1331" ? 0.35 * 0.65 : 0.175)); eff.c_ap += s2x(50); }
  else if (wid === "14118") { eff.c_atk += s2x(0.12, false); eff.c_ap += s2x(75 * (["1221","1181","1541","1561","1651"].includes(cid) ? 0.85 : 0.65)); }
  else if (wid === "14122") { if (elem === "Electric") eff.buildup += lerpR(0.30, 0.50); eff.c_ap += lerpR(75, 115); eff.wep_dmg_disorder += lerpR(0.25, 0.35); }
  else if (wid === "14126") { if (elem === "Physical") eff.dmg_all += s2x(0.36 * 0.90); eff.buildup += s2x(0.40 * 0.90); }
  else if (wid === "14133") { eff.buildup += lerpR(0.40, 0.64, false); if (elem === "Ether") eff.c_ap += lerpR(120, 192) * 0.85; }
  else if (wid === "14140") { eff.c_am_flat += lerpR(60, 96, false); if (elem === "Physical") eff.dmg_all += lerpR(0.40, 0.64); }
  else if (wid === "14150") { eff.c_ap += lerpR(90, 144, false); if (elem === "Ether") { const up = cid === "1501" ? 0.95 : 0.30; eff.dmg_all += lerpR(0.20, 0.32) * up; eff.dmg_anom += lerpR(0.10, 0.16) * up; eff.dmg_disorder += lerpR(0.10, 0.16) * up; } }
  else if (wid === "14154") { if (elem === "Ice") { eff.dmg_all += lerpR(0.40, 0.64); if (prof.triggers_abloom) eff.dmg_abloom += lerpR(0.35, 0.50); } }
  else if (wid === "14156") { eff.c_ap += lerpR(70, 110, false); if (elem === "Wind") { eff.dmg_vortex += lerpR(0.14, 0.22); if (auraActive) { eff.t_ap += lerpR(60, 96); eff.c_ap += lerpR(60, 96); } } }
  else if (wid === "14158") { eff.c_ap += lerpR(96, 135, false); if (prof.triggers_refringe || cid === "1581") { eff.dmg_anom += lerpR(0.20, 0.32); eff.t_dmg += lerpR(0.30, 0.48); eff.dmg_all += lerpR(0.30, 0.48); } }
  else if (wid === "14164") { eff.c_ap += lerpR(90, 126, false); if (elem === "Fire" && (prof.phoenix_crit || cid === "1641" || ctx.teamHasPhoenix || ctx.teamHasJane)) eff.dmg_all += lerpR(0.40, 0.56); }
  else if (wid === "14165") { if (elem === "Electric") { eff.c_ap += lerpR(90, 144); eff.dmg_all += lerpR(0.35, 0.56); eff.dmg_disorder += lerpR(0.15, 0.24); } }
  // --- Anomaly A-rank ---
  else if (wid === "13003") { eff.c_atk += s(0.04 * (["1221","1281","1561","1651"].includes(cid) ? 7.0 : 5.0)); }
  else if (wid === "13008") { const gemSt = squadGeminiStacks ?? 3.0; eff.c_ap += s(48 * gemSt); }
  else if (wid === "13009") { const anomUp = squadAnomUp ?? 0.90; eff.c_atk += s(0.16 * anomUp); eff.dmg_all += s(0.25 * anomUp); }
  else if (wid === "13018") { const anomUp = squadAnomUp ?? 0.90; eff.dmg_all += s(0.184 * anomUp); }
  else if (wid === "13128") { const up = ["1281","1171","1181","1561","1651"].includes(cid) ? 0.85 : 0.55; eff.c_atk += s(0.128 * up); eff.c_ap += s(64 * up); eff.buildup += s(0.40 * up); }
  // --- Rupture S-rank (ALL 4 use authentic multiplicative Sheer DMG% in sheerIndepM!) ---
  else if (wid === "14105") { if (elem === "Ice" && losesHp) eff.dmg_sheer += lerpR(0.18, 0.30); if (losesHp) eff.c_cr += lerpR(0.20, 0.32) * (cid === "1051" ? 0.85 : 0.40); }
  else if (wid === "14137") { eff.c_cr += lerpR(0.20, 0.32, false); if (elem === "Ether") { eff.dmg_all += lerpR(0.16, 0.256); eff.dmg_sheer_ex += lerpR(0.20, 0.32); eff.dmg_sheer_ult += lerpR(0.20, 0.32); } }
  else if (wid === "14147") { eff.c_cr += lerpR(0.20, 0.32, false); if (elem === "Fire") eff.dmg_sheer += lerpR(0.18, 0.288); }
  else if (wid === "14153") { eff.c_cr += lerpR(0.20, 0.32, false); if (elem === "Physical") eff.dmg_sheer += lerpR(0.20, 0.32); }
  // --- Rupture A-rank ---
  else if (wid === "13144") { if (elem === "Fire") eff.dmg_all += s(0.24); if (losesHp) eff.c_cr += s(0.24); }
  else if (wid === "13019") { eff.dmg_all += s(0.192); eff.c_cr += s(0.104); }
  else if (wid === "13014") { eff.c_sheer += s(320); }
  else if (wid === "13012") { eff.c_cd += s(0.256 * 0.85); eff.dmg_ex += s(0.16); }
  // --- Armorer S/A/B-rank ---
  else if (wid === "14160") { eff.c_cr += lerpR(0.20, 0.28, false); if (elem === "Fire") { eff.dmg_all += lerpR(0.20, 0.32); eff.dmg_sharp_mult += lerpR(0.10, 0.16); } }
  else if (wid === "14161") { eff.c_cr += lerpR(0.25, 0.35, false); if (elem === "Electric") { eff.dmg_all += lerpR(0.15, 0.25); eff.dmg_sharp_mult += lerpR(0.10, 0.16); } }
  else if (wid === "13017") { eff.c_def += lerpR(0.08, 0.12, false) + lerpR(0.08, 0.12); }
  else if (wid === "13021") { eff.bloodmarrow_rate = lerpR(0.48, 0.80); }
  else if (wid === "13022") { eff.c_cr += s(0.128); eff.dmg_all += s(0.12); }
  else if (wid === "12016") { eff.dmg_basic += lerpR(0.18, 0.30); }
  // --- Stun S-rank ---
  else if (wid === "14110") { eff.c_er_flat += s2x(0.60); eff.c_imp_pct += s2x(0.20); }
  else if (wid === "14114") { eff.dmg_basic += s2x(0.30); eff.daze_pct += s2x(0.30 * (sh.basic || 0.3)); }
  else if (wid === "14116") { eff.c_imp_pct += lerpR(0.25, 0.40); if (auraActive) { eff.t_ice_fire_cd += lerpR(0.30, 0.48); if (elem === "Ice" || elem === "Fire") eff.c_cd += lerpR(0.30, 0.48); } }
  else if (wid === "14125") { eff.c_imp_pct += s2x(0.21); if (auraActive) { eff.t_dmg += lerpR(0.20, 0.32); eff.dmg_all += lerpR(0.20, 0.32); } }
  else if (wid === "14136") { if (elem === "Electric" && hasAs) { eff.c_imp_pct += lerpR(0.20, 0.32); if (auraActive) { eff.t_def_shred += lerpR(0.25, 0.40); eff.def_ign += lerpR(0.25, 0.40); } } }
  else if (wid === "14139") { eff.daze_pct += lerpR(0.28, 0.448) * ((sh.ex || 0.3) + (sh.chain || 0.1) + (sh.ult || 0.15)); if (elem === "Fire" && auraActive) { eff.t_dmg += lerpR(0.20, 0.32); eff.dmg_all += lerpR(0.20, 0.32); } }
  else if (wid === "14148") { eff.c_er_flat += lerpR(1.50, 2.30); if (elem === "Physical") { eff.daze_pct += lerpR(0.27, 0.42); if (auraActive) { eff.t_cd += lerpR(0.30, 0.48); eff.c_cd += lerpR(0.30, 0.48); } } }
  else if (wid === "14151") { eff.c_ap += lerpR(90, 145, false); if (elem === "Ether" && auraActive) { eff.t_dmg += lerpR(0.30, 0.48); eff.dmg_all += lerpR(0.30, 0.48); eff.c_ap += lerpR(60, 96); } }
  else if (wid === "14157") { eff.c_imp_flat += lerpR(30, 42, false); eff.c_er_flat += lerpR(0.40, 0.64); if (elem === "Fire") { const up157 = cid === "1571" ? 1.0 : 0.65; eff.res_ign += lerpR(0.15, 0.24) * up157; if (auraActive) { eff.t_dmg += lerpR(0.25, 0.40) * up157; eff.dmg_all += lerpR(0.25, 0.40) * up157; } } }
  // 14162 Crimson Moon Casket (Roxy sig): +20% DMG applies to ALL OTHER squad members (NOT self!)
  else if (wid === "14162") { eff.c_cr += lerpR(0.24, 0.32, false); if (elem === "Wind") { eff.res_ign += lerpR(0.15, 0.24, false); eff.daze_pct += lerpR(0.16, 0.256); if (auraActive) eff.t_dmg += lerpR(0.20, 0.32); } }
  // --- Stun A-rank ---
  else if (wid === "13005") { eff.c_imp_pct += s(0.192); }
  else if (wid === "13006") { eff.daze_pct += s(0.24); }
  else if (wid === "13020") { eff.daze_pct += s(0.115); eff.dmg_all += s(0.115); }
  else if (wid === "13101") { if (elem === "Electric") eff.dmg_all += s(0.24); eff.c_er_rate += s(0.1375); }
  else if (wid === "13135") { if (hasAs) { if (elem === "Physical") eff.dmg_all += s(0.24); eff.daze_pct += s(0.16); } }
  else if (wid === "14003") { eff.daze_pct += s(0.384 * (sh.ex || 0.30)); }
  // --- Support S/A-rank ---
  else if (wid === "14121") { eff.c_er_flat += s2x(0.60); if (auraActive) { eff.t_dmg += s2x(0.185); eff.dmg_all += s2x(0.185); } }
  else if (wid === "14131") { eff.c_er_flat += lerpR(0.55, 0.77); if (auraActive) { eff.t_dmg += lerpR(0.20, 0.32); eff.dmg_all += lerpR(0.20, 0.32); } }
  else if (wid === "14141") { if (elem === "Physical") eff.c_am_flat += lerpR(30, 48); if (hasAs && auraActive) eff.t_ap += lerpR(60, 96); }
  else if (wid === "14145") { eff.c_er_flat += lerpR(0.40, 0.64); if (selfHasEv && auraActive) { eff.t_dmg += lerpR(0.25, 0.40); eff.t_hp_pct += lerpR(0.15, 0.24); eff.dmg_all += lerpR(0.25, 0.40); } }
  else if (wid === "14149") { eff.c_er_flat += lerpR(0.60, 0.96); if (elem === "Physical" && auraActive) { eff.t_dmg += lerpR(0.25, 0.40); eff.t_atk_pct += lerpR(0.10, 0.16); eff.dmg_all += lerpR(0.25, 0.40); eff.c_atk += lerpR(0.10, 0.16); } }
  else if (wid === "13002") { if (auraActive) eff.t_decibel = true; }
  else if (wid === "13103") { if (elem === "Ether") { const up = cid === "1031" ? 0.75 : (cid === "1311" ? 0.70 : 0.50); eff.c_er_flat += s(0.80 * up); if (auraActive) { eff.t_dmg += s(0.24 * up); eff.dmg_all += s(0.24 * up); } } }
  else if (wid === "13113") { const bdSt = cid === "1131" ? 3.8 : 2.0; if (elem === "Ice") eff.dmg_all += s(0.24); if (auraActive) { eff.t_atk_pct += s(0.032 * bdSt); eff.c_atk += s(0.032 * bdSt); } }
  else if (wid === "13115") { const st = ["1151","1411"].includes(cid) ? 3.8 : 2.3; if (auraActive) { eff.t_atk_pct += s(0.04 * st); eff.c_atk += s(0.04 * st); } }
  // 14002 Unfettered Game Ball: +12%~20% CR ONLY on Attribute Counter (enemy weak to equipper's element, res <= -0.15)
  else if (wid === "14002") { if (elemResSelf <= -0.15 && auraActive) { const gbCr = lerpR(0.12, 0.20); eff.t_cr += gbCr; eff.c_cr += gbCr; } }
  // --- Defense S/A-rank ---
  // 14107 Tusks of Fury (Caesar sig): t_daze already feeds teamDazeBuff for everyone incl. self (no duplicate daze_pct!)
  else if (wid === "14107") { if (auraActive) { eff.t_dmg += s2x(0.18); eff.t_daze += s2x(0.12); eff.dmg_all += s2x(0.18); } }
  else if (wid === "14134") { eff.c_er_flat += lerpR(0.46, 0.74); if (auraActive) { eff.t_atk_pct += lerpR(0.10, 0.16); eff.t_hp_pct += lerpR(0.10, 0.16); eff.c_atk += lerpR(0.10, 0.16); if (selfHasEv) { eff.t_cd += lerpR(0.30, 0.48); eff.c_cd += lerpR(0.30, 0.48); } } }
  else if (wid === "14166") { if (auraActive) { eff.t_lac_dmg += lerpR(0.15, 0.24, false); if (hasAs || cid === "1661") { eff.t_dmg += lerpR(0.17, 0.272); eff.dmg_all += lerpR(0.17, 0.272); } } }
  else if (wid === "13007") { eff.c_hp_pct += lerpR(0.08, 0.125, false); eff.c_imp_pct += lerpR(0.10, 0.16); }
  else if (wid === "13010") { eff.c_hp_pct += lerpR(0.08, 0.128, false); eff.c_atk += lerpR(0.10, 0.16); }
  else if (wid === "13011") { eff.c_er_rate += s(0.08); }
  else if (wid === "13016") { eff.daze_pct += s(0.05); }
  else if (wid === "13112") { eff.big_cylinder_mult = lerpR(6.0, 9.6) / 6.0; }
  else if (wid === "13127") { eff.c_er_flat += s(0.64); }
  else if (wid === "13142") { eff.dmg_ex += s(0.40); eff.dmg_ult += s(0.40); }
  // --- B-rank (exact DB R1..R5 values via AbilityConfigTemplateTb 81200101..81201605) ---
  else if (wid === "12001") { eff.dmg_basic += lerpR(0.12, 0.20); eff.dmg_dash += lerpR(0.12, 0.20); }
  else if (wid === "12002") { eff.dmg_ult += lerpR(0.15, 0.25); eff.dmg_all += lerpR(0.15, 0.25) * (sh.chain || 0.10); }
  else if (wid === "12003") { eff.c_er_flat += lerpR(0.25, 0.417); }
  else if (wid === "12004") { eff.c_imp_pct += lerpR(0.08, 0.12); if (auraActive) eff.t_daze += lerpR(0.06, 0.09); }
  else if (wid === "12005") { eff.c_am_flat += lerpR(10, 16); if (auraActive) { eff.t_ap += lerpR(10, 16); eff.c_ap += lerpR(10, 16); } }
  else if (wid === "12006") { if (auraActive) { eff.t_atk_pct += lerpR(0.08, 0.12); eff.c_atk += lerpR(0.08, 0.12); } }
  else if (wid === "12007") { eff.daze_pct += lerpR(0.10, 0.16) * (sh.ex || 0.35); }
  else if (wid === "12008") { eff.daze_pct += lerpR(0.08, 0.12); }
  else if (wid === "12009") { eff.c_imp_pct += lerpR(0.09, 0.13); }
  else if (wid === "12010") { eff.c_am_flat += lerpR(25, 40); }
  else if (wid === "12011") { eff.c_ap += lerpR(25, 40); }
  else if (wid === "12012") { eff.c_er_flat += lerpR(0.292, 0.458); }
  else if (wid === "12013") { eff.c_def += lerpR(0.20, 0.32); }
  else if (wid === "12014") { eff.daze_pct += lerpR(0.04, 0.065); }
  else if (wid === "12015") { eff.c_atk += lerpR(0.072, 0.115); }

  return eff;
}

/**
 * Helper to inspect a weapon's effective R1 passive mods on its signature owner (or matching role dummy)
 * so the W-Engine Workshop can pre-populate exact editable values!
 */
export function inspectWeaponPassiveMods(w) {
  if (w.customMods && w.customMods.enabled && w.customMods.replaceBuiltin) {
    return deepClone(w.customMods);
  }
  const owner = SC_CHARS.find(c => c.sig === w.id) || SC_CHARS.find(c => c.wt === w.wt) || SC_CHARS[0];
  const bareWep = { ...w, sv: 0, customMods: null };
  const eff = getWeaponEffects(owner, bareWep, w.r === "S" ? 1 : 5, { teamHasVeil: true, teamHasPhoenix: true });
  const keys = [
    "c_atk", "c_hp_pct", "c_cr", "c_cd", "c_def", "c_pen", "c_sheer", "c_ap", "c_am_flat", "c_er_flat", "c_imp_pct", "c_imp_flat",
    "dmg_all", "dmg_basic", "dmg_dash", "dmg_ex", "dmg_ult", "dmg_sheer", "dmg_sheer_ex", "dmg_sheer_ult",
    "dmg_anom", "dmg_disorder", "dmg_abloom",
    "def_ign", "res_ign", "daze_pct", "buildup",
    "t_atk_pct", "t_hp_pct", "t_dmg", "t_cr", "t_cd", "t_def_shred", "t_ap", "t_daze", "t_lac_dmg"
  ];
  const out: Record<string, any> = { enabled: false, replaceBuiltin: true };
  keys.forEach(k => {
    const val = k === "dmg_disorder" ? ((eff.dmg_disorder || 0) + (eff.wep_dmg_disorder || 0)) : ((eff as any)[k] || 0);
    out[k] = Number(val.toFixed(4));
  });
  return out;
}

// ============================================================================
// Mindscape & Skill Level Scaling
// ============================================================================

export function getMindscapeMods(ch, m, slotCfg = null) {
  const mods = {
    init_cr: 0, init_cd: 0, init_atk_pct: 0, init_hp_pct: 0, init_pen: 0,
    c_atk: 0, c_atk_flat: 0, c_cr: 0, c_cd: 0, c_ap: 0, c_pen: 0, c_er_rate: 0, c_er_flat: 0, c_imp_pct: 0,
    dmg_all: 0, dmg_basic: 0, dmg_dash: 0, dmg_ex: 0, dmg_chain: 0, dmg_ult: 0,
    dmg_anom: 0, dmg_disorder: 0, dmg_abloom: 0, dmg_vortex: 0,
    anom_crit_cr_add: 0, anom_crit_cd_add: 0, def_ign: 0, res_ign: 0, buildup: 0, daze_pct: 0,
    skill_lv_mult: 1, daze_lv_mult: 1, proc_mult: 1,
    yanagi_pol_mult: 1, rem_lum_mult: 1, phx_ab_mult: 1, stun_mult_override: null,
    tb_atk_flat: 0, tb_atk_pct: 0, tb_dmg: 0, tb_cd: 0, tb_cr: 0,
    tb_def_shred: 0, tb_pen: 0, tb_res_shred: 0, tb_stun_mult: 0,
    tb_anom_dmg: 0, tb_disorder_dmg: 0, tb_sharp_mult: 0, tb_buildup: 0, tb_sheer: 0,
    tb_pen_mult: 1, tb_anom_aa_mult: 1, tb_lighter_elation_mult: 1, tb_extra_mult: 1,
    tb_astra_dmg_add: 0, tb_astra_cd_add: 0, tb_lucia_sheer_cap_add: 0, tb_lucia_sheer_rate_add: 0,
    tb_pulchra_all: 0, tb_pan_m6: 0
  };
  const mc = Math.max(0, Math.min(6, Math.round(Number(m) || 0)));
  if (mc >= 1 && ch.m_stages && ch.m_stages[mc - 1]) {
    Object.assign(mods, ch.m_stages[mc - 1]);
  }
  const cid = ch.id;
  if (cid === "1061" && mc >= 4) { mods.c_er_flat += 0.35; mods.proc_mult *= 1.04; }
  else if (cid === "1081" && mc >= 1) { mods.c_er_flat += 0.30; mods.proc_mult *= 1.035; }
  else if (cid === "1111" && mc >= 1) { mods.c_er_flat += 0.40; mods.proc_mult *= 1.05; }
  else if (cid === "1181" && mc >= 4) { mods.c_er_rate += 0.12; mods.buildup += 0.08; mods.proc_mult *= 1.035; }
  else if (cid === "1281" && mc >= 4) { mods.c_er_flat += 0.55; mods.proc_mult *= 1.06; }
  else if (cid === "1161" && mc >= 4) { mods.c_er_rate += 0.10; mods.tb_extra_mult *= 1.03; }
  else if (cid === "1251" && mc >= 4) { mods.c_er_flat += 0.30; mods.proc_mult *= 1.03; }
  else if (cid === "1011") {
    if (mc >= 1) { mods.c_er_rate += 0.12; mods.daze_pct += 0.04; mods.proc_mult *= 1.025; }
    if (mc >= 4) { mods.c_er_flat += 0.25; mods.tb_extra_mult *= 1.025; }
  }
  else if (cid === "1351" && mc >= 4) { mods.c_er_flat += 0.35; mods.proc_mult *= 1.04; }
  else if (cid === "1031" && mc >= 2) { mods.c_er_flat += 0.45; }
  else if (cid === "1131") {
    if (mc >= 1) mods.tb_extra_mult *= 1.03;
    if (mc >= 2) { mods.proc_mult *= 1.04; mods.tb_extra_mult *= 1.02; }
  }
  else if (cid === "1151") {
    if (mc >= 1) { mods.c_er_flat += 0.40; mods.proc_mult *= 1.04; }
    if (mc >= 2) { mods.tb_extra_mult *= 1.025; mods.proc_mult *= 1.03; }
  }
  else if (cid === "1211" && mc >= 4) { mods.c_er_flat += 0.45; mods.tb_extra_mult *= 1.02; mods.proc_mult *= 1.03; }
  else if (cid === "1071" && mc >= 4) { mods.daze_pct += 0.08; mods.proc_mult *= 1.05; }
  else if (cid === "1271" && mc >= 2) { mods.buildup += 0.20; mods.tb_buildup += 0.15; mods.proc_mult *= 1.04; }
  else if (cid === "1421" && mc >= 2) { mods.c_er_flat += 0.35; mods.tb_extra_mult *= 1.035; }

  // Apply custom base skill level scaling (Lv.1~12 base; M3/M5 adds +2/+4 on top automatically)
  if (slotCfg && slotCfg.skillLv !== undefined && Number(slotCfg.skillLv) !== 12) {
    const baseLv = Math.max(1, Math.min(12, Number(slotCfg.skillLv) || 12));
    const perLv = ch.r === "A" ? 0.0375 : 0.0455;
    const dazePerLv = ch.r === "A" ? 0.025 : 0.0305;
    mods.skill_lv_mult *= Math.max(0.45, 1.0 + (baseLv - 12) * perLv);
    mods.daze_lv_mult *= Math.max(0.60, 1.0 + (baseLv - 12) * dazePerLv);
  }
  return mods;
}

// ============================================================================
// Drive Disc 2pc / 4pc Bonuses (Built-in + Custom Set Support)
// ============================================================================

export function getTwoPcBonus(setId, ch) {
  const b = { init_cr: 0, init_cd: 0, init_atk: 0, init_hp: 0, init_def: 0, init_pen: 0, init_imp: 0, init_ap: 0, init_am: 0, init_er: 0, daze_pct: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0, dmg_aftershock: 0 };
  if (!setId) return b;
  const ds = DISC_SETS[setId];
  if (ds && ds.customMods && ds.customMods.enabled) {
    const c2 = ds.customMods.d2 || {};
    for (const k of Object.keys(b)) {
      if (typeof c2[k] === "number") b[k] += c2[k];
    }
    if (ds.customMods.replaceBuiltin) return b;
  }
  const eb = ch.eb;
  if (setId === "啄木") b.init_cr += 0.08;
  else if (setId === "折枝") b.init_cd += 0.16;
  else if (setId === "激素" || setId === "静听") b.init_atk += 0.10;
  else if (setId === "云岿" || setId === "雪兔") b.init_hp += 0.10;
  else if (setId === "荆棘" || setId === "灵魂" || setId === "星碑") b.init_def += 0.16;
  else if (setId === "河豚") b.init_pen += 0.08;
  else if (setId === "震星") b.init_imp += 0.06;
  else if (setId === "山大王") b.daze_pct += 0.06;
  else if (setId === "自由" || setId === "混沌爵士" || setId === "谶羽") b.init_ap += 30;
  else if (setId === "法厄同") b.init_am += 0.08;
  else if (setId === "摇摆" || setId === "月光" || setId === "赤翼") b.init_er += 0.20;
  else if (setId === "拂晓") b.dmg_basic += 0.15;
  else if (setId === "如影") { b.dmg_dash += 0.15; b.dmg_aftershock += 0.15; }
  else if ((setId === "沧浪" || setId === "獠牙") && eb === "Physical") b.dmg_elem += 0.10;
  else if (setId === "炎狱" && eb === "Fire") b.dmg_elem += 0.10;
  else if ((setId === "极地" || setId === "囚徒") && eb === "Ice") b.dmg_elem += 0.10;
  else if (setId === "雷暴" && eb === "Electric") b.dmg_elem += 0.10;
  else if (setId === "呼啸" && eb === "Wind") b.dmg_elem += 0.10;
  else if ((setId === "混沌重" || setId === "流光" || setId === "拂晓行纪") && eb === "Ether") b.dmg_elem += 0.10;
  return b;
}

function estimateElemStatusUptime(elem: string, ctx: any): number {
  const te = ctx?.teamElems;
  if (te && !te.has(elem)) return 0;
  const snaps = ctx?.anomCtx?.barSnapshots;
  if (snaps) {
    let totalBuildup = 0;
    let hasAnom = false;
    for (const bs of Object.values<any>(snaps)) {
      if (bs.parentElem === elem) {
        totalBuildup += Number(bs.totalBuildup) || 0;
        if (bs.hasAnomAgent) hasAnom = true;
      }
    }
    if (hasAnom) return Math.min(1.0, Math.max(0.75, 0.72 + totalBuildup * 0.14));
    if (totalBuildup > 0) return Math.min(0.80, Math.max(0.32, 0.24 + totalBuildup * 0.42));
  }
  if (elem === "Electric" && ctx?.elecAnomCov !== undefined) return Math.max(0.45, Math.min(0.95, ctx.elecAnomCov));
  if (elem === "Fire" && ctx?.fireAnomCov !== undefined) return Math.max(0.45, Math.min(0.95, ctx.fireAnomCov));
  return (ctx?.anomCount || 0) >= 1 ? 0.85 : 0.55;
}

export function getFourPcSelfBonus(fourPc, ch, initStats, ctx, slotCfg = null) {
  const f = { c_atk: 0, c_cr: 0, c_cd: 0, c_ap: 0, dmg_all: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0, dmg_ex: 0, dmg_ult: 0, dmg_anom: 0, dmg_disorder: 0, dmg_sheer: 0, def_ign: 0, daze_pct: 0 };
  if (!fourPc || fourPc === "无") return f;

  let fUptime = slotCfg?.fourPcUptime !== undefined ? Math.max(0, Math.min(1.0, Number(slotCfg.fourPcUptime))) : 1.0;
  // Hormone Punk 4pc (+25% ATK for 10s / 20s CD): authentic single-discount coverage (no 0.18 pre-discount!)
  if (fourPc === "激素" && (slotCfg?.fourPcUptime === undefined || slotCfg?.fourPcUptime === 1.0)) {
    const exactHCov = ctx?.qaSwap?.hormoneCovByCid?.[ch.id];
    if (exactHCov !== undefined) {
      fUptime *= exactHCov;
    } else {
      const baseCov = ch.id === "1291" ? 0.90 : 0.65;
      const swapMod = ctx?.qaSwap?.hormoneCov !== undefined ? (0.85 + 0.15 * ctx.qaSwap.hormoneCov) : 1.0;
      fUptime *= Math.min(1.0, baseCov * swapMod);
    }
  }

  const ds = DISC_SETS[fourPc];
  if (ds && ds.customMods && ds.customMods.enabled) {
    const c4 = ds.customMods.d4Self || {};
    for (const k of Object.keys(f)) {
      if (typeof c4[k] === "number") f[k] += c4[k] * fUptime;
    }
    if (ds.customMods.replaceBuiltin) return f;
  }

  const eb = ch.eb, wt = ch.wt, prof = ch.prof || {};
  const te = ctx.teamElems || new Set([eb]);
  const u = (v: number) => v * fUptime;

  if (fourPc === "啄木") f.c_atk += u(0.18);
  else if (fourPc === "河豚") { f.dmg_ult += u(0.20); f.c_atk += u(0.12); }
  else if (fourPc === "震星") f.daze_pct += u(0.20);
  else if (fourPc === "激素") f.c_atk += calcHormoneAtkPct(fUptime);
  else if (fourPc === "混沌爵士") { if (eb === "Fire" || eb === "Electric") f.dmg_elem += 0.15; f.dmg_ex += u(0.20); }
  else if (fourPc === "炎狱") { if (te.has("Fire")) f.c_cr += u(0.28 * estimateElemStatusUptime("Fire", ctx)); }
  else if (fourPc === "混沌重") { f.c_cd += 0.20 + (te.has("Ether") ? u(0.33 * estimateElemStatusUptime("Ether", ctx)) : 0); }
  else if (fourPc === "雷暴") { if (te.has("Electric")) f.c_atk += u(0.28 * estimateElemStatusUptime("Electric", ctx)); }
  else if (fourPc === "极地") { const add = 0.20 + (te.has("Ice") ? u(0.20 * estimateElemStatusUptime("Ice", ctx)) : 0); f.dmg_basic += add; f.dmg_dash += add; }
  else if (fourPc === "獠牙") { if (te.has("Physical")) f.dmg_all += u(0.35 * estimateElemStatusUptime("Physical", ctx)); }
  else if (fourPc === "折枝") { if (initStats.init_am >= 115) f.c_cd += 0.30; if (te.has("Ice")) f.c_cr += u(0.12 * estimateElemStatusUptime("Ice", ctx)); }
  else if (fourPc === "如影") { if (prof.has_aftershock || ((prof.shares || {}).dash || 0) >= 0.10) { f.c_atk += u(0.12); f.c_cr += u(0.12); } }
  else if (fourPc === "法厄同") { f.c_ap += u(45); if (eb === "Ether" && ctx.activeCount >= 2) f.dmg_elem += u(0.25); }
  else if (fourPc === "云岿") { f.c_cr += u(0.12); if (wt === "Rupture") f.dmg_sheer += u(0.10); }
  else if (fourPc === "拂晓") { f.dmg_basic += 0.20 + (wt === "Attack" ? u(0.20) : 0); }
  // 沧浪 (White Water Ballad) 4pc: Clause 1 (+10% CR) in any Ether Veil; Clause 2 (+10% CR, +10% ATK) ONLY if Attack equipper activates Veil!
  else if (fourPc === "沧浪") {
    if (ctx.teamHasVeil || prof.has_ether_veil) f.c_cr += u(0.10);
    if (wt === "Attack" && prof.has_ether_veil) { f.c_cr += u(0.10); f.c_atk += u(0.10); }
  }
  else if (fourPc === "流光") { f.c_ap += u(36); f.dmg_all += u(ctx.stunCount > 0 ? 0.22 : 0.15); }
  else if (fourPc === "囚徒") { if (prof.triggers_abloom) f.c_ap += u(48); if (eb === "Ice") { f.dmg_anom += u(0.16); f.dmg_disorder += u(0.16); } }
  else if (fourPc === "呼啸") { f.c_ap += u(50); if (eb === "Wind") f.dmg_all += u(0.18); }
  else if (fourPc === "拂晓行纪") { if (eb === "Ether") f.c_cd += 0.30; f.c_atk += u(0.10); }
  else if (fourPc === "谶羽") { f.c_ap += u(50); if (eb === "Lumiflux") f.dmg_anom += u(0.15); }
  else if (fourPc === "荆棘") { f.dmg_all += 0.15; if (initStats.init_def >= 1800) f.c_cr += 0.16; else if (initStats.init_def >= 1000) f.c_cr += 0.08; }
  else if (fourPc === "星碑") { f.c_cr += 0.12; if (wt === "Armorer" && eb === "Fire") f.def_ign += u(0.20); }
  else if (fourPc === "赤翼") { f.c_cd += 0.30; f.daze_pct += 0.05; }
  return f;
}

export function checkAdditionalAbility(idx, activeMembers, slotCfg) {
  if (slotCfg.aaMode === "on") return { active: true, reason: "手动强制开启" };
  if (slotCfg.aaMode === "off") return { active: false, reason: "手动强制关闭" };
  const me = activeMembers[idx];
  const aa = me.ch.aa || { roles: [], sameElem: true, sameCamp: true, condText: "同属性/同阵营" };
  const mates = activeMembers.filter((_, j) => j !== idx);
  if (mates.length === 0) return { active: false, reason: `单人无队友（需：${aa.condText}）` };
  for (const m of mates) {
    if ((aa.roles || []).includes(m.ch.wt)) return { active: true, reason: `由 ${m.ch.n}(${m.ch.p}) 触发` };
    if (aa.needDefAssist && m.ch.defAssist) return { active: true, reason: `由 ${m.ch.n}(招架支援) 触发` };
    if (aa.sameElem && m.ch.eb === me.ch.eb) return { active: true, reason: `由 ${m.ch.n}(同属性) 触发` };
    if (aa.sameCamp && m.ch.campId === me.ch.campId) return { active: true, reason: `由 ${m.ch.n}(${me.ch.camp}) 触发` };
  }
  return { active: false, reason: `未满足（需：${aa.condText}）` };
}

// ============================================================================
// 3-Mode Member Sheet Evaluator: "auto" | "pieces" (Disc 1~6) | "panel" (Direct Stat Override)
// ============================================================================

export function sumTwoPcBonuses(twoPcIds, ch) {
  const total = { init_cr: 0, init_cd: 0, init_atk: 0, init_hp: 0, init_def: 0, init_pen: 0, init_imp: 0, init_ap: 0, init_am: 0, init_er: 0, daze_pct: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0, dmg_aftershock: 0 };
  for (const sid of twoPcIds) {
    const b = getTwoPcBonus(sid, ch);
    for (const k of Object.keys(total)) total[k] += b[k];
  }
  return total;
}

/**
 * Out-of-combat Core Passive stat conversion shown directly on the in-game
 * Character Detail Sheet (e.g., Armorer Claret/Sunbringer: +0.35% initial CR per 1% initial CD).
 */
export function getOutOfCombatArmorerCrConv(ch: any, sheetCd: number, coreScale = 1.0): number {
  if (ch?.id === "1611" || ch?.id === "1601" || ch?.wt === "Armorer") {
    return Math.max(0, Number(sheetCd) || 0) * 0.35 * coreScale;
  }
  return 0;
}

export function applyEnterCombatStatConversions(ch, initStats, coreScale = 1.0, potOn = true) {
  if (ch.id === "1121") initStats.init_atk += 0.80 * coreScale * initStats.init_def;
  if (ch.id === "1341") initStats.init_cr += (initStats.init_hp / 1000.0) * 0.014 * coreScale;
  if (ch.id === "1391" && potOn && initStats.init_atk > 2800) {
    initStats.init_imp += Math.min(20, Math.floor((initStats.init_atk - 2800) / 100) * 3.4) * coreScale;
  }
  if (ch.id === "1621" && initStats.init_er > 1.2) {
    initStats.init_atk += Math.min(960, (initStats.init_er - 1.2) * 500) * coreScale;
    initStats.init_imp += Math.min(76.8, (initStats.init_er - 1.2) * 40) * coreScale;
  }
  if (ch.id === "1511" && initStats.init_am > 110) initStats.init_imp += (initStats.init_am - 110) * coreScale;
  if (ch.id === "1481" && initStats.init_cr > 0.50) initStats.init_imp += Math.min(100, (initStats.init_cr - 0.50) * 200) * coreScale;
}

export function evalMemberSheet(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, mods, ctx, slotCfg = null) {
  const eff = getWeaponEffects(ch, w, refLevel, ctx, slotCfg);
  eff.init_cr += mods.init_cr; eff.init_cd += mods.init_cd;
  eff.init_atk += mods.init_atk_pct; eff.init_hp += mods.init_hp_pct; eff.init_pen += mods.init_pen;
  eff.c_atk += mods.c_atk; eff.c_cr += mods.c_cr; eff.c_cd += mods.c_cd; eff.c_ap += mods.c_ap;
  eff.c_er_rate += mods.c_er_rate; eff.c_er_flat += mods.c_er_flat + (ctx.bangboo?.erFlat || 0); eff.c_imp_pct += mods.c_imp_pct;
  eff.dmg_all += mods.dmg_all; eff.dmg_basic += mods.dmg_basic; eff.dmg_dash += mods.dmg_dash;
  eff.dmg_ex += mods.dmg_ex; eff.dmg_ult += mods.dmg_ult;
  eff.dmg_anom += mods.dmg_anom; eff.dmg_disorder += mods.dmg_disorder; eff.dmg_abloom += mods.dmg_abloom; eff.dmg_vortex += mods.dmg_vortex;
  eff.def_ign += mods.def_ign; eff.res_ign += mods.res_ign; eff.buildup += mods.buildup; eff.daze_pct += mods.daze_pct;

  const coreIdx = Math.round(safeFiniteNum(slotCfg?.coreLv, 0, 6, 6));
  const coreStatScale = CORE_STAT_SCALE[coreIdx];
  const coreBuffScale = CORE_BUFF_SCALE[coreIdx];
  const safeAgentLv = safeFiniteNum(slotCfg?.agentLv, 1, 60, 60);
  const lvStatScale = calcBaseStatLvMult(safeAgentLv);

  const buildMode = slotCfg?.buildMode || "auto";
  const potOn = slotCfg?.potOverride === "on" ? true : (slotCfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));

  // MODE 3: Direct Out-of-Combat Panel Stat Override ("panel")
  if (buildMode === "panel" && slotCfg?.panel) {
    const pn = slotCfg.panel;
    const safeTwoPc = (fourPc !== "无" && twoPc === fourPc) ? "无" : twoPc;
    const d2a = getTwoPcBonus(fourPc === "无" ? "啄木" : fourPc, ch);
    const d2b = getTwoPcBonus(safeTwoPc, ch);
    const ws = (eff as any).subStatInit || eff;
    const b_atk = ch.atk * lvStatScale + eff.base_atk;
    const b_hp = ch.hp * lvStatScale;
    const b_def = ch.def * lvStatScale + eff.base_def;
    const sheetHp = Math.max(100, Number(pn.hp) || 10000);
    const sheetAtk = Math.max(100, Number(pn.atk) || 2500);
    const sheetDef = Math.max(50, Number(pn.def) || 800);
    const sheetCr = (Number(pn.cr) || 50) / 100.0;
    const sheetCd = (Number(pn.cd) || 120) / 100.0;
    const sheetPen = (Number(pn.penRatio) || 0) / 100.0;
    const sheetPenFlat = Number(pn.penFlat) || 0;
    const sheetAp = Number(pn.ap) || 120;
    const sheetAm = Number(pn.am) || ch.am;
    const sheetImp = Number(pn.imp) || ch.imp;
    const sheetEr = Number(pn.er) || ch.er;
    const sheetElem = (Number(pn.elemBonus) || 0) / 100.0;

    // Out-of-combat initial PEN strictly excludes in-combat self_pen / mods.c_pen
    const initStats = {
      init_hp: sheetHp,
      init_atk: sheetAtk,
      init_def: sheetDef,
      init_cr: sheetCr,
      init_cd: sheetCd,
      init_pen: sheetPen,
      combat_pen_add: (pn.includesEnterCombat ? 0 : ((ch.prof?.self_pen || 0) + (mods.c_pen || 0))) + (eff.c_pen || 0),
      s_pen_flat: sheetPenFlat,
      init_ap: sheetAp,
      init_am: sheetAm,
      init_imp: sheetImp,
      init_er: sheetEr
    };
    // 2pc elemental DMG is always displayed on the character panel, so always subtract to prevent +10%/+20% double-count (#8 H4)
    const m_elem = Math.max(0, sheetElem - (d2a.dmg_elem || 0) - (d2b.dmg_elem || 0));
    if (!pn.includesEnterCombat) {
      // Authentic out-of-combat Character Detail Sheet: add Mindscape init mods & enter-combat conversions (W-Engine passives are in eff.c_*)
      initStats.init_atk += b_atk * ((eff.init_atk || 0) - (ws.init_atk || 0));
      initStats.init_hp += b_hp * ((eff.init_hp || 0) - (ws.init_hp || 0));
      initStats.init_def += b_def * ((eff.init_def || 0) - (ws.init_def || 0));
      initStats.init_cr += (eff.init_cr || 0) - (ws.init_cr || 0);
      initStats.init_cd += (eff.init_cd || 0) - (ws.init_cd || 0);
      initStats.init_pen += (eff.init_pen || 0) - (ws.init_pen || 0);
      initStats.init_ap += (eff.init_ap || 0) - (ws.init_ap || 0);
      initStats.init_am += ch.am * ((eff.init_am_pct || 0) - (ws.init_am_pct || 0)) + (eff.init_am_flat || 0);
      initStats.init_imp += ch.imp * ((eff.init_imp_pct || 0) - (ws.init_imp_pct || 0)) + (eff.init_imp_flat || 0);
      initStats.init_er += ch.er * ((eff.init_er_pct || 0) - (ws.init_er_pct || 0));
      if (ctx.er2pcCountsInit === false) {
        initStats.init_er = Math.max(0, initStats.init_er - ch.er * ((d2a.init_er || 0) + (d2b.init_er || 0)));
      }
      applyEnterCombatStatConversions(ch, initStats, coreBuffScale, potOn);
    }
    const outSheet = {
      hp: sheetHp,
      atk: sheetAtk,
      def: sheetDef,
      cr: sheetCr,
      cd: sheetCd,
      scd: ch.scd || 0,
      pen: sheetPen,
      penFlat: sheetPenFlat,
      ap: sheetAp,
      am: sheetAm,
      imp: sheetImp,
      er: sheetEr,
      elemBonus: sheetElem,
      sheer: calcSheerForce(sheetHp, sheetAtk, 0)
    };
    const f4 = getFourPcSelfBonus(fourPc, ch, initStats, ctx, slotCfg);
    return {
      eff, mods, d2a, d2b, f4, ...initStats, m_elem, outSheet,
      d4: "直填", d5: "面板", d6: "锁定",
      sub: {}, fourPc, twoPc, buildMode: "panel", coreBuffScale
    };
  }

  // MODE 2: Exact 6-Piece Individual Drive Disc Builder ("pieces")
  let effFourPc = fourPc;
  let effTwoPc = twoPc;
  let d2a, d2b, d2extra: any = {};
  let m_atk_pct = 0, m_hp_pct = 0, m_def_pct = 0, m_cr = 0, m_cd = 0, m_ap = 0, m_elem = 0, m_pen = 0, m_am_pct = 0, m_imp_pct = 0, m_er_pct = 0;
  let flat_hp = 2200.0, flat_atk = 316.0, flat_def = 184.0;
  let effSub = sub || {};

  if (buildMode === "pieces" && Array.isArray(slotCfg?.pieces) && slotCfg.pieces.length === 6) {
    const pcs = slotCfg.pieces;
    const setCounts: Record<string, number> = {};
    const aggSub = { CR: 0, CD: 0, "ATK%": 0, ATK_FLAT: 0, "HP%": 0, HP_FLAT: 0, "DEF%": 0, DEF_FLAT: 0, AP: 0, PEN: 0 };
    flat_hp = 0; flat_atk = 0; flat_def = 0;

    pcs.forEach((p, idx) => {
      if (!p) return;
      if (p.set && p.set !== "无") setCounts[p.set] = (setCounts[p.set] || 0) + 1;
      const ms = typeof p.mainScale === "number" && p.mainScale > 0 ? p.mainScale : 1.0;
      const mn = p.main || (idx === 0 ? "HP_FLAT" : idx === 1 ? "ATK_FLAT" : idx === 2 ? "DEF_FLAT" : "ATK%");
      const elemMatches = !p.elemType || p.elemType === ch.eb || (p.elemType === "Ether" && ch.eb === "Lumiflux");
      if (idx === 0 || mn === "HP_FLAT") flat_hp += 2200.0 * ms;
      else if (idx === 1 || mn === "ATK_FLAT") flat_atk += 316.0 * ms;
      else if (idx === 2 || mn === "DEF_FLAT") flat_def += 184.0 * ms;
      else if (mn === "ATK%") m_atk_pct += 0.30 * ms;
      else if (mn === "HP%") m_hp_pct += 0.30 * ms;
      else if (mn === "DEF%") m_def_pct += 0.48 * ms;
      else if (mn === "CR") m_cr += 0.24 * ms;
      else if (mn === "CD") m_cd += 0.48 * ms;
      else if (mn === "AP") m_ap += 92.0 * ms;
      else if (mn === "ELEM") { if (elemMatches) m_elem += 0.30 * ms; }
      else if (mn === "PEN") m_pen += 0.24 * ms;
      else if (mn === "AM") m_am_pct += 0.30 * ms;
      else if (mn === "IMP") m_imp_pct += 0.18 * ms;
      else if (mn === "ER") m_er_pct += 0.60 * ms;

      if (p.subs) {
        for (const k of Object.keys(aggSub)) aggSub[k] += Number(p.subs[k]) || 0;
      }
    });

    const active2pcs = [];
    effFourPc = "无";
    for (const [sid, cnt] of Object.entries(setCounts)) {
      if (cnt >= 2) active2pcs.push(sid);
      if (cnt >= 4) effFourPc = sid;
    }
    effTwoPc = active2pcs.find(s => s !== effFourPc) || active2pcs[0] || "无";
    d2a = sumTwoPcBonuses(active2pcs.slice(0, 1), ch);
    d2b = sumTwoPcBonuses(active2pcs.slice(1), ch);
    effSub = aggSub;
    d4 = pcs[3]?.main || "CR";
    d5 = pcs[4]?.main || "ELEM";
    d6 = pcs[5]?.main || "ATK%";
  } else {
    // MODE 1: Standard / Graduation Auto or Locked Main + Roll Totals
    const safeTwoPc = (fourPc !== "无" && twoPc === fourPc) ? "无" : twoPc;
    d2a = getTwoPcBonus(fourPc === "无" ? "啄木" : fourPc, ch);
    d2b = getTwoPcBonus(safeTwoPc, ch);
    // Role-appropriate 3rd 2pc in 2+2+2 ("无") mode
    d2extra =
      fourPc === "无"
        ? ch.wt === "Rupture"
          ? { init_hp: 0.10 }
          : ch.wt === "Armorer"
          ? { init_def: 0.16 }
          : ch.prof?.anom_split && ch.id !== "1091"
          ? { init_ap: 30 }
          : { init_atk: 0.10 }
        : {};
    m_atk_pct = (d4 === "ATK%" ? 0.30 : 0) + (d5 === "ATK%" ? 0.30 : 0) + (d6 === "ATK%" ? 0.30 : 0);
    m_hp_pct  = (d4 === "HP%" ? 0.30 : 0) + (d5 === "HP%" ? 0.30 : 0) + (d6 === "HP%" ? 0.30 : 0);
    m_def_pct = (d4 === "DEF%" ? 0.48 : 0) + (d5 === "DEF%" ? 0.48 : 0) + (d6 === "DEF%" ? 0.48 : 0);
    m_cr = d4 === "CR" ? 0.24 : 0;
    m_cd = d4 === "CD" ? 0.48 : 0;
    m_ap = d4 === "AP" ? 92.0 : 0;
    m_elem = d5 === "ELEM" ? 0.30 : 0;
    m_pen = d5 === "PEN" ? 0.24 : 0;
    m_am_pct = d6 === "AM" ? 0.30 : 0;
    m_imp_pct = d6 === "IMP" ? 0.18 : 0;
    m_er_pct = d6 === "ER" ? 0.60 : 0;
  }

  const s_atk_pct = (effSub["ATK%"] || 0) * 0.03;
  const s_atk_flat = (effSub.ATK_FLAT || 0) * 19.0;
  const s_hp_pct  = (effSub["HP%"] || 0) * 0.03;
  const s_hp_flat = (effSub.HP_FLAT || 0) * 112.0;
  const s_def_pct = (effSub["DEF%"] || 0) * 0.048;
  const s_def_flat = (effSub.DEF_FLAT || 0) * 15.0;
  const s_cr = (effSub.CR || 0) * 0.024;
  const s_cd = (effSub.CD || 0) * 0.048;
  const s_ap = (effSub.AP || 0) * 9.0;
  const s_pen_flat = (effSub.PEN || 0) * 9.0;

  const b_atk = ch.atk * lvStatScale + eff.base_atk;
  const b_hp = ch.hp * lvStatScale;
  const b_def = ch.def * lvStatScale + eff.base_def;
  const rinaPotPen = (ch.id === "1211" && potOn) ? 0.016 : 0;

  const ws = (eff as any).subStatInit || eff;
  const sheet_cd = ch.cd + ws.init_cd + d2a.init_cd + d2b.init_cd + m_cd + s_cd;
  const armorerCrConv = getOutOfCombatArmorerCrConv(ch, sheet_cd, coreBuffScale);

  // Out-of-combat initial stats (W-Engine passives are in eff.c_* and NEVER inflate init_*!)
  const init_atk = b_atk * (1 + (ch.cp_atk || 0) * coreStatScale + eff.init_atk + d2a.init_atk + d2b.init_atk + (d2extra.init_atk || 0) + m_atk_pct + s_atk_pct) + flat_atk + s_atk_flat;
  const init_hp = b_hp * (1 + (ch.cp_hp || 0) * coreStatScale + eff.init_hp + d2a.init_hp + d2b.init_hp + (d2extra.init_hp || 0) + m_hp_pct + s_hp_pct) + flat_hp + s_hp_flat;
  const init_def = b_def * (1 + eff.init_def + d2a.init_def + d2b.init_def + (d2extra.init_def || 0) + m_def_pct + s_def_pct) + flat_def + s_def_flat;
  const init_cr = ch.cr + eff.init_cr + d2a.init_cr + d2b.init_cr + m_cr + s_cr + armorerCrConv;
  const init_cd = ch.cd + eff.init_cd + d2a.init_cd + d2b.init_cd + m_cd + s_cd;
  const init_pen = ch.pen + eff.init_pen + d2a.init_pen + d2b.init_pen + m_pen + rinaPotPen;
  const combat_pen_add = (ch.prof?.self_pen || 0) + (mods.c_pen || 0) + (eff.c_pen || 0);
  const init_ap = ch.ap + eff.init_ap + d2a.init_ap + d2b.init_ap + (d2extra.init_ap || 0) + m_ap + s_ap;
  const init_am = ch.am * (1 + eff.init_am_pct + d2a.init_am + d2b.init_am + m_am_pct) + eff.init_am_flat;
  const er2pc = ctx.er2pcCountsInit === false ? 0 : (d2a.init_er + d2b.init_er);
  const init_er = ch.er * (1 + eff.init_er_pct + er2pc + m_er_pct);
  const init_imp = ch.imp * (1 + eff.init_imp_pct + d2a.init_imp + d2b.init_imp + m_imp_pct) + eff.init_imp_flat;

  const initStats = { init_atk, init_hp, init_def, init_cr, init_cd, init_pen, combat_pen_add, init_ap, init_am, init_er, init_imp, s_pen_flat };

  // Pure in-game out-of-combat Character Detail Sheet (includes Armorer CD×0.35→CR conversion shown live on sheet; excludes W-Engine passives & enter-combat conversions)
  const sheet_atk = b_atk * (1 + (ch.cp_atk || 0) * coreStatScale + ws.init_atk + d2a.init_atk + d2b.init_atk + (d2extra.init_atk || 0) + m_atk_pct + s_atk_pct) + flat_atk + s_atk_flat;
  const sheet_hp = b_hp * (1 + (ch.cp_hp || 0) * coreStatScale + ws.init_hp + d2a.init_hp + d2b.init_hp + (d2extra.init_hp || 0) + m_hp_pct + s_hp_pct) + flat_hp + s_hp_flat;
  const sheet_def = b_def * (1 + ws.init_def + d2a.init_def + d2b.init_def + (d2extra.init_def || 0) + m_def_pct + s_def_pct) + flat_def + s_def_flat;
  const sheet_cr = ch.cr + ws.init_cr + d2a.init_cr + d2b.init_cr + m_cr + s_cr + armorerCrConv;
  const sheet_pen = ch.pen + ws.init_pen + d2a.init_pen + d2b.init_pen + m_pen + rinaPotPen;
  const sheet_ap = ch.ap + ws.init_ap + d2a.init_ap + d2b.init_ap + (d2extra.init_ap || 0) + m_ap + s_ap;
  const sheet_am = ch.am * (1 + ws.init_am_pct + d2a.init_am + d2b.init_am + m_am_pct);
  const sheet_er = ch.er * (1 + ws.init_er_pct + d2a.init_er + d2b.init_er + m_er_pct);
  const sheet_imp = ch.imp * (1 + ws.init_imp_pct + d2a.init_imp + d2b.init_imp + m_imp_pct);
  const sheet_elem = m_elem + (d2a.dmg_elem || 0) + (d2b.dmg_elem || 0);
  const outSheet = {
    hp: sheet_hp,
    atk: sheet_atk,
    def: sheet_def,
    cr: sheet_cr,
    cd: sheet_cd,
    scd: ch.scd || 0,
    pen: sheet_pen,
    penFlat: s_pen_flat,
    ap: sheet_ap,
    am: sheet_am,
    imp: sheet_imp,
    er: sheet_er,
    elemBonus: sheet_elem,
    sheer: calcSheerForce(sheet_hp, sheet_atk, 0)
  };

  applyEnterCombatStatConversions(ch, initStats, coreBuffScale, potOn);

  const f4 = getFourPcSelfBonus(effFourPc, ch, initStats, ctx, slotCfg);
  return {
    eff, mods, d2a, d2b, f4, ...initStats, m_elem, outSheet,
    d4, d5, d6, sub: effSub, fourPc: effFourPc, twoPc: effTwoPc,
    buildMode, coreBuffScale
  };
}

// ============================================================================
// Pairwise Team Buff Engine (Built-in + Full Custom Character Team Buffs)
// ============================================================================

export function computePairBuff(src, dst, ctx, notes) {
  const isSelf = src.idx === dst.idx;
  const up = src.uptime;
  const cid = src.ch.id, m = src.m, st = src.sheet, eff = st.eff, mods = st.mods;
  const coreScale = st.coreBuffScale ?? 1.0;
  const aa = src.aa.active;
  const potOn = src.cfg?.potOverride === "on" ? true : (src.cfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));
  const tb = dst.ch.eb, twt = dst.ch.wt, tHasAs = !!(dst.ch.prof && dst.ch.prof.has_aftershock);

  const b = emptyTeamBuffs();

  // Custom Character Team Buffs (supports both edited built-in & brand-new custom characters!)
  if (src.ch.customTeamBuff && src.ch.customTeamBuff.enabled) {
    const ctb = src.ch.customTeamBuff;
    const applySelfOk = !isSelf || ctb.appliesToSelf !== false;
    const roleOk = !ctb.targetRole || ctb.targetRole === "ALL" || ctb.targetRole === twt;
    const elemOk = !ctb.targetElem || ctb.targetElem === "ALL" || ctb.targetElem === tb;
    if (applySelfOk && roleOk && elemOk) {
      b.atk_flat += (ctb.atk_flat || 0) * up * coreScale;
      b.atk_pct += (ctb.atk_pct || 0) * up * coreScale;
      b.hp_pct += (ctb.hp_pct || 0) * up * coreScale;
      b.def_flat += (ctb.def_flat || 0) * up * coreScale;
      b.sheer += (ctb.sheer || 0) * up * coreScale;
      b.dmg += (ctb.dmg || 0) * up * coreScale;
      b.cr += (ctb.cr || 0) * up * coreScale;
      b.cd += (ctb.cd || 0) * up * coreScale;
      b.def_shred += (ctb.def_shred || 0) * up * coreScale;
      b.pen += (ctb.pen || 0) * up * coreScale;
      b.res_shred += (ctb.res_shred || 0) * up * coreScale;
      b.stun_mult += (ctb.stun_mult || 0) * up * coreScale;
      b.stun_mult_alltime += (ctb.stun_mult_alltime || 0) * up * coreScale;
      b.ap += (ctb.ap || 0) * up * coreScale;
      b.anom_dmg += (ctb.anom_dmg || 0) * up * coreScale;
      b.disorder_dmg += (ctb.disorder_dmg || 0) * up * coreScale;
      b.buildup += (ctb.buildup || 0) * up * coreScale;
      b.lac_dmg += (ctb.lac_dmg || 0) * up * coreScale;
      // Optional dynamic stat conversion rule (e.g. init_atk * 0.35 -> atk_flat cap 1200)
      if (ctb.convFrom && ctb.convTo && ctb.convRate) {
        const srcVal = st[ctb.convFrom] || 0;
        const thresh = Number(ctb.convThreshold) || 0;
        if (srcVal > thresh) {
          let convAmt = (srcVal - thresh) * Number(ctb.convRate);
          if (ctb.convCap > 0) convAmt = Math.min(Number(ctb.convCap), convAmt);
          if (b[ctb.convTo] !== undefined) b[ctb.convTo] += convAmt * up * coreScale;
        }
      }
    }
    if (ctb.replaceBuiltin) {
      if (!isSelf) {
        b.atk_pct += eff.t_atk_pct * up; b.hp_pct += eff.t_hp_pct * up; b.dmg += eff.t_dmg * up;
        b.cr += eff.t_cr * up; b.cd += eff.t_cd * up; b.def_shred += eff.t_def_shred * up;
        b.ap += eff.t_ap * up; b.anom_dmg += eff.t_anom_dmg * up;
        if (twt === "Armorer") b.lac_dmg += (eff.t_lac_dmg || 0) * up;
      }
      return b;
    }
  }

  if (cid === "1581") {
    if (aa) {
      const rate = ctx.anomCount >= 3 ? 0.40 : (ctx.anomCount === 2 ? 0.12 : 0.06);
      b.atk_flat += Math.min(1600, st.init_atk * rate) * up * coreScale;
      b.buildup += 0.15 * up * coreScale;
    }
    if (!isSelf && tb !== "Lumiflux") {
      const estAp = st.init_ap + eff.c_ap + st.f4.c_ap + 30;
      b.refringe_mult += calcLumifluxRefringeMult(estAp, ctx.anomCount, m, coreScale).refringeCoef * up;
    }
  }
  if (cid === "1641") {
    // Phoenix Core Passive uses authentic out-of-combat initial AM (>155 -> CR); M1 adds +25% Anomaly CD
    const pcr = Math.min(1.0, 0.30 + Math.max(0, st.init_am - 155) * 0.007) * coreScale;
    const pcd = 0.25 + (aa ? 0.15 : 0) + (mods.anom_crit_cd_add || 0);
    b.phoenix_crit = { cr: pcr * up, cd: pcd };
  }
  if (cid === "1541") {
    if (aa) b.def_ign_abloom += 0.40 * up;
    if (m >= 1) b.def_ign_abloom += 0.20 * up; // Promia M1: +20% Abloom DEF Ignore (scoped to Abloom, not universal DEF shred!)
  }
  if (cid === "1301" && aa) b.def_ign_aftershock += 0.25 * up;

  if (isSelf) {
    b.hp_pct += (eff.t_hp_pct || 0) * up;
    if (src.w.id === "14141") b.ap += (eff.t_ap || 0) * up;
    if (cid === "1031") {
      b.def_shred += calcNicoleShredBuff(coreScale, up, 1.0); if (aa && tb === "Ether") b.dmg += 0.25 * up;
    } else if (cid === "1131") {
      b.atk_flat += Math.min(1000, st.init_atk * 0.40) * up * coreScale; if (aa && tb === "Ice") b.dmg += 0.20 * up;
    } else if (cid === "1151") {
      b.atk_flat += Math.min(600, st.init_atk * 0.258 + 104) * up * coreScale;
      if (aa) b.extra_mult *= 1.12;
      if (m >= 6) b.dmg += 0.05 * up;
    } else if (cid === "1211") {
      b.pen += calcRinaPenBuff(st.init_pen, coreScale, mods.tb_pen_mult, up, 1.0);
      if (potOn) { b.atk_flat += Math.min(576, st.init_pen * 800) * up; b.def_flat += Math.min(468, st.init_pen * 650) * up; }
      if (aa && tb === "Electric") b.dmg += 0.10 * up;
    } else if (cid === "1311") {
      // Astra Yao M2: conversion rate 35% -> 54% and cap 1200 -> 1600 (scaled by coreScale)
      const astraRate = m >= 2 ? 0.54 : 0.35;
      const astraCap = m >= 2 ? 1600 : 1200;
      b.atk_flat += Math.min(astraCap, st.init_atk * astraRate) * coreScale * up;
      b.dmg += (mods.tb_astra_dmg_add || 0) * up; b.cd += (mods.tb_astra_cd_add || 0) * up;
    } else if (cid === "1411") {
      b.atk_flat += Math.min(1200, st.init_atk * 0.40) * up * coreScale;
      if (aa) {
        const am_over = Math.max(0, Math.min(100, (st.init_am + eff.c_am_flat) - 100));
        b.anom_dmg += am_over * 0.002 * mods.tb_anom_aa_mult * up;
        b.disorder_dmg += am_over * 0.002 * mods.tb_anom_aa_mult * up;
        b.buildup += am_over * 0.002 * up;
      }
    } else if (cid === "1451") {
      b.hp_pct += 0.05 * up;
    } else if (cid === "1491") {
      b.atk_flat += (Math.min(1050, st.init_atk * 0.30) + 50) * up * coreScale; if (aa) b.stun_mult += 0.30 * up;
    } else if (cid === "1071") {
      if (aa) b.dmg += 0.25 * up;
    } else if (cid === "1271") {
      // Seth AA: -20% enemy Anomaly Buildup RES (multiplicative Buildup RES zone, not additive buildup!)
      if (aa) b.buildup_res_shred += 0.20 * up;
    } else if (cid === "1341") {
      b.hp_pct += 0.05 * up;
    } else if (cid === "1661") {
      b.dmg += 0.20 * coreScale * up;
      const robDef = Math.min(800, Math.max(0, st.init_hp - 16000) * 0.08) * 1.25 * coreScale;
      b.def_flat += robDef * up;
    } else if (cid === "1101") {
      if (aa) b.dmg_chain += 0.70 * up;
      if (potOn) b.cd += 0.35 * up;
    } else if (cid === "1141") {
      b.res_shred += 0.25 * up; if (aa) b.stun_mult += 0.35 * up;
    } else if (cid === "1161") {
      b.res_shred += 0.15 * up; b.stun_mult += (mods.tb_stun_mult || 0) * up;
      if (aa) {
        const c_imp = (st.init_imp + eff.c_imp_flat) * (1 + 0.20 + eff.c_imp_pct);
        b.dmg += Math.min(0.75, 0.25 + Math.max(0, c_imp - 170) / 10 * 0.05) * mods.tb_lighter_elation_mult * up;
      }
    } else if (cid === "1251") {
      b.stun_mult += (0.80 * coreScale + (mods.tb_stun_mult || 0)) * up;
    } else if (cid === "1331") {
      if (potOn) { b.dmg += 0.21 * up; b.disorder_dmg += 0.15 * up; }
    } else if (cid === "1351") {
      if (aa) { if (mods.tb_pulchra_all) b.dmg += 0.30 * up; else b.dmg_aftershock += 0.30 * up; }
    } else if (cid === "1361") {
      b.stun_mult_alltime += (0.35 * coreScale + (mods.tb_stun_mult || 0)) * up;
    } else if (cid === "1391") {
      b.cd += (0.20 + (st.init_atk >= 2800 ? Math.min(0.30, Math.floor((st.init_atk - 2800) / 100) * 0.05) : 0)) * up * coreScale;
      b.dmg += 0.11 * up; b.stun_mult += (mods.tb_stun_mult || 0) * up;
      if (potOn) {
        if (aa) b.stun_mult += 0.20 * coreScale * up;
        const selfSh = getEffectiveSlotShares(dst.ch, dst.cfg, ctx, dst.idx);
        const chainSh = selfSh.chain ?? 0;
        const ultSh = selfSh.ult ?? 0;
        // Official Ju Fufu Pot Lv.6: Chain +10% & Ultimate +25% independent Final DMG multiplier!
        b.extra_mult *= (1 + (0.10 * chainSh + 0.25 * ultSh) * up);
      }
    } else if (cid === "1481") {
      b.stun_mult += (0.30 * coreScale + (mods.tb_stun_mult || 0)) * up;
    } else if (cid === "1511") {
      b.atk_flat += 50 * up; b.buildup += (0.135 + (aa ? 0.15 : 0)) * up;
      if (aa) b.stun_mult += (0.30 + (mods.tb_stun_mult || 0)) * up;
    } else if (cid === "1571") {
      if (aa) b.stun_mult += (0.30 + (mods.tb_stun_mult || 0)) * up;
    } else if (cid === "1621") {
      b.cd += Math.min(0.40, st.init_cr * 0.40) * up * coreScale;
      // Roxy AA +8% Wind/Contamination Direct DMG% is applied in independent directDmgMult via windContext (not additive b.dmg!)
      if (aa) { b.stun_mult += (0.30 + (mods.tb_stun_mult || 0)) * up; }
    } else if (cid === "1561") {
      // Official Velina Core Passive: -7% Wind Anomaly Buildup RES (+7% AA = -14% max)
      b.buildup_res_shred += (0.07 + (aa ? 0.07 : 0)) * up;
    } else if (cid === "1651") {
      b.disorder_dmg += 0.20 * coreScale * up;
    }
    return b;
  }

  b.atk_pct += eff.t_atk_pct * up; b.hp_pct += eff.t_hp_pct * up; b.dmg += eff.t_dmg * up;
  b.cr += eff.t_cr * up; b.cd += eff.t_cd * up; b.def_shred += eff.t_def_shred * up;
  b.ap += eff.t_ap * up; b.anom_dmg += eff.t_anom_dmg * up;
  if (twt === "Armorer") b.lac_dmg += (eff.t_lac_dmg || 0) * up;
  if (eff.t_ice_fire_cd > 0) {
    if (tb === "Ice" || tb === "Fire") b.cd += eff.t_ice_fire_cd * up;
    else if (dst.idx === 0) notes.push(`[注意] ${src.ch.n} 携带【${src.w.n}】的 +${(eff.t_ice_fire_cd * 100).toFixed(0)}% 冰/火暴伤对 ${dst.ch.n}(${dst.ch.e}) 不生效`);
  }

  if (cid === "1031") {
    const nCov = ctx.qaSwap ? (ctx.qaSwap.nicoleCovByCid?.[dst.ch.id] ?? ctx.qaSwap.nicoleCov ?? 1.0) : 1.0;
    b.def_shred += calcNicoleShredBuff(coreScale, up, nCov); if (aa && tb === "Ether") b.dmg += 0.25 * up * nCov;
  } else if (cid === "1131") {
    b.atk_flat += Math.min(1000, st.init_atk * 0.40) * coreScale * up; if (aa && tb === "Ice") b.dmg += 0.20 * up;
  } else if (cid === "1151") {
    b.atk_flat += Math.min(600, st.init_atk * 0.258 + 104) * coreScale * up;
  } else if (cid === "1211") {
    const rCov = ctx.qaSwap ? (ctx.qaSwap.rinaCovByCid?.[dst.ch.id] ?? (m === 0 ? ctx.qaSwap.rinaCovM0 : 1.0)) : 1.0;
    b.pen += calcRinaPenBuff(st.init_pen, coreScale, mods.tb_pen_mult, up, rCov);
    if (potOn) { b.atk_flat += Math.min(576, st.init_pen * 800) * up * rCov; b.def_flat += Math.min(468, st.init_pen * 650) * up * rCov; }
    if (aa && tb === "Electric") b.dmg += 0.10 * up * rCov;
  } else if (cid === "1311") {
    const astraRate = m >= 2 ? 0.54 : 0.35;
    const astraCap = m >= 2 ? 1600 : 1200;
    b.atk_flat += Math.min(astraCap, st.init_atk * astraRate) * coreScale * up;
    b.dmg += (0.20 * coreScale + mods.tb_astra_dmg_add) * up; b.cd += (0.25 * coreScale + mods.tb_astra_cd_add) * up;
    if (aa && dst.idx !== src.idx) {
      const chainBonus = dst.ch.id === "1321" ? 0.08 : (["1551","1241"].includes(dst.ch.id) ? 0.05 : 0.025);
      b.extra_mult *= (1 + chainBonus * up);
    }
  } else if (cid === "1411") {
    b.atk_flat += Math.min(1200, st.init_atk * 0.40) * coreScale * up; b.dmg += 0.15 * coreScale * up;
    if (aa) {
      const am_over = Math.max(0, Math.min(100, (st.init_am + eff.c_am_flat) - 100));
      b.anom_dmg += am_over * 0.002 * mods.tb_anom_aa_mult * up;
      b.disorder_dmg += am_over * 0.002 * mods.tb_anom_aa_mult * up;
      b.buildup += am_over * 0.002 * up;
    }
  } else if (cid === "1451") {
    const cap = (900 + mods.tb_lucia_sheer_cap_add) * coreScale, rate = (7.4 + mods.tb_lucia_sheer_rate_add) * coreScale;
    if (twt === "Rupture") {
      b.sheer += Math.min(cap, 12 + Math.floor(st.init_hp / 200) * rate) * up;
      // Lucia M2: +15% Sheer DMG (multiplicative sheerIndepM, NOT additive b.dmg!)
      if (m >= 2) b.sheer_dmg += 0.15 * up;
    } else if (dst.idx === 0) notes.push(`[说明] 卢西娅 +${Math.round(cap)} 贯穿力仅对【命破】角色生效`);
    b.dmg += 0.20 * coreScale * up; b.hp_pct += 0.05 * up; if (aa) b.cd += 0.30 * up;
  } else if (cid === "1491") {
    b.atk_flat += (Math.min(1050, st.init_atk * 0.30) + 50) * coreScale * up; if (aa) b.stun_mult += 0.30 * up;
  } else if (cid === "1071") {
    b.atk_flat += 1000 * coreScale * up; if (aa) b.dmg += 0.25 * up;
  } else if (cid === "1121") {
    if (aa) b.cr += 0.16 * up;
  } else if (cid === "1271") {
    b.ap += 100 * coreScale * up; if (aa && tb !== "Lumiflux") b.buildup_res_shred += 0.20 * up;
  } else if (cid === "1341") {
    b.hp_pct += 0.05 * up; b.atk_flat += 1000 * coreScale * up;
    if (aa) b.dmg += (0.10 + Math.min(0.30, Math.max(0, st.init_hp - 15000) / 400 * 0.01)) * up;
  } else if (cid === "1661") {
    b.dmg += 0.20 * coreScale * up;
    const robDef = Math.min(800, Math.max(0, st.init_hp - 16000) * 0.08) * 1.25 * coreScale;
    b.def_flat += robDef * up;
    if (aa && twt === "Stun") b.atk_flat += 800 * up;
  } else if (cid === "1421") {
    const panRate = (mods.tb_pan_m6 ? 0.24 : 0.18) * coreScale, panCap = (mods.tb_pan_m6 ? 720 : 540) * coreScale;
    if (twt === "Rupture") b.sheer += Math.min(panCap, st.init_atk * panRate) * up;
    else if (dst.idx === 0) notes.push(`[说明] 潘引壶 +${Math.round(panCap)} 贯穿力仅对【命破】角色生效`);
    if (aa) b.dmg += 0.20 * up;
  } else if (cid === "1101") {
    if (aa) b.dmg_chain += 0.70 * up;
    if (potOn) { if (twt === "Armorer") b.lac_dmg += 0.12 * up; else b.cd += 0.35 * up; }
  } else if (cid === "1141") {
    if (tb === "Ice") b.res_shred += 0.25 * up; if (aa) b.stun_mult += 0.35 * up;
  } else if (cid === "1161") {
    if (tb === "Ice" || tb === "Fire") {
      b.res_shred += 0.15 * up;
      if (aa) {
        const c_imp = (st.init_imp + eff.c_imp_flat) * (1 + 0.20 + eff.c_imp_pct);
        b.dmg += Math.min(0.75, 0.25 + Math.max(0, c_imp - 170) / 10 * 0.05) * mods.tb_lighter_elation_mult * up;
      }
    } else if (dst.idx === 0) notes.push(`[注意] 莱特减抗与高额增伤仅对【冰/火】队友生效，${dst.ch.n} 未吃到`);
  } else if (cid === "1251") {
    b.stun_mult += 0.80 * coreScale * up;
  } else if (cid === "1351") {
    if (aa) {
      if (mods.tb_pulchra_all) b.dmg += 0.30 * up;
      else if (tHasAs) b.dmg_aftershock += 0.30 * up;
      else if (dst.idx === 0) notes.push(`[说明] 波可娜 M0~M5 仅拐【追加攻击】+30%伤（升至 M6 可扩展为全伤害类型+30%）`);
    }
  } else if (cid === "1361") {
    b.stun_mult_alltime += 0.35 * coreScale * up;
  } else if (cid === "1381") {
    if (aa && tHasAs) b.dmg_aftershock += (potOn ? 0.50 : 0.25) * up;
  } else if (cid === "1391") {
    b.cd += (0.20 + (st.init_atk >= 2800 ? Math.min(0.30, Math.floor((st.init_atk - 2800) / 100) * 0.05) : 0)) * coreScale * up;
    b.dmg += 0.11 * up;
    const dstSh = getEffectiveSlotShares(dst.ch, dst.cfg, ctx, dst.idx);
    const dstChainSh = dstSh.chain ?? 0;
    const dstUltSh = dstSh.ult ?? 0;
    if (aa && (twt === "Attack" || twt === "Rupture")) {
      b.extra_mult *= (1 + (0.035 + 0.14 * dstUltSh) * up);
    }
    if (potOn) {
      if (aa) b.stun_mult += 0.20 * coreScale * up;
      // Official Ju Fufu Pot Lv.6: Chain +10% & Ultimate +25% independent Final DMG multiplier!
      b.extra_mult *= (1 + (0.10 * dstChainSh + 0.25 * dstUltSh) * up);
    }
  } else if (cid === "1481") {
    b.stun_mult += 0.30 * coreScale * up;
    if (aa) {
      b.dmg += 0.40 * up;
      if (twt === "Attack" || twt === "Rupture") {
        const dstUltSh = getEffectiveSlotShares(dst.ch, dst.cfg, ctx, dst.idx).ult || 0.20;
        b.extra_mult *= (1 + (0.06 + 0.24 * dstUltSh) * up);
      }
    }
  } else if (cid === "1511") {
    b.dmg += 0.25 * coreScale * up; b.atk_flat += 50 * up; b.buildup += 0.135 * up;
    if (aa) { b.stun_mult += 0.30 * up; b.buildup += 0.15 * up; }
  } else if (cid === "1571") {
    if (aa) {
      b.dmg += 0.20 * up; b.stun_mult += 0.30 * up;
      const cb = dst.ch.id === "1321" ? 0.08 : (["1551","1241"].includes(dst.ch.id) ? 0.06 : 0.03);
      b.extra_mult *= (1 + (cb + (m >= 4 ? 0.025 : 0)) * up);
    }
  } else if (cid === "1621") {
    if (twt === "Armorer") b.lac_dmg += Math.min(0.20, st.init_cr * 0.20) * coreScale * up;
    else b.cd += Math.min(0.40, st.init_cr * 0.40) * coreScale * up;
    // Roxy AA +8% Wind/Contamination Direct DMG% is applied in independent directDmgMult via windContext
    if (aa) { b.stun_mult += 0.30 * up; }
  } else if (cid === "1301") {
    b.atk_flat += (st.init_er >= 1.6 ? Math.min(700, 280 + ((st.init_er - 1.6) / 0.1) * 20) : 280) * coreScale * up;
  } else if (cid === "1461") {
    if (twt === "Attack") { b.atk_flat += 1000 * coreScale * up; b.cd += 0.30 * up; b.dmg += 0.25 * up; if (m >= 2) b.def_shred += 0.20 * up; }
    else if (dst.idx === 0) notes.push(`[注意] 「席德」强攻包夹拐仅对【强攻】队友生效`);
  } else if (cid === "1521") {
    if (aa) b.cd += 0.40 * up;
    b.def_shred += (0.06 + (st.init_er > 1.4 ? Math.min(0.19, (st.init_er - 1.4) / 0.12 * 0.01) : 0)) * coreScale * up;
  } else if (cid === "1561") {
    // Official Velina Core Passive: -7% contaminated element Anomaly Buildup RES (+7% AA = -14% max, non-Lumiflux)
    if (ctx.velinaVortexOk && tb !== "Lumiflux") b.buildup_res_shred += (0.07 + (aa ? 0.07 : 0)) * up;
  } else if (cid === "1281") {
    if (aa) b.dmg += 0.18 * up;
  } else if (cid === "1331") {
    if (aa) { b.anom_dmg += 0.12 * up; b.disorder_dmg += 0.12 * up; }
    if (potOn) { b.dmg += 0.21 * up; b.disorder_dmg += 0.15 * up; }
  } else if (cid === "1651") {
    b.disorder_dmg += 0.20 * coreScale * up;
  } else if (cid === "1611" || cid === "1601") {
    if (aa && twt === "Armorer") b.lac_dmg += 0.25 * up;
  }

  // Mindscape team buffs (properly role/element/condition scoped! #8 H5)
  if (cid !== "1451") { // Lucia M2 (+15% Sheer DMG) already routed into b.sheer_dmg above!
    let mDmg = mods.tb_dmg || 0;
    if (cid === "1211" && m >= 6 && tb !== "Electric") mDmg = Math.max(0, mDmg - 0.15);
    b.dmg += mDmg * up;
  }
  // Element/role-scoped RES shred & DEF shred
  if (cid === "1161" && m >= 1 && tb !== "Ice" && tb !== "Fire") {
    // Lighter M1 -10% RES is Ice/Fire only
  } else if (cid === "1131" && m >= 4 && tb !== "Ice") {
    // Soukaku M4 -10% RES is Ice only
  } else if (cid === "1181" && m >= 2 && tb !== "Electric") {
    // Grace M2 -8.5% Electric RES is Electric only!
  } else if (cid === "1521" && m >= 1 && tb !== "Electric") {
    b.def_shred += (mods.tb_def_shred || 0) * up;
  } else if (cid === "1541") {
    // Promia M1 (+20% Abloom DEF Ignore) already routed to b.def_ign_abloom above!
    b.res_shred += (mods.tb_res_shred || 0) * up;
  } else if (cid === "1581") {
    // Remielle M2 (-15% DEF) applies to Anomaly agents only!
    b.res_shred += (mods.tb_res_shred || 0) * up;
    if (twt === "Anomaly" || !!dst.ch.prof?.anom_split) b.def_shred += (mods.tb_def_shred || 0) * up;
  } else {
    b.res_shred += (mods.tb_res_shred || 0) * up;
    b.def_shred += (mods.tb_def_shred || 0) * up;
  }
  if (cid !== "1461" && cid !== "1311") b.atk_flat += (mods.tb_atk_flat || 0) * up;
  b.atk_pct += (mods.tb_atk_pct || 0) * up; b.cd += (mods.tb_cd || 0) * up;
  const nicCrCov = cid === "1031" && ctx.qaSwap ? (ctx.qaSwap.nicoleCovByCid?.[dst.ch.id] ?? ctx.qaSwap.nicoleCov ?? 1.0) : 1.0;
  b.cr += (mods.tb_cr || 0) * up * nicCrCov;
  b.pen += (mods.tb_pen || 0) * up;
  if (cid === "1361") {
    b.stun_mult_alltime += (mods.tb_stun_mult || 0) * up;
  } else if (cid === "1511" || cid === "1571") {
    // Nangong Yu M2 & Norma M2 upgrade their AA stun vulnerability -> requires AA active!
    if (aa) b.stun_mult += (mods.tb_stun_mult || 0) * up;
  } else {
    b.stun_mult += (mods.tb_stun_mult || 0) * up;
  }
  b.anom_dmg += (mods.tb_anom_dmg || 0) * up;
  b.disorder_dmg += (mods.tb_disorder_dmg || 0) * up;
  // Vivian M1 (+16% Anomaly & Disorder) and Alice M2 (+15% Assault & Disorder) buff teammate Disorder cleanly too
  if ((cid === "1331" && m >= 1) || (cid === "1401" && m >= 2)) {
    b.disorder_dmg += (mods.tb_anom_dmg || 0) * up;
  }
  // Grace M2 tb_buildup (0.085) is Electric Buildup RES Shred!
  if (cid === "1181" && m >= 2) {
    if (tb === "Electric") b.buildup_res_shred += (mods.tb_buildup || 0) * up;
  } else {
    b.buildup += (mods.tb_buildup || 0) * up;
  }
  if (twt === "Rupture") b.sheer += (mods.tb_sheer || 0) * up;
  if (twt === "Armorer") b.sharp_mult += (mods.tb_sharp_mult || 0) * up;
  if (cid === "1461") {
    if (twt === "Attack") b.extra_mult *= (1 + ((mods.tb_extra_mult || 1) - 1) * up);
  } else if (cid === "1411" && m >= 6) {
    // Yuzuha M6 (+315% Disorder MV) applies ONLY to Disorder-capable Anomaly teammates (not Attack/Rupture/Armorer!)
    if (twt === "Anomaly" || (dst.ch.prof?.anom_split?.disorder || 0) > 0) {
      b.extra_mult *= (1 + ((mods.tb_extra_mult || 1) - 1) * up);
    }
  } else {
    b.extra_mult *= (1 + ((mods.tb_extra_mult || 1) - 1) * up);
  }
  if (eff.t_decibel) b.extra_mult *= (1 + 0.035 * eff.scale * up);
  return b;
}

// ============================================================================
// Slot Damage Evaluator (4 Major Damage Systems + Swap-Cancel Share & Per-Element Res)
// ============================================================================

export function getEffectiveSlotShares(ch, slotCfg, ctx, memberIdx = 0) {
  // Never inject phantom dash:0.10 / chain:0.10 onto agents with authored prof.shares (#8 C2)
  const rawProfSh = ch.prof?.shares;
  const hasProfSh = rawProfSh && Object.keys(rawProfSh).length > 0;
  const baseSh: Record<string, number> = hasProfSh
    ? { basic: 0, dash: 0, ex: 0, chain: 0, ult: 0, aftershock: 0, maim: 0, ...rawProfSh }
    : { basic: 0.35, dash: 0.10, ex: 0.25, chain: 0.10, ult: 0.20, aftershock: 0, maim: 0 };
  let sh: Record<string, number> = { ...baseSh };

  // Timeline direct override
  if (ctx.qaSwap?.timelineSharesByCid && ctx.qaSwap.timelineSharesByCid[ch.id]) {
    const tlSh = ctx.qaSwap.timelineSharesByCid[ch.id];
    sh = {
      basic: tlSh.basic ?? 0,
      dash: tlSh.dash ?? 0,
      ex: tlSh.ex ?? 0,
      chain: tlSh.chain ?? 0,
      ult: tlSh.ult ?? 0,
      aftershock: tlSh.aftershock ?? sh.aftershock ?? 0,
      maim: tlSh.maim ?? sh.maim ?? 0
    };
  }

  // User manual per-slot custom shares override (highest priority!)
  if (slotCfg?.customSharesEnabled && slotCfg?.customShares) {
    const cs = slotCfg.customShares;
    const maimVal = cs.maim !== undefined ? Math.max(0, Math.min(0.85, Number(cs.maim) / 100.0)) : Math.max(0, Math.min(0.85, Number(sh.maim) || 0));
    const targetMain = Math.max(0.01, 1.0 - maimVal);
    const sumMain = Math.max(0.01, (Number(cs.basic) || 0) + (Number(cs.dash) || 0) + (Number(cs.ex) || 0) + (Number(cs.chain) || 0) + (Number(cs.ult) || 0));
    sh.basic = ((Number(cs.basic) || 0) / sumMain) * targetMain;
    sh.dash = ((Number(cs.dash) || 0) / sumMain) * targetMain;
    sh.ex = ((Number(cs.ex) || 0) / sumMain) * targetMain;
    sh.chain = ((Number(cs.chain) || 0) / sumMain) * targetMain;
    sh.ult = ((Number(cs.ult) || 0) / sumMain) * targetMain;
    sh.maim = maimVal;
    if (cs.aftershock !== undefined) sh.aftershock = Math.max(0, Math.min(1.0, Number(cs.aftershock) / 100.0));
    return sh;
  }

  // Normalize non-Maim shares strictly to (1.0 - maim) so basic+dash+ex+chain+ult+maim === 1.000 ALWAYS (#8 C2)
  const maimShare = Math.max(0, Math.min(0.85, Number(sh.maim) || 0));
  const targetMainSum = Math.max(0.01, 1.0 - maimShare);

  // Apply Swap-Cancel Chain Tech & Decibel Ult dynamic redistribution while preserving targetMainSum
  const cMult = (ctx.qaSwap && !ctx.qaSwap.timelineSharesByCid) ? (ctx.qaSwap.chainShareMult?.[memberIdx] ?? 1.0) : 1.0;
  const uMult = (ctx.qaSwap && !ctx.qaSwap.timelineSharesByCid) ? (ctx.qaSwap.ultShareMult?.[memberIdx] ?? 1.0) : 1.0;
  const bVal = Math.max(0, Number(sh.basic) || 0);
  const dVal = Math.max(0, Number(sh.dash) || 0);
  const eVal = Math.max(0, Number(sh.ex) || 0);
  const cVal = Math.max(0, Number(sh.chain) || 0) * (Math.abs(cMult - 1.0) > 0.02 ? cMult : 1.0);
  const uVal = Math.max(0, Number(sh.ult) || 0) * (Math.abs(uMult - 1.0) > 0.02 ? uMult : 1.0);
  const tot = Math.max(1e-6, bVal + dVal + eVal + cVal + uVal);
  sh.basic = (bVal / tot) * targetMainSum;
  sh.dash = (dVal / tot) * targetMainSum;
  sh.ex = (eVal / tot) * targetMainSum;
  sh.chain = (cVal / tot) * targetMainSum;
  sh.ult = (uVal / tot) * targetMainSum;
  sh.maim = maimShare;
  return sh;
}

export function getEffectiveAnomSplit(ch, slotCfg) {
  if (!ch.prof?.anom_split) return null;
  if (slotCfg?.customAnomSplitEnabled && slotCfg?.customAnomSplit) {
    const cas = slotCfg.customAnomSplit;
    const s = Math.max(0.01, (Number(cas.direct) || 0) + (Number(cas.anom) || 0) + (Number(cas.disorder) || 0) + (Number(cas.abloom) || 0));
    return {
      direct: (Number(cas.direct) || 0) / s,
      anom: (Number(cas.anom) || 0) / s,
      disorder: (Number(cas.disorder) || 0) / s,
      abloom: (Number(cas.abloom) || 0) / s
    };
  }
  return ch.prof.anom_split;
}

export function resolveEffectiveStageBuff(rawStage: any, ch: any, ctx: any, roomMods: any = null) {
  const s = rawStage || STAGE_BUFFS.none;
  const out = {
    dmg: Number(s.dmg) || 0,
    dmg_basic: Number(s.dmg_basic) || 0,
    atk_pct: Number(s.atk_pct) || 0,
    hp_pct: Number(s.hp_pct) || 0,
    def_pct: Number(s.def_pct) || 0,
    cr: Number(s.cr) || 0,
    cd: Number(s.cd) || 0,
    def_shred: Number(s.def_shred) || 0,
    res_shred: Number(s.res_shred) || 0,
    anom_dmg: Number(s.anom_dmg) || 0,
    disorder_dmg: Number(s.disorder_dmg) || 0,
    abloom_dmg: Number(s.abloom_dmg) || 0,
    buildup: Number(s.buildup) || 0,
    ap: Number(s.ap) || 0,
    sheer_dmg: Number(s.sheer_dmg) || 0,
    lac_dmg: Number(s.lac_dmg) || 0,
    sharp_dmg: Number(s.sharp_dmg) || 0,
    stun_mult: Number(s.stun_mult) || 0,
    anomTakenMult: 1.0,
    critDmgResMult: 1.0,
    critDmgSub: 0,
    critDmgSubUptime: 0,
    abloomRoomMult: 1.0,
    disorderRoomMult: 1.0,
    directRoomMult: 1.0
  };

  if (Array.isArray(s.rules)) {
    for (const r of s.rules) {
      if (!r || typeof r !== "object") continue;
      if (Array.isArray(r.roles) && r.roles.length > 0 && !r.roles.includes(ch.wt)) continue;
      if (Array.isArray(r.elems) && r.elems.length > 0 && !r.elems.includes(ch.eb)) continue;
      let teamScale = 1.0;
      if (r.requireTeam) {
        if (r.requireTeam === "veil" && !ctx?.teamHasVeil) continue;
        else if (r.requireTeam === "anomCrit" && !ctx?.teamHasAnomCrit) continue;
        else if (r.requireTeam === "anomaly" && (ctx?.anomCount || 0) < 1) continue;
        else if (r.requireTeam === "anom2" && (ctx?.anomCount || 0) < 2) continue;
        else if (r.requireTeam === "anom3" && (ctx?.anomCount || 0) < 3) continue;
        else if (r.requireTeam === "armorer" && (ctx?.armorerCount || 0) < 1) continue;
        else if (r.requireTeam === "hasDefense" && (ctx?.defenseCount || 0) < 1) continue;
        else if (r.requireTeam === "hasSupport" && (ctx?.supportCount || 0) < 1) continue;
        else if (r.requireTeam === "elecAnom") {
          teamScale = Number(ctx?.elecAnomCov) || 0;
          if (teamScale <= 0) continue;
        } else if (r.requireTeam === "fireAnom") {
          teamScale = Number(ctx?.fireAnomCov) || 0;
          if (teamScale <= 0) continue;
        }
      }
      if (r.dmg) out.dmg += r.dmg * teamScale;
      if (r.dmg_basic) out.dmg_basic += r.dmg_basic * teamScale;
      if (r.atk_pct) out.atk_pct += r.atk_pct * teamScale;
      if (r.hp_pct) out.hp_pct += r.hp_pct * teamScale;
      if (r.def_pct) out.def_pct += r.def_pct * teamScale;
      if (r.cr) out.cr += r.cr * teamScale;
      if (r.cd) out.cd += r.cd * teamScale;
      if (r.def_shred) out.def_shred += r.def_shred * teamScale;
      if (r.res_shred) out.res_shred += r.res_shred * teamScale;
      if (r.anom_dmg) out.anom_dmg += r.anom_dmg * teamScale;
      if (r.disorder_dmg) out.disorder_dmg += r.disorder_dmg * teamScale;
      if (r.abloom_dmg) out.abloom_dmg += r.abloom_dmg * teamScale;
      if (r.buildup) out.buildup += r.buildup * teamScale;
      if (r.ap) out.ap += r.ap * teamScale;
      if (r.sheer_dmg) out.sheer_dmg += r.sheer_dmg * teamScale;
      if (r.lac_dmg) out.lac_dmg += r.lac_dmg * teamScale;
      if (r.sharp_dmg) out.sharp_dmg += r.sharp_dmg * teamScale;
      if (r.stun_mult) out.stun_mult += r.stun_mult * teamScale;
    }
  }

  if (roomMods && typeof roomMods === "object") {
    const bossAnomIdx = Math.min(2, Math.max(0, (ctx?.anomCount || 0) + (ctx?.hasNangongPol ? 1 : 0)));
    if (roomMods.roomSharpDmg && ch.wt === "Armorer") out.sharp_dmg += Number(roomMods.roomSharpDmg) || 0;
    if (roomMods.roomLacDmg && ch.wt === "Armorer") out.lac_dmg += Number(roomMods.roomLacDmg) || 0;
    if (roomMods.roomLacDmgIfClash && ch.wt === "Armorer" && ctx?.hasCounterAssist) {
      out.lac_dmg += Number(roomMods.roomLacDmgIfClash) || 0;
    }
    if (roomMods.roomCd && ch.wt !== "Armorer") out.cd += Number(roomMods.roomCd) || 0;
    if (roomMods.roomAp) out.ap += Number(roomMods.roomAp) || 0;
    if (roomMods.roomStunMult) out.stun_mult += Number(roomMods.roomStunMult) || 0;
    if (roomMods.roomStunMultIfClash && ctx?.hasCounterAssist) {
      out.stun_mult += Number(roomMods.roomStunMultIfClash) || 0;
    }
    if (Array.isArray(roomMods.roomStunMultByAnom) && roomMods.roomStunMultByAnom.length >= 3) {
      const sVal = Number(roomMods.roomStunMultByAnom[bossAnomIdx]);
      if (Number.isFinite(sVal) && sVal !== 0) out.stun_mult += sVal;
    }
    if (roomMods.buildupBonus) out.buildup += Number(roomMods.buildupBonus) || 0;
    if (Array.isArray(roomMods.buildupBonusByAnom) && roomMods.buildupBonusByAnom.length >= 3) {
      const bVal = Number(roomMods.buildupBonusByAnom[bossAnomIdx]);
      if (Number.isFinite(bVal) && bVal !== 0) out.buildup += bVal;
    }
    if (roomMods.abloomBonusIfAnom && (ctx?.anomCount || 0) >= 1) {
      out.abloom_dmg += Number(roomMods.abloomBonusIfAnom) || 0;
    }
    if (typeof roomMods.anomDmgTakenMult === "number" && Number.isFinite(roomMods.anomDmgTakenMult)) {
      out.anomTakenMult *= Math.max(0.1, roomMods.anomDmgTakenMult);
    }
    if (Array.isArray(roomMods.anomDmgTakenMultByAnom) && roomMods.anomDmgTakenMultByAnom.length >= 3) {
      const mVal = Number(roomMods.anomDmgTakenMultByAnom[bossAnomIdx]);
      if (Number.isFinite(mVal) && mVal > 0) out.anomTakenMult *= mVal;
    }
    if (ch.eb === "Wind" && Array.isArray(roomMods.windAnomExtraMultByAnom) && roomMods.windAnomExtraMultByAnom.length >= 3) {
      const wVal = Number(roomMods.windAnomExtraMultByAnom[bossAnomIdx]);
      if (Number.isFinite(wVal) && wVal > 0) out.anomTakenMult *= wVal;
    }
    if (typeof roomMods.critDmgResMult === "number" && Number.isFinite(roomMods.critDmgResMult)) {
      const applies = !roomMods.critDmgResOnlyWithoutAnom || (ctx?.anomCount || 0) === 0;
      if (applies) out.critDmgResMult *= Math.max(0.2, Math.min(1.0, roomMods.critDmgResMult));
    }
    // Authentic additive CRIT DMG subtraction (Corruptive Barrier -100% / Phaethon 5-stack Into Flames -125%):
    // Armorer (锋御) uses Laceration DMG (锐暴), NOT CRIT DMG, and is completely immune.
    if (ch.wt !== "Armorer") {
      let resolvedSub = 0;
      let resolvedUp = Math.max(0, Math.min(1.0, Number(roomMods.critDmgSubUptime ?? 1.0)));
      if (Array.isArray(roomMods.critDmgSubByAnom) && roomMods.critDmgSubByAnom.length >= 3) {
        const ac = bossAnomIdx;
        resolvedSub = Math.max(0, Number(roomMods.critDmgSubByAnom[ac]) || 0);
        // Removing Into Flames stacks reduces both average stacks AND time spent under Into Flames.
        if (ac === 0) {
          resolvedUp = Math.min(1.0, resolvedUp * 1.15);
        } else if (ac === 1) {
          const procs = Number(ctx?.anomCtx?.totalAnomProcsPerCycle) || 0;
          if (procs > 0) {
            const sub0 = Math.max(resolvedSub, Number(roomMods.critDmgSubByAnom[0]) || resolvedSub);
            const sub2 = Math.min(resolvedSub, Number(roomMods.critDmgSubByAnom[2]) || 0);
            const slowCap = Math.min(sub0, resolvedSub + (sub0 - resolvedSub) * 0.72);
            const fastFloor = Math.max(sub2, resolvedSub - (resolvedSub - sub2) * 0.35);
            const tFast = Math.max(0, Math.min(1, (procs - 4.0) / 5.5));
            resolvedSub = slowCap * (1.0 - tFast) + fastFloor * tFast;
            resolvedUp = Math.min(1.0, resolvedUp * (1.12 * (1.0 - tFast) + 0.88 * tFast));
          }
        } else {
          resolvedUp = resolvedUp * 0.60;
        }
      } else if (typeof roomMods.critDmgSub === "number" && Number.isFinite(roomMods.critDmgSub)) {
        resolvedSub = Math.max(0, roomMods.critDmgSub);
      }
      if (resolvedSub > 0) {
        out.critDmgSub = resolvedSub;
        out.critDmgSubUptime = resolvedUp;
      }
    }
    // Phaethon Gale Scorcher self-inflicted boss-level Windswept:
    // dilutes non-Velina Abloom underlays, intercepts non-Wind Disorder into weak boss-Windswept Vortex,
    // and disrupts Miyabi's Disorder-triggered Fallen Frost stack refund when lacking Polarity Disorder.
    if (roomMods.bossSelfWindswept) {
      const hasVelina = Boolean(ctx?.anomCtx?.windContext?.velinaInSquad);
      out.abloomRoomMult *= hasVelina ? 0.94 : 0.86;
      if (!hasVelina) {
        out.disorderRoomMult *= 0.76;
        if (ch.id === "1091") {
          const soloNoPol = (ctx?.anomCount || 0) <= 1 && !ctx?.hasNangongPol;
          out.directRoomMult *= soloNoPol ? 0.80 : 0.94;
        }
      }
    }
  }

  return out;
}

export function evalSlotDamage(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, aaActive, tbInput, env, ctx, slotCfg = null, memberIdx = 0, selfMemberCtx: any = null) {
  const mods = getMindscapeMods(ch, m, slotCfg);
  const st = evalMemberSheet(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, mods, ctx, slotCfg);
  const { eff, d2a, d2b, f4, init_atk, init_hp, init_def, init_cr, init_cd, init_pen, init_ap, init_am, init_er, init_imp, s_pen_flat, m_elem, coreBuffScale } = st;
  const combat_pen_add = (st as any).combat_pen_add || 0;
  const prof = ch.prof || {}, cid = ch.id, wt = ch.wt;
  const sh = getEffectiveSlotShares(ch, slotCfg, ctx, memberIdx);
  const potOn = slotCfg?.potOverride === "on" ? true : (slotCfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));
  const stage = resolveEffectiveStageBuff(env.stageBuffs || STAGE_BUFFS.none, ch, ctx, env.bossRoomMods || null);

  // Merge candidate-sheet self-buff (if separated from tbInput) + per-slot custom extra combat buffs
  const tb = { ...tbInput };
  if (selfMemberCtx) {
    const selfSrc = { ...selfMemberCtx, sheet: st };
    mergeBuffs(tb, computePairBuff(selfSrc, selfMemberCtx, ctx, []));
    // Reflect King of the Summit 4pc 50% CR cliff (+15% -> +30% CD) dynamically ONLY if this slot is the active 山大王 owner
    if (
      selfMemberCtx.fourPc === "山大王" &&
      wt === "Stun" &&
      selfMemberCtx.sheet &&
      (!ctx.kotsOwnerCid || ctx.kotsOwnerCid === cid)
    ) {
      const uKots = (selfMemberCtx.uptime ?? 1) * (slotCfg?.fourPcUptime !== undefined ? Number(slotCfg.fourPcUptime) : 1.0);
      const oldCr = selfMemberCtx.sheet.init_cr + (prof.self_cr || 0) * (selfMemberCtx.sheet.coreBuffScale ?? 1.0) + (selfMemberCtx.sheet.eff?.c_cr || 0);
      const newCr = st.init_cr + (prof.self_cr || 0) * coreBuffScale + (st.eff?.c_cr || 0);
      const kotsDelta = (newCr >= 0.50 ? 0.30 : 0.15) - (oldCr >= 0.50 ? 0.30 : 0.15);
      if (kotsDelta !== 0) tb.cd += kotsDelta * uKots;
    }
  }
  const effectiveTb = { ...tb };
  if (slotCfg?.slotExtra) {
    const se = slotCfg.slotExtra;
    tb.atk_pct += (Number(se.atk_pct) || 0) / 100.0;
    tb.atk_flat += Number(se.atk_flat) || 0;
    tb.hp_pct += (Number(se.hp_pct) || 0) / 100.0;
    tb.def_pct += (Number(se.def_pct) || 0) / 100.0;
    tb.sheer += Number(se.sheer) || 0;
    tb.cr += (Number(se.cr) || 0) / 100.0;
    tb.cd += (Number(se.cd) || 0) / 100.0;
    tb.dmg += (Number(se.dmg) || 0) / 100.0;
    tb.def_shred += (Number(se.def_shred) || 0) / 100.0;
    tb.pen += (Number(se.pen) || 0) / 100.0;
    tb.res_shred += (Number(se.res_shred) || 0) / 100.0;
    tb.ap += Number(se.ap) || 0;
    tb.anom_dmg += (Number(se.anom_dmg) || 0) / 100.0;
    tb.lac_dmg += (Number(se.lac_dmg) || 0) / 100.0;
    if (se.final_mult && Number(se.final_mult) !== 0) {
      tb.extra_mult *= Math.max(0.1, 1.0 + Number(se.final_mult) / 100.0);
    }
  }

  const sShare = (slotCfg?.stunShareOverride !== null && slotCfg?.stunShareOverride !== undefined && slotCfg?.stunShareOverride !== "")
    ? Math.max(0, Math.min(1, Number(slotCfg.stunShareOverride)))
    : (env.stunShare !== null && env.stunShare !== undefined ? env.stunShare : (ctx.effStunShare[ch.id] ?? (prof.stun_share || 0.50)));

  let aa_cr = 0, aa_cd = 0, aa_catk = 0, aa_catk_flat = 0, aa_dmg = 0, aa_ex = 0, aa_ult = 0, aa_anom = 0, aa_disorder = 0, aa_lac = 0, aa_res_ign = 0, aa_buildup = 0, aa_proc = 1.0;

  // Custom Character Additional Ability support
  if (ch.customAA && ch.customAA.enabled) {
    if (aaActive) {
      const caa = ch.customAA;
      aa_cr += caa.cr || 0; aa_cd += caa.cd || 0; aa_catk += caa.catk || 0; aa_catk_flat += caa.catk_flat || 0;
      aa_dmg += caa.dmg || 0; aa_ex += caa.ex || 0; aa_ult += caa.ult || 0; aa_anom += caa.anom || 0;
      aa_lac += caa.lac || 0; aa_res_ign += caa.res_ign || 0; aa_buildup += caa.buildup || 0;
      if (caa.proc_mult) aa_proc *= caa.proc_mult;
    }
  }

  if (!ch.customAA?.replaceBuiltin) {
    if (cid === "1021") { if (potOn) aa_cd += 0.60; if (aaActive) aa_dmg += 0.35; }
    else if (cid === "1041") { if (aaActive) { aa_dmg += 0.10 + sShare * 0.225; if (potOn) aa_cd += 0.48; } }
    else if (cid === "1061") { if (aaActive) aa_dmg += sShare * 0.35; }
    else if (cid === "1081") { if (aaActive) aa_ult += 0.85; }
    // Anton (1111) AA (+45% original Shock every 4 CRITs in Burst) is explicitly modeled as `subParts.shock_proc` below!
    else if (cid === "1191") { if (aaActive) { aa_dmg += 0.30; if (potOn) { aa_cd += 0.48; aa_res_ign += 0.10; } } }
    else if (cid === "1201") { if (aaActive) aa_dmg += 0.40; if (potOn) { aa_catk += 0.12; aa_res_ign += 0.12; } }
    else if (cid === "1241") { if (aaActive) aa_cr += 0.30; }
    else if (cid === "1291") { aa_catk_flat += (ctx.stunCount >= 2 ? 900 : (ctx.stunCount === 1 ? 300 : 0)) * coreBuffScale; if (aaActive) aa_dmg += 0.35; }
    else if (cid === "1321") { if (aaActive) aa_dmg += 0.24; }
    else if (cid === "1381") { if (aaActive) { aa_cr += 0.10; aa_dmg += (potOn ? 0.35 : 0.18); } }
    else if (cid === "1431") { if (aaActive && ctx.mateHasVeil[cid]) aa_proc *= 1.10; }
    else if (cid === "1461") { if (ctx.attackCount >= 2) { aa_catk_flat += 1000 * coreBuffScale; aa_cd += 0.30; aa_dmg += 0.25; } if (aaActive) { aa_dmg += 0.22; aa_res_ign += 0.18; } }
    else if (cid === "1521") { if (aaActive) aa_cd += 0.50; }
    else if (cid === "1551") { if (aaActive) aa_cd += 0.40; }
    else if (cid === "1591") { if (aaActive) { aa_catk_flat += 840; if (ctx.teamHasContam) aa_dmg += 0.15; } }
    else if (cid === "1631") { if (ctx.windCount >= 2) aa_dmg += 0.30 * coreBuffScale; if (aaActive) aa_catk_flat += Math.min(1.0, init_cr) * 100.0 * 8.5; }
    else if (cid === "1091") { if (aaActive) { aa_dmg += 0.33; aa_res_ign += (ctx.canDisorder ? 0.22 : 0.08); } }
    else if (cid === "1171") { if (aaActive) aa_buildup += 0.45; }
    else if (cid === "1181") { if (potOn) aa_dmg += 0.30; if (aaActive) aa_anom += 0.36; }
    else if (cid === "1221") { if (aaActive) aa_buildup += 0.35; }
    else if (cid === "1261") { if (aaActive) aa_buildup += 0.30; }
    else if (cid === "1281") { if (aaActive) aa_dmg += 0.18; }
    else if (cid === "1331") { if (aaActive) { aa_anom += 0.12; aa_disorder += 0.12; } if (potOn) aa_buildup += 0.28; }
    else if (cid === "1501") { if (aaActive && ctx.teamHasVeil) aa_proc *= 1.08; }
    else if (cid === "1541") { if (aaActive) aa_buildup += 0.30; }
    else if (cid === "1561") { if (aaActive) { aa_anom += 0.10; aa_buildup += 0.15; aa_proc *= 1.06; } }
    else if (cid === "1051") { if (aaActive) { aa_cd += 0.30; aa_proc *= 1.08; } }
    else if (cid === "1371") { if (aaActive) { aa_cd += 0.40; aa_ex += sShare * 0.30; } }
    else if (cid === "1441") { if (aaActive) aa_proc *= 1.06; }
    else if (cid === "1471") { if (aaActive) aa_dmg += 0.15; }
    else if (cid === "1531") { if (aaActive) aa_dmg += 0.40; }
    else if (cid === "1611") { if (aaActive) { aa_lac += 0.25; if (ctx.teamHasContam) aa_proc *= 1.05; } }
    else if (cid === "1601") { if (aaActive) aa_lac += 0.25; }
    else if (cid === "1251") { if (aaActive && init_imp > 120) aa_catk_flat += Math.min(600, (init_imp - 120) * 6.0); }
    else if (cid === "1481") { if (aaActive) { aa_dmg += 0.40; aa_proc *= (ctx.hasAtkOrRup ? 1.18 : 1.0); } }
    else if (cid === "1571") { if (aaActive) { aa_catk_flat += 870; aa_dmg += 0.20; } }
    else if (cid === "1621") { if (aaActive) aa_dmg += 0.80; }
    else if (cid === "1121") { if (aaActive) aa_cr += 0.16; }
    else if (cid === "1341") { if (aaActive) aa_dmg += 0.10 + Math.min(0.30, Math.max(0, init_hp - 15000) / 400 * 0.01); }
    else if (cid === "1421") { if (aaActive) aa_dmg += 0.20; }
  }

  const c_atk_pct = (prof.self_catk || 0) * coreBuffScale + aa_catk + f4.c_atk + eff.c_atk + tb.atk_pct + (stage.atk_pct || 0);
  let c_atk_flat = (prof.self_catk_flat || 0) * coreBuffScale + aa_catk_flat + (mods.c_atk_flat || 0) + tb.atk_flat;
  if (cid === "1301") c_atk_flat += (init_er >= 1.6 ? Math.min(700, 280 + ((init_er - 1.6) / 0.1) * 20) : 280) * coreBuffScale;

  const combat_atk = init_atk * (1 + c_atk_pct) + c_atk_flat;
  const combat_hp = init_hp * (1 + (eff.c_hp_pct || 0) + tb.hp_pct + (stage.hp_pct || 0));
  const combat_def = init_def * (1 + eff.c_def + tb.def_pct + (stage.def_pct || 0)) + (wt === "Armorer" ? 250.0 * coreBuffScale : 0.0) + tb.def_flat;

  const c_cr = init_cr + (prof.self_cr || 0) * coreBuffScale + aa_cr + f4.c_cr + eff.c_cr + tb.cr + (stage.cr || 0);
  const normaCoreCd = (cid === "1571" && init_cr > 0.50) ? Math.min(0.85, (init_cr - 0.50) * 1.7) * coreBuffScale : 0;
  let c_cd = init_cd + (prof.self_cd || 0) * coreBuffScale + aa_cd + normaCoreCd + f4.c_cd + eff.c_cd + tb.cd + (stage.cd || 0);
  if (cid === "1321" && aaActive && c_cr >= 0.80) aa_proc *= 1.12;

  let c_ap = init_ap + (prof.self_ap || 0) * coreBuffScale + f4.c_ap + eff.c_ap + tb.ap + (stage.ap || 0);
  if (cid === "1401" && aaActive && init_am > 140) c_ap += (init_am - 140) * 1.6;
  if (cid === "1541" && init_am > 150) c_ap += (init_am - 150) * 1.5 * coreBuffScale;

  const c_am_extra = (cid === "1561" && init_er > 1.2) ? Math.min(84, (init_er - 1.2) * 50) * coreBuffScale : 0;
  const kafkaAmExtra = (cid === "1651" && aaActive && init_er > 1.2) ? Math.min(140, Math.floor((init_er - 1.2 + 1e-9) / 0.12) * 10) : 0;
  let combat_am = init_am + eff.c_am_flat + c_am_extra + kafkaAmExtra + (cid === "1331" && potOn ? 18 : 0);
  let burn_pot_dmg = 0, vel_pot_dmg = 0;
  if (cid === "1171" && potOn && init_er >= 1.8) { combat_am += Math.min(25, ((init_er - 1.8) / 0.1) * 2.5); burn_pot_dmg = Math.min(0.20, ((init_er - 1.8) / 0.1) * 0.02); }
  if (cid === "1561" && init_er > 1.2) vel_pot_dmg = Math.min(0.35, (init_er - 1.2) * 0.21) * coreBuffScale;
  const eff_er = (init_er + eff.c_er_flat) * (1 + eff.c_er_rate);

  // Bloodmarrow Coffer (13021): dynamic +0.48~0.80% DMG per 1% CR above 100%, capped at 150% CR (+24~40%) (#5 M5)
  const bloodmarrowDmg = eff.bloodmarrow_rate > 0 ? Math.min(0.50, Math.max(0, c_cr - 1.0)) * eff.bloodmarrow_rate : 0;

  // Strictly universal elemental / all-DMG% bonus (NO Aftershock or Chain skill-specific leaks!) (#8 C5)
  const universalDmgBonus =
    d2a.dmg_elem + d2b.dmg_elem + f4.dmg_elem + f4.dmg_all + m_elem +
    (prof.self_dmg || 0) * coreBuffScale + (prof.self_elem || 0) * coreBuffScale +
    aa_dmg + eff.dmg_all + bloodmarrowDmg + burn_pot_dmg + vel_pot_dmg +
    tb.dmg + (stage.dmg || 0);

  let cissia_def_ign = 0;
  if (cid === "1521") cissia_def_ign = (0.06 + (init_er > 1.4 ? Math.min(0.19, (init_er - 1.4) / 0.12 * 0.01) : 0)) * coreBuffScale;
  const asShare = prof.has_aftershock ? Math.max(0, Math.min(1.0, Number(sh.aftershock) || 0)) : 0;
  const asDefIgnAmt = prof.has_aftershock ? (tb.def_ign_aftershock || 0) : 0;
  const rawTotalPen = init_pen + combat_pen_add + tb.pen;
  const totalPen = Math.min(1.0, rawTotalPen);
  const baseShred = tb.def_shred + (stage.def_shred || 0) + (prof.self_def_ign || 0) * coreBuffScale + cissia_def_ign + eff.def_ign + (f4.def_ign || 0);

  const safeDmgAgentLv = safeFiniteNum(slotCfg?.agentLv, 1, 60, 60);
  // Allow enemyDef = 0 cleanly (#8 H4)
  const safeEnemyDef = safeFiniteNum(env.enemyDef, 0, 4000, 953);
  const defLvFactor = calcDefLevelFactor(safeDmgAgentLv);
  const anomLvMult = calcAnomLevelMult(safeDmgAgentLv);

  // Authentic Miasma Shield: +80% additive enemy DEF (bypassed by Rupture) AND universal DMG Taken reduction (applies to ALL incl. Rupture!) (#5 C3)
  const miasma = resolveMiasmaParams(env, env.bossRoomMods);
  const dmgTakenMult = calcMiasmaDmgTakenMult(miasma);

  const evalDefMult = (extraShred = 0, ignoreDef = false) =>
    calcMiasmaAwareDefMult({
      enemyDef: safeEnemyDef,
      defShred: baseShred + extraShred,
      penRatio: totalPen,
      penFlat: s_pen_flat,
      agentLv: safeDmgAgentLv,
      miasma,
      ignoreDef
    });

  // Exact weighted DEF multiplier across partial-skill DEF ignore (eliminates Jensen's inequality / clamping error #8 M1)
  const evalDirectDefMult = () => {
    const wBu = Math.min(1.0, (sh.basic || 0) + (sh.ult || 0));
    const buIgn = eff.def_ign_bu || 0;
    if (buIgn <= 0 && (asShare <= 0 || asDefIgnAmt <= 0)) return evalDefMult(0, false);
    if (buIgn > 0 && asShare > 0 && asDefIgnAmt > 0) {
      // Independent overlap approximation across basic/ult & aftershock fractions
      const pBoth = wBu * asShare;
      const pBuOnly = wBu * (1 - asShare);
      const pAsOnly = (1 - wBu) * asShare;
      const pNone = (1 - wBu) * (1 - asShare);
      return (
        pNone * evalDefMult(0) +
        pBuOnly * evalDefMult(buIgn) +
        pAsOnly * evalDefMult(asDefIgnAmt) +
        pBoth * evalDefMult(buIgn + asDefIgnAmt)
      );
    }
    if (buIgn > 0) return (1 - wBu) * evalDefMult(0) + wBu * evalDefMult(buIgn);
    return (1 - asShare) * evalDefMult(0) + asShare * evalDefMult(asDefIgnAmt);
  };

  // Independent per-element enemy resistance (full [-1.0, +1.0] range, no silent +1.0 -> +0.8 clamp #8 H4)
  const enemyElemRes = (env.elemResMap && env.elemResMap[ch.eb] !== undefined)
    ? safeFiniteNum(env.elemResMap[ch.eb], -1.0, 1.0, 0)
    : safeFiniteNum(env.enemyRes, -1.0, 1.0, 0);
  const totalResIgn = (prof.self_res_ign || 0) * coreBuffScale + aa_res_ign + eff.res_ign + tb.res_shred + (stage.res_shred || 0);
  const evalResMult = (extraResIgn = 0) => calcResMult(enemyElemRes, totalResIgn + extraResIgn);

  // Wind / Single-Active Contamination independent multiplicative Direct DMG% multiplier (+10% Tempest + Roxy AA +8%) (#5 C4, #34)
  // Wind agents receive full windUptime; non-Wind non-Lumiflux elements receive buildup-weighted shares summing <= windUptime; Lumiflux receives 0!
  const windCtx = ctx.anomCtx?.windContext;
  const windDirectBonus =
    windCtx?.active && ch.eb !== "Lumiflux"
      ? (windCtx.directDmgBonusByElem?.[ch.eb] ?? 0)
      : 0;
  const directDmgMult = (windDirectBonus > 0 ? 1.0 + windDirectBonus : 1.0) * (stage.directRoomMult ?? 1.0);

  // Stun DMG Multiplier (fix veil_vuln so inStunVal never drops below boss stunMultBase #8 M5)
  const safeStunMultBase = safeFiniteNum(env.stunMultBase, 1.0, 3.0, 1.5);
  const veilBaseV = mods.stun_mult_override || 2.05;
  const inStunVal = prof.veil_vuln
    ? Math.max(safeStunMultBase, veilBaseV) + tb.stun_mult_alltime + tb.stun_mult + (stage.stun_mult || 0)
    : safeStunMultBase + (prof.self_stun_mult_add || 0) + tb.stun_mult + tb.stun_mult_alltime + (stage.stun_mult || 0);
  const outStunVal = prof.veil_vuln
    ? veilBaseV + tb.stun_mult_alltime
    : 1.0 + tb.stun_mult_alltime;
  const stunMult = sShare * inStunVal + (1 - sShare) * outStunVal;

  let rawDmg = 0;
  let breakdown: any = {};
  const subParts: Record<string, number> = {};
  const anomSplit = getEffectiveAnomSplit(ch, slotCfg);
  const cdResM = stage.critDmgResMult ?? 1.0;
  const cdSub = stage.critDmgSub ?? 0;
  const cdSubUp = stage.critDmgSubUptime ?? 0;
  const abloomRoomM = stage.abloomRoomMult ?? 1.0;
  const disorderRoomM = stage.disorderRoomMult ?? 1.0;
  const anomTakenM = stage.anomTakenMult ?? 1.0;

  // Skill-category specific bonuses (strictly isolated from universalDmgBonus; Aftershock includes Shadow Harmony 2pc +15%!)
  const catSpecBonus = {
    basic: eff.dmg_basic + d2a.dmg_basic + d2b.dmg_basic + f4.dmg_basic + (stage.dmg_basic || 0),
    dash: eff.dmg_dash + d2a.dmg_dash + d2b.dmg_dash + f4.dmg_dash,
    ex: eff.dmg_ex + f4.dmg_ex + aa_ex,
    chain: tb.dmg_chain + (mods.dmg_chain || 0),
    ult: eff.dmg_ult + f4.dmg_ult + aa_ult,
    aftershock: prof.has_aftershock ? (tb.dmg_aftershock + (d2a.dmg_aftershock || 0) + (d2b.dmg_aftershock || 0)) : 0
  };
  const skillCatWeighted =
    (sh.basic || 0) * catSpecBonus.basic +
    (sh.dash || 0) * catSpecBonus.dash +
    (sh.ex || 0) * catSpecBonus.ex +
    (sh.chain || 0) * catSpecBonus.chain +
    (sh.ult || 0) * catSpecBonus.ult +
    asShare * catSpecBonus.aftershock;

  // Separated multiplicative Anomaly & Disorder DMG% zones (ZERO cross-contamination! #5 C1, #8 C1)
  const anomDmgZone =
    f4.dmg_anom + (prof.self_anom || 0) * coreBuffScale + aa_anom + tb.anom_dmg + eff.dmg_anom + (stage.anom_dmg || 0);
  const timeweaverDisBonus = (w.id === "14122" && c_ap < 375) ? 0 : (eff.wep_dmg_disorder || 0);
  const disorderDmgZone =
    eff.dmg_disorder + timeweaverDisBonus + f4.dmg_disorder + aa_disorder + tb.disorder_dmg + (stage.disorder_dmg || 0);
  let activeSheerZone = 0;
  let activeSharpZone = 0;
  let activeAbloomZone = 0;

  if (wt === "Rupture") {
    const sheer = calcSheerForce(combat_hp, combat_atk, (prof.self_sheer_flat || 0) * coreBuffScale + eff.c_sheer + tb.sheer);
    const critM = calcCritMult(c_cr, c_cd, false, cdResM, cdSub, cdSubUp);
    const resM = evalResMult(0);
    // All 4 S-rank Rupture sigs, Yunkui 4pc, Lucia M2, and Stage Sheer DMG% multiply in sheerIndepM (#5 C2)
    activeSheerZone =
      f4.dmg_sheer +
      (eff.dmg_sheer || 0) +
      (sh.ex || 0) * (eff.dmg_sheer_ex || 0) +
      (sh.ult || 0) * (eff.dmg_sheer_ult || 0) +
      (tb.sheer_dmg || 0) +
      (stage.sheer_dmg || 0);
    const sheerIndepM = 1.0 + activeSheerZone;
    // Rupture ignores DEF (+80% Miasma DEF), includes sh.dash, Wind directDmgMult, AND still takes Miasma DMG reduction (#5 C3, #8 C5)
    const dmgM = calcSheerDmgMult(universalDmgBonus, skillCatWeighted, activeSheerZone, directDmgMult, dmgTakenMult);
    rawDmg = sheer * critM * dmgM * resM * stunMult * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    subParts.sheer = rawDmg;
    breakdown = {
      formulaType: "命破·贯穿直伤",
      baseLabel: "贯穿力",
      baseVal: sheer,
      combat_atk, combat_hp, critM, dmgM, defM: 1.0, resM, stunMult, sShare,
      c_cr, c_cd, totalPen, rawTotalPen, shred: 1.0, enemyElemRes, sheerIndepM, directDmgMult, subParts
    };
  } else if (wt === "Armorer") {
    const rawLacDmg = ch.scd + (prof.self_lac_dmg || 0) * coreBuffScale + aa_lac + tb.lac_dmg + (stage.lac_dmg || 0);
    // Armorer uses Laceration DMG (锐暴), NOT CRIT DMG — immune to Corruptive Barrier (-100% CD) & Phaethon Into Flames (-125% CD).
    const armorerCdResM = 1.0;
    const critM = calcCritMult(c_cr, rawLacDmg, true, armorerCdResM);
    const cr2 = Math.max(0, Math.min(1.0, c_cr - 1.0));
    const defM = evalDirectDefMult();
    const resM = evalResMult(0);
    activeSharpZone = eff.dmg_sharp_mult + (tb.sharp_mult || 0) + (stage.sharp_dmg || 0);
    const sharpIndepM = 1.0 + activeSharpZone;
    const dmgM = calcSharpDmgMult(universalDmgBonus, skillCatWeighted, activeSharpZone, directDmgMult, dmgTakenMult);

    const maimShare = Math.max(0, Math.min(0.65, Number(sh.maim) || 0));
    const directShare = Math.max(0.05, 1.0 - maimShare);
    const armorerUnit = combat_def * critM * dmgM * defM * resM * stunMult * mods.proc_mult * aa_proc;
    const directSharpBase = armorerUnit * directShare * mods.skill_lv_mult;
    // Authentic ZZZ Armorer Maim ("毁伤 / 痛击") scales directly with Combat Skill Lv.1-16 (incl. M3/M5!) (#5 H3)
    const claretMaimM = cid === "1611" ? calcClaretMaimMult(m) : 1.0;
    const maimBase = armorerUnit * maimShare * mods.skill_lv_mult * claretMaimM;

    if (cid === "1601") {
      // Sunbringer (1601) 「烬痕 → 烬灭」: 60% qualifying moves + 40% Maim (+M2/M4 180s CD/M6 Ult-only 80%)
      const jp = calcSunbringerJinmieProfile(m, coreBuffScale, sh);
      const sharpVal = directSharpBase * jp.baseNorm;
      const maimVal = maimBase * jp.baseNorm;
      const jinmieSelfVal = (sharpVal + maimVal) * jp.selfJinmieRatio;
      rawDmg = sharpVal + maimVal + jinmieSelfVal;
      subParts.sharp = sharpVal;
      if (maimVal > 0) subParts.maim = maimVal;
      subParts.jinmie = jinmieSelfVal;
      breakdown = {
        formulaType: "锋御·锐利撕裂+烬灭扣血",
        baseLabel: "局内防御",
        baseVal: combat_def,
        combat_def, critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd: rawLacDmg, cr2,
        totalPen, rawTotalPen, shred: Math.min(1, baseShred), enemyElemRes, sharpIndepM, directDmgMult, subParts,
        settlementTelemetry: {
          kind: "jinmie",
          coreRecordRate: jp.coreRecordRate,
          maimRecordRate: jp.maimRecordRate,
          otherRecordRate: jp.otherRecordRate,
          jinhenMult: jp.jinhenMult,
          m4CoreBoost: jp.m4CoreBoost,
          m6DetonationMult: jp.m6DetonationMult,
          selfJinmieRatio: jp.selfJinmieRatio,
          teammateMaimRecordRate: jp.teammateMaimRecordRate,
          teammateJinmieDmg: 0,
          teammateJinmieSource: null as string | null,
          genesisFlare: calcGenesisFlareProfile(m, ctx.qaSwap?.cycleSec || 18.0)
        }
      };
    } else {
      rawDmg = directSharpBase + maimBase;
      subParts.sharp = directSharpBase;
      if (maimBase > 0) subParts.maim = maimBase;
      breakdown = {
        formulaType: cid === "1611" ? "锋御·锐利撕裂+核心痛击" : "锋御·锐利二次撕裂",
        baseLabel: "局内防御",
        baseVal: combat_def,
        combat_def, critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd: rawLacDmg, cr2,
        totalPen, rawTotalPen, shred: Math.min(1, baseShred), enemyElemRes, sharpIndepM, directDmgMult, subParts,
        ...(cid === "1611" ? {
          settlementTelemetry: {
            kind: "maim",
            maimShare,
            claretMaimMult: claretMaimM,
            skillLvIndependent: false
          }
        } : {})
      };
    }
  } else if (anomSplit) {
    const sp = anomSplit;
    const critM = calcCritMult(c_cr, c_cd, false, cdResM, cdSub, cdSubUp);
    const defM = evalDirectDefMult();
    const anomDefM = evalDefMult(0, false);
    const resM = evalResMult(0);
    const directDmgM = calcDirectDmgMult(universalDmgBonus, skillCatWeighted, directDmgMult, dmgTakenMult);
    const directVal = combat_atk * critM * directDmgM * defM * resM * stunMult;

    // Buildup Rate% vs multiplicative Buildup RES Shred zone (#5 C8)
    const ariaM1ResShred = (cid === "1501" && m >= 1) ? 0.10 : 0;
    const graceM2ResShred = (cid === "1181" && m >= 2) ? 0.085 : 0;
    const freeResShred = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
    const buildupResShred = freeResShred + (tb.buildup_res_shred || 0) + (eff.buildup_res_shred || 0) + ariaM1ResShred + graceM2ResShred;
    const buildupResMult = calcBuildupResMult(enemyElemRes, buildupResShred);

    const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
    const effBuildupClean = Math.max(0, eff.buildup - ariaM1ResShred - graceM2ResShred);
    const buildupRate =
      effBuildupClean + aa_buildup + tb.buildup + (stage.buildup || 0) + bbBuildup +
      (prof.cr_to_buildup ? Math.min(0.80, Math.min(1.0, Math.max(0, c_cr))) : 0);
    const anomResScale = Math.max(0.5, Number(env.anomThresholdScale) || 1.0);
    const ownBar = resolveAgentAnomalyBar(ch);
    const ownDurExt = ctx.barDurExt?.[ownBar] ?? 0;
    const charAnomInfo = ctx.anomCtx?.perChar?.[cid];
    const avgTaxMult = charAnomInfo?.avgTaxMult ?? 1.0;

    // Rate-vs-3.0s-ICD frequency curve incorporating Elemental RES, Freedom Blues RES zone & Anomaly Tax (#5 C8)
    const amFactor = calcAnomalyRateFactor(combat_am, buildupRate, buildupResMult, anomResScale, avgTaxMult);

    // Authentic multiplicative Anomaly & Disorder DMG zones (#5 C1, #8 C1)
    const anomDmgM = calcAnomDmgMult(universalDmgBonus, anomDmgZone, dmgTakenMult);
    const disDmgM = calcDisorderDmgMult(universalDmgBonus, disorderDmgZone, dmgTakenMult);

    // Properly scoped Anomaly CRIT:
    // - Jane Gnawed: teamwide Physical/HonedEdge Assault CRIT (+Jane self Pot +30% CD), NEVER applies to Disorder!
    // - Phoenix Seared: teamwide Anomaly/Disorder/Abloom CRIT
    // - Aria M1: Abloom-ONLY CRIT (NEVER applies to regular Anomaly or Disorder!)
    const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
    const isPhysBar = ownBar === "Physical" || ownBar === "HonedEdge";
    let janeAssaultCritM = 1.0;
    let janeAssaultDefIgn = 0;
    if (cid === "1261") {
      const jc = calcJaneGnawedAssaultCrit(c_ap, m, coreBuffScale, true, potOn);
      janeAssaultCritM = jc.expectedMult;
      janeAssaultDefIgn = jc.defIgnore;
    } else if (isPhysBar && ctx.anomCtx?.squadJaneCrit?.active) {
      janeAssaultCritM = ctx.anomCtx.squadJaneCrit.expectedMult;
      janeAssaultDefIgn = ctx.anomCtx.squadJaneCrit.defIgnore;
    }
    const anomCrit = Math.max(janeAssaultCritM, phxCritM);
    const disorderCrit = phxCritM;
    const ariaAbloomCritM = (cid === "1501" && (mods.anom_crit_cr_add || 0) > 0)
      ? (1.0 + Math.min(1.0, (mods.anom_crit_cr_add || 0.25) + Math.max(0, init_am - 100) * 0.005) * (mods.anom_crit_cd_add || 0.25))
      : 1.0;

    const refringeM = 1.0 + (tb.refringe_mult || 0);
    const canDisorderOrVortex = ctx.canDisorder || Boolean(windCtx?.vortexActive);
    const ownReal = evalOwnAnomalyRealization(ownBar, ownDurExt, amFactor, canDisorderOrVortex, cid);
    const dilutionMult = charAnomInfo?.dilutionMult ?? 1.0;
    const reactionKind = charAnomInfo?.reactionKind ?? (ctx.canDisorder ? "disorder" : "none");

    const swapDisBonus = ctx.qaSwap?.disorderBonusSec || 0;
    const effDisSec = charAnomInfo
      ? charAnomInfo.underlayEffRemSec
      : Math.min(13, Math.max(0, (env.disorderSec ?? 7) + ownDurExt + swapDisBonus));
    const disDurM = charAnomInfo
      ? charAnomInfo.disorderScaleMult
      : (0.72 + 0.04 * effDisSec);
    const canSelfPolDis = (cid === "1221" || cid === "1401" || cid === "1511" || cid === "1651" || ctx.hasNangongPol);
    const disAvailM = reactionKind === "refringe"
      ? 0.0
      : (reactionKind === "vortex" || ctx.canDisorder || canSelfPolDis)
      ? 1.0
      : 0.15;

    const disStunMult = cid === "1651"
      ? (sShare * inStunVal + (1 - sShare) * (outStunVal + Math.max(0, safeStunMultBase - 1.0) * 0.72))
      : stunMult;
    const kafkaErLoop = cid === "1651" ? Math.pow(Math.min(3.4, Math.max(1.2, eff_er)) / 2.6, 0.20) : 1.0;
    const ownAnomDefM = janeAssaultDefIgn > 0 && cid !== "1261" ? evalDefMult(janeAssaultDefIgn, false) : anomDefM;

    // Own Anomaly / Wind Windswept+Vortex / Lumiflux Luminize (#5 C4, #34, #38)
    let anomVal = 0;
    let vortexVal = 0;
    let disVal = 0;
    let lumProfile: LumifluxLuminizeProfile | null = null;
    let vortexProfile: WindVortexProfile | null = null;
    let vortexSettleRes: WindVortexSettlementResult | null = null;
    let windsweptResM = resM;
    let windsweptAnomDmgM = anomDmgM;
    const lumCtx = ctx.anomCtx?.luminizeContext;
    const vUnder = charAnomInfo?.vortexUnderlay;

    if (cid === "1561" || reactionKind === "vortex") {
      vortexProfile = calcWindVortexProfile({
        cid,
        mLevel: m,
        coreBuffScale,
        aaActive,
        vortexActive: Boolean(vUnder?.active && (cid === "1561" ? ctx.velinaVortexOk : true)),
        underlayBar: vUnder?.underlayBar ?? null,
        underlayVortexMv: vUnder?.underlayVortexMv ?? 0,
        anomDmgZone,
        effDmgVortex: eff.dmg_vortex || 0,
        extraVortexDmg: 0,
        velinaInSquad: windCtx?.velinaInSquad ?? (cid === "1561"),
        velinaMLevel: windCtx?.velinaMLevel ?? (cid === "1561" ? m : 0),
        velinaCoreScale: windCtx?.velinaCoreScale ?? (cid === "1561" ? coreBuffScale : 1.0),
        velinaAaActive: windCtx?.velinaAaActive ?? (cid === "1561" ? aaActive : false),
        velinaWepVortexDmg: windCtx?.velinaWepVortexDmg ?? 0
      });
    }

    if (cid === "1581") {
      // Lumiflux (Remielle 1581) Luminize: scales off teammates' stored Refringed Anomaly Effect Strength
      // weighted by underlay Anomaly MV + Remielle AP double-dip + M1 exact 50% All-RES Ign + M2 exact 15% DEF Ign + M4 x1.12!
      // Completely invariant to Remielle's own PEN%, Flat PEN, Elemental DMG%, and ATK (above buff cap).
      if (lumCtx?.active && lumCtx.storedUnderlayBaseNoDefRes > 0) {
        lumProfile = calcLumifluxLuminizeProfile({
          remielleAp: c_ap,
          mLevel: m,
          coreBuffScale,
          anomMemberCount: ctx.anomCount || lumCtx.anomMemberCount || 1,
          anomDmgZone,
          remLumSkillMult: mods.rem_lum_mult || 1.0,
          dmgTakenMult,
          stunMult,
          phoenixCritMult: phxCritM,
          anomTakenMult: anomTakenM,
          enemyDef: safeEnemyDef,
          miasma,
          storedUnderlayBaseNoDefRes: lumCtx.storedUnderlayBaseNoDefRes,
          storedUnderlayElemRes: lumCtx.storedUnderlayElemRes,
          storedUnderlayResIgn: lumCtx.storedUnderlayResIgn,
          storedUnderlayDefShred: lumCtx.storedUnderlayDefShred,
          storedUnderlayPenRatio: lumCtx.storedUnderlayPenRatio,
          storedUnderlayPenFlat: lumCtx.storedUnderlayPenFlat,
          storedUnderlayLv: lumCtx.storedUnderlayLv,
          refringeCadenceFactor: lumCtx.refringeCadenceFactor,
          refSnapshotAp: lumCtx.remielleAp
        });
        anomVal = lumProfile.luminizeDmg;
      } else {
        // Solo Remielle fallback (cannot build Voidflares from teammates)
        const liveLumApMult = (1.0 + 0.002 * c_ap * coreBuffScale) / (1.0 + 0.002 * 350);
        const soloResM = evalResMult(m >= 1 ? Math.max(0, 0.50 - (mods.res_ign || 0)) : 0);
        const soloM4Mult = m >= 4 ? 1.12 : 1.0;
        const soloCleanAnomZone = Math.max(0, anomDmgZone - (m >= 4 ? 0.12 : 0));
        const soloAnomDmgM = calcAnomDmgMult(universalDmgBonus, soloCleanAnomZone, dmgTakenMult);
        anomVal =
          combat_atk * (c_ap / 100) * anomLvMult * soloAnomDmgM * anomDefM * soloResM * stunMult * phxCritM *
          amFactor * 0.45 * 0.55 * liveLumApMult * (mods.rem_lum_mult || 1) * soloM4Mult * anomTakenM;
      }
    } else if (cid === "1561" && vortexProfile) {
      // Velina (1561, Wind): splits sp.anom (0.60) into 45% Windswept (1250% Wind Anomaly, Velina's stats + M1 20% Wind RES Ign)
      // and 55% Vortex (finalizes non-Wind underlay Virtual Agent stats, underlay Element RES + Velina M1 20% All-RES Ign, Jane Assault CRIT!)
      windsweptAnomDmgM = calcAnomDmgMult(universalDmgBonus, anomDmgZone + vortexProfile.windsweptAnomZoneBonus, dmgTakenMult);
      windsweptResM = evalResMult(vortexProfile.windsweptResIgnoreDelta);
      anomVal =
        combat_atk * (c_ap / 100) * anomLvMult * windsweptAnomDmgM * ownAnomDefM * windsweptResM * stunMult *
        anomCrit * refringeM * amFactor * 0.45 * ownReal.anomRealizationMult * dilutionMult *
        vortexProfile.windsweptRefreshMult * vortexProfile.soloWindPenalty * anomTakenM;

      if (vortexProfile.vortexActive && vUnder?.active && vUnder.underlayBaseNoDefRes > 0) {
        vortexSettleRes = calcWindVortexSettlementDmg({
          profile: vortexProfile,
          underlayBaseNoDefRes: vUnder.underlayBaseNoDefRes,
          underlayElemRes: vUnder.underlayElemRes,
          underlayResIgn: vUnder.underlayResIgn,
          underlayDefShred: vUnder.underlayDefShred,
          underlayPenRatio: vUnder.underlayPenRatio,
          underlayPenFlat: vUnder.underlayPenFlat,
          underlayLv: vUnder.underlayLv,
          underlayJaneCritMult: vUnder.underlayJaneCritMult,
          underlayJaneDefIgn: vUnder.underlayJaneDefIgn,
          phoenixCritMult: phxCritM,
          refringeMult: refringeM,
          amFactor,
          dmgTakenMult,
          stunMult,
          anomTakenMult: anomTakenM,
          enemyDef: safeEnemyDef,
          miasma
        });
        vortexVal = vortexSettleRes.vortexDmg;
      }
    } else {
      anomVal =
        combat_atk * (c_ap / 100) * anomLvMult * anomDmgM * ownAnomDefM * resM * stunMult *
        anomCrit * refringeM * amFactor * 0.45 * ownReal.anomRealizationMult * dilutionMult *
        kafkaErLoop * anomTakenM;
    }

    // Disorder (or Wind Vortex for non-Wind Anomaly teammates partnered with Wind — Vortex is Anomaly DMG, NOT Disorder DMG!)
    const nonWindVortexSplit =
      cid !== "1561" &&
      cid !== "1581" &&
      reactionKind === "vortex" &&
      Boolean(vortexProfile?.vortexActive) &&
      (sp.disorder || 0) <= 0 &&
      (sp.anom || 0) > 0 &&
      ch.wt === "Anomaly";
    const NON_WIND_VORTEX_ANOM_SHARE = 0.20;

    if (cid !== "1561" && cid !== "1581" && reactionKind === "vortex" && vortexProfile?.vortexActive) {
      const ownVortexBaseNoDefRes =
        combat_atk * (c_ap / 100) * anomLvMult * (1.0 + universalDmgBonus) * dilutionMult;
      const velM1Proxy = windCtx?.velinaInSquad && (windCtx.velinaMLevel || 0) >= 1 ? 0.04 : 0;
      const ownResIgnClean = Math.max(0, totalResIgn - velM1Proxy);
      vortexSettleRes = calcWindVortexSettlementDmg({
        profile: vortexProfile,
        underlayBaseNoDefRes: ownVortexBaseNoDefRes,
        underlayElemRes: enemyElemRes,
        underlayResIgn: ownResIgnClean,
        underlayDefShred: baseShred,
        underlayPenRatio: totalPen,
        underlayPenFlat: s_pen_flat,
        underlayLv: safeDmgAgentLv,
        underlayJaneCritMult: janeAssaultCritM,
        underlayJaneDefIgn: cid === "1261" ? 0 : janeAssaultDefIgn,
        phoenixCritMult: phxCritM,
        refringeMult: refringeM,
        amFactor,
        dmgTakenMult,
        stunMult: (sp.disorder || 0) > 0 ? disStunMult : stunMult,
        anomTakenMult: anomTakenM,
        enemyDef: safeEnemyDef,
        miasma
      });
      disVal = vortexSettleRes.vortexDmg * kafkaErLoop;
    } else if (reactionKind !== "vortex" && reactionKind !== "refringe") {
      // Yanagi (1221): Polarity Disorder scales quadratically with AP (`15% * Base + 3200% * AP`, #5 H6)
      const yanagiApPolScale = cid === "1221"
        ? 0.55 + 0.45 * (calcYanagiPolarityApBonus(c_ap, mods.skill_lv_mult) / calcYanagiPolarityApBonus(360, 1.0))
        : 1.0;
      const disU = charAnomInfo?.disorderUnderlay;
      const disZoneMult = Math.max(0, (1.0 + disorderDmgZone) * dmgTakenMult);
      const commonDisOuter =
        disZoneMult * disStunMult * disorderCrit * refringeM * amFactor * 0.45 * disAvailM *
        (mods.yanagi_pol_mult || 1) * yanagiApPolScale * (ctx.hasNangongPol ? 1.14 : 1.0) * kafkaErLoop * anomTakenM * disorderRoomM;
      const selfDisUnit =
        combat_atk * (c_ap / 100) * anomLvMult * (1.0 + universalDmgBonus) * anomDefM * resM * dilutionMult * disDurM;
      if (disU?.active && disU.mateWeightedPower > 0) {
        // Authentic ZZZ Disorder: detonates the REPLACED underlay bar's Virtual Agent (ATK/AP/Lv/UnivDMG%/DEF/PEN/UnderlayElemRES)!
        const selfShareDis = Math.max(0, Math.min(1.0, disU.selfShare));
        const mateShareDis = 1.0 - selfShareDis;
        const icdMult = ctx.anomCtx?.icdClampMult ?? 1.0;
        const mateDisUnit =
          disU.mateWeightedMvScaledPower > 0
            ? disU.mateWeightedMvScaledPower * icdMult
            : disU.mateWeightedPower * disDurM;
        disVal = (selfShareDis * selfDisUnit + mateShareDis * mateDisUnit) * commonDisOuter;
      } else {
        disVal = selfDisUnit * commonDisOuter;
      }
    }

    // Authentic Underlay Virtual Agent Abloom ("异放") (#5 C5):
    // Teammate-underlay Abloom uses the UNDERLAY Virtual Agent's ATK/AP/DMG%/AnomDMG%/PEN/Lv (NOT Vivian/Aria's own ATK/DMG%/PEN!)
    const abDefM = evalDefMult(tb.def_ign_abloom || 0, false);
    const abDefRatio = anomDefM > 1e-6 ? abDefM / anomDefM : 1.0;
    // Vivian M1 (+16%) is already in anomDmgZone via eff.dmg_anom; avoid double-counting in abloomDmgZone (#8 C1)
    const cleanEffAbloom = cid === "1331" && m >= 1 ? Math.max(0, eff.dmg_abloom - 0.16) : eff.dmg_abloom;
    // Stage buffs like shiyu_33_p1 set both anom_dmg and abloom_dmg; avoid double-stacking identical values if stage sets both equally
    const cleanStageAbloom = (stage.anom_dmg || 0) > 0 && Math.abs((stage.abloom_dmg || 0) - (stage.anom_dmg || 0)) < 1e-6
      ? 0
      : (stage.abloom_dmg || 0);
    activeAbloomZone =
      cleanEffAbloom +
      cleanStageAbloom +
      (cid === "1541" ? Math.max(0, init_am - 150) * 0.0035 : 0) +
      (cid === "1331" && potOn ? 0.65 : 0);
    const abMult = 1.0 + activeAbloomZone;
    // Aria (1501) Abloom scales with initial AM / 150 AND receives +50% ratio bonus vs Stunned targets! (#5 C5)
    const ariaStunM = cid === "1501" ? calcAriaAbloomStunMult(sShare) : 1.0;
    // Abloom requires active Anomaly underlays; higher boss buildup threshold (anomResScale > 1.0 in S3 DA)
    // lowers Anomaly proc cadence and active Abloom detonation windows (1.0x invariant at anomResScale = 1.0).
    const abThreshM = Math.pow(1.0 / anomResScale, 0.65);
    const abFac = Math.pow(1 + Math.max(0, buildupRate), 0.20) * abThreshM;
    const abModMult = cid === "1641" ? (mods.phx_ab_mult || 1) : 1.0;
    const abAvailM = (cid === "1561" && !ctx.velinaVortexOk) ? 0.65 : 1.0;
    const abU = charAnomInfo?.abloomUnderlay;

    let abVal: number;
    if (abU && (sp.abloom || 0) > 0) {
      const selfShareAb = Math.max(0, Math.min(1.0, abU.selfShare));
      const mateShareAb = 1.0 - selfShareAb;
      // Triggerer's own Abloom ratio stat: Vivian -> AP normalized to 0+1 combat AP baseline (620 AP), Aria -> init_am * Stun
      const vivianApFactor = cid === "1331" ? (c_ap / 620.0) : 1.0;
      const ariaAmFactor = cid === "1501" ? ((init_am / 150.0) * ariaStunM) : 1.0;
      const triggerStatMult = cid === "1331" ? vivianApFactor : cid === "1501" ? ariaAmFactor : 1.0;

      // Self-bar underlay unit (includes triggerer's own anomDmgZone)
      const selfBasePow = combat_atk * (c_ap / 100) * anomLvMult * (1.0 + universalDmgBonus) * (1.0 + anomDmgZone) * abDefM * resM;
      const selfAbCrit = Math.max(ariaAbloomCritM, phxCritM, janeAssaultCritM);
      const selfUnit = selfBasePow * (abU.selfBarFactor / 0.889) * selfAbCrit;

      // Teammate-bar Virtual Agent underlay unit: uses underlay anomDmgZone & underlay DEF/PEN (100% independent of triggerer's ATK/DMG%/PEN!)
      const mateAbDefIgn = (tb.def_ign_abloom || 0) + (abU.mateJaneDefIgn || 0);
      const mateJaneDefBoost = abU.mateWeightedPower > 0
        ? mateAbDefIgn > 0
          ? calcMiasmaAwareDefMult({
              enemyDef: safeEnemyDef,
              defShred: (abU.mateWeightedDefShred || 0) + mateAbDefIgn,
              penRatio: abU.mateWeightedPenRatio || 0,
              penFlat: abU.mateWeightedPenFlat || 0,
              agentLv: abU.mateWeightedLv || safeDmgAgentLv,
              miasma
            }) / Math.max(1e-6, abU.mateWeightedDefM || 1.0)
          : 1.0
        : abDefRatio;
      const mateAbCrit = Math.max(ariaAbloomCritM, phxCritM, abU.mateJaneCritMult || 1.0);
      const mateUnit =
        (abU.mateWeightedPower > 0 ? abU.mateWeightedPower : selfBasePow) *
        mateJaneDefBoost *
        (abU.mateWeightedBarFactor / 0.889) *
        mateAbCrit;

      const blendedAbUnit = selfShareAb * selfUnit + mateShareAb * mateUnit;
      abVal =
        blendedAbUnit *
        triggerStatMult *
        dmgTakenMult *
        stunMult *
        refringeM *
        abMult *
        abFac *
        0.45 *
        abModMult *
        abAvailM *
        anomTakenM *
        abloomRoomM;
    } else {
      const abScale = cid === "1501" ? (init_am / 150.0) * ariaStunM : 1.0;
      const abCrit = Math.max(ariaAbloomCritM, phxCritM, janeAssaultCritM);
      const rawAbCouplingM = charAnomInfo?.abloomScaleMult ?? 1.0;
      abVal =
        combat_atk * (c_ap / 100) * anomLvMult * anomDmgM * abDefM * resM * stunMult * abCrit *
        refringeM * abMult * abScale * abFac * 0.45 * abModMult * abAvailM * rawAbCouplingM * anomTakenM * abloomRoomM;
    }

    const pDirect = (sp.direct || 0) * directVal * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    let pAnom = 0;
    let pVortex = 0;
    let pDis = 0;
    if (cid === "1561" && vortexProfile) {
      pAnom = (sp.anom || 0) * vortexProfile.windsweptShareOfAnom * anomVal * mods.proc_mult * aa_proc;
      pVortex = (sp.anom || 0) * vortexProfile.vortexShareOfAnom * vortexVal * mods.proc_mult * aa_proc;
    } else if (cid !== "1581" && reactionKind === "vortex" && vortexProfile?.vortexActive) {
      if (nonWindVortexSplit) {
        pAnom = (sp.anom || 0) * (1.0 - NON_WIND_VORTEX_ANOM_SHARE) * anomVal * mods.proc_mult * aa_proc;
        pVortex = (sp.anom || 0) * NON_WIND_VORTEX_ANOM_SHARE * disVal * mods.proc_mult * aa_proc;
      } else {
        pAnom = (sp.anom || 0) * anomVal * mods.proc_mult * aa_proc;
        pVortex = (sp.disorder || 0) * disVal * mods.proc_mult * aa_proc;
      }
    } else {
      pAnom = (sp.anom || 0) * anomVal * mods.proc_mult * aa_proc;
      pDis = (sp.disorder || 0) * disVal * mods.proc_mult * aa_proc;
    }
    const pAb = (sp.abloom || 0) * abVal * mods.proc_mult * aa_proc;

    rawDmg = pDirect + pAnom + pVortex + pDis + pAb;
    subParts.direct = pDirect;
    if (pAnom > 0) subParts[cid === "1581" ? "luminize" : "anom"] = pAnom;
    if (pVortex > 0) subParts.vortex = pVortex;
    if (pDis > 0) subParts.disorder = pDis;
    if (pAb > 0) subParts.abloom = pAb;

    const uBar = charAnomInfo?.primaryUnderlayBar ?? null;
    const anomTelemetry: SlotAnomalyTelemetry = {
      bar: ownBar,
      barZh: ownReal.spec.zhName,
      kind: ownReal.spec.kind,
      baseAnomMvPct: Math.round(ownReal.spec.baseTotalMv * 100),
      realizedAnomMvPct: Math.round(ownReal.realizedAnomMv * 100),
      anomRealizationMult: ownReal.anomRealizationMult,
      overwriteLossPct: ownReal.overwriteLossPct,
      underlayBar: uBar,
      underlayBarZh: uBar ? ANOMALY_BAR_SPECS[uBar].zhName : ownReal.spec.zhName,
      effRemSec: Number(effDisSec.toFixed(1)),
      disorderMvPct: Math.round((charAnomInfo?.underlayDisorderMv ?? 11.5) * 100),
      disorderScaleMult: disDurM,
      icdClampMult: ctx.anomCtx?.icdClampMult ?? 1.0,
      snapshotPurity: charAnomInfo?.snapshotPurity ?? 1.0,
      dilutionMult,
      dilutedBy: charAnomInfo?.dilutedBy ?? null,
      reactionKind,
      anomalyTaxMult: avgTaxMult,
      abloomUnderlayBar: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomUnderlayBar ?? ownBar) : null,
      abloomUnderlayZh: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomUnderlayZh ?? ownReal.spec.zhName) : undefined,
      abloomSourceName: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomSourceName ?? ch.n) : undefined,
      abloomScaleMult: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomScaleMult ?? 1.0) : undefined,
      abloomInheritsJaneCrit: (sp.abloom || 0) > 0 ? Boolean(charAnomInfo?.abloomInheritsJaneCrit) : false,
      vortexUnderlayBar: vortexProfile?.vortexActive ? (vUnder?.underlayBar ?? ownBar) : null,
      vortexUnderlayZh: vortexProfile?.vortexActive ? (vUnder?.underlayBarZh ?? ownReal.spec.zhName) : undefined,
      vortexMvPct: vortexProfile?.vortexActive ? Math.round(vortexProfile.effectiveVortexMv * 100) : undefined,
      vortexInheritsJaneCrit: Boolean(
        vortexProfile?.vortexActive && ((vUnder?.underlayJaneCritMult ?? 1.0) > 1.02 || (isPhysBar && janeAssaultCritM > 1.02))
      ),
      luminizeUnderlayBar: cid === "1581" ? (lumCtx?.storedUnderlayBar ?? null) : null,
      luminizeUnderlayZh:
        cid === "1581" && lumCtx?.storedUnderlayBar
          ? `${lumCtx.storedUnderlaySourceName ? `${lumCtx.storedUnderlaySourceName}·` : ""}${ANOMALY_BAR_SPECS[lumCtx.storedUnderlayBar].zhName}`
          : undefined,
      luminizeRefringeMult: cid === "1581" ? (lumProfile?.refringeMult ?? lumCtx?.refringeMult ?? 1.0) : undefined,
      luminizeResIgn: cid === "1581" ? (lumProfile?.luminizeResIgn ?? (m >= 1 ? 0.50 : 0)) : undefined,
      luminizeDefIgn: cid === "1581" ? (lumProfile?.luminizeDefIgn ?? (m >= 2 ? 0.15 : 0)) : undefined,
      isGenesisFlare: ownBar === "GenesisFlare"
    };

    let settlementTelemetry: any = undefined;
    if (cid === "1581") {
      settlementTelemetry = {
        kind: "luminize",
        underlayBar: lumCtx?.storedUnderlayBar ?? null,
        underlayBarZh: lumCtx?.storedUnderlayBar ? ANOMALY_BAR_SPECS[lumCtx.storedUnderlayBar].zhName : "无队友折光",
        underlaySourceName: lumCtx?.storedUnderlaySourceName || "",
        storedUnderlayAvgMvPct: Math.round((lumCtx?.storedUnderlayAvgMv || 0) * 100),
        refringeMult: lumProfile?.refringeMult ?? lumCtx?.refringeMult ?? 1.0,
        luminizeApMult: lumProfile?.luminizeApMult ?? lumCtx?.luminizeApMult ?? 1.0,
        luminizeResIgn: lumProfile?.luminizeResIgn ?? (m >= 1 ? 0.50 : 0),
        luminizeDefIgn: lumProfile?.luminizeDefIgn ?? (m >= 2 ? 0.15 : 0),
        m4LuminizeMult: lumProfile?.m4LuminizeMult ?? (m >= 4 ? 1.12 : 1.0),
        cadenceFactor: lumProfile?.cadenceFactor ?? lumCtx?.refringeCadenceFactor ?? 1.0,
        luminizeResM: lumProfile?.luminizeResM ?? resM,
        luminizeDefM: lumProfile?.luminizeDefM ?? anomDefM
      };
    } else if (vortexProfile?.vortexActive && pVortex > 0) {
      settlementTelemetry = {
        kind: "vortex",
        underlayBar: vUnder?.underlayBar ?? ownBar,
        underlayBarZh: vUnder?.underlayBarZh ?? ownReal.spec.zhName,
        underlaySourceName: vUnder?.underlaySourceName ?? ch.n,
        vortexMvPct: Math.round(vortexProfile.effectiveVortexMv * 100),
        vortexScaleMult: vortexProfile.vortexMvScale,
        vortexTotalAnomZone: vortexProfile.vortexTotalAnomZone,
        vortexResIgnore: vortexProfile.vortexResIgnore,
        windbiteAvgMvPct: Math.round(vortexProfile.windbiteAvgMvBonus * 100),
        vortexInheritsJaneCrit: Boolean(anomTelemetry.vortexInheritsJaneCrit),
        windsweptShareOfAnom: vortexProfile.windsweptShareOfAnom,
        vortexShareOfAnom: vortexProfile.vortexShareOfAnom,
        vortexResM: vortexSettleRes?.vortexResM ?? resM,
        vortexDefM: vortexSettleRes?.vortexDefM ?? ownAnomDefM
      };
    }

    breakdown = {
      formulaType: cid === "1581" ? "异常·流明耀化" : (cid === "1561" ? "异常·风化涡流异放" : (cid === "1651" ? "异常·极性紊乱特化" : "异常·紊乱/异放混合")),
      baseLabel: "局内攻击", baseVal: combat_atk, combat_atk, c_ap, combat_am, init_er, eff_er,
      critM, anomCrit, disorderCrit, refringeM, dmgM: cid === "1561" ? windsweptAnomDmgM : anomDmgM, disDmgM, directDmgM, defM: anomDefM, abDefM, resM, stunMult, sShare,
      c_cr, c_cd, totalPen, rawTotalPen, shred: Math.min(1, baseShred), enemyElemRes, effDisSec, directDmgMult,
      anomDmgZone, disorderDmgZone, anomTelemetry, subParts, settlementTelemetry,
      _lumProfile: lumProfile,
      _vortexProfile: vortexProfile,
      _vortexVal: vortexVal,
      _vortexSettleRes: vortexSettleRes,
      _windsweptResM: windsweptResM,
      _nonWindVortexSplit: nonWindVortexSplit
    };
  } else {
    let critM = calcCritMult(c_cr, c_cd, false, cdResM, cdSub, cdSubUp);
    if (cid === "1481" && aaActive) {
      const exSh = sh.ex || 0;
      critM = (1 - exSh) * critM + exSh * calcCritMult(c_cr, c_cd + 0.50, false, cdResM, cdSub, cdSubUp);
    }
    const defM = evalDirectDefMult();
    const resM = evalResMult(((sh.chain || 0) + (sh.ult || 0)) * eff.res_ign_cu);
    const dmgM = calcDirectDmgMult(universalDmgBonus, skillCatWeighted, directDmgMult, dmgTakenMult);
    const baseDirectStat = cid === "1661" ? (combat_atk * 0.30 + combat_hp * 0.115) : combat_atk;
    rawDmg = baseDirectStat * critM * dmgM * defM * resM * stunMult * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    if (cid === "1301" || cid === "1521") rawDmg *= Math.pow(Math.min(4.0, Math.max(1.8, eff_er)) / 2.6, 0.14);
    if (cid === "1031") rawDmg *= Math.pow(Math.min(4.8, Math.max(1.4, eff_er)) / 2.80, 0.28);
    if (eff.cannon_proc_bonus > 0) rawDmg *= (1 + eff.cannon_proc_bonus);
    // Big Cylinder (13112): guaranteed-CRIT 600%~960% DEF additional DMG proc (scales properly with CD/DMG%/DEF/RES/Stun!) (#8 H5)
    if (w.id === "13112" && eff.big_cylinder_mult > 0) {
      rawDmg += combat_def * 0.22 * eff.big_cylinder_mult * calcCritMult(1.0, c_cd, false, cdResM, cdSub, cdSubUp) * dmgM * defM * resM * stunMult * mods.proc_mult * aa_proc;
    }
    subParts.direct = rawDmg;

    let settlementTelemetry: any = null;
    if (cid === "1291") {
      // Hugo (1291) Totalize ("决算"): 100% executed INSIDE Stun window (inStunVal), dynamic remaining-stun MV (#8 M2)
      const hugoRemSec = ctx.qaSwap?.hugoTotalizeRemSec ?? Math.max(1.0, (env.stunDurationBase ?? 12.0) - 3.3);
      const hugoMvPct = calcHugoTotalizeMvPct(hugoRemSec);
      const hugoTotScale = hugoMvPct / REF_HUGO_TOTALIZE_MV_PCT;
      const totShare = m >= 2 ? 0.68 : 0.62;
      const inStunBoost = stunMult > 1e-6 ? inStunVal / stunMult : 1.0;
      const pDirect = rawDmg * (1.0 - totShare);
      const pTotalize = rawDmg * totShare * hugoTotScale * inStunBoost;
      rawDmg = pDirect + pTotalize;
      subParts.direct = pDirect;
      subParts.totalize = pTotalize;
      settlementTelemetry = {
        kind: "totalize",
        remSec: Number(hugoRemSec.toFixed(2)),
        mvPct: Math.round(hugoMvPct),
        scaleMult: hugoTotScale,
        dazeRefundPct: Math.round(calcHugoTotalizeDazeRefundRatio(hugoRemSec) * 100),
        doubleTotalizeM2: m >= 2
      };
    } else if (cid === "1111" && aaActive) {
      // Anton (1111) AA: Every 4 CRIT hits during Burst Mode against a Shocked enemy triggers 45% original Shock settlement
      const shockSnap = ctx.anomCtx?.shockSnapshot;
      const shockUptime = shockSnap?.shockUptime ?? (ctx.elecAnomCov || 0.35);
      const shockAtk = shockSnap?.shockAtk ?? combat_atk;
      const shockAp = shockSnap?.shockAp ?? c_ap;
      const critTriggerRate = Math.min(1.0, Math.max(0.15, c_cr));
      const shockDmgM = calcAnomDmgMult(shockSnap?.shockDmgBonus ?? universalDmgBonus, anomDmgZone, dmgTakenMult);
      const shockDefM = shockSnap?.shockDefM ?? defM;
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const shockProcDmg = shockAtk * (shockAp / 100) * anomLvMult * shockDmgM * shockDefM * resM * stunMult * phxCritM * anomTakenM * shockUptime * critTriggerRate * 0.18;
      rawDmg += shockProcDmg;
      subParts.shock_proc = shockProcDmg;
      settlementTelemetry = {
        kind: "shock_proc",
        shockUptime,
        shockAtk: Math.round(shockAtk),
        shockAp: Math.round(shockAp),
        shockSourceName: shockSnap?.shockSourceName || ch.n,
        critTriggerRate
      };
    } else if (cid === "1031") {
      // Nicole (1031) Corruption + Disorder hybrid using clean multiplicative zones & rate-vs-ICD (#8 M4)
      const freeResShred = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
      const buildupResMult = calcBuildupResMult(enemyElemRes, freeResShred + (tb.buildup_res_shred || 0));
      const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
      const buildupRate = eff.buildup + tb.buildup + (stage.buildup || 0) + bbBuildup;
      const erCastFactor = Math.pow(Math.min(4.8, Math.max(1.4, eff_er)) / 2.80, 0.22);
      const amFactor = calcAnomalyRateFactor(combat_am, buildupRate, buildupResMult, Math.max(0.5, Number(env.anomThresholdScale) || 1.0), 1.0) * erCastFactor;
      const nicAnomDmgM = calcAnomDmgMult(universalDmgBonus, anomDmgZone, dmgTakenMult);
      const nicDisDmgM = calcDisorderDmgMult(universalDmgBonus, disorderDmgZone, dmgTakenMult);
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const hasAnomMate = ctx.anomCount >= 1 || ctx.freedomBluesElems.size >= 1;
      const disRate = !ctx.canDisorder ? 0 : (hasAnomMate ? 0.28 : 0.04);
      const corrDmg = combat_atk * (c_ap / 100) * anomLvMult * defM * resM * stunMult * phxCritM * amFactor * (0.14 * nicAnomDmgM + disRate * nicDisDmgM * disorderRoomM) * anomTakenM;
      rawDmg += corrDmg;
      subParts.corruption = corrDmg;
    }
    breakdown = {
      formulaType: cid === "1291"
        ? "强攻·失衡决算瞬结"
        : cid === "1111" && aaActive
        ? "直伤+45%感电额外结算"
        : cid === "1031"
        ? ((ctx.canDisorder && (ctx.anomCount >= 1 || ctx.freedomBluesElems.size >= 1)) ? "直伤+侵蚀紊乱双修" : "直伤+以太侵蚀")
        : (cid === "1661" ? "直伤·生命余震双暴" : "直伤·双暴乘区"),
      baseLabel: cid === "1661" ? "生命/攻击折算" : "局内攻击", baseVal: baseDirectStat, combat_atk, combat_hp, c_ap, combat_am, init_er, eff_er,
      critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd, totalPen, rawTotalPen, shred: Math.min(1, baseShred), enemyElemRes, directDmgMult, subParts,
      ...(settlementTelemetry ? { settlementTelemetry } : {})
    };
  }

  const mvMult = (ch.mvScale || 1.0) * (ctx.slotMvMult?.[cid] ?? 1.0) * tb.extra_mult;
  rawDmg *= mvMult;
  for (const k of Object.keys(subParts)) subParts[k] *= mvMult;
  breakdown.mvScale = mvMult;
  breakdown.shares = sh;
  breakdown.baseDmgBonus = universalDmgBonus;
  breakdown.baseShred = baseShred;
  breakdown.totalResIgn = totalResIgn;
  breakdown.defLvFactor = defLvFactor;
  breakdown.miasmaMult = dmgTakenMult;
  breakdown.miasma = miasma;
  breakdown.anomTakenMult = anomTakenM;
  breakdown.critDmgResMult = cdResM;
  breakdown.critDmgSub = cdSub;
  breakdown.critDmgSubUptime = cdSubUp;
  breakdown.abloomRoomMult = abloomRoomM;
  breakdown.disorderRoomMult = disorderRoomM;
  breakdown.inStunVal = inStunVal;
  breakdown.outStunVal = outStunVal;
  breakdown.s_pen_flat = s_pen_flat;
  breakdown.catSpecBonus = catSpecBonus;
  breakdown.dmgZones = {
    universalDmgBonus,
    skillCatDmgBonus: anomSplit ? 0 : skillCatWeighted,
    anomDmgZone,
    disorderDmgZone,
    abloomDmgZone: activeAbloomZone,
    sheerDmgZone: activeSheerZone,
    sharpDmgZone: activeSharpZone,
    directDmgMult,
    dmgTakenMult
  };

  const wsLedger = (eff as any).subStatInit || eff;
  const isLegacyPrebakedPanel = st.buildMode === "panel" && Boolean(slotCfg?.panel?.includesEnterCombat);
  const sheetCrLedger = st.outSheet?.cr ?? init_cr;
  const sheetCdLedger = st.outSheet?.cd ?? init_cd;
  const wepPassiveInitCr = isLegacyPrebakedPanel
    ? 0
    : Math.max(0, (eff.init_cr || 0) - (wsLedger.init_cr || 0) - (mods.init_cr || 0));
  const selfEnterInitCr = init_cr - sheetCrLedger - wepPassiveInitCr;
  const wepPassiveInitCd = isLegacyPrebakedPanel
    ? 0
    : Math.max(0, (eff.init_cd || 0) - (wsLedger.init_cd || 0) - (mods.init_cd || 0));
  const selfEnterInitCd = init_cd - sheetCdLedger - wepPassiveInitCd;

  // Structured Multiplier Source Ledger (reconciles cleanly across Direct, Rupture, Armorer, Anomaly! #8 L1)
  const ledgerSkillCat = anomSplit ? 0 : skillCatWeighted;
  const ledgerIndepMult =
    wt === "Rupture"
      ? (breakdown.sheerIndepM || 1) * directDmgMult
      : wt === "Armorer"
      ? (breakdown.sharpIndepM || 1) * directDmgMult
      : anomSplit
      ? (1.0 + anomDmgZone)
      : directDmgMult;

  const effBuShredWeighted = ((sh.basic || 0) + (sh.ult || 0)) * (eff.def_ign_bu || 0);
  const effAsShredWeighted = asShare * asDefIgnAmt;
  const effCuResWeighted = ((sh.chain || 0) + (sh.ult || 0)) * (eff.res_ign_cu || 0);

  breakdown.ledger = {
    base: {
      label: breakdown.baseLabel,
      outCombatVal:
        wt === "Armorer"
          ? init_def
          : wt === "Rupture"
          ? calcSheerForce(init_hp, init_atk, 0)
          : cid === "1661"
          ? init_atk * 0.30 + init_hp * 0.115
          : init_atk,
      initHp: init_hp,
      initAtk: init_atk,
      initDef: init_def,
      selfPct: wt === "Armorer" ? 0 : (prof.self_catk || 0) * coreBuffScale + aa_catk,
      setPct: wt === "Armorer" ? 0 : f4.c_atk,
      wepPct: wt === "Armorer" ? eff.c_def : (wt === "Rupture" ? (eff.c_hp_pct || 0) : eff.c_atk),
      teamPct: wt === "Armorer" ? tb.def_pct : (wt === "Rupture" ? tb.hp_pct : tb.atk_pct),
      stagePct: wt === "Armorer" ? (stage.def_pct || 0) : (wt === "Rupture" ? (stage.hp_pct || 0) : (stage.atk_pct || 0)),
      selfFlat: wt === "Armorer" ? 250.0 * coreBuffScale : (wt === "Rupture" ? (prof.self_sheer_flat || 0) * coreBuffScale + eff.c_sheer : (c_atk_flat - tb.atk_flat)),
      teamFlat: wt === "Armorer" ? tb.def_flat : (wt === "Rupture" ? tb.sheer : tb.atk_flat),
      finalVal: breakdown.baseVal
    },
    crit: {
      isArmorer: wt === "Armorer",
      initCr: sheetCrLedger,
      selfCr: (prof.self_cr || 0) * coreBuffScale + aa_cr + selfEnterInitCr,
      setCr: f4.c_cr,
      wepCr: eff.c_cr + wepPassiveInitCr,
      teamCr: tb.cr,
      stageCr: stage.cr || 0,
      totalCr: c_cr,
      initCd: wt === "Armorer" ? (ch.scd || 0) : sheetCdLedger,
      selfCd: wt === "Armorer" ? (prof.self_lac_dmg || 0) * coreBuffScale + aa_lac : (prof.self_cd || 0) * coreBuffScale + aa_cd + normaCoreCd + selfEnterInitCd,
      setCd: wt === "Armorer" ? 0 : f4.c_cd,
      wepCd: wt === "Armorer" ? 0 : eff.c_cd + wepPassiveInitCd,
      teamCd: wt === "Armorer" ? tb.lac_dmg : tb.cd,
      stageCd: wt === "Armorer" ? (stage.lac_dmg || 0) : (stage.cd || 0),
      totalCd: breakdown.c_cd,
      mult: breakdown.critM
    },
    dmg: {
      disc5Elem: m_elem,
      set2pc: d2a.dmg_elem + d2b.dmg_elem,
      set4pc: f4.dmg_elem + f4.dmg_all,
      selfAndAA: (prof.self_dmg || 0) * coreBuffScale + (prof.self_elem || 0) * coreBuffScale + aa_dmg + burn_pot_dmg + vel_pot_dmg,
      wep: eff.dmg_all + bloodmarrowDmg,
      team: tb.dmg,
      stage: stage.dmg || 0,
      skillCatWeighted: ledgerSkillCat,
      anomDmgZone: anomSplit ? anomDmgZone : 0,
      disorderDmgZone: anomSplit ? disorderDmgZone : 0,
      indepMult: ledgerIndepMult,
      miasmaMult: dmgTakenMult,
      totalMult: breakdown.dmgM
    },
    def: {
      isRupture: wt === "Rupture",
      enemyDef: safeEnemyDef,
      miasmaDefBonus: miasma.uptime > 0 ? miasma.defBonus * miasma.uptime : 0,
      defLvFactor,
      selfAndWepIgn: (prof.self_def_ign || 0) * coreBuffScale + cissia_def_ign + eff.def_ign + (f4.def_ign || 0) + effBuShredWeighted,
      teamShred: tb.def_shred + effAsShredWeighted,
      stageShred: stage.def_shred || 0,
      totalShred: wt === "Rupture" ? 1.0 : Math.min(1.0 + miasma.defBonus, baseShred + effBuShredWeighted + effAsShredWeighted),
      initPen: init_pen,
      combatPen: combat_pen_add,
      teamPen: tb.pen,
      totalPen,
      penFlat: s_pen_flat,
      mult: breakdown.defM
    },
    res: {
      enemyElemRes,
      selfAndAAIgn: (prof.self_res_ign || 0) * coreBuffScale + aa_res_ign,
      wepIgn: eff.res_ign + effCuResWeighted,
      teamShred: tb.res_shred,
      stageShred: stage.res_shred || 0,
      totalIgn: totalResIgn + effCuResWeighted,
      mult: breakdown.resM
    },
    stun: {
      baseStunMult: safeStunMultBase,
      selfAdd: prof.self_stun_mult_add || 0,
      teamAdd: tb.stun_mult,
      stageAdd: stage.stun_mult || 0,
      allTimeVuln: tb.stun_mult_alltime,
      sShare,
      inStunVal,
      outStunVal,
      mult: stunMult
    },
    extra: {
      skillLvMult: mods.skill_lv_mult,
      procMult: mods.proc_mult,
      aaProc: aa_proc,
      swapActionMult: ctx.qaSwap?.slotActionMult?.[memberIdx] ?? 1.0,
      mvScale: mvMult
    }
  };

  // Weighted per-skill-category contribution breakdown (zero double-counting!)
  const catKeys = ["basic", "dash", "ex", "chain", "ult", "aftershock", "maim"];
  const catWeightsRaw = catKeys.map((ck) => {
    const baseSh = Math.max(0, Number(sh[ck]) || 0);
    if (baseSh <= 0) return { key: ck, share: 0, effBonus: 0, w: 0 };
    const spec = Number((catSpecBonus as any)[ck] || 0);
    const dmgRatio = (1.0 + universalDmgBonus + spec) / Math.max(0.5, 1.0 + universalDmgBonus + skillCatWeighted);
    return { key: ck, share: baseSh, effBonus: spec, w: baseSh * dmgRatio };
  });
  const catWSum = catWeightsRaw.reduce((s, x) => s + x.w, 0) || 1;
  breakdown.catDmgShares = catWeightsRaw
    .filter((x) => x.share > 0.005)
    .map((x) => ({
      key: x.key,
      mvShare: x.share,
      dmgShare: x.w / catWSum,
      estDmg: rawDmg * (x.w / catWSum),
      specDmgBonus: x.effBonus
    }));

  return { rawDmg, breakdown, st, effectiveTb };
}

export interface CritRollRequirement {
  targetCombatCr: number;
  targetLabel: string;
  targetOutCr: number;
  inCombatBonusCr: number;
  curOutCr: number;
  curCombatCr: number;
  curEvalCr: number;
  isArmorer: boolean;
  isPanelMode: boolean;
  subCap: number;
  rollBudget: number;
  curCrRolls: number;
  curCdRolls: number;
  zeroSubOutCr: number;
  gapFromZero: number;
  pureCrRolls: number;
  cappedCrRolls: number;
  extraCdRolls: number;
  totalNeedRolls: number;
  remRollsFromCur: number;
  remCrRollsFromCur: number;
  remCdRollsFromCur: number;
  overflowCr: number;
  reached: boolean;
  exceedsCap: boolean;
  exceedsBudget: boolean;
  woodpeckerTotalRolls: number | null;
  woodpeckerPureCrRolls: number | null;
}

/**
 * Computes exact out-of-combat CRIT Rate target and substat roll requirement
 * (including Armorer CD×0.35→CR conversion and single-stat roll cap awareness)
 * for any Crit/Rupture/Armorer/Crit-Stun agent.
 */
export function computeCritRollRequirement(sr: any, sl: any, env: any): CritRollRequirement | null {
  if (!sr?.ch || !sr?.st || !sr?.bd) return null;
  const ch = sr.ch;
  const st = sr.st;
  const bd = sr.bd;
  const cid = ch.id;
  const wt = ch.wt;
  const fp = sr.fourPc || st.fourPc || "";
  const isArmorer = wt === "Armorer";

  let targetCombatCr = 0;
  let targetLabel = "";
  let evalMode: "combat" | "init" | "selfInit" = "combat";

  if (isArmorer) {
    targetCombatCr = 2.0;
    targetLabel = "200%满暴";
  } else if (wt === "Attack" || wt === "Rupture" || cid === "1091") {
    targetCombatCr = 1.0;
    targetLabel = "100%满暴";
  } else if (cid === "1621" || cid === "1571" || cid === "1481") {
    targetCombatCr = 1.0;
    targetLabel = cid === "1621" ? "100%满拐" : cid === "1571" ? "100%满暴伤" : "100%满冲击";
    evalMode = "init";
  } else if (cid === "1361") {
    targetCombatCr = 0.90;
    targetLabel = "90%满失衡";
    evalMode = "selfInit";
  } else if (wt === "Stun" && (fp === "山大王" || fp === "赤翼")) {
    targetCombatCr = 0.50;
    targetLabel = "50%套装线";
    evalMode = "selfInit";
  } else {
    return null;
  }

  const coreBuffScale = st.coreBuffScale ?? 1.0;
  const curOutCr = st.outSheet?.cr ?? st.init_cr ?? 0;
  const curCombatCr = bd.c_cr ?? curOutCr;
  const curEvalCr =
    evalMode === "init"
      ? st.init_cr
      : evalMode === "selfInit"
      ? st.init_cr + (ch.prof?.self_cr || 0) * coreBuffScale + (st.eff?.c_cr || 0)
      : curCombatCr;
  const inCombatBonusCr = curEvalCr - curOutCr;
  const targetOutCr = Math.max(0, targetCombatCr - inCombatBonusCr);

  const subCap = Math.max(4, Math.min(36, Math.round(sl?.subRollCap ?? env?.subRollCap ?? 18)));
  const rollBudget = Math.max(0, Math.min(45, Math.round(sl?.rolls ?? env?.rollBudget ?? 28)));
  const isPanelMode = st.buildMode === "panel";
  const effD4 = isPanelMode ? "ELEM" : (st.d4 || sl?.d4 || "CR");
  const effD5 = isPanelMode ? "ELEM" : (st.d5 || sl?.d5 || "ELEM");
  const effD6 = isPanelMode ? "ATK%" : (st.d6 || sl?.d6 || "ATK%");
  const crCap = isPanelMode ? subCap : getPerStatRollCap("CR", effD4, effD5, effD6, subCap, true);
  const cdCap = isPanelMode ? subCap : getPerStatRollCap("CD", effD4, effD5, effD6, subCap, true);
  const sub = st.sub || {};
  const curCrRolls = isPanelMode ? 0 : Math.max(0, Number(sub.CR) || 0);
  const curCdRolls = isPanelMode ? 0 : Math.max(0, Number(sub.CD) || 0);
  const crPerRoll = 0.024;
  const cdToCrPerRoll = isArmorer ? 0.048 * 0.35 * coreBuffScale : 0;

  const curSubCrContrib = isPanelMode ? 0 : curCrRolls * crPerRoll + curCdRolls * cdToCrPerRoll;
  const zeroSubOutCr = isPanelMode ? curOutCr : Math.max(0, curOutCr - curSubCrContrib);
  const gapFromZero = Math.max(0, targetOutCr - zeroSubOutCr);
  const pureCrRolls = gapFromZero > 1e-5 ? Math.ceil((gapFromZero - 1e-6) / crPerRoll) : 0;

  let cappedCrRolls = pureCrRolls;
  let extraCdRolls = 0;
  if (isArmorer && pureCrRolls > crCap && cdToCrPerRoll > 1e-6) {
    cappedCrRolls = crCap;
    const remAfterCap = Math.max(0, gapFromZero - cappedCrRolls * crPerRoll);
    extraCdRolls = remAfterCap > 1e-5 ? Math.ceil((remAfterCap - 1e-6) / cdToCrPerRoll) : 0;
  }
  const totalNeedRolls = cappedCrRolls + extraCdRolls;

  const curGapCr = Math.max(0, targetCombatCr - curEvalCr);
  let remCrRollsFromCur = 0;
  let remCdRollsFromCur = 0;
  if (curGapCr > 0.0005) {
    if (isPanelMode) {
      remCrRollsFromCur = Math.ceil((curGapCr - 1e-6) / crPerRoll);
    } else if (isArmorer && cdToCrPerRoll > 1e-6) {
      const availCrSlots = Math.max(0, crCap - Math.floor(curCrRolls));
      const pureRemCr = Math.ceil((curGapCr - 1e-6) / crPerRoll);
      remCrRollsFromCur = Math.min(availCrSlots, pureRemCr);
      const remAfterCr = Math.max(0, curGapCr - remCrRollsFromCur * crPerRoll);
      remCdRollsFromCur = remAfterCr > 0.0005 ? Math.ceil((remAfterCr - 1e-6) / cdToCrPerRoll) : 0;
    } else {
      remCrRollsFromCur = Math.ceil((curGapCr - 1e-6) / crPerRoll);
    }
  }
  const remRollsFromCur = remCrRollsFromCur + remCdRollsFromCur;
  const overflowCr = Math.max(0, curEvalCr - targetCombatCr);
  const reached = curEvalCr >= targetCombatCr - 0.0005;

  let woodpeckerTotalRolls: number | null = null;
  let woodpeckerPureCrRolls: number | null = null;
  if (isArmorer && !isPanelMode && fp !== "啄木" && fp !== "无" && (sr.twoPc || st.twoPc) !== "啄木") {
    const cur2pcCr = (st.d2b?.init_cr || 0) + (st.d2b?.init_cd || 0) * 0.35 * coreBuffScale;
    const gainFromWp = Math.max(0, 0.08 - cur2pcCr);
    if (gainFromWp > 0.001) {
      const wpGap = Math.max(0, gapFromZero - gainFromWp);
      const wpPure = wpGap > 1e-5 ? Math.ceil((wpGap - 1e-6) / crPerRoll) : 0;
      const wpCapped = Math.min(crCap, wpPure);
      const wpRem = Math.max(0, wpGap - wpCapped * crPerRoll);
      const wpCd = wpRem > 1e-5 && cdToCrPerRoll > 1e-6 ? Math.ceil((wpRem - 1e-6) / cdToCrPerRoll) : 0;
      woodpeckerPureCrRolls = wpPure;
      woodpeckerTotalRolls = wpCapped + wpCd;
    }
  }

  return {
    targetCombatCr,
    targetLabel,
    targetOutCr,
    inCombatBonusCr,
    curOutCr,
    curCombatCr,
    curEvalCr,
    isArmorer,
    isPanelMode,
    subCap: crCap,
    rollBudget,
    curCrRolls,
    curCdRolls,
    zeroSubOutCr,
    gapFromZero,
    pureCrRolls,
    cappedCrRolls,
    extraCdRolls,
    totalNeedRolls,
    remRollsFromCur,
    remCrRollsFromCur,
    remCdRollsFromCur,
    overflowCr,
    reached,
    exceedsCap: isArmorer ? extraCdRolls > cdCap : pureCrRolls > crCap,
    exceedsBudget: totalNeedRolls > rollBudget,
    woodpeckerTotalRolls,
    woodpeckerPureCrRolls
  };
}

// ============================================================================
// Disc Candidate Search, Substat Allocations & Auto Rotation Weights
// ============================================================================

export function getDiscCandidates(ch) {
  const wt = ch.wt, cid = ch.id;
  if (wt === "Armorer") return [["CR","DEF%"], ["ELEM","PEN","DEF%"], ["DEF%"]];
  if (wt === "Rupture") return [["CR","CD","HP%"], ["ELEM","HP%"], ["HP%"]];
  if (cid === "1091") return [["CR","CD","AP"], ["ELEM","PEN","ATK%"], ["ATK%","AM"]];
  if (ch.prof?.anom_split && wt !== "Support" && wt !== "Defense" && wt !== "Stun") {
    return [cid === "1581" ? ["AP","ATK%"] : ["AP"], ["ELEM","PEN","ATK%"], (cid === "1561" || cid === "1651") ? ["ER","AM","ATK%"] : (cid === "1581" ? ["AM","ATK%","ER"] : ["AM","ATK%"])];
  }
  if (wt === "Support" || wt === "Defense") {
    if (cid === "1661") return [["HP%","CR"], ["HP%","ELEM"], ["HP%","IMP","ER"]];
    if (cid === "1451" || cid === "1341") return [["HP%","CR"], ["HP%","ELEM"], ["HP%","ER"]];
    if (cid === "1411") return [["ATK%","AP"], ["ATK%","ELEM"], ["AM","ER","ATK%"]];
    if (cid === "1211") return [["CR","ATK%"], ["PEN"], ["ER"]];
    if (cid === "1031") return [["CR","CD","AP","ATK%"], ["ELEM","PEN","ATK%"], ["ER","AM"]];
    if (cid === "1131" || cid === "1151") return [["CR","CD","ATK%"], ["ELEM","ATK%"], ["ER","ATK%"]];
    if (["1311","1491","1421"].includes(cid)) return [["ATK%","CR"], ["ATK%","ELEM"], ["ER","ATK%"]];
    if (cid === "1071") return [["CR","ATK%"], ["ELEM","ATK%"], ["IMP","ER"]];
    if (cid === "1121") return [["CR","DEF%","ATK%"], ["ELEM","DEF%"], ["DEF%","ER"]];
    return [["CR","ATK%"], ["ELEM","ATK%"], ["ER"]];
  }
  if (wt === "Stun") {
    if (cid === "1511") return [["AP","CR"], ["ELEM","ATK%"], ["AM","IMP"]];
    if (cid === "1621") return [["CR"], ["ELEM","PEN"], ["ER","IMP"]];
    if (cid === "1391") return [["CR","ATK%"], ["ATK%","ELEM"], ["IMP","ATK%"]];
    return [["CR","CD"], ["ELEM","PEN","ATK%"], ["IMP","ER"]];
  }
  return [["CR","CD","ATK%"], ["ELEM","PEN","ATK%"], (cid === "1301" || cid === "1521") ? ["ER","ATK%"] : ["ATK%"]];
}

const _SUB_ALLOC_CACHE = new Map<string, Array<Record<string, number>>>();

export function getSubAllocs(ch, rollBudget = 28, maxSingleCap = 18) {
  const b = Math.max(0, Math.min(45, Math.round(rollBudget)));
  const cap = Math.max(4, Math.min(36, Math.round(maxSingleCap || 18)));
  const cacheKey = `${ch.id}|${ch.wt}|${ch.prof?.anom_split ? 1 : 0}|${b}|${cap}`;
  const cached = _SUB_ALLOC_CACHE.get(cacheKey);
  if (cached) return cached;
  const half = Math.min(cap, Math.max(4, Math.ceil(b * 0.52)));
  const highCap = Math.min(cap, Math.max(half, Math.ceil(b * 0.65)));
  const out = [];
  if (ch.wt === "Armorer") {
    // Armorer prioritizes CR up to single-stat cap before CD (0.35x CR conversion) and fills remainder with DEF%
    const maxCr = Math.min(cap, b);
    const seedList = [
      { CR: maxCr, CD: 0, "DEF%": Math.max(0, b - maxCr) },
      { CR: maxCr, CD: Math.min(cap, Math.max(0, Math.min(4, b - maxCr))), "DEF%": Math.max(0, b - maxCr - Math.min(4, Math.max(0, b - maxCr))) },
      { CR: Math.min(cap, Math.max(0, maxCr - 4)), CD: 0, "DEF%": Math.min(cap, b - Math.min(cap, Math.max(0, maxCr - 4))) },
      { CR: maxCr, CD: Math.min(cap, Math.max(0, Math.min(8, b - maxCr))), "DEF%": Math.max(0, b - maxCr - Math.min(8, Math.max(0, b - maxCr))) }
    ];
    const seen = new Set<string>();
    for (const s of seedList) {
      if ((s["DEF%"] || 0) > cap) continue;
      const k = `${s.CR},${s.CD},${s["DEF%"]}`;
      if (!seen.has(k)) { seen.add(k); out.push(s); }
    }
    for (let cr = maxCr; cr >= 0; cr -= 3) for (let cd = 0; cd <= Math.min(cap, b - cr); cd += 3) {
      const d = b - cr - cd;
      if (d >= 0 && d <= cap) {
        const k = `${cr},${cd},${d}`;
        if (!seen.has(k)) { seen.add(k); out.push({ CR: cr, CD: cd, "DEF%": d }); }
      }
    }
  } else if (ch.wt === "Rupture") {
    // Place 5 diverse CR/CD/HP% corners first so fastMode accurately scores [4]CR vs [4]CD vs [4]HP% & high-CR sets
    const crHeavy = Math.min(cap, Math.round(b * 0.60));
    const cdHeavy = Math.min(cap, Math.round(b * 0.60));
    const bal = Math.min(cap, Math.floor(b * 0.43));
    const lowCrCd = Math.min(cap, Math.round(b * 0.58));
    const lowCrHp = Math.min(cap, Math.max(0, b - 1 - lowCrCd));
    const corners = [
      { CR: Math.min(cap, b - cdHeavy), CD: cdHeavy, "HP%": Math.max(0, b - cdHeavy - Math.min(cap, b - cdHeavy)) },
      { CR: crHeavy, CD: Math.min(cap, b - crHeavy), "HP%": Math.max(0, b - crHeavy - Math.min(cap, b - crHeavy)) },
      { CR: Math.max(0, b - lowCrCd - lowCrHp), CD: lowCrCd, "HP%": lowCrHp },
      { CR: bal, CD: bal, "HP%": Math.max(0, b - 2 * bal) },
      { CR: Math.min(cap, Math.floor(b * 0.32)), CD: Math.min(cap, Math.floor(b * 0.36)), "HP%": Math.max(0, b - Math.floor(b * 0.32) - Math.floor(b * 0.36)) }
    ];
    const seen = new Set<string>();
    for (const s of corners) {
      if ((s["HP%"] || 0) > cap) continue;
      const k = `${s.CR},${s.CD},${s["HP%"]}`;
      if (!seen.has(k)) { seen.add(k); out.push(s); }
    }
    for (let cr = 0; cr <= half; cr += 3) for (let cd = 0; cd <= half; cd += 3) {
      const h = b - cr - cd;
      if (h >= 0 && h <= cap) {
        const k = `${cr},${cd},${h}`;
        if (!seen.has(k)) { seen.add(k); out.push({ CR: cr, CD: cd, "HP%": h }); }
      }
    }
  } else if (ch.id === "1451" || ch.id === "1341" || ch.id === "1661") {
    for (const hp of [Math.min(cap, highCap), Math.min(half, b), Math.max(0, Math.min(half, b) - 5), 0]) {
      const rem = Math.max(0, b - hp);
      const cr = Math.min(cap, Math.ceil(rem / 2));
      const cd = Math.min(cap, rem - cr);
      out.push({ "HP%": hp, CR: cr, CD: cd, ...(b - hp - cr - cd > 0 ? { "ATK%": b - hp - cr - cd } : {}) });
    }
  } else if (ch.wt === "Support" && ["1311","1491","1131","1411","1421"].includes(ch.id)) {
    for (const atk of [Math.min(cap, highCap), Math.min(half, b), Math.max(0, Math.min(half, b) - 5), Math.min(cap, Math.floor(b * 0.35))]) {
      const rem = Math.max(0, b - atk);
      if (ch.id === "1411") {
        out.push({ "ATK%": atk, AP: Math.min(cap, rem), CR: Math.max(0, rem - Math.min(cap, rem)), CD: 0 });
      } else {
        const cr = Math.min(cap, Math.ceil(rem / 2));
        out.push({ "ATK%": atk, CR: cr, CD: Math.min(cap, rem - cr) });
      }
    }
  } else if (ch.prof?.anom_split && ch.id !== "1091" && ch.wt !== "Stun") {
    const apMax = Math.min(cap, b);
    const atkFill = Math.min(cap, b - apMax);
    out.push({ AP: apMax, "ATK%": atkFill, CR: Math.floor((b - apMax - atkFill) / 2), CD: Math.ceil((b - apMax - atkFill) / 2) });
    for (const ap of [Math.min(half, b), Math.max(0, Math.min(half, b) - 4), Math.max(0, Math.min(cap, b) - Math.min(cap, Math.ceil(b * 0.55)))]) {
      const atk = Math.min(cap, b - ap), rem = Math.max(0, b - ap - atk);
      out.push({ AP: ap, "ATK%": atk, CR: Math.floor(rem / 2), CD: rem - Math.floor(rem / 2) });
    }
  } else {
    const seen = new Set<string>();
    const pushUniq = (s: Record<string, number>) => {
      const k = JSON.stringify(s);
      if (!seen.has(k)) { seen.add(k); out.push(s); }
    };
    if (ch.wt === "Stun") {
      if (ch.id === "1511") {
        const atkHi = Math.min(cap, Math.ceil(b * 0.62));
        pushUniq({ AP: Math.min(cap, b - atkHi), "ATK%": atkHi, CR: 0, CD: 0 });
        pushUniq({ AP: Math.min(cap, half), "ATK%": Math.min(cap, b - Math.min(cap, half)), CR: 0, CD: 0 });
      }
      const crHi = Math.min(cap, Math.ceil(b * 0.50));
      const atkHi = Math.min(cap, Math.ceil(b * 0.55));
      pushUniq({ CR: crHi, CD: Math.min(cap, Math.floor((b - crHi) * 0.55)), "ATK%": Math.max(0, b - crHi - Math.floor((b - crHi) * 0.55)) });
      pushUniq({ CR: Math.min(cap, Math.floor((b - atkHi) * 0.65)), CD: Math.max(0, b - atkHi - Math.floor((b - atkHi) * 0.65)), "ATK%": atkHi });
      pushUniq({ CR: Math.min(cap, Math.floor(b * 0.36)), CD: Math.min(cap, Math.floor(b * 0.36)), "ATK%": Math.max(0, b - 2 * Math.floor(b * 0.36)) });
    } else if (ch.id === "1031") {
      const apHi = Math.min(cap, half);
      pushUniq({ AP: apHi, "ATK%": Math.min(cap, b - apHi), CR: 0, CD: 0 });
      pushUniq({ CR: Math.min(cap, Math.floor(b * 0.42)), CD: Math.min(cap, Math.floor(b * 0.42)), "ATK%": Math.max(0, b - 2 * Math.floor(b * 0.42)) });
    } else {
      // Attack / Defense / general Crit: cover low-CR (high-CR 4pc like 炎狱/沧浪), CD-heavy ([4]CR), CR-heavy ([4]CD), balanced, and ATK-heavy in first 5
      const cdHi = Math.min(cap, Math.round(b * 0.57));
      const crHi = Math.min(cap, Math.round(b * 0.57));
      const bal = Math.min(cap, Math.floor(b * 0.39));
      const atkHi = Math.min(cap, Math.floor(b * 0.46));
      const lowCrAtk = Math.min(cap, Math.max(0, b - 1 - cdHi));
      pushUniq({ CR: Math.max(0, b - cdHi - lowCrAtk), CD: cdHi, "ATK%": lowCrAtk });
      pushUniq({ CR: Math.min(cap, Math.floor((b - cdHi) * 0.65)), CD: cdHi, "ATK%": Math.max(0, b - cdHi - Math.floor((b - cdHi) * 0.65)) });
      pushUniq({ CR: crHi, CD: Math.min(cap, Math.floor((b - crHi) * 0.65)), "ATK%": Math.max(0, b - crHi - Math.floor((b - crHi) * 0.65)) });
      pushUniq({ CR: bal, CD: bal, "ATK%": Math.max(0, b - 2 * bal) });
      pushUniq({ CR: Math.min(cap, Math.floor((b - atkHi) * 0.5)), CD: Math.max(0, b - atkHi - Math.floor((b - atkHi) * 0.5)), "ATK%": atkHi });
    }
    const grid = [];
    for (let cr = 0; cr <= half; cr += 3) for (let cd = 0; cd <= half; cd += 3) {
      const atk = b - cr - cd;
      if (atk >= 0 && atk <= cap) grid.push({ CR: cr, CD: cd, "ATK%": atk });
    }
    grid.sort((a, x) => Math.abs(a.CR - a.CD) - Math.abs(x.CR - x.CD));
    for (const g of grid) pushUniq(g);
  }
  if (out.length === 0) out.push({ CR: Math.floor(b / 3), CD: Math.floor(b / 3), "ATK%": b - 2 * Math.floor(b / 3) });
  if (_SUB_ALLOC_CACHE.size >= 512) {
    const oldest = _SUB_ALLOC_CACHE.keys().next().value;
    if (oldest !== undefined) _SUB_ALLOC_CACHE.delete(oldest);
  }
  _SUB_ALLOC_CACHE.set(cacheKey, out);
  return out;
}

export function resolveSubAllocMode(slotCfg: any): "optimal" | "fast" | "custom" {
  if (!slotCfg) return "optimal";
  if (slotCfg.subAllocMode === "custom" || slotCfg.subAuto === false) return "custom";
  if (slotCfg.subAllocMode === "fast") return "fast";
  return "optimal";
}

export function getCandidateSubKeys(ch: any): string[] {
  const wt = ch.wt, cid = ch.id;
  if (wt === "Armorer") return ["CR", "CD", "DEF%", "PEN", "DEF_FLAT"];
  if (wt === "Rupture") return ["CR", "CD", "HP%", "ATK%", "HP_FLAT"];
  if (cid === "1451" || cid === "1341" || cid === "1661") return ["HP%", "CR", "CD", "ATK%", "HP_FLAT"];
  if (cid === "1121") return ["CR", "CD", "DEF%", "ATK%", "PEN"];
  if (wt === "Support" && ["1311", "1491", "1131", "1411", "1421"].includes(cid)) {
    return cid === "1411" ? ["ATK%", "AP", "CR", "CD", "ATK_FLAT"] : ["ATK%", "CR", "CD", "ATK_FLAT", "PEN"];
  }
  if (cid === "1091") return ["CR", "CD", "ATK%", "AP", "PEN"];
  if (ch.prof?.anom_split && wt !== "Support" && wt !== "Defense" && wt !== "Stun") {
    return ["AP", "ATK%", "CR", "CD", "PEN", "ATK_FLAT"];
  }
  if (cid === "1511" || cid === "1031") return ["CR", "CD", "AP", "ATK%", "PEN"];
  return ["CR", "CD", "ATK%", "PEN", "ATK_FLAT"];
}

function cleanZeroSubs(alloc: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(alloc)) {
    if (v > 0) out[k] = v;
  }
  return out;
}

/**
 * Pass-1 exact sheet optimizer (1-roll greedy + step-threshold seeding) for out-of-combat
 * buff conversion caps (e.g. Astra 3429 ATK, Lucia 24000 HP, Robin 26000 HP,
 * King of the Summit / Bloodwing 50% CR, Ju Fufu 3400 ATK, Remiel ATK/AP).
 */
function optimizeSheetSubstatAlloc(m: any, d4: string, d5: string, d6: string, mods: any, activeMembers: any[], ctx: any) {
  const b = Math.max(0, Math.min(45, Math.round(m.rolls ?? 28)));
  const cap = Math.max(4, Math.min(36, Math.round(m.subCap || 18)));
  const keys = getCandidateSubKeys(m.ch);
  const evalFn = (sub: Record<string, number>) => {
    const st = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, sub, mods, ctx, m.cfg);
    const util = calcMemberTeamBuffUtil(m, st, activeMembers, ctx);
    // Tiny tie-breaker so surplus rolls beyond buff cap favor Crit/Main scaling
    const tie = (st.init_cr * 0.0002 + st.init_cd * 0.0001 + st.init_atk * 1e-8);
    return { st, util, score: util + tie };
  };

  const runGreedy = (seed: Record<string, number>) => {
    const alloc: Record<string, number> = {};
    let used = 0;
    for (const [k, v] of Object.entries(seed)) {
      const clamped = Math.max(0, Math.min(cap, Math.min(b - used, Math.round(v || 0))));
      if (clamped > 0) {
        alloc[k] = clamped;
        used += clamped;
      }
    }
    let cur = evalFn(alloc);
    for (let step = used; step < b; step++) {
      let bestKey = "";
      let bestEval = cur;
      let bestSc = -1e18;
      for (const k of keys) {
        const kCap = getPerStatRollCap(k, d4, d5, d6, cap, true);
        if ((alloc[k] || 0) >= kCap) continue;
        alloc[k] = (alloc[k] || 0) + 1;
        if (!isDiscRollVectorFeasible(alloc, d4, d5, d6, cap, true)) {
          alloc[k] -= 1;
          continue;
        }
        const cand = evalFn(alloc);
        if (cand.score > bestSc) {
          bestSc = cand.score;
          bestKey = k;
          bestEval = cand;
        }
        alloc[k] -= 1;
      }
      if (!bestKey) break;
      alloc[bestKey] = (alloc[bestKey] || 0) + 1;
      cur = bestEval;
    }
    const finalSub = cleanZeroSubs(alloc);
    return evalFn(finalSub);
  };

  let best = runGreedy({});
  const cid = m.ch.id;
  // Step-threshold seeds for non-convex Pass-1 buff breakpoints
  const baseSt = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, {}, mods, ctx, m.cfg);
  const coreScale = baseSt.coreBuffScale ?? 1.0;
  const lvScale = calcBaseStatLvMult(safeFiniteNum(m.cfg?.agentLv, 1, 60, 60));
  const atkPerRoll = (m.ch.atk * lvScale + baseSt.eff.base_atk) * 0.03;
  const hpPerRoll = (m.ch.hp * lvScale) * 0.03;
  const crCap = getPerStatRollCap("CR", d4, d5, d6, cap, true);
  const atkCap = getPerStatRollCap("ATK%", d4, d5, d6, cap, true);
  const hpCap = getPerStatRollCap("HP%", d4, d5, d6, cap, true);

  const extraSeeds: Array<Record<string, number>> = [];
  if ((m.fourPc === "山大王" || m.fourPc === "赤翼") && m.ch.wt === "Stun") {
    const crNow = baseSt.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + baseSt.eff.c_cr;
    if (crNow < 0.50) {
      extraSeeds.push({ CR: Math.min(crCap, Math.min(b, Math.ceil((0.50 - crNow) / 0.024))) });
    }
  }
  if (cid === "1391" && baseSt.init_atk < 3400 && atkPerRoll > 1) {
    const need3400 = Math.min(atkCap, Math.min(b, Math.ceil((3400 - baseSt.init_atk) / atkPerRoll)));
    if (need3400 > 0) extraSeeds.push({ "ATK%": need3400 });
    if (m.fourPc === "山大王" || m.fourPc === "赤翼") {
      const crNow = baseSt.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + baseSt.eff.c_cr;
      const needCr = crNow < 0.50 ? Math.min(crCap, Math.ceil((0.50 - crNow) / 0.024)) : 0;
      if (needCr > 0 && need3400 > 0) extraSeeds.push({ CR: needCr, "ATK%": Math.min(atkCap, Math.min(b - needCr, need3400)) });
    }
  }
  if ((cid === "1451" || cid === "1661" || cid === "1341") && hpPerRoll > 1) {
    const hpTarget = cid === "1451" ? 24000 : cid === "1661" ? 26000 : 27000;
    if (baseSt.init_hp < hpTarget) {
      extraSeeds.push({ "HP%": Math.min(hpCap, Math.min(b, Math.ceil((hpTarget - baseSt.init_hp) / hpPerRoll))) });
    }
  }
  for (const sd of extraSeeds) {
    const cand = runGreedy(sd);
    if (cand.score > best.score) best = cand;
  }
  return { st: best.st, util: best.util };
}

/**
 * Compiles a slot's invariant damage parameters into a zero-allocation `CompiledSlotKernel`
 * (~1.3 µs/eval, <1e-12 parity with `evalSlotDamage` across Direct, Rupture, Armorer, Anomaly).
 */
export function buildCompiledSlotKernel(
  ch: any,
  m: number,
  w: any,
  refLevel: number,
  fourPc: string,
  twoPc: string,
  d4: string,
  d5: string,
  d6: string,
  aaActive: boolean,
  tbInput: any,
  env: any,
  ctx: any,
  slotCfg: any = null,
  memberIdx = 0,
  selfMemberCtx: any = null
): { kernel: CompiledSlotKernel; baseEval: any } {
  const baseEval = evalSlotDamage(
    ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, {}, aaActive, tbInput, env, ctx, slotCfg, memberIdx, selfMemberCtx
  );
  const st = baseEval.st;
  const bd = baseEval.breakdown;
  const eff = st.eff;
  const mods = st.mods;
  const f4 = st.f4;
  const tb = baseEval.effectiveTb || tbInput;
  const prof = ch.prof || {};
  const cid = ch.id;
  const wt = ch.wt;
  const coreScale = st.coreBuffScale ?? 1.0;
  const potOn = slotCfg?.potOverride === "on" ? true : (slotCfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));
  const safeAgentLv = safeFiniteNum(slotCfg?.agentLv, 1, 60, 60);
  const lvScale = calcBaseStatLvMult(safeAgentLv);
  const bAtk = ch.atk * lvScale + eff.base_atk;
  const bHp = ch.hp * lvScale;
  const bDef = ch.def * lvScale + eff.base_def;
  const sh = bd.shares || getEffectiveSlotShares(ch, slotCfg, ctx, memberIdx);
  const anomSplit = getEffectiveAnomSplit(ch, slotCfg);
  const dz = bd.dmgZones || {};
  const miasma = bd.miasma || resolveMiasmaParams(env, env.bossRoomMods);
  const dmgTakenMult = dz.dmgTakenMult ?? calcMiasmaDmgTakenMult(miasma);
  const selfUptime = selfMemberCtx?.uptime ?? (slotCfg?.uptime !== undefined ? Number(slotCfg.uptime) : 1.0);
  const f4Uptime = slotCfg?.fourPcUptime !== undefined ? Number(slotCfg.fourPcUptime) : 1.0;
  const charAnomInfo = ctx.anomCtx?.perChar?.[cid];
  const reactionKind = charAnomInfo?.reactionKind ?? (ctx.canDisorder ? "disorder" : "none");

  const asShare = prof.has_aftershock ? Math.max(0, Math.min(1.0, Number(sh.aftershock) || 0)) : 0;
  const asDefIgn = prof.has_aftershock ? (tb.def_ign_aftershock || 0) : 0;
  const hasMateUnderlayDis = Boolean(
    anomSplit &&
    (anomSplit.disorder || 0) > 0 &&
    reactionKind !== "vortex" &&
    reactionKind !== "refringe" &&
    charAnomInfo?.disorderUnderlay?.active &&
    (charAnomInfo.disorderUnderlay.mateWeightedPower || 0) > 0 &&
    (charAnomInfo.disorderUnderlay.selfShare ?? 1.0) < 0.999
  );
  const mateDisNeedsLiveTriggerStats = Boolean(
    hasMateUnderlayDis &&
    (prof.cr_to_buildup || cid === "1221" || (w.id === "14122" && (eff.wep_dmg_disorder || 0) > 0))
  );
  const hardFallback = Boolean(
    ch.customAA?.enabled ||
    ch.customTeamBuff?.enabled ||
    (asShare > 0 && asDefIgn > 0 && (eff.def_ign_bu || 0) > 0)
  );
  let mateDisKernelConst = 0;

  // Strip enter-combat linear conversions & substat-dependent cliffs evaluated dynamically inside evalCompiledKernelVec
  const benDefToAtkRate = cid === "1121" ? 0.80 * coreScale : 0;
  const zhaoHpToCrRate = cid === "1341" ? (0.014 * coreScale) / 1000.0 : 0;
  const armorerCdToCr = (cid === "1611" || cid === "1601" || wt === "Armorer") ? 0.35 * coreScale : 0;
  const baseSheetCd = st.outSheet?.cd ?? st.init_cd;
  const armorerCrConv0 = armorerCdToCr > 0 ? Math.max(0, baseSheetCd) * armorerCdToCr : 0;

  const baseInitDef = st.init_def;
  const baseInitHp = st.init_hp;
  const baseInitAtk = st.init_atk - benDefToAtkRate * baseInitDef;
  const baseInitCr = st.init_cr - armorerCrConv0 - zhaoHpToCrRate * baseInitHp;
  const baseInitCd = st.init_cd;
  const baseInitAp = st.init_ap;
  const basePenFlat = st.s_pen_flat || 0;

  // Dynamic self-buff ATK conversion (when selfMemberCtx is present)
  let selfAtkConvRate = 0, selfAtkConvOffset = 0, selfAtkConvCap = 0, selfAtkConvScale = 0, selfAtkConvPreAdd = 0;
  let selfAtkConv0 = 0;
  if (selfMemberCtx) {
    if (cid === "1311") {
      selfAtkConvRate = m >= 2 ? 0.54 : 0.35;
      selfAtkConvCap = m >= 2 ? 1600 : 1200;
      selfAtkConvScale = coreScale * selfUptime;
    } else if (cid === "1491") {
      selfAtkConvRate = 0.30;
      selfAtkConvCap = 1050;
      selfAtkConvPreAdd = 50;
      selfAtkConvScale = coreScale * selfUptime;
    } else if (cid === "1131") {
      selfAtkConvRate = 0.40;
      selfAtkConvCap = 1000;
      selfAtkConvScale = coreScale * selfUptime;
    } else if (cid === "1151") {
      selfAtkConvRate = 0.258;
      selfAtkConvOffset = 104;
      selfAtkConvCap = 600;
      selfAtkConvScale = coreScale * selfUptime;
    } else if (cid === "1411") {
      selfAtkConvRate = 0.40;
      selfAtkConvCap = 1200;
      selfAtkConvScale = coreScale * selfUptime;
    } else if (cid === "1581" && aaActive) {
      selfAtkConvRate = ctx.anomCount >= 3 ? 0.40 : (ctx.anomCount === 2 ? 0.12 : 0.06);
      selfAtkConvCap = 1600;
      selfAtkConvScale = coreScale * selfUptime;
    }
    if (selfAtkConvRate > 0) {
      selfAtkConv0 = (Math.min(selfAtkConvCap, st.init_atk * selfAtkConvRate + selfAtkConvOffset) + selfAtkConvPreAdd) * selfAtkConvScale;
    }
  }

  // Dynamic self-buff CD conversion
  let selfCdConvKind: 0 | 1 | 2 | 3 = 0;
  let selfCdConvScale = 0;
  let selfCdConv0 = 0;
  if (selfMemberCtx && cid === "1391") {
    selfCdConvKind = 1;
    selfCdConvScale = coreScale * selfUptime;
    if (st.init_atk >= 2800) {
      selfCdConv0 = Math.min(0.30, Math.floor((st.init_atk - 2800) / 100) * 0.05) * selfCdConvScale;
    }
  } else if (selfMemberCtx && cid === "1621") {
    selfCdConvKind = 2;
    selfCdConvScale = coreScale * selfUptime;
    selfCdConv0 = Math.min(0.40, Math.max(0, st.init_cr) * 0.40) * selfCdConvScale;
  } else if (cid === "1571") {
    selfCdConvKind = 3;
    selfCdConvScale = coreScale;
    if (st.init_cr > 0.50) {
      selfCdConv0 = Math.min(0.85, (st.init_cr - 0.50) * 1.7) * coreScale;
    }
  }

  const severianCrToAtkRate = (cid === "1631" && aaActive) ? 850.0 : 0;
  const severian0 = severianCrToAtkRate > 0 ? Math.min(1.0, Math.max(0, st.init_cr)) * severianCrToAtkRate : 0;
  const zhaoHpToDmg = cid === "1341" && aaActive;
  const zhaoDmg0 = zhaoHpToDmg ? Math.min(0.30, Math.max(0, st.init_hp - 15000) / 400 * 0.01) : 0;

  const thornFourPc = st.fourPc === "荆棘";
  const thornCr0 = thornFourPc ? (st.init_def >= 1800 ? 0.16 : (st.init_def >= 1000 ? 0.08 : 0)) : 0;

  const kotsSelfActive = Boolean(
    selfMemberCtx &&
    selfMemberCtx.fourPc === "山大王" &&
    wt === "Stun" &&
    selfMemberCtx.sheet &&
    (!ctx.kotsOwnerCid || ctx.kotsOwnerCid === cid)
  );
  const kotsSelfCrOffset = (prof.self_cr || 0) * coreScale + (eff.c_cr || 0);
  const kotsOldCr = kotsSelfActive
    ? (selfMemberCtx.sheet.init_cr + (prof.self_cr || 0) * (selfMemberCtx.sheet.coreBuffScale ?? 1.0) + (selfMemberCtx.sheet.eff?.c_cr || 0))
    : 0;
  const kotsUptime = selfUptime * f4Uptime;
  const kotsDelta0 = kotsSelfActive
    ? (((st.init_cr + kotsSelfCrOffset >= 0.50 ? 0.30 : 0.15) - (kotsOldCr >= 0.50 ? 0.30 : 0.15)) * kotsUptime)
    : 0;

  const evelynCr80Proc = cid === "1321" && aaActive;
  const evelynTriggered0 = evelynCr80Proc && bd.c_cr >= 0.80;
  const bloodmarrowScale = eff.bloodmarrow_rate > 0 ? eff.bloodmarrow_rate / 0.80 : 0;
  const bloodmarrowDmg0 = eff.bloodmarrow_rate > 0 ? Math.min(0.50, Math.max(0, bd.c_cr - 1.0)) * eff.bloodmarrow_rate : 0;
  const isVortexReaction = reactionKind === "vortex";
  const timeweaverWepDisorder = (!isVortexReaction && w.id === "14122" && (eff.wep_dmg_disorder || 0) > 0) ? eff.wep_dmg_disorder : 0;
  const timeweaverDis0 = (timeweaverWepDisorder > 0 && (bd.c_ap || 0) >= 375) ? timeweaverWepDisorder : 0;

  const stage = resolveEffectiveStageBuff(env.stageBuffs || STAGE_BUFFS.none, ch, ctx, env.bossRoomMods || null);
  const cAtkPct = (bd.ledger?.base?.selfPct || 0) + (bd.ledger?.base?.setPct || 0) + eff.c_atk + tb.atk_pct + (stage.atk_pct || 0);
  const cAtkMult = 1.0 + (wt === "Armorer" ? 0 : cAtkPct);
  const cAtkFlat0 = (bd.combat_atk ?? (st.init_atk * cAtkMult)) - st.init_atk * cAtkMult - selfAtkConv0 - severian0;
  const cHpMult = 1.0 + (eff.c_hp_pct || 0) + tb.hp_pct + (stage.hp_pct || 0);
  const cDefMult = 1.0 + eff.c_def + tb.def_pct + (stage.def_pct || 0);
  const robinHpToDefFlatScale = selfMemberCtx && cid === "1661" ? 1.25 * coreScale * selfUptime : 0;
  const robinDef0 =
    robinHpToDefFlatScale > 0 && st.init_hp > 16000
      ? Math.min(800, (st.init_hp - 16000) * 0.08) * robinHpToDefFlatScale
      : 0;
  const cDefFlat0 = (wt === "Armorer" ? 250.0 * coreScale : 0.0) + tb.def_flat - robinDef0;

  const cCrOffset = bd.c_cr - st.init_cr - thornCr0;
  const cCdOffset = (wt === "Armorer" ? 0 : (bd.c_cd - st.init_cd)) - selfCdConv0 - kotsDelta0;
  const cApOffset = (bd.c_ap ?? st.init_ap) - st.init_ap;

  const aaProcBase = (bd.ledger?.extra?.aaProc ?? 1.0) / (evelynTriggered0 ? 1.12 : 1.0);
  const mvScaleMult = bd.mvScale ?? 1.0;

  const formulaKind = wt === "Rupture" ? "rupture" : wt === "Armorer" ? "armorer" : anomSplit ? "anomaly" : "direct";

  // Channel-specific constants
  let sheerFlat = 0;
  let armorerDirectFactor = 0, armorerMaimFactor = 0, armorerJinmieMult = 1.0;
  let directExtraMult = 1.0, bigCylinderDefScale = 0, hugoTotShare = 0, hugoTotScale = 1.0;
  let antonShockActive = false, antonShockUptime = 0, antonSnapAtk = 0, antonSnapAp = 0, antonSnapDefM = 0, antonShockDmgM = 0;
  let nicoleCorrActive = false, nicoleCorrFactor = 0;

  let spDirect = 0, spAnom = 0, spDisorder = 0, spAbloom = 0;
  let baseAmFactor = 1.0, miyabiCrToBuildup = false, miyabiAmBaseTerm = 0, miyabiBaseBuildup = 0;
  let anomRateIcdK = 0.24 / 1.24, anomBuildupResMult = 1.0;
  let anomConstMult = 0, disConstMult = 0, disStunMult = bd.stunMult;
  let anomResM: number | undefined = undefined;
  let disResM: number | undefined = undefined;
  let abUsesUnderlay = false, abUnderlayBaseDmg = 0, abScalesWithAp = false, abApDivisor = 620, abSelfBlendShare = 0, abOwnConstMult = 0;
  let abMateDefIgn = 0, abMateDefRatio0 = 1.0;
  let janeApToCrit = false, janeCritCd = 0.5, fixedAnomCrit = 1.0, fixedDisorderCrit = 1.0, fixedAbloomCrit = 1.0;
  let remielleActive = false, remielleUnderlayPower = 0;
  let remielleApPolyC0: number | undefined = undefined;
  let remielleApPolyC1: number | undefined = undefined;
  let remielleApPolyC2: number | undefined = undefined;
  let remielleSoloApSlope: number | undefined = undefined;
  let fixedVortexPreProc = 0;
  let isVortexDisorder = false;
  let anomExtraDefIgn = 0;
  let yanagiPolBase = 0, yanagiPolApSlope = 0;
  let kernelDisorderZone = (dz.disorderDmgZone || 0) - timeweaverDis0;

  if (formulaKind === "rupture") {
    sheerFlat = (prof.self_sheer_flat || 0) * coreScale + eff.c_sheer + tb.sheer;
  } else if (formulaKind === "armorer") {
    const maimShare = Math.max(0, Math.min(0.65, Number(sh.maim) || 0));
    const directShare = Math.max(0.05, 1.0 - maimShare);
    const claretMaimM = cid === "1611" ? calcClaretMaimMult(m) : 1.0;
    const jp = cid === "1601" ? calcSunbringerJinmieProfile(m, coreScale, sh) : null;
    const baseNorm = jp ? jp.baseNorm : 1.0;
    armorerDirectFactor = directShare * mods.skill_lv_mult * baseNorm;
    armorerMaimFactor = maimShare * mods.skill_lv_mult * claretMaimM * baseNorm;
    armorerJinmieMult = jp ? (1.0 + jp.selfJinmieRatio) : 1.0;
  } else if (formulaKind === "anomaly" && anomSplit) {
    spDirect = anomSplit.direct || 0;
    spAnom = anomSplit.anom || 0;
    spDisorder = anomSplit.disorder || 0;
    spAbloom = anomSplit.abloom || 0;

    const ariaM1ResShred = (cid === "1501" && m >= 1) ? 0.10 : 0;
    const graceM2ResShred = (cid === "1181" && m >= 2) ? 0.085 : 0;
    const freeResShred = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
    const buildupResShred = freeResShred + (tb.buildup_res_shred || 0) + (eff.buildup_res_shred || 0) + ariaM1ResShred + graceM2ResShred;
    const rawBuildupResMult = calcBuildupResMult(bd.enemyElemRes, buildupResShred);
    anomBuildupResMult = Math.max(0.05, rawBuildupResMult);
    const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
    const effBuildupClean = Math.max(0, eff.buildup - ariaM1ResShred - graceM2ResShred);
    let aaBuildup = 0;
    if (aaActive) {
      if (cid === "1171") aaBuildup = 0.45;
      else if (cid === "1221") aaBuildup = 0.35;
      else if (cid === "1261" || cid === "1541") aaBuildup = 0.30;
      else if (cid === "1561") aaBuildup = 0.15;
    }
    if (cid === "1331" && potOn) aaBuildup += 0.28;

    miyabiBaseBuildup = effBuildupClean + aaBuildup + tb.buildup + (stage.buildup || 0) + bbBuildup;
    const anomResScale = Math.max(0.5, Number(env.anomThresholdScale) || 1.0);
    const avgTaxMult = charAnomInfo?.avgTaxMult ?? 1.0;
    const combatAm = bd.combat_am ?? st.init_am;
    miyabiCrToBuildup = !!prof.cr_to_buildup;
    miyabiAmBaseTerm = (Math.max(40, Math.floor(combatAm)) / 130.0) * 1.24 / Math.max(0.3, anomResScale * Math.max(1.0, avgTaxMult));
    baseAmFactor = calcAnomalyRateFactor(combatAm, miyabiBaseBuildup, rawBuildupResMult, anomResScale, avgTaxMult);

    const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
    const ownBar = resolveAgentAnomalyBar(ch);
    const isPhysBar = ownBar === "Physical" || ownBar === "HonedEdge";
    if (cid === "1261") {
      janeApToCrit = true;
      janeCritCd = (potOn ? 0.80 : 0.50) + (mods.anom_crit_cd_add || 0);
      fixedAnomCrit = phxCritM;
    } else if (isPhysBar && ctx.anomCtx?.squadJaneCrit?.active) {
      fixedAnomCrit = Math.max(ctx.anomCtx.squadJaneCrit.expectedMult, phxCritM);
    } else {
      fixedAnomCrit = phxCritM;
    }
    fixedDisorderCrit = (isVortexReaction && isPhysBar && ctx.anomCtx?.squadJaneCrit?.active)
      ? Math.max(ctx.anomCtx.squadJaneCrit.expectedMult, phxCritM)
      : phxCritM;

    const ariaAbloomCritM = (cid === "1501" && (mods.anom_crit_cr_add || 0) > 0)
      ? (1.0 + Math.min(1.0, (mods.anom_crit_cr_add || 0.25) + Math.max(0, st.init_am - 100) * 0.005) * (mods.anom_crit_cd_add || 0.25))
      : 1.0;

    const refringeM = bd.refringeM ?? 1.0;
    const anomTakenM = bd.anomTakenMult ?? 1.0;
    const ownRealMult = bd.anomTelemetry?.anomRealizationMult ?? 1.0;
    const dilutionMult = charAnomInfo?.dilutionMult ?? 1.0;
    const effEr = bd.eff_er ?? st.init_er;
    const kafkaErLoop = cid === "1651" ? Math.pow(Math.min(3.4, Math.max(1.2, effEr)) / 2.6, 0.20) : 1.0;

    const janeMateDefIgn = cid !== "1261" && isPhysBar && ctx.anomCtx?.squadJaneCrit?.active ? ctx.anomCtx.squadJaneCrit.defIgnore : 0;
    anomExtraDefIgn = janeMateDefIgn;

    const lumProfile: LumifluxLuminizeProfile | null = bd._lumProfile || null;
    const vortexProfile: WindVortexProfile | null = bd._vortexProfile || null;
    const vortexSettleRes: WindVortexSettlementResult | null = bd._vortexSettleRes || null;

    if (cid === "1581" && lumProfile) {
      remielleActive = true;
      remielleApPolyC0 = lumProfile.apPolyC0;
      remielleApPolyC1 = lumProfile.apPolyC1;
      remielleApPolyC2 = lumProfile.apPolyC2;
      anomConstMult = 1.0;
    } else if (cid === "1581") {
      anomResM = calcResMult(
        bd.enemyElemRes,
        (bd.totalResIgn ?? 0) + (m >= 1 ? Math.max(0, 0.50 - (mods.res_ign || 0)) : 0)
      );
      const soloM4Mult = m >= 4 ? 1.12 : 1.0;
      const soloCleanAnomZone = Math.max(0, (dz.anomDmgZone || 0) - (m >= 4 ? 0.12 : 0));
      const soloZoneRatio = (1.0 + soloCleanAnomZone) / Math.max(1e-9, 1.0 + (dz.anomDmgZone || 0));
      anomConstMult =
        (0.45 * 0.55 * (mods.rem_lum_mult || 1.0) * soloM4Mult * anomTakenM * soloZoneRatio) /
        (1.0 + 0.002 * 350);
      remielleSoloApSlope = 0.002 * coreScale;
    } else if (cid === "1561" && vortexProfile) {
      spAnom = (anomSplit.anom || 0) * vortexProfile.windsweptShareOfAnom;
      const windsweptZoneRatio =
        (1.0 + (dz.anomDmgZone || 0) + vortexProfile.windsweptAnomZoneBonus) /
        Math.max(1e-9, 1.0 + (dz.anomDmgZone || 0));
      anomResM = bd._windsweptResM ?? bd.resM;
      anomConstMult =
        0.45 *
        ownRealMult *
        dilutionMult *
        windsweptZoneRatio *
        vortexProfile.windsweptRefreshMult *
        vortexProfile.soloWindPenalty *
        anomTakenM *
        refringeM;
      fixedVortexPreProc = (anomSplit.anom || 0) * vortexProfile.vortexShareOfAnom * (bd._vortexVal || 0);
    } else {
      anomConstMult = 0.45 * ownRealMult * dilutionMult * kafkaErLoop * anomTakenM * refringeM;
    }

    const disDurM = bd.anomTelemetry?.disorderScaleMult ?? 1.0;
    const canSelfPolDis = (cid === "1221" || cid === "1401" || cid === "1511" || cid === "1651" || ctx.hasNangongPol);
    const disAvailM = reactionKind === "refringe"
      ? 0.0
      : (isVortexReaction || ctx.canDisorder || canSelfPolDis)
      ? 1.0
      : 0.15;

    disStunMult = cid === "1651"
      ? (bd.sShare * bd.inStunVal + (1 - bd.sShare) * (bd.outStunVal + Math.max(0, safeFiniteNum(env.stunMultBase, 1.0, 3.0, 1.5) - 1.0) * 0.72))
      : bd.stunMult;

    if (cid === "1561" || cid === "1581") {
      spDisorder = 0;
      disConstMult = 0;
    } else if (isVortexReaction && vortexProfile?.vortexActive) {
      isVortexDisorder = true;
      kernelDisorderZone = vortexProfile.vortexTotalAnomZone;
      disResM = vortexSettleRes ? vortexSettleRes.vortexResM : bd.resM;
      disConstMult = 0.45 * dilutionMult * vortexProfile.vortexMvScale * kafkaErLoop * anomTakenM * refringeM;
      if (bd._nonWindVortexSplit) {
        spAnom = (anomSplit.anom || 0) * 0.80;
        spDisorder = (anomSplit.anom || 0) * 0.20;
        disStunMult = bd.stunMult;
      }
    } else if (isVortexReaction || reactionKind === "refringe") {
      disConstMult = 0;
    } else {
      const disU = charAnomInfo?.disorderUnderlay;
      const disorderRoomM = bd.disorderRoomMult ?? 1.0;
      const baseDisOuterNoZone =
        0.45 * disAvailM * (mods.yanagi_pol_mult || 1) * (ctx.hasNangongPol ? 1.14 : 1.0) * kafkaErLoop * anomTakenM * refringeM * disorderRoomM;
      if (disU?.active && disU.mateWeightedPower > 0 && spDisorder > 0) {
        const selfShareDis = Math.max(0, Math.min(1.0, disU.selfShare));
        const mateShareDis = 1.0 - selfShareDis;
        const icdMult = ctx.anomCtx?.icdClampMult ?? 1.0;
        const mateDisUnit =
          disU.mateWeightedMvScaledPower > 0
            ? disU.mateWeightedMvScaledPower * icdMult
            : disU.mateWeightedPower * disDurM;
        if (mateDisNeedsLiveTriggerStats) {
          mateDisKernelConst =
            spDisorder *
            mateShareDis *
            mateDisUnit *
            disStunMult *
            fixedDisorderCrit *
            baseDisOuterNoZone;
        } else {
          const mateDisZone = Math.max(0, (1.0 + (dz.disorderDmgZone || 0)) * dmgTakenMult);
          fixedVortexPreProc +=
            spDisorder *
            mateShareDis *
            mateDisUnit *
            mateDisZone *
            disStunMult *
            fixedDisorderCrit *
            baseAmFactor *
            baseDisOuterNoZone;
        }
        spDisorder *= selfShareDis;
        disConstMult = disDurM * dilutionMult * baseDisOuterNoZone;
      } else {
        disConstMult = disDurM * dilutionMult * baseDisOuterNoZone;
      }
      if (cid === "1221") {
        // Native Yanagi AP^2 Polarity Disorder (handles Timeweaver 375 AP cliff natively inside evalCompiledKernelVec!)
        yanagiPolBase = 0.55;
        yanagiPolApSlope = (0.45 * mods.skill_lv_mult) / 360.0;
      }
    }

    if (cid !== "1581") {
      const abMult = 1.0 + (dz.abloomDmgZone || 0);
      const ariaStunM = cid === "1501" ? calcAriaAbloomStunMult(bd.sShare) : 1.0;
      const anomResScaleK = Math.max(0.5, Number(env.anomThresholdScale) || 1.0);
      const abThreshM = Math.pow(1.0 / anomResScaleK, 0.65);
      const abloomRoomM = bd.abloomRoomMult ?? 1.0;
      const abFac = Math.pow(1 + Math.max(0, miyabiBaseBuildup), 0.20) * abThreshM;
      const abModMult = cid === "1641" ? (mods.phx_ab_mult || 1) : 1.0;
      const abAvailM = (cid === "1561" && !ctx.velinaVortexOk) ? 0.65 : 1.0;
      const abU = charAnomInfo?.abloomUnderlay;
      const selfAbCrit = Math.max(ariaAbloomCritM, phxCritM, cid === "1261" ? 1.0 : fixedAnomCrit);
      fixedAbloomCrit = selfAbCrit;

      if (abU && spAbloom > 0) {
        abUsesUnderlay = true;
        abSelfBlendShare = Math.max(0, Math.min(1.0, abU.selfShare));
        abScalesWithAp = cid === "1331";
        abApDivisor = 620.0;
        const ariaScale = cid === "1501" ? (st.init_am / 150.0) * ariaStunM : 1.0;
        const commonAb = ariaScale * refringeM * abMult * abFac * 0.45 * abModMult * abAvailM * anomTakenM * abloomRoomM;
        abOwnConstMult = (abU.selfBarFactor / 0.889) * commonAb;
        const mateAbDefIgn = (tb.def_ign_abloom || 0) + (abU.mateJaneDefIgn || 0);
        const safeDef = safeFiniteNum(env.enemyDef, 0, 4000, 953);
        const hasMateUnderlay = abU.mateWeightedPower > 0;
        const mateDefBoost = hasMateUnderlay
          ? mateAbDefIgn > 0
            ? calcMiasmaAwareDefMult({
                enemyDef: safeDef,
                defShred: (abU.mateWeightedDefShred || 0) + mateAbDefIgn,
                penRatio: abU.mateWeightedPenRatio || 0,
                penFlat: abU.mateWeightedPenFlat || 0,
                agentLv: abU.mateWeightedLv || safeAgentLv,
                miasma
              }) / Math.max(1e-6, abU.mateWeightedDefM || 1.0)
            : 1.0
          : (bd.defM > 1e-6 ? (bd.abDefM || bd.defM) / bd.defM : 1.0);
        // Teammate-underlay Abloom DEF scaling depends strictly on underlay DEF/PEN, NOT triggerer's penFlat!
        abMateDefIgn = hasMateUnderlay ? 0 : mateAbDefIgn;
        abMateDefRatio0 = hasMateUnderlay ? 1.0 : mateDefBoost;
        const mateAbCrit = Math.max(ariaAbloomCritM, phxCritM, abU.mateJaneCritMult || 1.0);
        const fallbackSelfPow =
          (bd.combat_atk || 2000) *
          ((bd.c_ap || 200) / 100) *
          calcAnomLevelMult(safeAgentLv) *
          (1 + (dz.universalDmgBonus || 0)) *
          (1 + (dz.anomDmgZone || 0)) *
          (bd.abDefM || bd.defM) *
          bd.resM;
        const matePow = hasMateUnderlay ? abU.mateWeightedPower : fallbackSelfPow;
        abUnderlayBaseDmg =
          matePow *
          mateDefBoost *
          (abU.mateWeightedBarFactor / 0.889) *
          (mateAbCrit / Math.max(1e-6, selfAbCrit)) *
          dmgTakenMult *
          bd.stunMult *
          commonAb;
      } else {
        abUsesUnderlay = false;
        const ariaScale = cid === "1501" ? (st.init_am / 150.0) * ariaStunM : 1.0;
        const rawAbCouplingM = charAnomInfo?.abloomScaleMult ?? 1.0;
        abOwnConstMult = refringeM * abMult * ariaScale * (miyabiCrToBuildup ? abThreshM : abFac) * 0.45 * abModMult * abAvailM * rawAbCouplingM * anomTakenM * abloomRoomM;
      }
    }
  } else {
    const effEr = bd.eff_er ?? st.init_er;
    if (cid === "1301" || cid === "1521") directExtraMult *= Math.pow(Math.min(4.0, Math.max(1.8, effEr)) / 2.6, 0.14);
    if (cid === "1031") directExtraMult *= Math.pow(Math.min(4.8, Math.max(1.4, effEr)) / 2.80, 0.28);
    if (eff.cannon_proc_bonus > 0) directExtraMult *= (1 + eff.cannon_proc_bonus);
    if (w.id === "13112" && eff.big_cylinder_mult > 0) {
      bigCylinderDefScale = 0.22 * eff.big_cylinder_mult * mods.proc_mult * aaProcBase;
    }
    if (cid === "1291") {
      const hugoRemSec = ctx.qaSwap?.hugoTotalizeRemSec ?? Math.max(1.0, (env.stunDurationBase ?? 12.0) - 3.3);
      hugoTotShare = m >= 2 ? 0.68 : 0.62;
      hugoTotScale = calcHugoTotalizeMvPct(hugoRemSec) / REF_HUGO_TOTALIZE_MV_PCT;
    } else if (cid === "1111" && aaActive) {
      const shockSnap = ctx.anomCtx?.shockSnapshot;
      antonShockActive = true;
      antonShockUptime = shockSnap?.shockUptime ?? (ctx.elecAnomCov || 0.35);
      antonSnapAtk = shockSnap?.shockAtk ?? 0;
      antonSnapAp = shockSnap?.shockAp ?? 0;
      antonSnapDefM = shockSnap?.shockDefM || 0;
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const shockDmgM = calcAnomDmgMult(shockSnap?.shockDmgBonus ?? (dz.universalDmgBonus || 0), dz.anomDmgZone || 0, dmgTakenMult);
      antonShockDmgM = shockDmgM * phxCritM * (bd.anomTakenMult ?? 1.0) * 0.18;
    } else if (cid === "1031") {
      nicoleCorrActive = true;
      const freeResShred = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
      const buildupResMult = calcBuildupResMult(bd.enemyElemRes, freeResShred + (tb.buildup_res_shred || 0));
      const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
      const buildupRate = eff.buildup + tb.buildup + (stage.buildup || 0) + bbBuildup;
      const erCastFactor = Math.pow(Math.min(4.8, Math.max(1.4, effEr)) / 2.80, 0.22);
      const amFactor = calcAnomalyRateFactor(bd.combat_am ?? st.init_am, buildupRate, buildupResMult, Math.max(0.5, Number(env.anomThresholdScale) || 1.0), 1.0) * erCastFactor;
      const nicAnomDmgM = calcAnomDmgMult(dz.universalDmgBonus || 0, dz.anomDmgZone || 0, dmgTakenMult);
      const nicDisDmgM = calcDisorderDmgMult(dz.universalDmgBonus || 0, dz.disorderDmgZone || 0, dmgTakenMult);
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const hasAnomMate = ctx.anomCount >= 1 || ctx.freedomBluesElems.size >= 1;
      const disRate = !ctx.canDisorder ? 0 : (hasAnomMate ? 0.28 : 0.04);
      const nicDisRoomM = bd.disorderRoomMult ?? 1.0;
      nicoleCorrFactor = calcAnomLevelMult(safeAgentLv) * bd.resM * bd.stunMult * phxCritM * amFactor * (0.14 * nicAnomDmgM + disRate * nicDisDmgM * nicDisRoomM) * (bd.anomTakenMult ?? 1.0);
    }
  }

  const kernel = compileSlotKernel({
    cid,
    wt,
    fourPc: st.fourPc,
    wid: w.id,
    formulaKind,
    aaActive,
    potOn,
    coreBuffScale: coreScale,
    selfUptime,
    baseInitAtk,
    atkPerRollPct: bAtk * 0.03,
    baseInitHp,
    hpPerRollPct: bHp * 0.03,
    baseInitDef,
    defPerRollPct: bDef * 0.048,
    baseSheetCd,
    armorerCdToCr,
    baseInitCr,
    baseInitCd,
    baseInitAp,
    basePenFlat,
    benDefToAtkRate,
    zhaoHpToCrRate,
    jufufuAtkToImp: cid === "1391" && potOn,
    dialynCrToImp: cid === "1481",
    cAtkMult,
    cAtkFlat0,
    cHpMult,
    cDefMult,
    cDefFlat0,
    cCrOffset,
    cCdOffset,
    cApOffset,
    cdResM: bd.critDmgResMult ?? 1.0,
    cdSub: bd.critDmgSub ?? 0,
    cdSubUptime: bd.critDmgSubUptime ?? 0,
    armorerCdResM: 1.0,
    lacDmg: wt === "Armorer" ? (bd.c_cd || 0) : 0,
    thornFourPc,
    kotsSelfActive,
    kotsSelfCrOffset,
    kotsOldCr,
    kotsUptime,
    selfAtkConvRate,
    selfAtkConvOffset,
    selfAtkConvCap,
    selfAtkConvScale,
    selfAtkConvPreAdd,
    selfCdConvKind,
    selfCdConvScale,
    severianCrToAtkRate,
    zhaoHpToDmg,
    evelynCr80Proc,
    bloodmarrowScale,
    dialynExShare: (cid === "1481" && aaActive) ? (sh.ex || 0) : 0,
    bigCylinderDefScale,
    timeweaverWepDisorder,
    enemyDef: safeFiniteNum(env.enemyDef, 0, 4000, 953),
    agentLv: safeAgentLv,
    defLvFactor: bd.defLvFactor || calcDefLevelFactor(safeAgentLv),
    miasma,
    dmgTakenMult,
    baseShred: bd.baseShred || 0,
    totalPen: bd.totalPen || 0,
    defIgnExtra: eff.def_ign_bu || 0,
    defIgnExtraWeight: Math.min(1.0, (sh.basic || 0) + (sh.ult || 0)),
    asDefIgn,
    asShare,
    resM: bd.resM,
    stunMult: bd.stunMult,
    inStunVal: bd.inStunVal,
    outStunVal: bd.outStunVal,
    sShare: bd.sShare,
    universalDmgBonus: (dz.universalDmgBonus || 0) - zhaoDmg0 - bloodmarrowDmg0,
    skillCatDmgBonus: (formulaKind === "anomaly" ? (
      (sh.basic || 0) * (bd.catSpecBonus?.basic || 0) +
      (sh.dash || 0) * (bd.catSpecBonus?.dash || 0) +
      (sh.ex || 0) * (bd.catSpecBonus?.ex || 0) +
      (sh.chain || 0) * (bd.catSpecBonus?.chain || 0) +
      (sh.ult || 0) * (bd.catSpecBonus?.ult || 0) +
      asShare * (bd.catSpecBonus?.aftershock || 0)
    ) : (dz.skillCatDmgBonus || 0)),
    directDmgMult: dz.directDmgMult ?? 1.0,
    sheerDmgZone: dz.sheerDmgZone || 0,
    sharpDmgZone: dz.sharpDmgZone || 0,
    anomDmgZone: dz.anomDmgZone || 0,
    disorderDmgZone: kernelDisorderZone,
    abloomDmgZone: dz.abloomDmgZone || 0,
    mvScaleMult,
    skillLvMult: mods.skill_lv_mult,
    procMult: mods.proc_mult,
    aaProc: aaProcBase,
    sheerFlat,
    robinAtkWeight: cid === "1661" ? 0.30 : 1.0,
    robinHpWeight: cid === "1661" ? 0.115 : 0.0,
    directExtraMult,
    hugoTotShare,
    hugoTotScale,
    armorerDirectFactor,
    armorerMaimFactor,
    armorerJinmieMult,
    spDirect,
    spAnom,
    spDisorder,
    spAbloom,
    anomLvMult: calcAnomLevelMult(safeAgentLv),
    anomTakenMult: bd.anomTakenMult ?? 1.0,
    baseAmFactor,
    miyabiCrToBuildup,
    miyabiAmBaseTerm,
    miyabiBaseBuildup,
    anomBuildupMode: "rate_icd",
    anomRateIcdK,
    anomBuildupResMult,
    anomConstMult,
    disConstMult,
    disStunMult,
    abUsesUnderlay,
    abUnderlayBaseDmg,
    abScalesWithAp,
    abApDivisor,
    abSelfBlendShare,
    abOwnConstMult,
    abDefIgn: cid === "1581" ? 0 : (tb.def_ign_abloom || 0),
    abMateDefIgn,
    abMateDefRatio0,
    janeApToCrit,
    janeCritCd,
    fixedAnomCrit,
    fixedDisorderCrit,
    fixedAbloomCrit,
    remielleActive,
    remielleAnomCount: ctx.anomCount || 0,
    remielleActiveCount: ctx.activeCount || 1,
    remielleLumMult: mods.rem_lum_mult || 1.0,
    remielleUnderlayPower,
    remielleApPolyC0,
    remielleApPolyC1,
    remielleApPolyC2,
    remielleSoloApSlope,
    velinaMechMult: 1.0,
    fixedVortexPreProc,
    isVortexDisorder,
    anomExtraDefIgn,
    anomResM,
    disResM,
    robinHpToDefFlatScale,
    yanagiPolBase,
    yanagiPolApSlope,
    antonShockActive,
    antonShockUptime,
    antonSnapAtk,
    antonSnapAp,
    antonSnapDefM,
    antonShockDmgM,
    nicoleCorrActive,
    nicoleCorrFactor,
    customEvalFallback: hardFallback
      ? (sub) => evalSlotDamage(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, aaActive, tbInput, env, ctx, slotCfg, memberIdx, selfMemberCtx).rawDmg
      : undefined
  });

  if (!hardFallback && mateDisNeedsLiveTriggerStats && mateDisKernelConst > 0) {
    const fbVec = new Int32Array(10);
    const fbState: EvalSubState = {
      initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0,
      penFlat: 0, combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
    };
    const pureMateFallback = (sub: Record<string, number>): number => {
      fbVec.fill(0);
      for (const sk in sub) {
        const idx = SUB_KEY_INDEX[sk];
        if (idx !== undefined) fbVec[idx] = sub[sk] || 0;
      }
      kernel.customEvalFallback = undefined;
      const baseRaw = evalCompiledKernelVec(kernel, fbVec, fbState);
      kernel.customEvalFallback = pureMateFallback;
      const cCr = fbState.cCr;
      const cAp = fbState.cAp;
      let amF = baseAmFactor;
      if (miyabiCrToBuildup) {
        const effCr = cCr > 1.0 ? 1.0 : cCr < 0 ? 0 : cCr;
        const crB = effCr > 0.80 ? 0.80 : effCr;
        const effBuildup = miyabiBaseBuildup + crB;
        const rate = miyabiAmBaseTerm * (1 + (effBuildup > 0 ? effBuildup : 0)) * anomBuildupResMult;
        amF = rate / (1 + anomRateIcdK * rate);
      }
      const effDisZone = kernelDisorderZone + (timeweaverWepDisorder > 0 && cAp >= 375 ? timeweaverWepDisorder : 0);
      const mateDisZone = Math.max(0, (1.0 + effDisZone) * dmgTakenMult);
      const yanagiPolMult = yanagiPolApSlope ? yanagiPolBase + yanagiPolApSlope * cAp : 1.0;
      const aaProc = aaProcBase * (evelynCr80Proc && cCr >= 0.80 ? 1.12 : 1.0);
      const sharedProc = mods.proc_mult * aaProc * mvScaleMult;
      return baseRaw + mateDisKernelConst * mateDisZone * amF * yanagiPolMult * sharedProc;
    };
    kernel.customEvalFallback = pureMateFallback;
    (kernel as any)._isPureMateDisFallback = true;
    (kernel as any)._mateDisKernelConst = mateDisKernelConst;
  }

  return { kernel, baseEval };
}

function buildSensitivitiesForMember(m: any, activeMembers: any[], estTeamRef: number): TeammateSensitivities {
  const zero: TeammateSensitivities = {
    dAtkFlat: 0, dAtkPct: 0, dHpPct: 0, dDefFlat: 0, dDefPct: 0, dSheer: 0,
    dDmg: 0, dCr: 0, dCd: 0, dLacDmg: 0, dPen: 0, dDefShred: 0, dResShred: 0,
    dAp: 0, dAnomDmg: 0, dDisorderDmg: 0, dBuildup: 0, dStunMult: 0, dSharpMult: 0,
    dRefringe: 0, dDazePower: 0
  };
  if (activeMembers.length <= 1) {
    if (m.ch.wt === "Stun") zero.dDazePower = estTeamRef * 0.25;
    return zero;
  }
  const grad = m.teammateGrad;
  if (grad && grad.bySlotIdx) {
    const out = { ...zero };
    for (let j = 0; j < activeMembers.length; j++) {
      if (j === m.idx) continue;
      const g = grad.bySlotIdx[j];
      if (!g) continue;
      out.dAtkFlat += g.dAtkFlat || 0;
      out.dAtkPct += g.dAtkPct || 0;
      out.dHpPct += g.dHpPct || 0;
      out.dDefFlat += g.dDefFlat || 0;
      out.dDefPct += g.dDefPct || 0;
      out.dSheer += g.dSheer || 0;
      out.dDmg += g.dDmg || 0;
      out.dCr += g.dCr || 0;
      out.dCd += g.dCd || 0;
      out.dLacDmg += g.dLacDmg || 0;
      out.dPen += g.dPen || 0;
      out.dDefShred += g.dDefShred || 0;
      out.dResShred += g.dResShred || 0;
      out.dAp += g.dAp || 0;
      out.dAnomDmg += g.dAnomDmg || 0;
      out.dDisorderDmg += g.dDisorderDmg || 0;
      out.dBuildup += g.dBuildup || 0;
      out.dStunMult += g.dStunMult || 0;
      out.dSharpMult += g.dSharpMult || 0;
      out.dRefringe += g.dRefringe || 0;
    }
    out.dDazePower = grad.dDazePower || 0;
    return out;
  }

  // Carry-aware Pass-1/initial sensitivities (scaled by estTeamRef)
  const mates = activeMembers.filter((_, j) => j !== m.idx);
  const hasRup = mates.some((x) => x.ch.wt === "Rupture");
  const hasArm = mates.some((x) => x.ch.wt === "Armorer");
  const hasNonRup = mates.some((x) => x.ch.wt !== "Rupture");
  const hasAtkCarry = mates.some((x) => x.ch.wt === "Attack" || x.ch.wt === "Anomaly" || (x.ch.wt !== "Armorer" && x.ch.wt !== "Rupture"));
  const hasCrit = mates.some((x) => x.ch.wt === "Attack" || x.ch.wt === "Rupture" || x.ch.id === "1091");
  const hasAnom = mates.some((x) => x.ch.eb !== "Lumiflux" && (x.ch.wt === "Anomaly" || x.ch.prof?.anom_split));
  const atkFactor = hasAtkCarry ? 1.0 : (hasRup ? 0.35 : 0.0);

  return {
    ...zero,
    dAtkFlat: (estTeamRef / 3600) * 0.90 * atkFactor,
    dAtkPct: estTeamRef * 0.45 * atkFactor,
    dDefFlat: hasArm ? (estTeamRef / 3000) * 1.15 : 0,
    dSheer: hasRup ? (estTeamRef / 2600) * 1.15 : 0,
    dDmg: estTeamRef * 0.55,
    dCd: hasCrit ? estTeamRef * 0.48 : 0,
    dLacDmg: hasArm ? estTeamRef * 0.60 : 0,
    dPen: hasNonRup ? estTeamRef * 0.60 : 0,
    dDefShred: hasNonRup ? estTeamRef * 0.55 : 0,
    dSharpMult: hasArm ? estTeamRef * 0.90 : 0,
    dRefringe: hasAnom ? estTeamRef * 0.55 : 0,
    dDazePower: m.ch.wt === "Stun" ? estTeamRef * 0.055 : 0
  };
}

function canFastShiftDisc45(
  ch: any,
  refK: CompiledSlotKernel,
  d5_0: string,
  d5: string,
  ctx: any
): boolean {
  if (refK.customEvalFallback && !(refK as any)._isPureMateDisFallback) return false;
  const cid = ch.id;
  if (cid === "1211" || cid === "1031" || cid === "1111") return false;
  const penChanged = d5 !== d5_0 && (d5 === "PEN" || d5_0 === "PEN");
  if (penChanged) {
    if (refK.abUsesUnderlay) return false;
    if (refK.formulaKind === "anomaly" && ctx.anomCtx?.squadJaneCrit?.active && cid !== "1261") {
      const ownBar = resolveAgentAnomalyBar(ch);
      if (ownBar === "Physical" || ownBar === "HonedEdge") return false;
    }
  }
  return true;
}

interface Disc45Delta {
  dAtk: number;
  dHp: number;
  dDef: number;
  dCr: number;
  dCd: number;
  dAp: number;
  dElem: number;
  dPen: number;
  newTotalPen: number;
  newBaseDefM0: number;
  newAnomBaseDefM0: number;
}

function computeDisc45Delta(
  refK: CompiledSlotKernel,
  refBaseEval: any,
  d4_0: string,
  d5_0: string,
  d4: string,
  d5: string,
  d6: string
): { delta: Disc45Delta; baseSt: any } {
  const refSt = refBaseEval.st;
  const refBd = refBaseEval.breakdown;
  if (d4 === d4_0 && d5 === d5_0) {
    return {
      delta: {
        dAtk: 0, dHp: 0, dDef: 0, dCr: 0, dCd: 0, dAp: 0, dElem: 0, dPen: 0,
        newTotalPen: refK.totalPen, newBaseDefM0: refK.baseDefM0, newAnomBaseDefM0: refK.anomBaseDefM0 ?? refK.baseDefM0
      },
      baseSt: refSt
    };
  }
  const dAtkPct = ((d4 === "ATK%" ? 0.30 : 0) + (d5 === "ATK%" ? 0.30 : 0)) - ((d4_0 === "ATK%" ? 0.30 : 0) + (d5_0 === "ATK%" ? 0.30 : 0));
  const dHpPct  = ((d4 === "HP%" ? 0.30 : 0)  + (d5 === "HP%" ? 0.30 : 0))  - ((d4_0 === "HP%" ? 0.30 : 0)  + (d5_0 === "HP%" ? 0.30 : 0));
  const dDefPct = ((d4 === "DEF%" ? 0.48 : 0) + (d5 === "DEF%" ? 0.48 : 0)) - ((d4_0 === "DEF%" ? 0.48 : 0) + (d5_0 === "DEF%" ? 0.48 : 0));
  const dCr     = (d4 === "CR" ? 0.24 : 0)   - (d4_0 === "CR" ? 0.24 : 0);
  const dCd     = (d4 === "CD" ? 0.48 : 0)   - (d4_0 === "CD" ? 0.48 : 0);
  const dAp     = (d4 === "AP" ? 92.0 : 0)   - (d4_0 === "AP" ? 92.0 : 0);
  const dElem   = (d5 === "ELEM" ? 0.30 : 0) - (d5_0 === "ELEM" ? 0.30 : 0);
  const dPen    = (d5 === "PEN" ? 0.24 : 0)  - (d5_0 === "PEN" ? 0.24 : 0);

  const bAtk = refK.atkPerRollPct / 0.03;
  const bHp = refK.hpPerRollPct / 0.03;
  const bDef = refK.defPerRollPct / 0.048;
  const dAtk = dAtkPct * bAtk;
  const dHp = dHpPct * bHp;
  const dDef = dDefPct * bDef;

  let newTotalPen = refK.totalPen;
  let newBaseDefM0 = refK.baseDefM0;
  let newAnomBaseDefM0 = refK.anomBaseDefM0 ?? refK.baseDefM0;
  if (dPen !== 0) {
    const rawPen0 = refBd.rawTotalPen ?? refK.totalPen;
    newTotalPen = Math.min(1.0, rawPen0 + dPen);
    if (refK.formulaKind !== "rupture") {
      const defM0Pair = computeWeightedBaseDefM0(refK, newTotalPen);
      newBaseDefM0 = defM0Pair.baseDefM0;
      newAnomBaseDefM0 = defM0Pair.anomBaseDefM0;
    }
  }

  const init_def = refK.baseInitDef + dDef;
  const init_hp = refK.baseInitHp + dHp;
  const init_atk = (refK.baseInitAtk + dAtk) + refK.benDefToAtkRate * init_def;
  const newSheetCd = refK.baseSheetCd + dCd;
  const armCrConv = refK.armorerCdToCr > 0 ? Math.max(0, newSheetCd) * refK.armorerCdToCr : 0;
  const init_cr = (refK.baseInitCr + dCr) + armCrConv + refK.zhaoHpToCrRate * init_hp;
  const init_cd = refK.baseInitCd + dCd;
  const init_ap = refK.baseInitAp + dAp;
  const init_pen = (refSt.init_pen || 0) + dPen;

  const oldImpExtra = refK.jufufuAtkToImp && refSt.init_atk > 2800
    ? Math.min(20, Math.floor((refSt.init_atk - 2800) / 100) * 3.4) * refK.coreBuffScale
    : (refK.dialynCrToImp && refSt.init_cr > 0.50
      ? Math.min(100, (refSt.init_cr - 0.50) * 200) * refK.coreBuffScale
      : 0);
  const newImpExtra = refK.jufufuAtkToImp && init_atk > 2800
    ? Math.min(20, Math.floor((init_atk - 2800) / 100) * 3.4) * refK.coreBuffScale
    : (refK.dialynCrToImp && init_cr > 0.50
      ? Math.min(100, (init_cr - 0.50) * 200) * refK.coreBuffScale
      : 0);
  const init_imp = refSt.init_imp - oldImpExtra + newImpExtra;

  const baseSt = {
    ...refSt,
    init_atk,
    init_hp,
    init_def,
    init_cr,
    init_cd,
    init_ap,
    init_pen,
    init_imp,
    d4,
    d5,
    d6
  };
  return {
    delta: { dAtk, dHp, dDef, dCr, dCd, dAp, dElem, dPen, newTotalPen, newBaseDefM0, newAnomBaseDefM0 },
    baseSt
  };
}

function buildSlotTeamUtilFn(
  m: any,
  bst: any,
  sens: TeammateSensitivities,
  ctx: any,
  potOn: boolean,
  zeroReference = false
) {
  const coreScale = bst.coreBuffScale ?? 1.0;
  const isKotsBlocked = m.fourPc === "山大王" && ctx.kotsOwnerCid && ctx.kotsOwnerCid !== m.ch.id;
  const isRedwingBlocked = m.fourPc === "赤翼" && ctx.redwingOwnerCid && ctx.redwingOwnerCid !== m.ch.id;
  const effFourPcForUtil = (isKotsBlocked || isRedwingBlocked) ? "无" : m.fourPc;
  const impBuff = bst.eff.c_imp_pct + (m.ch.id === "1161" && m.aa.active ? 0.20 : 0) + (m.ch.id === "1141" && potOn ? 0.15 : 0);
  const impExtra0 = (m.ch.id === "1391" && potOn && bst.init_atk > 2800)
    ? Math.min(20, Math.floor((bst.init_atk - 2800) / 100) * 3.4) * coreScale
    : (m.ch.id === "1481" && bst.init_cr > 0.50
      ? Math.min(100, (bst.init_cr - 0.50) * 200) * coreScale
      : 0);
  const baseEffImp = (bst.init_imp - impExtra0 + bst.eff.c_imp_flat) * (1 + impBuff);
  let baseDazeAdd = bst.d2a.daze_pct + bst.d2b.daze_pct + bst.f4.daze_pct + bst.eff.daze_pct + (ctx.teamDazeBuff || 0);
  if (m.ch.id === "1251" && m.aa.active) baseDazeAdd += 0.20 * 0.55;
  else if (m.ch.id === "1391" && potOn) baseDazeAdd += 0.25;
  else if (m.ch.id === "1011" && m.aa.active) baseDazeAdd += 0.08;
  const dazeResM = Math.max(0.2, calcDazeResMult(ctx.enemyElemResByElem?.[m.ch.eb] ?? 0));

  return buildExactTeamUtilityEvaluator(
    m.ch,
    m.m,
    effFourPcForUtil,
    m.aa.active,
    potOn,
    coreScale,
    m.uptime,
    m.cfg?.fourPcUptime !== undefined ? Number(m.cfg.fourPcUptime) : 1.0,
    ctx.anomCount || 0,
    (m.ch.prof?.self_cr || 0) * coreScale + (bst.eff?.c_cr || 0),
    baseEffImp,
    baseDazeAdd,
    (bst.mods.daze_lv_mult || 1.0) * dazeResM,
    sens,
    {
      initAtk: zeroReference ? Math.min(1900, bst.init_atk) : bst.init_atk,
      initHp: zeroReference ? Math.min(18000, bst.init_hp) : bst.init_hp,
      initDef: zeroReference ? Math.min(1200, bst.init_def) : bst.init_def,
      initCr: zeroReference ? Math.min(0.45, bst.init_cr) : bst.init_cr,
      initAp: zeroReference ? Math.min(200, bst.init_ap) : bst.init_ap,
      initImpExtra: zeroReference ? 0 : impExtra0,
      luciaCapAdd: bst.mods.tb_lucia_sheer_cap_add || 0,
      luciaRateAdd: bst.mods.tb_lucia_sheer_rate_add || 0
    },
    m.ch.customTeamBuff?.enabled ? m.ch.customTeamBuff : null
  );
}

// Pure, mathematically stale-proof LRU memo keyed by ALL numeric inputs of CompiledSlotKernel + TeammateSensitivities
// (auto-invalidated on getRegistryVersion() bump; never caches customEvalFallback).
const KERNEL_OPT_CACHE = new Map<string, { sub: Record<string, number>; rawDmg: number; score: number }>();
const KERNEL_OPT_CACHE_MAX = 2048;
let kernelOptCacheRegVer = -1;

function buildPureKernelOptKey(
  k: CompiledSlotKernel,
  m: any,
  ctx: any,
  sens: TeammateSensitivities,
  hasUtil: boolean,
  d4: string,
  d5: string,
  d6: string,
  b: number,
  cap: number,
  rotWeight: number,
  fastSearch: boolean
): string {
  const q4 = (v: number) => Math.round((v || 0) * 1e4);
  const q1 = (v: number) => Math.round((v || 0) * 10);
  const core =
    `${k.cid}|${m.m}|${k.fourPc}|${k.wid}|${k.formulaKind}|${k.aaActive ? 1 : 0}|${k.potOn ? 1 : 0}|${d4}/${d5}/${d6}|${b}|${cap}|${fastSearch ? 1 : 0}|` +
    `${q4(k.coreBuffScale)}|${q4(rotWeight)}|${q1(k.baseInitAtk)}|${q1(k.atkPerRollPct)}|${q1(k.baseInitHp)}|${q1(k.hpPerRollPct)}|${q1(k.baseInitDef)}|${q1(k.defPerRollPct)}|` +
    `${q4(k.baseSheetCd)}|${q4(k.baseInitCr)}|${q4(k.baseInitCd)}|${q1(k.baseInitAp)}|${q1(k.basePenFlat)}|` +
    `${q4(k.cAtkMult)}|${q1(k.cAtkFlat0)}|${q4(k.cHpMult)}|${q4(k.cDefMult)}|${q1(k.cDefFlat0)}|${q4(k.cCrOffset)}|${q4(k.cCdOffset)}|${q1(k.cApOffset)}|` +
    `${q4(k.cdResM)}|${q4(k.cdSub || 0)}|${q4(k.cdSubUptime || 0)}|${q4(k.armorerCdResM)}|${q4(k.lacDmg)}|${q4(k.universalDmgBonus)}|${q4(k.skillCatDmgBonus)}|${q4(k.directDmgMult)}|` +
    `${q4(k.sheerDmgZone)}|${q4(k.sharpDmgZone)}|${q4(k.anomDmgZone)}|${q4(k.disorderDmgZone)}|${q4(k.abloomDmgZone)}|` +
    `${q1(k.enemyDef)}|${k.agentLv}|${q4(k.baseShred)}|${q4(k.totalPen)}|${q4(k.defIgnExtra)}|${q4(k.asDefIgn)}|${q4(k.abDefIgn)}|` +
    `${q4(k.miasma.defBonus)}|${q4(k.miasma.dmgRed)}|${q4(k.miasma.uptime)}|${q4(k.resM)}|${q4(k.stunMult)}|${q4(k.inStunVal)}|${q4(k.outStunVal)}|` +
    `${q4(k.mvScaleMult)}|${q4(k.skillLvMult)}|${q4(k.procMult)}|${q4(k.aaProc)}|${q1(k.sheerFlat)}|${q4(k.directExtraMult)}|` +
    `${q4(k.hugoTotScale)}|${q4(k.armorerDirectFactor)}|${q4(k.armorerMaimFactor)}|${q4(k.armorerJinmieMult)}|${q4(k.bigCylinderDefScale)}|${q4(k.bloodmarrowScale)}|${q4(k.timeweaverWepDisorder)}|` +
    `${q4(k.spDirect)}|${q4(k.spAnom)}|${q4(k.spDisorder)}|${q4(k.spAbloom)}|${q4(k.baseAmFactor)}|${q4(k.miyabiBaseBuildup)}|${q4(k.anomConstMult)}|${q4(k.disConstMult)}|${q4(k.disStunMult)}|` +
    `${q1(k.abUnderlayBaseDmg)}|${q4(k.abSelfBlendShare || 0)}|${q4(k.abOwnConstMult)}|${k.abScalesWithAp ? 1 : 0}|${q1(k.abApDivisor)}|${q4(k.abMateDefIgn || 0)}|${q4(k.fixedAnomCrit)}|${q4(k.fixedDisorderCrit)}|${q4(k.fixedAbloomCrit)}|` +
    `${q1(k.remielleUnderlayPower)}|${q1(k.remielleApPolyC0 || 0)}|${q4(k.remielleApPolyC1 || 0)}|${q4((k.remielleApPolyC2 || 0) * 100)}|${q4(k.remielleSoloApSlope || 0)}|${q4(k.velinaMechMult)}|${q1(k.fixedVortexPreProc || 0)}|${k.isVortexDisorder ? 1 : 0}|${q4(k.anomExtraDefIgn || 0)}|` +
    `${q4(k.yanagiPolApSlope || 0)}|${q4(k.kotsOldCr)}|${q4(k.kotsUptime)}|${q4(k.selfAtkConvRate)}|${q4(k.selfAtkConvScale)}|${k.selfCdConvKind}|${q4(k.selfCdConvScale)}|${q4(k.defIgnExtraWeight)}|${q4(k.asShare)}|${q4(k.dialynExShare)}|${q4(k.hugoTotShare)}|${k.evelynCr80Proc ? 1 : 0}|${q1(k.antonSnapAtk)}|${q1(k.antonSnapAp)}|${q4(k.antonSnapDefM || 0)}|${q4(k.anomResM ?? k.resM)}|${q4(k.disResM ?? k.resM)}|${q4(k.robinHpToDefFlatScale || 0)}|${q4(k.nicoleCorrFactor)}|MD:${q1((k as any)._mateDisKernelConst || 0)}`;
  if (!hasUtil) return core;
  const f4Up = m.cfg?.fourPcUptime !== undefined ? Number(m.cfg.fourPcUptime) : 1.0;
  const kotsOk = (!ctx.kotsOwnerCid || ctx.kotsOwnerCid === k.cid) ? 1 : 0;
  const rwOk = (!ctx.redwingOwnerCid || ctx.redwingOwnerCid === k.cid) ? 1 : 0;
  const elemRes = ctx.enemyElemResByElem?.[m.ch.eb] ?? 0;
  // In fastSearch mode, quantize sensitivity magnitudes to ~2-3% buckets so identical Supports across GoldMatrix rows / Leaderboard tiers share cache hits!
  const qs = fastSearch
    ? (v: number) => (v <= 1e-6 ? 0 : Math.round(Math.log(v) * 40))
    : q1;
  return `${core}|U:${q4(m.uptime)}:${q4(f4Up)}:${ctx.anomCount || 0}:${kotsOk}:${rwOk}:${q4(ctx.teamDazeBuff || 0)}:${q4(elemRes)}:${qs(sens.dAtkFlat)}:${qs(sens.dDefFlat)}:${qs(sens.dSheer)}:${qs(sens.dDmg)}:${qs(sens.dCd)}:${qs(sens.dLacDmg)}:${qs(sens.dSharpMult)}:${qs(sens.dRefringe)}:${qs(sens.dDazePower)}`;
}

// Reusable zero-allocation scratch buffers for ultra-fast (~2 µs) disc pre-screening
const SCREEN_PROBE_VEC = new Int32Array(10);
const SCREEN_OUT_STATE: EvalSubState = {
  initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0,
  penFlat: 0, combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
};

function evalFastDiscProbe(
  ch: any,
  kernel: CompiledSlotKernel,
  teamUtilFn: ((s: EvalSubState) => number) | undefined,
  d4: string,
  d5: string,
  d6: string,
  b: number,
  cap: number,
  rotWeight: number,
  warmStartSub: Record<string, number> | null
): number {
  const evalVec = (): number => {
    const raw = evalCompiledKernelVec(kernel, SCREEN_PROBE_VEC, SCREEN_OUT_STATE);
    const u = teamUtilFn ? teamUtilFn(SCREEN_OUT_STATE) : 0;
    return raw * rotWeight + u;
  };
  let best = -1e18;

  // Probe 1: Role-tailored legal balanced substat allocation (clamped to exact 6-disc per-stat caps)
  SCREEN_PROBE_VEC.fill(0);
  let rem = b;
  const put = (key: string, idx: number, want: number) => {
    if (rem <= 0 || want <= 0) return;
    const c = getPerStatRollCap(key, d4, d5, d6, cap, true);
    const take = Math.min(rem, c, Math.round(want));
    if (take > 0) {
      SCREEN_PROBE_VEC[idx] = take;
      rem -= take;
    }
  };
  const wt = ch.wt;
  const cid = ch.id;
  if (wt === "Armorer") {
    const needCr = Math.max(0, Math.ceil((2.0 - (kernel.baseInitCr + kernel.cCrOffset + (kernel.thornFourPc ? 0.16 : 0))) / 0.024));
    put("CR", IDX_CR, needCr);
    put("DEF%", IDX_DEFP, rem * 0.65);
    put("CD", IDX_CD, rem);
  } else if (wt === "Rupture") {
    const needCr = Math.max(0, Math.ceil((1.0 - (kernel.baseInitCr + kernel.cCrOffset)) / 0.024));
    put("CR", IDX_CR, Math.min(needCr, Math.ceil(b * 0.50)));
    put("CD", IDX_CD, Math.ceil(rem * 0.60));
    put("HP%", IDX_HPP, rem);
  } else if (cid === "1451" || cid === "1661" || cid === "1341") {
    put("HP%", IDX_HPP, b * 0.65);
    put("CR", IDX_CR, rem * 0.5);
    put("CD", IDX_CD, rem);
  } else if (cid === "1311" || cid === "1491" || cid === "1131" || cid === "1151" || cid === "1411" || cid === "1421") {
    put("ATK%", IDX_ATKP, b * 0.60);
    put("CR", IDX_CR, rem * 0.5);
    put("CD", IDX_CD, rem);
  } else if (cid === "1391") {
    const needCr = (kernel.fourPc === "山大王" || kernel.fourPc === "赤翼") ? Math.max(0, Math.ceil((0.50 - (kernel.baseInitCr + kernel.kotsSelfCrOffset)) / 0.024)) : 0;
    put("CR", IDX_CR, needCr);
    put("ATK%", IDX_ATKP, rem * 0.70);
    put("CD", IDX_CD, rem);
  } else if (ch.prof?.anom_split && cid !== "1091") {
    put("AP", IDX_AP, b * 0.60);
    put("ATK%", IDX_ATKP, rem * 0.75);
    put("CR", IDX_CR, rem);
  } else {
    const needCr = Math.max(0, Math.ceil((1.0 - (kernel.baseInitCr + kernel.cCrOffset)) / 0.024));
    put("CR", IDX_CR, Math.min(needCr, Math.ceil(b * 0.50)));
    put("CD", IDX_CD, Math.ceil(rem * 0.65));
    put("ATK%", IDX_ATKP, rem);
  }
  best = Math.max(best, evalVec());

  if (warmStartSub) {
    SCREEN_PROBE_VEC.fill(0);
    let remW = b;
    for (const [k, v] of Object.entries(warmStartSub)) {
      const idx = SUB_KEY_INDEX[k];
      if (idx === undefined || v <= 0 || remW <= 0) continue;
      const c = getPerStatRollCap(k, d4, d5, d6, cap, true);
      const take = Math.min(remW, c, Math.round(v));
      if (take > 0) {
        SCREEN_PROBE_VEC[idx] = take;
        remW -= take;
      }
    }
    best = Math.max(best, evalVec());
  }
  return best;
}

function solveKernelCached(
  kernel: CompiledSlotKernel,
  m: any,
  ctx: any,
  sens: TeammateSensitivities,
  keys: DiscSubKey[],
  d4: string,
  d5: string,
  d6: string,
  b: number,
  cap: number,
  rotWeight: number,
  teamUtilFn: ((s: EvalSubState) => number) | undefined,
  fastSearch: boolean,
  warmStart: Record<string, number> | null
): { sub: Record<string, number>; rawDmg: number; score: number } {
  const regVer = getRegistryVersion();
  if (regVer !== kernelOptCacheRegVer) {
    KERNEL_OPT_CACHE.clear();
    kernelOptCacheRegVer = regVer;
  }
  const canCache = (!kernel.customEvalFallback || Boolean((kernel as any)._isPureMateDisFallback)) && !m.ch.customTeamBuff?.enabled;
  let cacheKey = "";
  if (canCache) {
    cacheKey = buildPureKernelOptKey(kernel, m, ctx, sens, Boolean(teamUtilFn), d4, d5, d6, b, cap, rotWeight, fastSearch);
    const hit = KERNEL_OPT_CACHE.get(cacheKey);
    if (hit) {
      KERNEL_OPT_CACHE.delete(cacheKey);
      KERNEL_OPT_CACHE.set(cacheKey, hit);
      if (!teamUtilFn) return hit;
      // Re-evaluate live teamUtilFn (takes ~2 µs) so the exact d6 reference-point v0 offset is always 100% live!
      SCREEN_PROBE_VEC.fill(0);
      for (const [sk, sv] of Object.entries(hit.sub)) {
        const idx = SUB_KEY_INDEX[sk];
        if (idx !== undefined && sv > 0) SCREEN_PROBE_VEC[idx] = sv;
      }
      const liveRaw = evalCompiledKernelVec(kernel, SCREEN_PROBE_VEC, SCREEN_OUT_STATE);
      return { sub: hit.sub, rawDmg: liveRaw, score: liveRaw * rotWeight + teamUtilFn(SCREEN_OUT_STATE) };
    }
  }
  const solved = optimizeSubstatsCompiled(kernel, {
    candidateKeys: keys,
    d4,
    d5,
    d6,
    rollBudget: b,
    subCap: cap,
    proportionalCap: true,
    rotWeight,
    teamUtilFn,
    fastSearch,
    warmStart
  });
  const rec = { sub: solved.sub, rawDmg: solved.rawDmg, score: solved.score };
  if (canCache) {
    if (KERNEL_OPT_CACHE.size >= KERNEL_OPT_CACHE_MAX) {
      const oldest = KERNEL_OPT_CACHE.keys().next().value;
      if (oldest !== undefined) KERNEL_OPT_CACHE.delete(oldest);
    }
    KERNEL_OPT_CACHE.set(cacheKey, rec);
  }
  return rec;
}

/**
 * Optimizes ALL `(d4, d5, d6)` main-stat + substat combinations for a slot in one shot:
 * - Compiles ONLY 1 base kernel & 1 teamUtilFn per `d6` and mutates `(d4, d5)` scalar offsets IN-PLACE (~0.05 µs!)
 * - Stage 0 ultra-fast (~2 µs/disc) legal probe pre-screen guarantees every `d6` option stays represented
 * - Stage 1 runs `fastSearch` + pure `KERNEL_OPT_CACHE`
 * - In exact mode, Stage 2 polishes top-2 / within-2.5% discs with full exact 2-opt warm-started from Stage 1
 * - Calls full `evalSlotDamage` ONLY ONCE on the single winning `(d4, d5, d6)`!
 */
export function optimizeSlotDiscsCompiled(
  m: any,
  d4Opts: string[],
  d5Opts: string[],
  d6Opts: string[],
  tb: any,
  env: any,
  ctx: any,
  memberIdx: number,
  rotWeight: number,
  activeMembers: any[],
  estTeamRef: number,
  selfMemberCtx: any = null,
  fastSearch = false,
  collectDiscTop = false,
  warmStartSub: Record<string, number> | null = null
) {
  const b = Math.max(0, Math.min(45, Math.round(m.rolls ?? 28)));
  const cap = Math.max(4, Math.min(36, Math.round(m.subCap || 18)));
  const keys = getCandidateSubKeys(m.ch) as DiscSubKey[];
  const potOn = m.cfg?.potOverride === "on" ? true : (m.cfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));
  const sens = buildSensitivitiesForMember(m, activeMembers, estTeamRef);
  const totalCombos = d4Opts.length * d5Opts.length * d6Opts.length;
  const useTwoStage = !fastSearch && totalCombos > 2;
  const mayHaveTeamUtil =
    m.ch.wt === "Support" ||
    m.ch.wt === "Stun" ||
    m.ch.wt === "Defense" ||
    m.ch.id === "1581" ||
    m.ch.id === "1641" ||
    m.ch.id === "1301" ||
    m.ch.id === "1521" ||
    Boolean(m.ch.customTeamBuff?.enabled);

  type RefOrigin = {
    refK: CompiledSlotKernel;
    atk: number; hp: number; def: number; cr: number; sheetCd: number; cd: number;
    ap: number; univDmg: number; totalPen: number; baseDefM0: number; anomBaseDefM0: number;
  };
  type DiscPrep = {
    d4: string;
    d5: string;
    d6: string;
    origin: RefOrigin | null;
    delta: Disc45Delta | null;
    ownKernel: CompiledSlotKernel | null;
    teamUtilFn: ((s: EvalSubState) => number) | undefined;
    baseUtilForDisc: number;
    probeScore: number;
    sub: Record<string, number>;
    rawDmg: number;
    comb: number;
  };

  const applyItemKernel = (item: DiscPrep): CompiledSlotKernel => {
    if (item.ownKernel) return item.ownKernel;
    const o = item.origin!;
    const d = item.delta!;
    const k = o.refK;
    k.baseInitAtk = o.atk + d.dAtk;
    k.baseInitHp = o.hp + d.dHp;
    k.baseInitDef = o.def + d.dDef;
    k.baseInitCr = o.cr + d.dCr;
    k.baseSheetCd = o.sheetCd + d.dCd;
    k.baseInitCd = o.cd + d.dCd;
    k.baseInitAp = o.ap + d.dAp;
    k.universalDmgBonus = o.univDmg + d.dElem;
    k.totalPen = d.newTotalPen;
    k.baseDefM0 = d.newBaseDefM0;
    k.anomBaseDefM0 = d.newAnomBaseDefM0;
    return k;
  };

  const allPrepped: DiscPrep[] = [];
  const perD6Groups: DiscPrep[][] = [];

  for (const d6 of d6Opts) {
    const d4_0 = d4Opts[0];
    const d5_0 = d5Opts[0];
    const refCompiled = buildCompiledSlotKernel(
      m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4_0, d5_0, d6, m.aa.active, tb, env, ctx, m.cfg, memberIdx, selfMemberCtx
    );
    const refK = refCompiled.kernel;
    const refSt = refCompiled.baseEval.st;
    // Zero-referenced d6TeamUtilFn(s) = U(s) - U(0) so capped d4_0/d5_0 NEVER falsely returns null on uncapped (d4,d5)!
    // Exact telescoping identity: d6TeamUtilFn(s) + d6BaseUtil = [U(s) - U(0)] + [(U(refSt) - U_base) - (U(refSt) - U(0))] = U(s) - U_base!
    const d6TeamUtilFn = mayHaveTeamUtil ? (buildSlotTeamUtilFn(m, refSt, sens, ctx, potOn, true) || undefined) : undefined;
    let d6BaseUtil = 0;
    if (mayHaveTeamUtil) {
      d6BaseUtil = (calcMemberTeamBuffUtil(m, refSt, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef;
      if (d6TeamUtilFn) {
        SCREEN_PROBE_VEC.fill(0);
        evalCompiledKernelVec(refK, SCREEN_PROBE_VEC, SCREEN_OUT_STATE);
        d6BaseUtil -= d6TeamUtilFn(SCREEN_OUT_STATE);
      }
    }
    const isRina = m.ch.id === "1211";

    const origin: RefOrigin = {
      refK,
      atk: refK.baseInitAtk,
      hp: refK.baseInitHp,
      def: refK.baseInitDef,
      cr: refK.baseInitCr,
      sheetCd: refK.baseSheetCd,
      cd: refK.baseInitCd,
      ap: refK.baseInitAp,
      univDmg: refK.universalDmgBonus,
      totalPen: refK.totalPen,
      baseDefM0: refK.baseDefM0,
      anomBaseDefM0: refK.anomBaseDefM0 ?? refK.baseDefM0
    };
    const grp: DiscPrep[] = [];

    for (const d4 of d4Opts) {
      for (const d5 of d5Opts) {
        let item: DiscPrep;
        if (d4 === d4_0 && d5 === d5_0) {
          item = {
            d4, d5, d6,
            origin,
            delta: { dAtk: 0, dHp: 0, dDef: 0, dCr: 0, dCd: 0, dAp: 0, dElem: 0, dPen: 0, newTotalPen: origin.totalPen, newBaseDefM0: origin.baseDefM0, newAnomBaseDefM0: origin.anomBaseDefM0 },
            ownKernel: null,
            teamUtilFn: d6TeamUtilFn,
            baseUtilForDisc: d6BaseUtil,
            probeScore: 0, sub: {}, rawDmg: 0, comb: -1e18
          };
        } else if (canFastShiftDisc45(m.ch, refK, d5_0, d5, ctx)) {
          refK.baseInitAtk = origin.atk; refK.baseInitHp = origin.hp; refK.baseInitDef = origin.def;
          refK.baseInitCr = origin.cr; refK.baseSheetCd = origin.sheetCd; refK.baseInitCd = origin.cd;
          refK.baseInitAp = origin.ap; refK.universalDmgBonus = origin.univDmg;
          refK.totalPen = origin.totalPen; refK.baseDefM0 = origin.baseDefM0; refK.anomBaseDefM0 = origin.anomBaseDefM0;
          const shifted = computeDisc45Delta(refK, refCompiled.baseEval, d4_0, d5_0, d4, d5, d6);
          item = {
            d4, d5, d6,
            origin,
            delta: shifted.delta,
            ownKernel: null,
            teamUtilFn: d6TeamUtilFn,
            baseUtilForDisc: d6BaseUtil,
            probeScore: 0, sub: {}, rawDmg: 0, comb: -1e18
          };
        } else {
          const compiled = buildCompiledSlotKernel(
            m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, m.aa.active, tb, env, ctx, m.cfg, memberIdx, selfMemberCtx
          );
          const bst = compiled.baseEval.st;
          item = {
            d4, d5, d6,
            origin: null,
            delta: null,
            ownKernel: compiled.kernel,
            teamUtilFn: isRina ? (buildSlotTeamUtilFn(m, bst, sens, ctx, potOn) || undefined) : d6TeamUtilFn,
            baseUtilForDisc: isRina ? (calcMemberTeamBuffUtil(m, bst, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef : d6BaseUtil,
            probeScore: 0, sub: {}, rawDmg: 0, comb: -1e18
          };
        }

        if (totalCombos > 3) {
          const activeK = applyItemKernel(item);
          item.probeScore = evalFastDiscProbe(m.ch, activeK, item.teamUtilFn, d4, d5, d6, b, cap, rotWeight, warmStartSub) + item.baseUtilForDisc;
        }
        grp.push(item);
        allPrepped.push(item);
      }
    }
    grp.sort((a, b) => b.probeScore - a.probeScore);
    perD6Groups.push(grp);
  }

  // Stage 0 Shortlist: guarantee top candidates from EVERY d6 group!
  let shortlist: DiscPrep[];
  if (totalCombos <= 3) {
    shortlist = allPrepped;
  } else {
    const keepSet = new Set<DiscPrep>();
    const perD6Keep = fastSearch ? 1 : 2;
    for (const grp of perD6Groups) {
      for (let k = 0; k < Math.min(perD6Keep, grp.length); k++) keepSet.add(grp[k]);
    }
    const byGlobal = [...allPrepped].sort((a, b) => b.probeScore - a.probeScore);
    const globalKeep = fastSearch ? 3 : 4;
    for (let k = 0; k < Math.min(globalKeep, byGlobal.length); k++) keepSet.add(byGlobal[k]);
    if (!fastSearch) {
      for (const item of allPrepped) {
        if (`${item.d4}/${item.d5}/${item.d6}` === m.ch.base_disc) keepSet.add(item);
      }
    }
    shortlist = [...keepSet];
  }

  // Stage 1: optimize shortlisted discs with fastSearch + pure KERNEL_OPT_CACHE
  // (Pass warmStart ONLY when from a real prior fixed-point winner so cold calls run exact analytical KKT!)
  for (const item of shortlist) {
    const activeK = applyItemKernel(item);
    const solved = solveKernelCached(
      activeK, m, ctx, sens, keys, item.d4, item.d5, item.d6, b, cap, rotWeight,
      item.teamUtilFn, fastSearch || useTwoStage, warmStartSub
    );
    item.sub = solved.sub;
    item.rawDmg = solved.rawDmg;
    item.comb = solved.score + item.baseUtilForDisc;
  }

  // Stage 2 (exact mode only): full exact 2-opt polish on top-2 (and within 2.5% of leader), warm-started from Stage 1!
  shortlist.sort((a, b) => b.comb - a.comb);
  if (useTwoStage && shortlist.length > 0) {
    const leaderComb = shortlist[0].comb;
    const polishLimit = Math.min(shortlist.length, 3);
    for (let idx = 0; idx < polishLimit; idx++) {
      const item = shortlist[idx];
      if (idx >= 2 && leaderComb > 0 && item.comb < leaderComb * 0.975) break;
      const activeK = applyItemKernel(item);
      const exactSolved = solveKernelCached(
        activeK, m, ctx, sens, keys, item.d4, item.d5, item.d6, b, cap, rotWeight,
        item.teamUtilFn, false, item.sub
      );
      const exactComb = exactSolved.score + item.baseUtilForDisc;
      if (exactComb >= item.comb) {
        item.sub = exactSolved.sub;
        item.rawDmg = exactSolved.rawDmg;
        item.comb = exactComb;
      }
    }
    shortlist.sort((a, b) => b.comb - a.comb);
  }

  // Evaluate ONLY the single winning (d4, d5, d6) via full evalSlotDamage to produce complete breakdown & ledger!
  const win = shortlist[0];
  const best = evalSlotDamage(
    m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, win.d4, win.d5, win.d6, win.sub, m.aa.active, tb, env, ctx, m.cfg, memberIdx, selfMemberCtx
  );
  const winUtilDelta = (calcMemberTeamBuffUtil(m, best.st, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef;
  const winComb = best.rawDmg * rotWeight + winUtilDelta;

  const discTop = collectDiscTop
    ? shortlist.slice(0, 6).map((item, idx) => ({
        disc: `${item.d4}/${item.d5}/${item.d6}`,
        rawDmg: idx === 0 ? best.rawDmg : item.rawDmg,
        combScore: idx === 0 ? winComb : item.comb,
        sub: idx === 0 ? best.st.sub : item.sub,
        bd: idx === 0 ? best.breakdown : null
      }))
    : [];

  return { best, comb: winComb, discTop };
}

export function optimizeSubstatAllocForDisc(
  m: any,
  d4: string,
  d5: string,
  d6: string,
  tb: any,
  env: any,
  ctx: any,
  memberIdx: number,
  rotWeight: number,
  activeMembers: any[],
  estTeamRef: number,
  selfMemberCtx: any = null
) {
  const res = optimizeSlotDiscsCompiled(
    m, [d4], [d5], [d6], tb, env, ctx, memberIdx, rotWeight, activeMembers, estTeamRef, selfMemberCtx, false, false
  );
  return { r: res.best, comb: res.comb };
}

export function getAutoRotationWeights(activeMembers) {
  const n = activeMembers.length;
  if (n === 0) return [];
  if (n === 1) return [1.0];
  const isDpsRole = wt => wt === "Attack" || wt === "Anomaly" || wt === "Rupture" || wt === "Armorer";
  const dpsIndices = activeMembers.map((m, i) => isDpsRole(m.ch.wt) ? i : -1).filter(i => i >= 0);
  const anomIndices = activeMembers.map((m, i) => m.ch.wt === "Anomaly" ? i : -1).filter(i => i >= 0);
  const supWeight = m => m.ch.id === "1031" ? 0.50 : (["1131","1151","1411","1451","1491","1341","1071","1271","1661"].includes(m.ch.id) ? 0.40 : 0.32);
  const stunWeight = m => ["1361","1391","1481","1511","1571","1621"].includes(m.ch.id) ? 0.50 : 0.40;
  const w = new Array(n).fill(0.32);
  if (anomIndices.length === 3) return [0.82, 0.70, 0.62];
  if (anomIndices.length === 2) {
    activeMembers.forEach((m, i) => {
      if (m.ch.wt === "Anomaly") w[i] = (i === anomIndices[0]) ? 0.90 : 0.64;
      else if (m.ch.wt === "Stun") w[i] = m.ch.id === "1511" ? 0.52 : 0.40;
      else w[i] = supWeight(m);
    });
    return w;
  }
  if (dpsIndices.length >= 2) {
    activeMembers.forEach((m, i) => {
      if (isDpsRole(m.ch.wt)) w[i] = (i === dpsIndices[0]) ? 0.88 : ((m.ch.id === "1301" || m.ch.id === "1461") ? 0.68 : 0.58);
      else if (m.ch.wt === "Stun") w[i] = stunWeight(m);
      else w[i] = supWeight(m);
    });
    return w;
  }
  const mainIdx = dpsIndices.length === 1 ? dpsIndices[0] : 0;
  activeMembers.forEach((m, i) => {
    if (i === mainIdx) w[i] = 1.00;
    else if (m.ch.wt === "Stun") w[i] = stunWeight(m);
    else w[i] = supWeight(m);
  });
  return w;
}

export function emptyTeamBuffs() {
  return {
    atk_flat: 0, atk_pct: 0, hp_pct: 0, def_flat: 0, def_pct: 0, sheer: 0, sheer_dmg: 0,
    dmg: 0, dmg_chain: 0, dmg_aftershock: 0, cr: 0, cd: 0,
    def_shred: 0, def_ign_abloom: 0, def_ign_aftershock: 0, pen: 0, res_shred: 0,
    stun_mult: 0, stun_mult_alltime: 0,
    ap: 0, anom_dmg: 0, disorder_dmg: 0, buildup: 0, buildup_res_shred: 0, lac_dmg: 0, sharp_mult: 0,
    refringe_mult: 0, extra_mult: 1.0, phoenix_crit: null
  };
}

export function mergeBuffs(target, add) {
  target.atk_flat += add.atk_flat; target.atk_pct += add.atk_pct;
  target.hp_pct += add.hp_pct; target.def_flat += add.def_flat; target.def_pct += add.def_pct;
  target.sheer += add.sheer; target.sheer_dmg = (target.sheer_dmg || 0) + (add.sheer_dmg || 0);
  target.dmg += add.dmg;
  target.dmg_chain += add.dmg_chain; target.dmg_aftershock += add.dmg_aftershock;
  target.cr += add.cr; target.cd += add.cd;
  target.def_shred += add.def_shred;
  target.def_ign_abloom = Math.max(target.def_ign_abloom, add.def_ign_abloom);
  target.def_ign_aftershock = Math.max(target.def_ign_aftershock, add.def_ign_aftershock);
  target.pen += add.pen; target.res_shred += add.res_shred;
  target.stun_mult += add.stun_mult; target.stun_mult_alltime += add.stun_mult_alltime;
  target.ap += add.ap; target.anom_dmg += add.anom_dmg; target.disorder_dmg += add.disorder_dmg;
  target.buildup += add.buildup; target.buildup_res_shred = (target.buildup_res_shred || 0) + (add.buildup_res_shred || 0);
  target.lac_dmg += add.lac_dmg; target.sharp_mult += (add.sharp_mult || 0);
  target.refringe_mult += add.refringe_mult;
  target.extra_mult *= add.extra_mult;
  if (add.phoenix_crit) {
    if (!target.phoenix_crit || (add.phoenix_crit.cr * add.phoenix_crit.cd > target.phoenix_crit.cr * target.phoenix_crit.cd)) {
      target.phoenix_crit = add.phoenix_crit;
    }
  }
}

export function calcStunnerDazePower(m, st, ctx) {
  const cid = m.ch.id, eff = st.eff, potOn = ctx.potAwakening !== false;
  const coreScale = st.coreBuffScale ?? 1.0;
  const impBuff = eff.c_imp_pct + (cid === "1161" && m.aa.active ? 0.20 : 0) + (cid === "1141" && potOn ? 0.15 : 0);
  const effImp = (st.init_imp + eff.c_imp_flat) * (1 + impBuff);
  let dazeAdd = st.d2a.daze_pct + st.d2b.daze_pct + st.f4.daze_pct + eff.daze_pct + (ctx.teamDazeBuff || 0);
  if (cid === "1361" && m.aa.active) {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + eff.c_cr;
    if (crNow > 0.40) dazeAdd += Math.min(0.75, (crNow - 0.40) * 1.5) * 0.65;
  } else if (cid === "1251" && m.aa.active) {
    dazeAdd += 0.20 * 0.55;
  } else if (cid === "1391" && potOn) {
    dazeAdd += 0.25;
  } else if (cid === "1011" && m.aa.active) {
    dazeAdd += 0.08;
  }
  // Authentic ZZZ Elemental RES scaling on Daze (-20% Weak -> 1.20x, +20% Res -> 0.80x) (#5 C8)
  const elemRes = ctx.enemyElemResByElem?.[m.ch.eb] ?? 0;
  const dazeResMult = Math.max(0.2, calcDazeResMult(elemRes));
  return (effImp / 165.0) * ((1 + dazeAdd) / 1.18) * (st.mods.daze_lv_mult || 1) * dazeResMult;
}

export function calcMemberTeamBuffUtil(m, st, activeMembers, ctx) {
  if (activeMembers.length <= 1) {
    return m.ch.wt === "Stun" ? (calcStunnerDazePower(m, st, ctx) - 1.0) * 0.25 : 0;
  }
  const cid = m.ch.id, wt = m.ch.wt, aa = m.aa.active, mods = st.mods, eff = st.eff;
  const coreScale = st.coreBuffScale ?? 1.0;
  const potOn = ctx.potAwakening !== false;
  let u = 0;

  // Carry-aware teammate composition checks (prevents pumping useless ATK on Armorer or PEN on Rupture! #6 C4)
  const mates = activeMembers.filter((_, j) => j !== m.idx);
  const hasRupMate = mates.some((x) => x.ch.wt === "Rupture");
  const hasArmMate = mates.some((x) => x.ch.wt === "Armorer");
  const hasNonRupMate = mates.some((x) => x.ch.wt !== "Rupture");
  const hasAtkCarryMate = mates.some((x) => x.ch.wt === "Attack" || x.ch.wt === "Anomaly" || (x.ch.wt !== "Armorer" && x.ch.wt !== "Rupture"));
  const hasCritMate = mates.some((x) => x.ch.wt === "Attack" || x.ch.wt === "Rupture" || x.ch.id === "1091");
  const hasIceFireMate = mates.some((x) => x.ch.eb === "Ice" || x.ch.eb === "Fire");
  // ATK weight factor: 1.0 for Attack/Anomaly carries, 0.35 for Rupture-only (0.3*ATK->Sheer), 0.0 for Armorer-only (DEF scaling!)
  const atkScaleFactor = hasAtkCarryMate ? 1.0 : (hasRupMate ? 0.35 : 0.0);

  // If exact first-order teammate sensitivity derivatives are attached during fixed-point iteration,
  // use exact marginal DPS valuation per buff stat instead of carry-blind heuristics!
  const grad = m.teammateGrad;
  if (grad && grad.totalRef > 1) {
    const srcDummy = { ...m, sheet: st };
    let exactTeamDelta = 0;
    const isKotsOwner = st.fourPc === "山大王" && wt === "Stun" && (!ctx.kotsOwnerCid || ctx.kotsOwnerCid === cid);
    const isRedwingOwner = st.fourPc === "赤翼" && wt === "Stun" && (!ctx.redwingOwnerCid || ctx.redwingOwnerCid === cid);
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + eff.c_cr;
    if (isKotsOwner) {
      const kotsCd = (crNow >= 0.50 ? 0.30 : 0.15) * m.uptime;
      exactTeamDelta += grad.dCd * kotsCd;
    } else if (isRedwingOwner && hasArmMate) {
      const rwSharp = (crNow >= 0.50 ? 0.08 : 0.0) * m.uptime;
      exactTeamDelta += grad.dSharpMult * rwSharp;
    }
    for (const dst of mates) {
      const pairB = computePairBuff(srcDummy, dst, ctx, []);
      const g = grad.bySlotIdx?.[dst.idx];
      if (!g) continue;
      exactTeamDelta +=
        g.dAtkFlat * pairB.atk_flat +
        g.dAtkPct * pairB.atk_pct +
        g.dHpPct * pairB.hp_pct +
        g.dDefFlat * pairB.def_flat +
        g.dDefPct * pairB.def_pct +
        g.dSheer * pairB.sheer +
        g.dDmg * pairB.dmg +
        g.dCr * pairB.cr +
        g.dCd * pairB.cd +
        g.dLacDmg * pairB.lac_dmg +
        g.dPen * pairB.pen +
        g.dDefShred * pairB.def_shred +
        g.dResShred * pairB.res_shred +
        g.dAp * pairB.ap +
        g.dAnomDmg * pairB.anom_dmg +
        g.dDisorderDmg * pairB.disorder_dmg +
        g.dBuildup * pairB.buildup +
        g.dStunMult * (pairB.stun_mult + pairB.stun_mult_alltime) +
        g.dSharpMult * pairB.sharp_mult +
        g.dRefringe * pairB.refringe_mult;
      if (pairB.phoenix_crit) {
        exactTeamDelta += g.dAnomDmg * (pairB.phoenix_crit.cr * pairB.phoenix_crit.cd);
      }
    }
    if (wt === "Stun") {
      const dp = calcStunnerDazePower(m, st, ctx);
      exactTeamDelta += grad.dDazePower * (dp - 1.0);
    }
    // Small ER sustainability bonus for energy-gated supports
    if (["1311", "1491", "1131", "1151", "1211", "1451", "1661", "1621"].includes(cid)) {
      const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
      exactTeamDelta += Math.min(0.025, Math.max(0, effEr - 1.5) * 0.018) * grad.totalRef;
    }
    return exactTeamDelta / Math.max(1, grad.totalRef);
  }

  if (st.fourPc === "山大王" && wt === "Stun" && hasCritMate) {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + eff.c_cr;
    if (crNow >= 0.50) u += 0.068 * m.uptime;
    else u += Math.max(0, crNow / 0.50) * 0.020 * m.uptime;
  } else if (st.fourPc === "赤翼" && wt === "Stun") {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) * coreScale + eff.c_cr;
    if (hasArmMate) {
      if (crNow >= 0.50) u += 0.072 * m.uptime;
      else u += Math.max(0, crNow / 0.50) * 0.022 * m.uptime;
    }
  }

  if (m.ch.customTeamBuff?.enabled && m.ch.customTeamBuff.convFrom && m.ch.customTeamBuff.convRate) {
    const ctb = m.ch.customTeamBuff;
    const v = Math.max(0, (st[ctb.convFrom] || 0) - (ctb.convThreshold || 0)) * ctb.convRate;
    const capped = ctb.convCap > 0 ? Math.min(ctb.convCap, v) : v;
    u += (capped / (ctb.convCap > 10 ? ctb.convCap : 1)) * 0.55;
  }

  if (cid === "1311") {
    const astraRate = m.m >= 2 ? 0.54 : 0.35;
    const astraCap = m.m >= 2 ? 1600 : 1200;
    u += (Math.min(astraCap, st.init_atk * astraRate) / 3600) * 0.90 * atkScaleFactor;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.055, Math.max(0, effEr - 1.5) * 0.045);
  } else if (cid === "1491") {
    u += (Math.min(1050, st.init_atk * 0.30) / 3600) * 0.90 * atkScaleFactor;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.052, Math.max(0, effEr - 1.5) * 0.042);
  } else if (cid === "1131") {
    u += (Math.min(1000, st.init_atk * 0.40) / 3600) * 0.85 * atkScaleFactor;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.040, Math.max(0, effEr - 1.4) * 0.032);
  } else if (cid === "1151") {
    u += (Math.min(600, st.init_atk * 0.258 + 104) / 3600) * 0.80 * atkScaleFactor;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.040, Math.max(0, effEr - 1.4) * 0.032);
  } else if (cid === "1411") {
    u += (Math.min(1200, st.init_atk * 0.40) / 3600) * 0.95 * atkScaleFactor;
    if (aa) {
      const amOver = Math.max(0, Math.min(100, (st.init_am + eff.c_am_flat) - 100));
      u += (amOver * 0.002 * mods.tb_anom_aa_mult) * 0.60;
    }
  } else if (cid === "1451") {
    const cap = 900 + mods.tb_lucia_sheer_cap_add, rate = 7.4 + mods.tb_lucia_sheer_rate_add;
    if (hasRupMate) {
      u += (Math.min(cap, 12 + Math.floor(st.init_hp / 200) * rate) / 2600) * 1.15;
      if (st.init_hp >= 24000) u += 0.008;
    }
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.006, Math.max(0, effEr - 1.5) * 0.006);
  } else if (cid === "1341") {
    if (aa) u += Math.min(0.30, Math.max(0, st.init_hp - 15000) / 400 * 0.01) * 0.55;
  } else if (cid === "1661") {
    const robDef = Math.min(800, Math.max(0, st.init_hp - 16000) * 0.08) * 1.25;
    if (hasArmMate) {
      u += (robDef / 3000) * 1.15;
      if (st.init_hp >= 26000) u += 0.008;
    }
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.005, Math.max(0, effEr - 1.3) * 0.005);
  } else if (cid === "1421" && hasRupMate) {
    const panRate = mods.tb_pan_m6 ? 0.24 : 0.18, panCap = mods.tb_pan_m6 ? 720 : 540;
    u += (Math.min(panCap, st.init_atk * panRate) / 2600) * 0.95;
  } else if (cid === "1211") {
    if (hasNonRupMate) {
      const penBuff = calcRinaPenBuff(st.init_pen, coreScale, mods.tb_pen_mult, 1.0, 1.0);
      u += penBuff * 0.60;
    }
    if (potOn) u += (Math.min(576, st.init_pen * 800) / 3600) * 0.5 * atkScaleFactor + (hasArmMate ? (Math.min(468, st.init_pen * 650) / 3200) * 0.6 : 0);
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.035, Math.max(0, effEr - 1.4) * 0.028);
  } else if (cid === "1391") {
    if (hasCritMate) {
      const extraCd = st.init_atk >= 2800 ? Math.min(0.30, Math.floor((st.init_atk - 2800) / 100) * 0.05) : 0;
      u += extraCd * 0.48;
    }
    if (potOn && st.init_atk >= 2800) {
      u += Math.min(20, Math.floor((st.init_atk - 2800) / 100) * 3.4) * coreScale * 0.0012;
    }
  } else if (cid === "1161" && aa && hasIceFireMate) {
    const cImp = (st.init_imp + eff.c_imp_flat) * (1 + 0.20 + eff.c_imp_pct);
    u += Math.min(0.75, 0.25 + Math.max(0, cImp - 170) / 10 * 0.05) * mods.tb_lighter_elation_mult * 0.52;
  } else if (cid === "1621") {
    u += (hasArmMate ? Math.min(0.20, st.init_cr * 0.20) * 0.60 : (hasCritMate ? Math.min(0.40, st.init_cr * 0.40) * 0.48 : 0));
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.035, Math.max(0, effEr - 1.5) * 0.028);
  } else if (cid === "1581" && activeMembers.length >= 2) {
    if (aa) {
      const rate = ctx.anomCount >= 3 ? 0.40 : (ctx.anomCount === 2 ? 0.12 : 0.06);
      u += (Math.min(1600, st.init_atk * rate) / 3600) * 0.65 * atkScaleFactor;
    }
    const nonLumMates = activeMembers.filter((x, j) => j !== m.idx && x.ch.eb !== "Lumiflux" && (x.ch.wt === "Anomaly" || x.ch.prof?.anom_split)).length;
    if (nonLumMates >= 1) {
      const estAp = st.init_ap + eff.c_ap + st.f4.c_ap + 30;
      u += (estAp * 0.0002) * 0.55 * m.uptime;
    }
  } else if (cid === "1641" && activeMembers.length >= 2) {
    const pcr = Math.min(1.0, 0.30 + Math.max(0, st.init_am - 155) * 0.007);
    const pcd = 0.25 + (aa ? 0.15 : 0) + (mods.anom_crit_cd_add || 0);
    const otherAnom = activeMembers.filter((x, j) => j !== m.idx && (x.ch.wt === "Anomaly" || x.ch.prof?.anom_split)).length;
    if (otherAnom >= 1) u += pcr * pcd * Math.min(0.90, 0.58 * otherAnom) * m.uptime;
  } else if (cid === "1301" && activeMembers.length >= 2) {
    const atkBuff = st.init_er >= 1.6 ? Math.min(700, 280 + ((st.init_er - 1.6) / 0.1) * 20) : 280;
    u += (atkBuff / 3600) * 0.65 * m.uptime * atkScaleFactor;
  } else if (cid === "1521" && activeMembers.length >= 2 && hasNonRupMate) {
    const defShred = 0.06 + (st.init_er > 1.4 ? Math.min(0.19, (st.init_er - 1.4) / 0.12 * 0.01) : 0);
    u += defShred * 0.55 * m.uptime;
  }
  if (wt === "Stun") {
    const dp = calcStunnerDazePower(m, st, ctx);
    u += (dp - 1.0) * 0.055;
  }
  return u;
}

// ============================================================================
// Main Team Simulator V3 (Full Swap-Cancel + Bangboo + 3-Mode Gear + DPR/DPS)
// ============================================================================

const OFF_FIELD_ASTRAL_CIDS = new Set(["1171", "1331", "1361", "1351", "1301", "1661", "1581"]);

function buildConvergedCombatStatsMap(
  activeMembers: any[],
  slotResults: any[],
  env: any,
  ctx: any
): Record<string, ConvergedMemberCombatStats> {
  const out: Record<string, ConvergedMemberCombatStats> = {};
  for (let i = 0; i < activeMembers.length; i++) {
    const m = activeMembers[i];
    const sr = slotResults[i];
    if (!m || !sr || !sr.bd || !sr.st) continue;
    const bd = sr.bd;
    const st = sr.st;
    const tb = sr.tb || emptyTeamBuffs();
    const cid = m.ch.id;
    const eb = m.ch.eb;
    const eff = st.eff || {};
    const freeResShred = ctx.freedomBluesElems?.has(eb) ? 0.20 : 0;
    const ariaM1 = cid === "1501" && m.m >= 1 ? 0.10 : 0;
    const graceM2 = cid === "1181" && m.m >= 2 ? 0.085 : 0;
    const buildupResShred = freeResShred + (tb.buildup_res_shred || 0) + (eff.buildup_res_shred || 0) + ariaM1 + graceM2;
    const effBuildupClean = Math.max(0, (eff.buildup || 0) - ariaM1 - graceM2);
    const stage = resolveEffectiveStageBuff(env.stageBuffs || STAGE_BUFFS.none, m.ch, ctx, env.bossRoomMods || null);
    const bbBuildup = ctx.bangboo?.elemBuildup?.[eb] || 0;
    const cCr = bd.c_cr ?? st.init_cr ?? 0;
    const buildupRate =
      effBuildupClean + (tb.buildup || 0) + (stage.buildup || 0) + bbBuildup +
      (m.ch.prof?.cr_to_buildup ? Math.min(0.80, Math.min(1.0, Math.max(0, cCr))) : 0);
    const enemyElemRes = (env.elemResMap && env.elemResMap[eb] !== undefined)
      ? safeFiniteNum(env.elemResMap[eb], -1.0, 1.0, 0)
      : safeFiniteNum(env.enemyRes, -1.0, 1.0, 0);
    const combatAtk = bd.combat_atk ?? st.init_atk ?? 2500;
    const combatAp = bd.c_ap ?? st.init_ap ?? 100;
    const combatAm = bd.combat_am ?? st.init_am ?? m.ch.am ?? 100;
    out[cid] = {
      cid,
      combatAtk,
      combatAp,
      combatAm,
      combatCr: cCr,
      combatCd: bd.c_cd ?? st.init_cd ?? 0.5,
      buildupRate,
      buildupResShred,
      dmgBonus: bd.baseDmgBonus ?? 0,
      anomDmgZone: bd.dmgZones?.anomDmgZone ?? 0,
      disorderDmgZone: bd.dmgZones?.disorderDmgZone ?? 0,
      penRatio: bd.totalPen ?? st.init_pen ?? 0,
      penFlat: bd.s_pen_flat ?? st.s_pen_flat ?? 0,
      defShred: bd.baseShred ?? 0,
      resIgn: bd.totalResIgn ?? 0,
      agentLv: safeFiniteNum(m.cfg?.agentLv, 1, 60, 60),
      enemyElemRes,
      stunMult: bd.stunMult ?? 1.25,
      sShare: bd.sShare ?? 0.50,
      initAm: st.init_am ?? m.ch.am ?? 100
    };
  }
  return out;
}

/**
 * Computes exact first-order teammate damage sensitivities ∂(weightedDmg_j)/∂buff_b
 * for each teammate j, used to replace carry-blind support/stunner optimization heuristics (#6 C4).
 */
function buildTeammateGradients(activeMembers: any[], slotResults: any[], env: any): void {
  const n = activeMembers.length;
  if (n <= 1) {
    activeMembers.forEach((m) => { m.teammateGrad = null; });
    return;
  }
  const perSlot: Record<number, any> = {};
  for (let j = 0; j < n; j++) {
    const sr = slotResults[j];
    const m = activeMembers[j];
    if (!sr || !sr.bd || !m) continue;
    const bd = sr.bd;
    const st = sr.st;
    const wt = m.ch.wt;
    const wDmg = Math.max(0, sr.weightedDmg || 0);
    const dmgZones = bd.dmgZones || {};
    const baseDmgSum = Math.max(0.5, 1.0 + (bd.baseDmgBonus || 0) + (dmgZones.skillCatDmgBonus || 0));
    const critM = Math.max(0.5, bd.critM || 1.0);
    const effCr = Math.min(1.0, Math.max(0, bd.c_cr || 0));
    const cdResM = bd.critDmgResMult ?? 1.0;
    const cdSub = bd.critDmgSub ?? 0;
    const cdSubUp = bd.critDmgSubUptime ?? 0;
    const sp = m.ch.prof?.anom_split;
    const directFrac = sp ? (sp.direct || 0) : 1.0;
    const anomFrac = sp ? ((sp.anom || 0) + (sp.abloom || 0)) : 0;
    const disFrac = sp ? (sp.disorder || 0) : 0;

    // Exact partial derivatives ∂(weightedDmg_j)/∂(buff_b)
    let dAtkFlat = 0, dAtkPct = 0, dHpPct = 0, dDefFlat = 0, dDefPct = 0, dSheer = 0;
    if (wt === "Armorer") {
      const cDef = Math.max(100, bd.combat_def || bd.baseVal || 2000);
      dDefFlat = wDmg / cDef;
      dDefPct = wDmg * ((st?.init_def || cDef) / cDef);
    } else if (wt === "Rupture") {
      const sheer = Math.max(100, bd.baseVal || 2200);
      dSheer = wDmg / sheer;
      dAtkFlat = wDmg * (0.3 / sheer);
      dAtkPct = wDmg * (0.3 * (st?.init_atk || 2000) / sheer);
      dHpPct = wDmg * (0.1 * (st?.init_hp || 18000) / sheer);
    } else if (m.ch.id === "1581") {
      // Remielle Luminize scales from teammate power (only 25% direct scales with Remielle ATK)
      const cAtk = Math.max(100, bd.combat_atk || 2500);
      dAtkFlat = (wDmg * directFrac) / cAtk;
      dAtkPct = dAtkFlat * (st?.init_atk || cAtk);
    } else {
      const cAtk = Math.max(100, bd.combat_atk || 2500);
      dAtkFlat = wDmg / cAtk;
      dAtkPct = dAtkFlat * (st?.init_atk || cAtk);
    }

    const isRemielle = m.ch.id === "1581";
    const dDmg = (wDmg * (isRemielle ? directFrac : 1.0)) / baseDmgSum;
    const baseCdEff = Math.max(0, bd.c_cd || 1.0) * cdResM;
    const avgEffCd =
      cdSub > 0 && cdSubUp > 0
        ? (1.0 - cdSubUp) * baseCdEff + cdSubUp * Math.max(0, baseCdEff - cdSub)
        : baseCdEff;
    const dCdPhaseSlope = cdSub > 0 && cdSubUp > 0 ? (1.0 - cdSubUp) + (baseCdEff > cdSub ? cdSubUp : 0) : 1.0;
    const dCr = wt === "Armorer"
      ? wDmg * ((bd.c_cd || 0.7) * 1.35 / critM)
      : wDmg * directFrac * ((bd.c_cr || 0) < 1.0 ? (avgEffCd / critM) : 0);
    const dCd = wt === "Armorer" ? 0 : wDmg * directFrac * (effCr * cdResM * dCdPhaseSlope / critM);
    const dLacDmg = wt === "Armorer" ? wDmg * (Math.min(2.0, bd.c_cr || 1.0) * (1 + (bd.c_cd || 0.7) * 0.5) / critM) : 0;

    // DEF / PEN derivatives (0 for Rupture! Remielle's Luminize uses underlay PEN/DEF, so own PEN only affects directFrac)
    let dPen = 0, dDefShred = 0;
    if (wt !== "Rupture") {
      const defM = Math.max(0.1, bd.defM || 0.5);
      const enemyDef = Math.max(0, Number(env.enemyDef ?? 953));
      const miasma = resolveMiasmaParams(env, env.bossRoomMods);
      const defScale = Math.max(0, 1.0 + miasma.defBonus * miasma.uptime - (bd.baseShred || 0));
      const pen = Math.min(1.0, bd.totalPen || 0);
      const k = bd.defLvFactor || 794;
      const denom = k + Math.max(0, enemyDef * defScale * (1 - pen) - (bd.s_pen_flat || 0));
      if (denom > 1 && defScale > 0) {
        const defScaleW = isRemielle ? directFrac : 1.0;
        dPen = wDmg * defScaleW * (enemyDef * defScale / denom);
        dDefShred = wDmg * (enemyDef * (1 - pen) / denom);
      }
    }
    const resM = Math.max(0.2, bd.resM || 1.0);
    const dResShred = wDmg / resM;
    const cAp = Math.max(100, bd.c_ap || 250);
    const dAp = sp ? (wDmg * (1 - directFrac)) / cAp : 0;
    const dAnomDmg = sp ? (wDmg * anomFrac) / Math.max(0.5, 1.0 + (dmgZones.anomDmgZone || 0)) : 0;
    const dDisorderDmg = sp ? (wDmg * disFrac) / Math.max(0.5, 1.0 + (dmgZones.disorderDmgZone || 0)) : 0;
    const dBuildup = sp ? (wDmg * (1 - directFrac)) * 0.35 : 0;
    const stunM = Math.max(0.5, bd.stunMult || 1.25);
    const dStunMult = wDmg * ((bd.sShare || 0.5) / stunM);
    const dSharpMult = wt === "Armorer" ? wDmg / Math.max(0.5, bd.sharpIndepM || 1.0) : 0;
    const dRefringe = sp && m.ch.eb !== "Lumiflux" ? wDmg * (1 - directFrac) / Math.max(0.5, bd.refringeM || 1.0) : 0;

    perSlot[j] = {
      dAtkFlat, dAtkPct, dHpPct, dDefFlat, dDefPct, dSheer,
      dDmg, dCr, dCd, dLacDmg, dPen, dDefShred, dResShred,
      dAp, dAnomDmg, dDisorderDmg, dBuildup, dStunMult, dSharpMult, dRefringe
    };
  }

  const totalW = slotResults.reduce((s, r) => s + (r?.weightedDmg || 0), 0);
  for (let i = 0; i < n; i++) {
    const m = activeMembers[i];
    const selfW = slotResults[i]?.weightedDmg || 0;
    const totalRef = Math.max(15000, totalW - selfW);
    let dCdSum = 0, dSharpSum = 0, dDazeSum = 0;
    for (let j = 0; j < n; j++) {
      if (j === i || !perSlot[j]) continue;
      dCdSum += perSlot[j].dCd;
      dSharpSum += perSlot[j].dSharpMult;
      dDazeSum += (slotResults[j]?.weightedDmg || 0) * 0.055;
    }
    m.teammateGrad = {
      totalRef,
      dCd: dCdSum,
      dSharpMult: dSharpSum,
      dDazePower: dDazeSum,
      bySlotIdx: perSlot
    };
  }
}

export function simulateTeamV2(slots, env, charMap = CHAR_MAP, wepMap = SC_WEPS, opts: any = {}) {
  const fastMode = !!opts.fastMode;
  const keepTimeline = !!opts.keepTimeline;
  const defaultRolls = env.rollBudget ?? 28;
  const notes: string[] = [];
  const activeMembers: any[] = [];
  const seenCids = new Set();

  slots.forEach((sl, slotIdx) => {
    if (!sl || !sl.cid || !charMap[sl.cid]) return;
    const ch = charMap[sl.cid];
    const w = wepMap[sl.wid] || wepMap[ch.sig] || Object.values(wepMap)[0];
    if (seenCids.has(ch.id)) notes.push(`[编队警告] 队伍存在重复角色【${ch.n}】，实战无法同名编队`);
    seenCids.add(ch.id);
    activeMembers.push({
      slotIdx, idx: activeMembers.length, cfg: sl, ch, w,
      m: sl.m ?? (ch.r === "A" ? 6 : 0),
      ref: sl.ref ?? (w.r === "S" ? 1 : 5),
      fourPc: (!sl.fourPc || sl.fourPc === "默认") ? ch.def4pc : sl.fourPc,
      twoPc: (!sl.twoPc || sl.twoPc === "默认") ? ch.def2pc : sl.twoPc,
      uptime: sl.uptime !== undefined ? Math.max(0.2, Math.min(1.0, Number(sl.uptime))) : 1.0,
      rolls: sl.rolls !== undefined ? Number(sl.rolls) : defaultRolls,
      subCap: sl.subRollCap !== undefined ? Number(sl.subRollCap) : (env.subRollCap || 18),
      teammateGrad: null
    });
  });

  if (activeMembers.length === 0) return {
    teamDps: 0, teamDpr: 0, teamActualDps: 0, cycleSec: 20, carryDmg: 0,
    carryVsSolo: 0, teamVsSolo: 0, soloBest: 0, bangbooDmg: 0,
    aaLitCount: 0, activeCount: 0, slotResults: [], discTop: [], qaSwap: null,
    notes: ["[提示] 当前队伍已清空：请在上方【选队编队台】点击角色或使用槽位下拉框依次上阵 1 / 2 / 3 号位"]
  };

  const bangboo = (!opts.ignoreBangboo && env.bangbooId && BANGBOO_MAP[env.bangbooId])
    ? resolveScaledBangboo(BANGBOO_MAP[env.bangbooId], env.bangbooStar)
    : resolveScaledBangboo(BANGBOO_MAP.none, 0);

  const teamElems = new Set(activeMembers.map(m => m.ch.eb));
  // Use resolveAgentAnomalyBar so Void Hunters (Frost/AuricInk/HonedEdge/GenesisFlare) have distinct bars & Lumiflux doesn't count as Disorder bar!
  const disorderCapableBars = new Set(
    activeMembers
      .map(m => resolveAgentAnomalyBar(m.ch))
      .filter(bar => ANOMALY_BAR_SPECS[bar]?.canTriggerDisorder)
  );
  const anomCount = activeMembers.filter(m => m.ch.wt === "Anomaly").length;
  const armorerCount = activeMembers.filter(m => m.ch.wt === "Armorer").length;
  const stunCount = activeMembers.filter(m => m.ch.wt === "Stun").length;
  const attackCount = activeMembers.filter(m => m.ch.wt === "Attack").length;
  const defenseCount = activeMembers.filter(m => m.ch.wt === "Defense").length;
  const supportCount = activeMembers.filter(m => m.ch.wt === "Support").length;
  const hasCounterAssist = activeMembers.some(m => Boolean(m.ch.counterAssist));
  const windCount = activeMembers.filter(m => m.ch.eb === "Wind").length;
  const nonWindCount = activeMembers.filter(m => m.ch.eb !== "Wind").length;
  const nonWindNonLumiCount = activeMembers.filter(m => m.ch.eb !== "Wind" && m.ch.eb !== "Lumiflux").length;
  const hasAtkOrRup = activeMembers.some(m => m.ch.wt === "Attack" || m.ch.wt === "Rupture");
  const teamHasVeil = activeMembers.some(m => m.ch.prof?.has_ether_veil);
  const teamHasPhoenix = activeMembers.some(m => m.ch.id === "1641");
  const teamHasJane = activeMembers.some(m => m.ch.id === "1261");
  const teamHasAnomCrit = teamHasPhoenix || teamHasJane || activeMembers.some(m => m.ch.id === "1501" && m.m >= 1);
  const elecAnomCov = activeMembers.some(m => m.ch.eb === "Electric" && m.ch.wt === "Anomaly")
    ? 1.0
    : (activeMembers.some(m => m.ch.eb === "Electric") ? 0.35 : 0);
  const fireAnomCov = activeMembers.some(m => m.ch.eb === "Fire" && m.ch.wt === "Anomaly")
    ? 1.0
    : (activeMembers.some(m => m.ch.eb === "Fire") ? 0.35 : 0);
  const velinaVortexOk = nonWindNonLumiCount >= 1 && activeMembers.length >= 2;
  const teamHasContam = windCount >= 1 && nonWindNonLumiCount >= 1;
  const canDisorder = disorderCapableBars.size >= 2;

  const mateHasVeil: Record<string, boolean> = {};
  activeMembers.forEach((m, i) => {
    mateHasVeil[m.ch.id] = activeMembers.some((o, j) => j !== i && o.ch.prof?.has_ether_veil);
    m.aa = checkAdditionalAbility(i, activeMembers, m.cfg);
  });

  if (activeMembers.some(m => m.ch.id === "1561") && !velinaVortexOk) {
    notes.push(`[机制冲突] 维琳娜处于纯风/单人环境，无非风属性队友触发【污染】与【风化涡流】，输出与降抗大幅亏损`);
  }
  if (activeMembers.some(m => m.ch.id === "1581") && activeMembers.length < 2) {
    notes.push(`[注意] 蕾米埃尔单人无法通过队友触发【耀化】积攒虚芒，实战需搭配其他异常队友`);
  }

  const barDurExt = computeBarDurationExtMap(activeMembers);
  const anomDurBonus = Math.max(0, ...Object.values(barDurExt));
  let hasNangongPol = false;
  activeMembers.forEach(m => {
    if (m.aa.active && m.ch.id === "1511") hasNangongPol = true;
  });

  // Build per-element resistance map for W-Engine weakness checks (14002 Game Ball) & Stun Daze RES
  const enemyElemResByElem: Record<string, number> = {};
  for (const eb of ["Physical", "Fire", "Ice", "Electric", "Ether", "Wind", "Lumiflux"]) {
    enemyElemResByElem[eb] = (env.elemResMap && env.elemResMap[eb] !== undefined)
      ? safeFiniteNum(env.elemResMap[eb], -1.0, 1.0, 0)
      : safeFiniteNum(env.enemyRes, -1.0, 1.0, 0);
  }

  // Evaluate 8-Dimension Swap-Cancel Engine (+ optional Timeline Coupling when team matches)
  // NOTE: Never mutate caller's `env` object! (#8 C4)
  const swapCfg = env.swapConfig || makeDefaultSwapConfig(env.swapMode || "standard");
  const tlCidsMatch = !env.timelineCids || env.timelineCids.length === 0 || env.timelineCids.join(",") === activeMembers.map(m => m.ch.id).join(",");
  const hasTlBlocks = Array.isArray(env.timelineBlocks) && env.timelineBlocks.length > 0;
  const tlMatch = (!fastMode || keepTimeline) && !!env.timelineCoupled && tlCidsMatch && (
    hasTlBlocks ||
    Boolean(env.timelineAnalysis && env.timelineAnalysis.active)
  );
  // When timelineBlocks are present, syncLiveTimeline() always computes fresh analysis after Pass 1;
  // never seed from a potentially stale caller env.timelineAnalysis so callers with/without pre-analyzed env are bit-identical.
  let liveTimelineAnalysis: any = tlMatch && !hasTlBlocks ? (env.timelineAnalysis || null) : null;
  let qaSwap = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, tlMatch ? liveTimelineAnalysis : null);

  const effStunShare: Record<string, number> = {};
  const hasStunExt = activeMembers.some(m => ["1161","1471"].includes(m.ch.id) || (m.aa.active && ["1511","1571","1621"].includes(m.ch.id)));
  const recomputeBaseStunShares = (qsObj: any) => {
    activeMembers.forEach(m => {
      let baseS = m.ch.prof?.stun_share || 0.50;
      if (env.stunPhysicsMode === "physics" && qsObj.realStunShare[m.ch.id] !== undefined) {
        baseS = qsObj.realStunShare[m.ch.id];
      } else {
        if (stunCount === 0) baseS *= (m.ch.prof?.veil_vuln ? 1.0 : 0.76);
        else if (stunCount === 1) baseS = Math.min(0.85, baseS * 1.04 + (hasStunExt ? 0.06 : 0));
        else if (stunCount >= 2) baseS = Math.min(0.92, baseS * 1.12 + (hasStunExt ? 0.06 : 0));
      }
      effStunShare[m.ch.id] = baseS;
    });
  };
  recomputeBaseStunShares(qaSwap);

  // Fix Ghost Freedom Blues bug in "pieces" mode: fallback to "无", NEVER stale m.fourPc! (#8 H4)
  const freedomBluesElems = new Set<string>();
  activeMembers.forEach(m => {
    const fp = m.cfg?.buildMode === "pieces"
      ? (m.cfg.pieces?.filter(p => p?.set === "自由").length >= 4 ? "自由" : "无")
      : m.fourPc;
    if (fp === "自由") freedomBluesElems.add(m.ch.eb);
  });

  // Single-source daze physics: Bangboo dazeBonus, Flinch, & Parry are handled inside swapTimeline.ts;
  // ctx.teamDazeBuff holds ONLY weapon team daze buffs (e.g. Caesar sig 14107, B-rank 12004) to prevent double-counting (#6 H5)!
  const ctx: any = {
    qaSwap,
    bangboo,
    activeCount: activeMembers.length,
    teamElems, anomCount, armorerCount, stunCount, attackCount, defenseCount, supportCount, hasCounterAssist, windCount, nonWindCount,
    hasAtkOrRup, teamHasVeil, mateHasVeil, teamHasPhoenix, teamHasJane, teamHasAnomCrit,
    elecAnomCov, fireAnomCov,
    velinaVortexOk, teamHasContam, canDisorder, anomDurBonus, barDurExt, hasNangongPol,
    enemyElemResByElem,
    effStunShare, freedomBluesElems, teamDazeBuff: 0,
    kotsOwnerCid: null as string | null,
    redwingOwnerCid: null as string | null,
    teamWepAuraOwnerByWid: {} as Record<string, { cid: string; idx: number }>,
    dupTeamWepNotes: [] as string[],
    slotMvMult: Object.fromEntries(activeMembers.map(m => [m.ch.id, safeFiniteNum(m.cfg.mvMult, 0.2, 3.0, 1.0)])),
    potAwakening: env.potAwakening !== false,
    er2pcCountsInit: env.er2pcCountsInit !== false,
    anomCtx: null
  };

  // Squad-unique team-aura W-Engine deduplication:
  // When 2+ active members equip the same non-stacking team-aura W-Engine,
  // only the single strongest active holder activates the squad-wide aura.
  const squadWepGroups = new Map<string, any[]>();
  activeMembers.forEach(m => {
    if (!m.w || !isSquadUniqueTeamWep(m.w)) return;
    const isCross = (m.w.wt !== m.ch.wt) && !m.cfg?.allowCrossWep;
    if (isCross) return;
    const list = squadWepGroups.get(m.w.id) || [];
    list.push(m);
    squadWepGroups.set(m.w.id, list);
  });
  squadWepGroups.forEach((holders, wid) => {
    if (holders.length < 2) return;
    const scored = holders.map(m => {
      const rawEff = getWeaponEffects(m.ch, m.w, m.ref, ctx, m.cfg);
      return {
        m,
        strength: computeTeamWepAuraStrength(rawEff, m.uptime),
        isSig: m.w.id === m.ch.sig ? 1 : 0
      };
    });
    const activeHolders = scored.filter(x => x.strength > 1e-6);
    if (activeHolders.length === 0) return;
    scored.sort((a, b) => {
      if (Math.abs(b.strength - a.strength) > 1e-6) return b.strength - a.strength;
      if (b.isSig !== a.isSig) return b.isSig - a.isSig;
      return a.m.idx - b.m.idx;
    });
    const winner = scored[0].m;
    ctx.teamWepAuraOwnerByWid[wid] = { cid: winner.ch.id, idx: winner.idx };
    if (activeHolders.length >= 2) {
      ctx.dupTeamWepNotes.push(
        `[音擎撞车] 队伍存在重复【${winner.w.n}】（同名团队被动不叠加，仅生效最高一席：${winner.ch.n}），建议点击顶部「一键寻优」自动分流`
      );
    }
  });

  activeMembers.forEach(m => {
    const weff = getWeaponEffects(m.ch, m.w, m.ref, ctx, m.cfg);
    ctx.teamDazeBuff += (weff.t_daze || 0) * m.uptime;
  });
  const baseTeamDazeBuff = ctx.teamDazeBuff;

  // Pass 1: O(1) initial out-of-combat sheet seeding (Pass 2 Carry-First compiled solver refines exact discs & substats!)
  activeMembers.forEach(m => {
    const mods = getMindscapeMods(m.ch, m.m, m.cfg);
    const bm = m.cfg.buildMode || "auto";
    if (bm === "pieces" || bm === "panel") {
      m.sheet = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.cfg.d4, m.cfg.d5, m.cfg.d6, m.cfg.sub, mods, ctx, m.cfg);
      m.fourPc = m.sheet.fourPc;
      m.twoPc = m.sheet.twoPc;
      m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
      return;
    }
    const isLockedDisc = m.cfg.discAuto === false && m.cfg.d4 && m.cfg.d5 && m.cfg.d6;
    const subMode = resolveSubAllocMode(m.cfg);
    const seedSub = subMode === "custom" && m.cfg.sub
      ? m.cfg.sub
      : (getSubAllocs(m.ch, m.rolls, m.subCap)[0] || {});
    if (isLockedDisc) {
      m.sheet = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.cfg.d4, m.cfg.d5, m.cfg.d6, seedSub, mods, ctx, m.cfg);
      m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
      return;
    }
    const baseParts = (m.ch.base_disc || "CR/ELEM/ATK%").split("/");
    const bd4 = baseParts[0] || "CR", bd5 = baseParts[1] || "ELEM", bd6 = baseParts[2] || "ATK%";
    const st0 = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, bd4, bd5, bd6, seedSub, mods, ctx, m.cfg);
    let bestSt = st0;
    let bestUtil = calcMemberTeamBuffUtil(m, st0, activeMembers, ctx);
    // For buff-scaling Support/Stun/Defense, also test primary buff main-stat candidate so Pass-1 buffs start near optimum
    if (m.ch.wt === "Support" || m.ch.wt === "Stun" || m.ch.wt === "Defense") {
      const [d4Opts, d5Opts, d6Opts] = getDiscCandidates(m.ch);
      const a4 = d4Opts[0] || bd4, a5 = d5Opts[0] || bd5, a6 = d6Opts[0] || bd6;
      if (a4 !== bd4 || a5 !== bd5 || a6 !== bd6) {
        const st1 = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, a4, a5, a6, seedSub, mods, ctx, m.cfg);
        const u1 = calcMemberTeamBuffUtil(m, st1, activeMembers, ctx);
        if (u1 > bestUtil) { bestUtil = u1; bestSt = st1; }
      }
    }
    m.sheet = bestSt;
    m.baseBuffUtil = bestUtil;
  });

  const syncLiveTimeline = () => {
    if (!Array.isArray(env.timelineBlocks) || env.timelineBlocks.length === 0) return;
    const cidsKey = activeMembers.map(m => m.ch.id).join(",");
    const tlKey = (env.timelineCids || []).join(",");
    if (cidsKey === tlKey || tlCidsMatch) {
      if (tlMatch || (!fastMode && !opts.skipSoloBaseline && cidsKey === tlKey)) {
        liveTimelineAnalysis = analyzeTimeline(env.timelineBlocks, activeMembers, env, bangboo);
        if (tlMatch) {
          qaSwap = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, liveTimelineAnalysis);
          ctx.qaSwap = qaSwap;
          recomputeBaseStunShares(qaSwap);
        }
      }
    }
  };
  syncLiveTimeline();
  qaSwap.diagnostics.forEach(d => notes.push(d));

  const stunMembers = activeMembers.filter(m => m.ch.wt === "Stun");
  const autoWeights = getAutoRotationWeights(activeMembers);

  const computeBangbooDmg = (slotResults: any[]) => {
    if (env.includeBangbooDmg === false || !bangboo || bangboo.chainMv <= 0) return 0;
    const safeBbDef = safeFiniteNum(env.enemyDef, 0, 4000, 953);
    const miasma = resolveMiasmaParams(env, env.bossRoomMods);
    const bbDmgTaken = calcMiasmaDmgTakenMult(miasma);
    // Average squad enemy DEF shred & RES shred applied to the target during Bangboo Chain/Active
    let maxDefShred = 0;
    let maxResShred = 0;
    for (const sr of slotResults || []) {
      const tb = sr?.tb;
      if (!tb) continue;
      maxDefShred = Math.max(maxDefShred, tb.def_shred || 0);
      if (sr.ch?.eb === bangboo.elem) {
        maxResShred = Math.max(maxResShred, tb.res_shred || 0);
      }
    }
    const stageDefShred = Number(env.stageBuffs?.def_shred) || 0;
    const stageResShred = Number(env.stageBuffs?.res_shred) || 0;
    const bbDefM = calcMiasmaAwareDefMult({
      enemyDef: safeBbDef,
      defShred: maxDefShred + stageDefShred,
      penRatio: 0,
      penFlat: 0,
      agentLv: 60,
      miasma
    });
    const bbElemRes = enemyElemResByElem[bangboo.elem] ?? safeFiniteNum(env.enemyRes, -1.0, 1.0, 0);
    const bbResM = calcResMult(bbElemRes, maxResShred + stageResShred);
    const bbStunM = safeFiniteNum(env.stunMultBase, 1.0, 3.0, 1.5) / 1.5; // Normalized around standard 1.5x Stun Chain
    return bangboo.chainMv * 3.1 * bbDefM * bbResM * bbStunM * bbDmgTaken;
  };

  // Pure non-mutating squad context evaluator using single-source Daze physics via evalSwapCancelEngine(dazeOpts) (#6 H5)
  const recomputeSquadContext = (emitNotes: boolean, combatStatsByCid?: Record<string, ConvergedMemberCombatStats>) => {
    const ctxNotes: string[] = [];
    ctx.teamDazeBuff = baseTeamDazeBuff;

    // First compute Squad Anomaly Context (for authentic Physical Flinch uptime & secondary debuffs)
    const anomCtx = computeTeamAnomalyContext(activeMembers, env, qaSwap, freedomBluesElems, bangboo, combatStatsByCid);
    ctx.anomCtx = anomCtx;
    if (emitNotes && !fastMode) {
      anomCtx.diagnostics.forEach(d => ctxNotes.push(d));
    }

    // Build single-source daze physics options passed into swapTimeline.ts (zero Parry/Flinch/Bangboo double-counting!)
    const stunnerAvgDp = stunMembers.length > 0
      ? stunMembers.reduce((s, m) => s + calcStunnerDazePower(m, m.sheet, ctx), 0) / stunMembers.length
      : 1.0;
    let nonStunDazeBonus = 0;
    if (stunMembers.length === 0) {
      activeMembers.forEach(m => {
        nonStunDazeBonus += (m.sheet.eff.daze_pct || 0) * 0.35 + (m.sheet.f4.daze_pct || 0) * 0.35;
      });
    }
    const dazeOpts: SwapDazePhysicsOpts = {
      stunnerAvgDp,
      nonStunDazeBonus,
      flinchUptime: anomCtx.flinchUptime || 0,
      extraTeamDazeBuff: baseTeamDazeBuff
    };
    const localQa = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, tlMatch ? liveTimelineAnalysis : null, dazeOpts);
    ctx.qaSwap = localQa;
    recomputeBaseStunShares(localQa);

    // Squad Aura 4pc Sets (Astral Voice separated for QA-entrant scoping #5 M3; kotsOwnerCid tracked #8 H5!)
    const squadSetBuff = { dmg: 0, astralDmg: 0, cd: 0, atk_pct: 0, ap: 0, res_shred: 0, sharp_mult: 0 };
    const seenSquadSets = new Set();
    ctx.kotsOwnerCid = null;
    ctx.redwingOwnerCid = null;
    activeMembers.forEach(m => {
      const fp = m.fourPc;
      const ds = DISC_SETS[fp];
      if (!ds) return;
      const isTeamSet = SQUAD_AURA_4PC_SETS.has(fp) || !!(ds.customMods?.enabled && ds.customMods?.d4Team);
      if (!isTeamSet) return;

      const reqRole = ds.roleReq;
      if (reqRole && m.ch.wt !== reqRole) {
        if (emitNotes) ctxNotes.push(`[套装失效] ${m.ch.n}(${m.ch.p}) 携带【${ds.name}4】，但该4件套仅限特定职业生效`);
        return;
      }
      if (seenSquadSets.has(fp)) {
        if (emitNotes) ctxNotes.push(`[套装撞车] 队伍存在重复【${ds.name}4】（同名光环不叠加），建议点击顶部「一键优盘防撞车」自动分流`);
        return;
      }
      seenSquadSets.add(fp);
      const u = m.uptime * (m.cfg?.fourPcUptime !== undefined ? Number(m.cfg.fourPcUptime) : 1.0);
      const mCoreScale = m.sheet?.coreBuffScale ?? 1.0;

      if (ds.customMods?.enabled && ds.customMods?.d4Team) {
        const ct = ds.customMods.d4Team;
        squadSetBuff.dmg += (ct.dmg || 0) * u;
        squadSetBuff.cd += (ct.cd || 0) * u;
        squadSetBuff.atk_pct += (ct.atk_pct || 0) * u;
        squadSetBuff.ap += (ct.ap || 0) * u;
        squadSetBuff.res_shred += (ct.res_shred || 0) * u;
        if (ds.customMods.replaceBuiltin) return;
      }

      if (fp === "月光") {
        const mlCov = localQa.mode === "timeline_exact" ? (localQa.moonlightCov ?? 1.0) : 1.0;
        squadSetBuff.dmg += 0.18 * mlCov * u;
      } else if (fp === "山大王") {
        ctx.kotsOwnerCid = m.ch.id;
        const crNow = m.sheet.init_cr + (m.ch.prof?.self_cr || 0) * mCoreScale + m.sheet.eff.c_cr;
        const kotsCd = crNow >= 0.50 ? 0.30 : 0.15;
        if (emitNotes && crNow < 0.50) ctxNotes.push(`[阈值未满] ${m.ch.n} 携带【山大王4】当前暴击 ${(crNow * 100).toFixed(1)}% < 50%，仅触发 +15% 暴伤（堆满50%暴击可得+30%）`);
        squadSetBuff.cd += kotsCd * u;
      } else if (fp === "赤翼") {
        ctx.redwingOwnerCid = m.ch.id;
        const crNow = m.sheet.init_cr + (m.ch.prof?.self_cr || 0) * mCoreScale + m.sheet.eff.c_cr;
        if (crNow >= 0.50) {
          squadSetBuff.sharp_mult += 0.08 * u;
        } else if (emitNotes) {
          ctxNotes.push(`[阈值未满] ${m.ch.n} 携带【赤翼夜曲4】当前暴击 ${(crNow * 100).toFixed(1)}% < 50%，未触发全队 +8% 锐化伤害（堆满50%暴击可触发）`);
        }
      } else if (fp === "静听") {
        squadSetBuff.astralDmg += localQa.astralDmg * u;
        if (emitNotes && activeMembers.length >= 2 && localQa.astralStacks < 2.2) {
          const hasArmorer = activeMembers.some(x => x.ch.wt === "Armorer");
          const altHint = m.ch.wt === "Stun"
            ? (hasArmorer ? "击破位建议改带【赤翼夜曲4(+8%独立锐化)】" : "击破位建议改带【山大王4(+30%暴伤)】或【摇摆爵士4(+15%)】")
            : m.ch.wt === "Support"
            ? "支援位建议改带【月光骑士颂4(+18%)】"
            : "建议改带【摇摆爵士4(+15%)】或【原始朋克4】";
          ctxNotes.push(`[叠层偏低] 当前队伍每轮真实快速支援约 ${localQa.totalQA.toFixed(1)} 次（招架支援不叠层），【静听嘉音4】受 15s 刷新限制平均仅维持 ${localQa.astralStacks.toFixed(1)}/3 层 (+${(localQa.astralDmg * 100).toFixed(1)}%)，${altHint}`);
        }
      } else if (fp === "雪兔") squadSetBuff.dmg += 0.18 * u;
      else if (fp === "原始") squadSetBuff.dmg += (activeMembers.some(x => x.ch.defAssist) ? 0.15 : 0.08) * Math.min(1.0, 0.45 + 0.55 * localQa.protoCov) * u;
      else if (fp === "摇摆") {
        const swCov = localQa.mode === "timeline_exact" ? (localQa.swingCov ?? 1.0) : 1.0;
        squadSetBuff.dmg += 0.15 * swCov * u;
      }
    });

    if (emitNotes && ctx.dupTeamWepNotes?.length > 0) {
      ctx.dupTeamWepNotes.forEach((n: string) => ctxNotes.push(n));
    }

    return { anomCtx, squadSetBuff, ctxNotes, qaSwap: localQa };
  };

  const buildSlotInputSig = (
    m: any,
    tbOther: any,
    estRef: number,
    sShareVal: number,
    charAnom: any,
    anomCtxArg: any
  ): string => {
    const g = m.teammateGrad;
    const gSig = g
      ? `${Math.round(g.totalRef)}:${Math.round((g.dCd || 0) * 10)}:${Math.round((g.dSharpMult || 0) * 10)}:${Math.round((g.dDazePower || 0) * 10)}`
      : "0";
    const windDirectB = anomCtxArg?.windContext?.directDmgBonusByElem?.[m.ch.eb] || 0;
    const lumSig = m.ch.id === "1581" && anomCtxArg?.luminizeContext?.active
      ? `${Math.round(anomCtxArg.luminizeContext.storedUnderlayBaseNoDefRes || 0)}:${Math.round((anomCtxArg.luminizeContext.refringeCadenceFactor || 1) * 1e4)}`
      : "0";
    const sqAnomSig = `${Math.round((anomCtxArg?.anyAnomalyUptime ?? 0) * 1e4)}:${Math.round((anomCtxArg?.geminiAvgStacks ?? 0) * 1e3)}:${Math.round((anomCtxArg?.totalAnomProcsPerCycle ?? 0) * 1e3)}`;
    const caSig = charAnom
      ? `${charAnom.reactionKind || ""}:${Math.round((charAnom.dilutionMult || 1) * 1e4)}:${Math.round((charAnom.disorderScaleMult || 1) * 1e4)}:${Math.round(charAnom.disorderUnderlay?.mateWeightedMvScaledPower || 0)}:${Math.round(charAnom.abloomUnderlay?.mateWeightedPower || 0)}:${Math.round(charAnom.vortexUnderlay?.underlayBaseNoDefRes || 0)}:${Math.round(windDirectB * 1e4)}:${lumSig}:${sqAnomSig}`
      : `${Math.round(windDirectB * 1e4)}:${lumSig}:${sqAnomSig}`;
    return `${Math.round(tbOther.atk_flat)}|${Math.round(tbOther.atk_pct * 1e4)}|${Math.round(tbOther.hp_pct * 1e4)}|${Math.round(tbOther.def_flat)}|${Math.round(tbOther.sheer)}|${Math.round((tbOther.sheer_dmg || 0) * 1e4)}|${Math.round(tbOther.dmg * 1e4)}|${Math.round(tbOther.cr * 1e4)}|${Math.round(tbOther.cd * 1e4)}|${Math.round(tbOther.def_shred * 1e4)}|${Math.round(tbOther.pen * 1e4)}|${Math.round(tbOther.res_shred * 1e4)}|${Math.round(tbOther.stun_mult * 1e4)}|${Math.round(tbOther.ap)}|${Math.round(tbOther.anom_dmg * 1e4)}|${Math.round(tbOther.disorder_dmg * 1e4)}|${Math.round(tbOther.buildup * 1e4)}|${Math.round((tbOther.buildup_res_shred || 0) * 1e4)}|${Math.round(tbOther.lac_dmg * 1e4)}|${Math.round(tbOther.sharp_mult * 1e4)}|${Math.round(tbOther.refringe_mult * 1e4)}|${Math.round(tbOther.extra_mult * 1e4)}|${Math.round(estRef)}|${Math.round(sShareVal * 1e4)}|${gSig}|${caSig}`;
  };

  const runPass2 = (
    anomCtx: any,
    squadSetBuff: any,
    activeQa: any,
    estTeamRefByIdx: number[],
    freezeBuild: boolean,
    emitNotes: boolean,
    passOpts: {
      fastSearch?: boolean;
      onlySlotMask?: boolean[];
      prevSlotResults?: any[];
      prevSlotInputSigs?: string[];
    } = {}
  ) => {
    const passSlotResults: any[] = [];
    const passInputSigs: string[] = [];
    const passNotes: string[] = [];
    ctx.qaSwap = activeQa;
    ctx.anomCtx = anomCtx;

    activeMembers.forEach((m, i) => {
      const tbOther = emptyTeamBuffs();
      const fbCov = activeQa.frostbiteCovByCid?.[m.ch.id] ?? anomCtx.frostbiteUptime;
      // Astral Voice 4pc buffs Quick-Assist entrants; off-field units receive reduced QA share (#5 M3)
      const astralWeight = (i === 0 || !OFF_FIELD_ASTRAL_CIDS.has(m.ch.id)) ? 1.0 : 0.35;
      tbOther.dmg += squadSetBuff.dmg + squadSetBuff.astralDmg * astralWeight + (bangboo?.teamDmg || 0);
      tbOther.cd += squadSetBuff.cd + fbCov * 0.10;
      tbOther.atk_pct += squadSetBuff.atk_pct;
      tbOther.atk_flat += bangboo?.teamAtkFlat || 0;
      tbOther.ap += squadSetBuff.ap + (bangboo?.teamAp || 0);
      tbOther.res_shred += squadSetBuff.res_shred;
      if (m.ch.wt === "Armorer") tbOther.sharp_mult += squadSetBuff.sharp_mult;
      if (m.ch.id !== "1091") {
        tbOther.buildup += anomCtx.icefireUptime * 0.20;
      }
      if (m.ch.wt === "Rupture") tbOther.sheer += bangboo?.teamSheer || 0;
      if (bangboo?.id === "b_sleepwalker" && m.ch.id === "1601") tbOther.extra_mult *= bangboo.sleepwalkerMult ?? 1.04;
      if (bangboo?.id === "b_pompom" && m.ch.campId === "18") tbOther.extra_mult *= bangboo.pompomMult ?? 1.015;

      // Merge teammate buffs ONLY; self-buff is evaluated dynamically from each candidate sheet inside evalSlotDamage!
      activeMembers.forEach(src => {
        if (src.idx === m.idx) return;
        mergeBuffs(tbOther, computePairBuff(src, m, ctx, emitNotes ? passNotes : []));
      });
      tbOther.extra_mult *= activeQa.slotActionMult[i];

      const rotWeight = (m.cfg.weightMode === "manual" && m.cfg.weight !== undefined)
        ? Math.max(0, Math.min(2.5, Number(m.cfg.weight)))
        : (autoWeights[i] * activeQa.weightMult[i]);
      const estTeamRef = estTeamRefByIdx[i] ?? (activeMembers.length >= 2 ? 62000 : 0);

      const inputSig = !freezeBuild
        ? buildSlotInputSig(m, tbOther, estTeamRef, effStunShare[m.ch.id] ?? 0.5, anomCtx?.perChar?.[m.ch.id], anomCtx)
        : "";
      passInputSigs.push(inputSig);

      // Fixed-point slot dirty-skip OR Carry-First selective optimization: reuse unchanged slot in 0.00 ms!
      const isMaskedOut = !freezeBuild && !emitNotes && Boolean(passOpts.onlySlotMask && !passOpts.onlySlotMask[i]);
      if (
        !freezeBuild &&
        !emitNotes &&
        passOpts.prevSlotResults?.[i] &&
        (isMaskedOut || (passOpts.prevSlotInputSigs?.[i] && passOpts.prevSlotInputSigs[i] === inputSig))
      ) {
        const prev = passOpts.prevSlotResults[i];
        passSlotResults.push({ ...prev, bd: prev.bd ? { ...prev.bd, subParts: prev.bd.subParts ? { ...prev.bd.subParts } : undefined } : prev.bd });
        return;
      }

      const bm = m.cfg.buildMode || "auto";
      let best = null;
      let discTop: any[] = [];

      if (bm === "pieces" || bm === "panel") {
        best = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.cfg.d4, m.cfg.d5, m.cfg.d6, m.cfg.sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
        discTop.push({
          disc: bm === "pieces" ? "6盘实体精调" : "局外面板直填",
          rawDmg: best.rawDmg, combScore: best.rawDmg * rotWeight, sub: best.st.sub, bd: best.breakdown
        });
      } else if ((freezeBuild || isMaskedOut) && m.sheet) {
        best = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.sheet.d4, m.sheet.d5, m.sheet.d6, m.sheet.sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
        discTop.push({
          disc: `${best.st.d4}/${best.st.d5}/${best.st.d6}`,
          rawDmg: best.rawDmg, combScore: best.rawDmg * rotWeight, sub: best.st.sub, bd: best.breakdown
        });
      } else {
        const isLockedDisc = m.cfg.discAuto === false && m.cfg.d4 && m.cfg.d5 && m.cfg.d6;
        const [d4Opts, d5Opts, d6Opts] = isLockedDisc ? [[m.cfg.d4], [m.cfg.d5], [m.cfg.d6]] : getDiscCandidates(m.ch);
        const subMode = resolveSubAllocMode(m.cfg);
        const useCompiledExact = subMode === "optimal";

        if (useCompiledExact) {
          // Only warm-start from a genuinely optimized prior pass (never from a masked-out Pass-1 stub!)
          const warmSub = passOpts.onlySlotMask?.[i] ? null : (passOpts.prevSlotResults?.[i]?.bestSub || null);
          const solvedSlot = optimizeSlotDiscsCompiled(
            m, d4Opts, d5Opts, d6Opts, tbOther, env, ctx, i, rotWeight, activeMembers, estTeamRef, m,
            Boolean(passOpts.fastSearch), !fastMode, warmSub
          );
          best = solvedSlot.best;
          discTop = solvedSlot.discTop;
        } else {
          const allocs = subMode === "custom" && m.cfg.sub
            ? [m.cfg.sub]
            : getSubAllocs(m.ch, m.rolls, m.subCap);
          let bestCombined = -1e18;
          for (const d4 of d4Opts) {
            for (const d5 of d5Opts) {
              for (const d6 of d6Opts) {
                let bestForDisc = null, bestForDiscComb = -1e18;
                for (const sub of allocs) {
                  const r = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
                  const utilDelta = (calcMemberTeamBuffUtil(m, r.st, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef;
                  const comb = r.rawDmg * rotWeight + utilDelta;
                  if (comb > bestForDiscComb) { bestForDiscComb = comb; bestForDisc = r; }
                  if (comb > bestCombined) { bestCombined = comb; best = r; }
                }
                if (!fastMode && bestForDisc) {
                  discTop.push({ disc: `${d4}/${d5}/${d6}`, rawDmg: bestForDisc.rawDmg, combScore: bestForDiscComb, sub: bestForDisc.st.sub, bd: bestForDisc.breakdown });
                }
              }
            }
          }
          if (!fastMode) discTop.sort((a, b) => b.combScore - a.combScore);
        }
      }

      const fullTb = best.effectiveTb || tbOther;
      if (emitNotes && !fastMode && rotWeight >= 0.55) {
        const bd = best.breakdown;
        const crCap = m.ch.wt === "Armorer" ? 2.0 : 1.0;
        if (bd.c_cr > crCap + 0.03 && !m.ch.prof?.anom_split) {
          passNotes.push(`[暴击溢出] ${m.ch.n} 局内暴击率 ${(bd.c_cr * 100).toFixed(1)}% 超出 ${(crCap * 100).toFixed(0)}% 上限，溢出 ${((bd.c_cr - crCap) * 100).toFixed(1)}%`);
        }
        if (m.ch.wt === "Rupture" && (fullTb.def_shred > 0.05 || fullTb.pen > 0.05)) {
          passNotes.push(`[机制防坑] ${m.ch.n}(命破) 贯穿伤天生100%无视防御，队友提供的减防/穿透无法提升其伤害`);
        } else if (m.ch.wt !== "Rupture" && bd.shred >= 0.999) {
          passNotes.push(`[乘区满额] ${m.ch.n} 减防/无视防御已叠满 100% 上限`);
        }
        if (m.w.wt !== m.ch.wt && !m.cfg?.allowCrossWep) {
          passNotes.push(`[跨职业音擎] ${m.ch.n}(${m.ch.p}) 携带【${m.w.n}(${m.w.p})】，音擎被动不生效（可在槽位专家区强制解锁测试）`);
        }
      }

      const bestDiscStr = bm === "panel" ? "局外面板直填" : `${best.st.d4}/${best.st.d5}/${best.st.d6}`;
      passSlotResults.push({
        slotIdx: m.slotIdx, ch: m.ch, w: m.w, m: m.m, ref: m.ref,
        fourPc: best.st.fourPc, twoPc: best.st.twoPc, buildMode: bm,
        subAllocMode: resolveSubAllocMode(m.cfg),
        uptime: m.uptime, aa: m.aa,
        rotWeight, autoWeight: autoWeights[i] * activeQa.weightMult[i],
        rawDmg: best.rawDmg, weightedDmg: best.rawDmg * rotWeight,
        bestDisc: bestDiscStr,
        bestSub: best.st.sub, bd: best.breakdown, st: best.st, tb: fullTb,
        discTop: discTop.slice(0, 6)
      });
    });

    // Cross-Teammate Dual-Armorer Coupling: Sunbringer (1601) records 40% (scaled by M2, NOT M6) of teammate Maim (#8 M3)
    const sunSlot = passSlotResults.find((r) => r.ch.id === "1601");
    if (sunSlot && sunSlot.bd?.settlementTelemetry?.kind === "jinmie") {
      const maimMates = passSlotResults.filter((r) => r.ch.id !== "1601" && (r.bd?.subParts?.maim || 0) > 0);
      if (maimMates.length > 0) {
        const mateMaimWeighted = maimMates.reduce((s, r) => s + (r.bd.subParts.maim || 0) * r.rotWeight, 0);
        const recRate = Number(sunSlot.bd.settlementTelemetry.teammateMaimRecordRate) || 0.40;
        const crossJinmieWeighted = mateMaimWeighted * recRate;
        if (crossJinmieWeighted > 0) {
          const crossJinmieRaw = sunSlot.rotWeight > 1e-4 ? crossJinmieWeighted / sunSlot.rotWeight : 0;
          sunSlot.bd.subParts.jinmie = (sunSlot.bd.subParts.jinmie || 0) + crossJinmieRaw;
          sunSlot.rawDmg += crossJinmieRaw;
          sunSlot.weightedDmg += crossJinmieWeighted;
          const mateNames = maimMates.map((r) => r.ch.n).join("/");
          sunSlot.bd.settlementTelemetry.teammateJinmieDmg = crossJinmieRaw;
          sunSlot.bd.settlementTelemetry.teammateJinmieSource = mateNames;
          if (Array.isArray(sunSlot.bd.catDmgShares) && sunSlot.rawDmg > 0) {
            const existingJinmie = sunSlot.bd.catDmgShares.find((x: any) => x.key === "jinmie");
            if (existingJinmie) {
              existingJinmie.estDmg += crossJinmieRaw;
            } else {
              sunSlot.bd.catDmgShares.push({
                key: "jinmie",
                mvShare: 0,
                dmgShare: 0,
                estDmg: sunSlot.bd.subParts.jinmie || crossJinmieRaw,
                specDmgBonus: 0
              });
            }
            const totCat = sunSlot.bd.catDmgShares.reduce((s: number, x: any) => s + (x.estDmg || 0), 0) || 1;
            sunSlot.bd.catDmgShares.forEach((x: any) => { x.dmgShare = (x.estDmg || 0) / totCat; });
          }
          if (emitNotes && !fastMode) {
            passNotes.push(
              `[双锋御烬灭联动] 挽昼核心被动跨人记录队友【${mateNames}】的毁伤/痛击实伤 (${(recRate * 100).toFixed(0)}% 有效转化)，额外转化为烬灭真伤扣血 +${Math.round(crossJinmieWeighted).toLocaleString()} 加权输出`
            );
          }
        }
      }
    }

    return { slotResults: passSlotResults, passNotes, inputSigs: passInputSigs };
  };

  const relDiff = (x: number, y: number) => Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
  const ATK_BUFF_CIDS = new Set(["1311", "1491", "1131", "1151", "1411", "1421", "1391", "1581"]);
  const HP_BUFF_CIDS = new Set(["1451", "1661", "1341"]);
  const ER_BUFF_CIDS = new Set(["1301", "1521"]);
  const CR_SQUAD_CIDS = new Set(["1621", "1361", "1481"]);
  const BUFF_CALIB_CIDS = new Set(["1581", "1641", "1301", "1521"]);
  const hasAntonSquad = activeMembers.some((x) => x.ch.id === "1111");
  const hasAnyAnomSplit = activeMembers.some((x) => x.ch.wt === "Anomaly" || !!x.ch.prof?.anom_split);

  const squadRelevantStatsDrifted = (m: any, a: any, b: any) => {
    if (!a || !b) return true;
    const cid = m.ch.id;
    const wt = m.ch.wt;
    if (relDiff(a.init_am || 0, b.init_am || 0) > 0.004) return true;
    if ((hasAnyAnomSplit || hasAntonSquad) && (relDiff(a.init_atk || 0, b.init_atk || 0) > 0.004 || relDiff(a.init_ap || 0, b.init_ap || 0) > 0.004 || Math.abs((a.init_pen || 0) - (b.init_pen || 0)) > 0.002)) {
      return true;
    }
    if (ATK_BUFF_CIDS.has(cid) && relDiff(a.init_atk || 0, b.init_atk || 0) > 0.004) return true;
    if (HP_BUFF_CIDS.has(cid) && relDiff(a.init_hp || 0, b.init_hp || 0) > 0.004) return true;
    if (cid === "1211" && Math.abs((a.init_pen || 0) - (b.init_pen || 0)) > 0.002) return true;
    if (ER_BUFF_CIDS.has(cid) && Math.abs((a.init_er || 0) - (b.init_er || 0)) > 0.005) return true;
    if (wt === "Stun" && relDiff(a.init_imp || 0, b.init_imp || 0) > 0.004) return true;
    if ((CR_SQUAD_CIDS.has(cid) || (wt === "Stun" && (m.fourPc === "山大王" || m.fourPc === "赤翼"))) && Math.abs((a.init_cr || 0) - (b.init_cr || 0)) > 0.002) {
      return true;
    }
    if (m.ch.customTeamBuff?.enabled && m.ch.customTeamBuff.convFrom) {
      const ck = m.ch.customTeamBuff.convFrom;
      if (relDiff(a[ck] || 0, b[ck] || 0) > 0.004) return true;
    }
    return false;
  };

  const buildSheetsSig = (sheets: any[]) =>
    sheets
      .map((s) => {
        if (!s) return "";
        const subK = Object.keys(s.sub || {}).sort().map((k) => `${k}:${s.sub[k]}`).join(",");
        return `${s.d4}/${s.d5}/${s.d6}|${subK}`;
      })
      .join(";");

  // Pure self-consistent frozen-team evaluator (includes bangbooDmg in score AND preserves exact discTop! #8 C4)
  const evalFrozenTeam = (sheets: any[], discTopsByIdx: any[][], emitNotes = false) => {
    activeMembers.forEach((m, i) => {
      m.sheet = sheets[i];
      m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
    });
    let sc: any;
    let pr: any;
    if (hasAnyAnomSplit || hasAntonSquad) {
      sc = recomputeSquadContext(false);
      pr = runPass2(sc.anomCtx, sc.squadSetBuff, sc.qaSwap, activeMembers.map(() => 0), true, false);
      const combatMap = buildConvergedCombatStatsMap(activeMembers, pr.slotResults, env, ctx);
      sc = recomputeSquadContext(emitNotes, combatMap);
      pr = runPass2(sc.anomCtx, sc.squadSetBuff, sc.qaSwap, activeMembers.map(() => 0), true, emitNotes);
    } else {
      sc = recomputeSquadContext(emitNotes);
      pr = runPass2(sc.anomCtx, sc.squadSetBuff, sc.qaSwap, activeMembers.map(() => 0), true, emitNotes);
    }
    pr.slotResults.forEach((r, i) => {
      if (discTopsByIdx[i]?.length > 1) r.discTop = discTopsByIdx[i];
    });
    const bbDmg = computeBangbooDmg(pr.slotResults);
    const wSum = pr.slotResults.reduce((acc, r) => acc + r.weightedDmg, 0) + bbDmg;
    const score = env.metricMode === "dpr" ? wSum : (wSum * 20.0) / Math.max(8.0, sc.qaSwap.cycleSec || 20.0);
    return { sheets, discTops: discTopsByIdx, sc, pr, bbDmg, score, sig: buildSheetsSig(sheets) };
  };

  // Carry-First Pass 2 + Convergent Fixed-Point Solver (#8 C4, #6 C4, #26 Bug #3/#4):
  // Solving Carries FIRST gives Supports/Stunners exact teammateGrad & real estTeamRef on their VERY FIRST pass!
  let estTeamRef: number[] = activeMembers.map((m) => (activeMembers.length >= 2 ? 62000 : (m.ch.wt === "Stun" ? 8000 : 0)));
  let squadCtx = recomputeSquadContext(false);
  const isBuffSlotMask = activeMembers.map((m) =>
    m.ch.wt === "Support" || m.ch.wt === "Stun" || m.ch.wt === "Defense" || BUFF_CALIB_CIDS.has(m.ch.id)
  );
  const canCarryFirst = activeMembers.length >= 2 && isBuffSlotMask.some(Boolean) && isBuffSlotMask.some((x) => !x);

  let passRes: any;
  if (canCarryFirst) {
    const carryMask = isBuffSlotMask.map((b) => !b);
    const carryPass = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, squadCtx.qaSwap, estTeamRef, false, false, {
      fastSearch: fastMode,
      onlySlotMask: carryMask
    });
    // Populate exact Carry teammate sensitivity gradients & real estTeamRef BEFORE optimizing Supports/Stunners!
    buildTeammateGradients(activeMembers, carryPass.slotResults, env);
    const carryTotW = carryPass.slotResults.reduce((acc, r) => acc + r.weightedDmg, 0);
    estTeamRef = carryPass.slotResults.map((r) => Math.max(15000, carryTotW - r.weightedDmg));
    activeMembers.forEach((m, i) => {
      if (carryMask[i]) m.sheet = carryPass.slotResults[i].st;
      m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
    });
    passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, squadCtx.qaSwap, estTeamRef, false, false, {
      fastSearch: fastMode,
      onlySlotMask: isBuffSlotMask,
      prevSlotResults: carryPass.slotResults
    });
  } else {
    passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, squadCtx.qaSwap, estTeamRef, false, false, {
      fastSearch: fastMode
    });
  }

  const anyDriftedAfterP2 = () =>
    activeMembers.some((m, i) => {
      if ((m.cfg.buildMode || "auto") !== "auto") return false;
      if (activeMembers.length === 1) {
        return m.ch.wt === "Stun" && squadRelevantStatsDrifted(m, m.sheet, passRes.slotResults[i]?.st);
      }
      return squadRelevantStatsDrifted(m, m.sheet, passRes.slotResults[i]?.st);
    });

  if (fastMode) {
    // Single self-consistent sync pass: Carry-First Pass 2 ALREADY optimized Supports/Stunners with exact Carry gradients!
    const nextSheets = activeMembers.map((_, i) => passRes.slotResults[i].st);
    const nextTops = passRes.slotResults.map((r) => r.discTop);
    if (anyDriftedAfterP2() || hasAnyAnomSplit || hasAntonSquad) {
      const ev = evalFrozenTeam(nextSheets, nextTops, false);
      squadCtx = ev.sc;
      passRes = ev.pr;
    }
  } else if (activeMembers.length === 1) {
    const nextSheets = [passRes.slotResults[0].st];
    const nextTops = [passRes.slotResults[0].discTop];
    activeMembers[0].sheet = nextSheets[0];
    if (tlMatch && hasTlBlocks) {
      syncLiveTimeline();
    }
    const ev = evalFrozenTeam(nextSheets, nextTops, true);
    squadCtx = ev.sc;
    passRes = ev.pr;
    if (!tlMatch && !fastMode && !opts.skipSoloBaseline && hasTlBlocks) {
      syncLiveTimeline();
    }
  } else {
    const MAX_FP_ITER = 4;
    const seenSigs = new Set<string>();
    let prevSlotResults = passRes.slotResults;
    let prevSlotSigs = passRes.inputSigs;
    let bestEval = evalFrozenTeam(
      activeMembers.map((_, i) => passRes.slotResults[i].st),
      passRes.slotResults.map((r) => r.discTop),
      false
    );
    seenSigs.add(bestEval.sig);

    for (let iter = 0; iter < MAX_FP_ITER; iter++) {
      // Update exact teammate sensitivity gradients & dynamic estTeamRef from latest self-consistent evaluation
      buildTeammateGradients(activeMembers, bestEval.pr.slotResults, env);
      const curTotalW = bestEval.pr.slotResults.reduce((acc, r) => acc + r.weightedDmg, 0);
      const nextEstRef = bestEval.pr.slotResults.map((r) => Math.max(15000, curTotalW - r.weightedDmg));
      const refDrifted = nextEstRef.some((val, idx) => relDiff(val, estTeamRef[idx] || 62000) > 0.15);
      estTeamRef = nextEstRef;

      // Refresh baseBuffUtil under updated exact teammate gradients before re-optimizing
      activeMembers.forEach((m, i) => {
        m.sheet = bestEval.sheets[i];
        m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
      });

      const nextPass = runPass2(bestEval.sc.anomCtx, bestEval.sc.squadSetBuff, bestEval.sc.qaSwap, estTeamRef, false, false, {
        prevSlotResults,
        prevSlotInputSigs: prevSlotSigs
      });
      prevSlotResults = nextPass.slotResults;
      prevSlotSigs = nextPass.inputSigs;
      const candSheets = activeMembers.map((_, i) => nextPass.slotResults[i].st);
      const candTops = nextPass.slotResults.map((r) => r.discTop);
      const candSig = buildSheetsSig(candSheets);

      if (seenSigs.has(candSig)) {
        break;
      }
      seenSigs.add(candSig);

      const candEval = evalFrozenTeam(candSheets, candTops, false);
      const drifted = activeMembers.some((m, i) => squadRelevantStatsDrifted(m, bestEval.sheets[i], candSheets[i]));
      if (candEval.score >= bestEval.score - 1e-6) {
        bestEval = candEval;
      }
      if (!drifted && !refDrifted) break;
    }

    // Re-sync coupled timeline ONCE on converged Pass-2 sheets so ER/IMP/AM timings reflect final gear (#8 C4)
    activeMembers.forEach((m, i) => {
      m.sheet = bestEval.sheets[i];
      m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
    });
    if (tlMatch && hasTlBlocks) {
      syncLiveTimeline();
    }
    const finalEval = evalFrozenTeam(bestEval.sheets, bestEval.discTops, true);
    squadCtx = finalEval.sc;
    passRes = finalEval.pr;
    if (!tlMatch && !fastMode && !opts.skipSoloBaseline && hasTlBlocks) {
      syncLiveTimeline();
    }
  }

  // Clear transient gradient pointers
  activeMembers.forEach((m) => { m.teammateGrad = null; });
  qaSwap = squadCtx.qaSwap;
  ctx.qaSwap = qaSwap;

  squadCtx.ctxNotes.forEach(d => notes.push(d));
  passRes.passNotes.forEach(d => notes.push(d));
  const slotResults = passRes.slotResults;

  // Authentic Bangboo damage incorporating enemy DEF/Miasma, RES, team shred, and Stun (#8 H5)
  const bangbooDmg = computeBangbooDmg(slotResults);

  const baseWeightedSum = slotResults.reduce((acc, r) => acc + r.weightedDmg, 0) + bangbooDmg;
  const cycleSec = Math.max(8.0, qaSwap.cycleSec || 20.0);
  const teamDpr = baseWeightedSum * 20.0;
  const teamActualDps = teamDpr / cycleSec;

  const metricMode = env.metricMode || "dps";
  const teamDps = metricMode === "dpr" ? baseWeightedSum : teamActualDps;

  slotResults.forEach(r => { r.dpsShare = baseWeightedSum > 0 ? (r.weightedDmg / baseWeightedSum) : 0; });

  let soloBest = slotResults[0].rawDmg;
  if (!fastMode && !opts.skipSoloBaseline) {
    const c0 = slotResults[0].ch;
    const sigId = wepMap[c0.sig] ? c0.sig : Object.keys(wepMap)[0];
    const soloRes = simulateTeamV2(
      [{ cid: c0.id, m: c0.r === "A" ? 6 : 0, wid: sigId, ref: wepMap[sigId]?.r === "S" ? 1 : 5, discAuto: true, aaMode: "auto" }, null, null],
      { ...env, bangbooId: "none" }, charMap, wepMap, { skipSoloBaseline: true, ignoreBangboo: true }
    );
    soloBest = Math.max(1, soloRes.teamDps);
  }

  const aaLitCount = slotResults.filter(r => r.aa.active).length;
  return {
    teamDps,
    teamDpr,
    teamActualDps,
    baseWeightedSum,
    cycleSec,
    da3MinTotal: teamActualDps * 180.0,
    bangboo,
    bangbooDmg,
    carryDmg: slotResults[0].rawDmg,
    carryVsSolo: (slotResults[0].rawDmg * (metricMode === "dpr" ? 1 : (20.0 / cycleSec))) / Math.max(1, soloBest),
    teamVsSolo: teamDps / Math.max(1, soloBest),
    soloBest, aaLitCount, activeCount: slotResults.length,
    slotResults, bestDisc: slotResults[0].bestDisc, bestSub: slotResults[0].bestSub,
    bd: slotResults[0].bd, teamBuffs: slotResults[0].tb, discTop: slotResults[0].discTop,
    qaSwap, ctx, timelineAnalysis: liveTimelineAnalysis, notes: [...new Set(notes)]
  };
}

// ============================================================================
// Comparison Rankings, Mindscape Ladder, Next-Gold ROI & Box Team Finder
// ============================================================================

const SQUAD_UNIQUE_4PC_SETS = new Set(["月光", "山大王", "赤翼", "静听", "雪兔", "原始", "摇摆"]);
const CANONICAL_2PC_ORDER = [
  "啄木", "折枝", "河豚", "激素", "静听", "云岿", "雪兔", "星碑", "荆棘", "灵魂",
  "摇摆", "月光", "赤翼", "自由", "混沌爵士", "谶羽", "法厄同", "震星", "山大王",
  "拂晓", "如影", "炎狱", "雷暴", "极地", "獠牙", "沧浪", "混沌重", "流光", "拂晓行纪", "呼啸", "囚徒"
];

function getMetricScore(sim: any, env: any): number {
  return env?.metricMode === "dpr" ? (sim.teamDpr || 0) : (sim.teamActualDps ?? sim.teamDps ?? 0);
}

function isSquadAura4Pc(setId: string, discSets = DISC_SETS): boolean {
  if (!setId || setId === "无") return false;
  if (SQUAD_UNIQUE_4PC_SETS.has(setId)) return true;
  const ds = discSets[setId];
  return !!(ds?.customMods?.enabled && ds.customMods.d4Team);
}

function hasSquadAuraCollision(fourPcs: string[], activeChars: any[], discSets = DISC_SETS): boolean {
  const seenSquad = new Set<string>();
  const seenFreedomElems = new Set<string>();
  for (let i = 0; i < fourPcs.length; i++) {
    const fp = fourPcs[i];
    if (!fp || fp === "无") continue;
    if (isSquadAura4Pc(fp, discSets)) {
      if (seenSquad.has(fp)) return true;
      seenSquad.add(fp);
    } else if (fp === "自由") {
      const eb = activeChars[i]?.eb || "";
      if (eb && seenFreedomElems.has(eb)) return true;
      if (eb) seenFreedomElems.add(eb);
    }
  }
  return false;
}

export function getFourPcCandidatesForAgent(ch: any, curFourPc: string, activeChars: any[], discSets = DISC_SETS): string[] {
  const teamElems = new Set(activeChars.map((c) => c?.eb).filter(Boolean));
  const teamHasAnom = activeChars.some((c) => c?.prof?.anom_split || c?.wt === "Anomaly" || c?.id === "1091");
  const teamHasVeil = activeChars.some((c) => c?.prof?.has_ether_veil);
  const customSetIds = [
    ...new Set([
      ...Object.keys(customDB.discSets || {}),
      ...Object.keys(discSets).filter((k) => discSets[k]?.customMods?.enabled)
    ])
  ];

  let candSets: string[];
  if (ch.wt === "Support") {
    candSets = ["月光", "静听", "摇摆", "原始", ...(teamHasAnom ? ["自由"] : []), "无"];
  } else if (ch.wt === "Stun") {
    candSets = ["山大王", "赤翼", "静听", "摇摆", "原始", "震星", "啄木", ...(teamHasAnom ? ["自由"] : []), "无"];
  } else if (ch.wt === "Defense") {
    candSets = [
      "雪兔", "原始", "静听", "摇摆",
      ...(ch.prof?.has_aftershock ? ["如影"] : []),
      ...(teamHasAnom ? ["自由"] : []),
      "灵魂", "无"
    ];
  } else if (ch.wt === "Armorer") {
    candSets = [
      "星碑", "荆棘", "啄木", "激素", "河豚",
      ...(teamElems.has("Fire") ? ["炎狱"] : []),
      ...(teamElems.has("Electric") ? ["雷暴"] : []),
      "静听", "摇摆", "无"
    ];
  } else if (ch.wt === "Rupture") {
    candSets = [
      "云岿", "折枝", "啄木", "激素",
      ...(teamElems.has("Ice") ? ["极地"] : []),
      ...(teamElems.has("Fire") ? ["炎狱"] : []),
      ...(teamElems.has("Electric") ? ["雷暴"] : []),
      "静听", "摇摆", "无"
    ];
  } else if (ch.prof?.anom_split) {
    candSets = [
      "法厄同", "混沌爵士", "自由",
      ...(ch.eb === "Lumiflux" ? ["谶羽"] : []),
      ...(ch.eb === "Wind" ? ["呼啸"] : []),
      ...(ch.eb === "Ice" || ch.prof?.triggers_abloom ? ["囚徒"] : []),
      ...(ch.eb === "Ether" ? ["流光", "混沌重"] : []),
      ...(teamElems.has("Physical") ? ["獠牙"] : []),
      ...(teamElems.has("Electric") ? ["雷暴"] : []),
      ...(teamElems.has("Fire") ? ["炎狱"] : []),
      ...(teamElems.has("Ice") ? ["折枝", "极地"] : []),
      "静听", "摇摆", "原始", "无"
    ];
  } else {
    candSets = [
      "啄木", "激素", "河豚", "折枝", "拂晓",
      ...(ch.prof?.has_aftershock || (ch.prof?.shares?.dash || 0) >= 0.10 ? ["如影"] : []),
      ...(teamHasVeil || ch.prof?.has_ether_veil ? ["沧浪"] : []),
      ...(ch.eb === "Ether" ? ["拂晓行纪", "混沌重"] : []),
      ...(teamElems.has("Physical") ? ["獠牙"] : []),
      ...(teamElems.has("Fire") ? ["炎狱"] : []),
      ...(teamElems.has("Ice") ? ["极地"] : []),
      ...(teamElems.has("Electric") ? ["雷暴"] : []),
      "静听", "摇摆", "原始", "无"
    ];
  }

  return [...new Set([ch.def4pc, curFourPc, ...candSets, ...customSetIds])].filter((s) => {
    const ds = discSets[s];
    if (!ds) return false;
    if (ds.roleReq && ds.roleReq !== ch.wt) return false;
    return true;
  });
}

export function getTwoPcCandidatesForAgent(ch: any, fourPc: string, curTwoPc: string, discSets = DISC_SETS): string[] {
  const orderedIds = [
    ...new Set([
      curTwoPc,
      ch.def2pc,
      ...Object.keys(customDB.discSets || {}),
      ...CANONICAL_2PC_ORDER,
      ...Object.keys(discSets)
    ])
  ];
  const bySignature = new Map<string, string>();
  for (const sid of orderedIds) {
    if (!sid || sid === "无" || !discSets[sid]) continue;
    if (sid === fourPc) continue;
    // "无" (2+2+2) already embeds 啄木 (+8% CR) as d2a, so avoid duplicate 啄木2
    if (fourPc === "无" && sid === "啄木") continue;
    const b = getTwoPcBonus(sid, ch);
    const hasEffect = Object.values(b).some((v) => Math.abs(Number(v) || 0) > 1e-9);
    if (!hasEffect) continue;
    const sig = Object.entries(b)
      .filter(([, v]) => Math.abs(Number(v) || 0) > 1e-9)
      .map(([k, v]) => `${k}:${Number(v).toFixed(4)}`)
      .sort()
      .join("|");
    if (!bySignature.has(sig)) {
      bySignature.set(sig, sid);
    }
  }
  const list = [...bySignature.values()];
  if (list.length === 0) return [fourPc === "啄木" ? "激素" : "啄木"];
  return list;
}

function pickNonCollidingTwoPc(ch: any, fourPc: string, curTwoPc: string, discSets = DISC_SETS): string {
  const isLegal = (sid: string) =>
    !!sid && sid !== "无" && !!discSets[sid] && sid !== fourPc && !(fourPc === "无" && sid === "啄木");
  if (isLegal(curTwoPc)) return curTwoPc;
  if (isLegal(ch.def2pc)) return ch.def2pc;
  const cands = getTwoPcCandidatesForAgent(ch, fourPc, curTwoPc, discSets);
  return cands[0] || (fourPc === "啄木" ? "激素" : "啄木");
}

export function rankDiscSetsForSlot(slots, targetSlotIdx, env, charMap = CHAR_MAP, wepMap = SC_WEPS) {
  const sl = slots[targetSlotIdx];
  if (!sl || !sl.cid || !charMap[sl.cid]) return [];
  const ch = charMap[sl.cid];
  const activeChars = slots.map((s) => (s?.cid ? charMap[s.cid] : null)).filter(Boolean);
  const curFp = (!sl.fourPc || sl.fourPc === "默认") ? ch.def4pc : sl.fourPc;
  const curTp = (!sl.twoPc || sl.twoPc === "默认") ? ch.def2pc : sl.twoPc;
  const uniqueSets = getFourPcCandidatesForAgent(ch, curFp, activeChars, DISC_SETS);
  const results = [];
  for (const fp of uniqueSets) {
    const safeTp = pickNonCollidingTwoPc(ch, fp, curTp, DISC_SETS);
    const nextSlots = slots.map((s, idx) =>
      idx === targetSlotIdx
        ? { ...s, buildMode: s.buildMode === "pieces" ? "auto" : s.buildMode, fourPc: fp, twoPc: safeTp }
        : s
    );
    const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
    const sr = r.slotResults.find(x => x.slotIdx === targetSlotIdx);
    results.push({ fourPc: fp, name: DISC_SETS[fp].name, d4Desc: DISC_SETS[fp].d4, teamDps: r.teamDps, teamDpr: r.teamDpr, selfDmg: sr ? sr.rawDmg : 0 });
  }
  results.sort((a, b) => getMetricScore(b, env) - getMetricScore(a, env));
  return results;
}

/**
 * Resolves the refinement level used during W-Engine auto-optimization:
 * - S-rank: R1 by default (free event signature 14155 日冕遗蜕 defaults to R5)
 * - A-rank (4-star): R5 by default
 * - If the slot already equips the same W-Engine at a higher refinement, preserve the higher refinement.
 */
export function resolveOptWeaponRef(w: WEngineDef, curSlot?: Partial<SlotConfig> | null): number {
  const baseRef = w.r === "S" ? (w.id === "14155" ? 5 : 1) : 5;
  if (curSlot && curSlot.wid === w.id && typeof curSlot.ref === "number" && Number.isFinite(curSlot.ref)) {
    return Math.min(5, Math.max(baseRef, Math.round(curSlot.ref)));
  }
  return baseRef;
}

/**
 * Returns all valid W-Engine candidates for an agent during auto-optimization.
 * - onlyFourStar = true: A-rank (4-star) same-specialty W-Engines only.
 * - onlyFourStar = false: all S-rank + A-rank same-specialty W-Engines (excludes B-rank).
 */
export function getOptWeaponCandidatesForAgent(
  ch: AgentDef,
  curSlot?: Partial<SlotConfig> | null,
  wepMap: Record<string, WEngineDef> = SC_WEPS,
  onlyFourStar = false
): Array<{ wid: string; ref: number; w: WEngineDef }> {
  const matchesRarity = (w?: WEngineDef | null): w is WEngineDef => {
    if (!w) return false;
    if (onlyFourStar) return w.r === "A";
    return w.r === "S" || w.r === "A";
  };
  const sameWt = Object.values(wepMap).filter((w) => w.wt === ch.wt && matchesRarity(w));
  const customIds = Object.keys(customDB.weps || {}).filter((id) => {
    const w = wepMap[id];
    return Boolean(w && w.wt === ch.wt && matchesRarity(w));
  });
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const pushIfValid = (id?: string | null, allowAnyWt = false) => {
    if (!id || seen.has(id)) return;
    const w = wepMap[id];
    if (!matchesRarity(w)) return;
    if (!allowAnyWt && w.wt !== ch.wt) return;
    seen.add(id);
    orderedIds.push(id);
  };
  if (curSlot?.wid) pushIfValid(curSlot.wid, Boolean(curSlot.allowCrossWep));
  pushIfValid(ch.sig);
  customIds.forEach((id) => pushIfValid(id));
  (ch.cands || []).forEach((id) => pushIfValid(id));
  sameWt.forEach((w) => pushIfValid(w.id));
  return orderedIds.map((wid) => {
    const w = wepMap[wid];
    return { wid, ref: resolveOptWeaponRef(w, curSlot), w };
  });
}

export function optimizeWeaponForSlot(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: any,
  charMap = CHAR_MAP,
  wepMap = SC_WEPS,
  opts: WeaponOptOptions = {}
): SlotWeaponOptResult {
  const onlyFourStar = Boolean(opts?.onlyFourStar);
  const metricMode: "dps" | "dpr" = env?.metricMode === "dpr" ? "dpr" : "dps";
  const sl = slots[targetSlotIdx];
  const ch = sl?.cid ? charMap[sl.cid] : null;
  if (!sl || !ch) {
    return {
      slotIdx: targetSlotIdx,
      cid: "",
      name: "",
      onlyFourStar,
      metricMode,
      beforeWid: "",
      beforeRef: 1,
      beforeWepName: "",
      beforeWepRank: "S",
      afterWid: "",
      afterRef: 1,
      afterWepName: "",
      afterWepRank: "S",
      beforeMetric: 0,
      afterMetric: 0,
      gainPct: 0,
      evaluatedCount: 0,
      alreadyOptimal: true,
      switchedForConstraint: false,
      noCandidates: true
    };
  }

  const origSlots = deepClone(slots);
  const origWid = sl.wid;
  const origW = wepMap[origWid] || wepMap[ch.sig] || Object.values(wepMap)[0];
  const origRef = sl.ref || (origW?.r === "S" ? 1 : 5);
  const beforeSim = simulateTeamV2(origSlots, env, charMap, wepMap, {
    skipSoloBaseline: true,
    keepTimeline: Boolean(env?.timelineCoupled)
  });
  const beforeMetric = getMetricScore(beforeSim, env);

  const cands = getOptWeaponCandidatesForAgent(ch, sl, wepMap, onlyFourStar);
  if (cands.length === 0) {
    return {
      slotIdx: targetSlotIdx,
      cid: ch.id,
      name: ch.n,
      onlyFourStar,
      metricMode,
      beforeWid: origWid,
      beforeRef: origRef,
      beforeWepName: origW?.n || origWid,
      beforeWepRank: origW?.r || "S",
      afterWid: origWid,
      afterRef: origRef,
      afterWepName: origW?.n || origWid,
      afterWepRank: origW?.r || "S",
      beforeMetric,
      afterMetric: beforeMetric,
      gainPct: 0,
      evaluatedCount: 0,
      alreadyOptimal: true,
      switchedForConstraint: false,
      noCandidates: true
    };
  }

  let evaluatedCount = 0;
  const fastSimOpts = {
    fastMode: true,
    skipSoloBaseline: true,
    keepTimeline: Boolean(env?.timelineCoupled)
  };
  const exactSimOpts = {
    skipSoloBaseline: true,
    keepTimeline: Boolean(env?.timelineCoupled)
  };

  // Stage 1: Screen ALL candidates in fastMode
  const fastScored: Array<{ wid: string; ref: number; w: WEngineDef; score: number }> = [];
  for (const c of cands) {
    const testSlots = origSlots.map((s, idx) =>
      idx === targetSlotIdx && s ? { ...s, wid: c.wid, ref: c.ref } : s
    );
    const sim = simulateTeamV2(testSlots, env, charMap, wepMap, fastSimOpts);
    evaluatedCount++;
    fastScored.push({ ...c, score: getMetricScore(sim, env) });
  }
  fastScored.sort((a, b) => b.score - a.score);

  // Stage 2: Exact 1-roll precision verification on top contenders + current (if valid) + sig (if valid)
  const shortlistIds = new Set<string>();
  const shortlist: Array<{ wid: string; ref: number; w: WEngineDef }> = [];
  const addShort = (item?: { wid: string; ref: number; w: WEngineDef }) => {
    if (!item || shortlistIds.has(item.wid)) return;
    shortlistIds.add(item.wid);
    shortlist.push(item);
  };
  fastScored.slice(0, 4).forEach(addShort);
  const origCand = cands.find((c) => c.wid === origWid);
  if (origCand) addShort(origCand);
  const sigCand = cands.find((c) => c.wid === ch.sig);
  if (sigCand) addShort(sigCand);

  const isBetterWep = (
    cand: { wid: string; ref: number; metric: number },
    cur: { wid: string; ref: number; metric: number }
  ): boolean => {
    const relTol = Math.max(1, cur.metric) * 0.00015;
    if (cand.metric > cur.metric + relTol) return true;
    if (cand.metric < cur.metric - relTol) return false;
    const candKeep = cand.wid === origWid ? (cand.ref === origRef ? 3 : 2) : 0;
    const curKeep = cur.wid === origWid ? (cur.ref === origRef ? 3 : 2) : 0;
    if (candKeep !== curKeep) return candKeep > curKeep;
    const candSig = cand.wid === ch.sig ? 1 : 0;
    const curSig = cur.wid === ch.sig ? 1 : 0;
    if (candSig !== curSig) return candSig > curSig;
    return cand.metric > cur.metric;
  };

  let bestExact: { wid: string; ref: number; w: WEngineDef; metric: number } | null = null;
  for (const c of shortlist) {
    let metric: number;
    if (c.wid === origWid && c.ref === origRef) {
      metric = beforeMetric;
    } else {
      const testSlots = origSlots.map((s, idx) =>
        idx === targetSlotIdx && s ? { ...s, wid: c.wid, ref: c.ref } : s
      );
      const sim = simulateTeamV2(testSlots, env, charMap, wepMap, exactSimOpts);
      evaluatedCount++;
      metric = getMetricScore(sim, env);
    }
    const rec = { ...c, metric };
    if (!bestExact || isBetterWep(rec, bestExact)) {
      bestExact = rec;
    }
  }

  const origInPool = cands.some((c) => c.wid === origWid);
  const switchedForConstraint = !origInPool;
  const beforeSr = beforeSim.slotResults.find((r: any) => r.slotIdx === targetSlotIdx);
  const origHadWepClash = Boolean(beforeSr?.st?.eff?.dupAuraSuppressed);
  const bestMetric = bestExact ? bestExact.metric : beforeMetric;
  const isStrictlyBetter = Boolean(bestExact && bestMetric > beforeMetric * 1.0001);
  const isRefUpgradeNonRegress = Boolean(
    bestExact &&
      bestExact.wid === origWid &&
      bestExact.ref > origRef &&
      bestMetric >= beforeMetric * 0.9999
  );
  const isClashResolved = Boolean(
    origHadWepClash && bestExact && bestExact.wid !== origWid && bestMetric >= beforeMetric * 0.9999
  );
  const acceptNew = Boolean(
    bestExact && (switchedForConstraint || isStrictlyBetter || isRefUpgradeNonRegress || isClashResolved)
  );

  const finalWid = acceptNew ? bestExact!.wid : origWid;
  const finalRef = acceptNew ? bestExact!.ref : origRef;
  const finalW = wepMap[finalWid] || origW;
  const finalMetric = acceptNew ? bestMetric : beforeMetric;
  const changed = finalWid !== origWid || finalRef !== origRef;
  const gainPct = beforeMetric > 0 ? finalMetric / beforeMetric - 1 : 0;

  return {
    slotIdx: targetSlotIdx,
    cid: ch.id,
    name: ch.n,
    onlyFourStar,
    metricMode,
    beforeWid: origWid,
    beforeRef: origRef,
    beforeWepName: origW?.n || origWid,
    beforeWepRank: origW?.r || "S",
    afterWid: finalWid,
    afterRef: finalRef,
    afterWepName: finalW?.n || finalWid,
    afterWepRank: finalW?.r || "S",
    beforeMetric,
    afterMetric: finalMetric,
    gainPct: changed ? gainPct : 0,
    evaluatedCount,
    alreadyOptimal: !changed,
    switchedForConstraint: switchedForConstraint && changed,
    noCandidates: false
  };
}

export function optimizeTeamDiscsGlobal(
  slots,
  env,
  charMap = CHAR_MAP,
  wepMap = SC_WEPS,
  discSets = DISC_SETS,
  opts: GlobalBuildOptOptions = {}
): GlobalDiscOptResult {
  const includeWeapons = Boolean(opts?.includeWeapons);
  const onlyFourStarWeapons = includeWeapons && Boolean(opts?.onlyFourStarWeapons);
  const metricMode: "dps" | "dpr" = env?.metricMode === "dpr" ? "dpr" : "dps";
  const activeIndices: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (slots[i] && slots[i].cid && charMap[slots[i].cid]) activeIndices.push(i);
  }

  const origSlots = deepClone(slots);
  const beforeSim = simulateTeamV2(origSlots, env, charMap, wepMap, { skipSoloBaseline: true });
  const beforeMetric = getMetricScore(beforeSim, env);

  if (activeIndices.length === 0) {
    return {
      optimizedSlots: origSlots,
      metricMode,
      includeWeapons,
      onlyFourStarWeapons,
      switchedForConstraint: false,
      beforeMetric,
      afterMetric: beforeMetric,
      beforeTeamDps: beforeSim.teamDps || 0,
      afterTeamDps: beforeSim.teamDps || 0,
      beforeTeamDpr: beforeSim.teamDpr || 0,
      afterTeamDpr: beforeSim.teamDpr || 0,
      gainPct: 0,
      evaluatedCount: 0,
      alreadyOptimal: true,
      switchedFromPieces: false,
      slotDiffs: []
    };
  }

  let evaluatedCount = 0;
  const activeChars = activeIndices.map((idx) => charMap[origSlots[idx].cid]);
  const origWids = activeIndices.map((idx, k) => {
    const sl = origSlots[idx];
    return sl.wid && wepMap[sl.wid] ? sl.wid : (wepMap[activeChars[k].sig] ? activeChars[k].sig : Object.keys(wepMap)[0]);
  });
  const origRefs = activeIndices.map((idx, k) => {
    const sl = origSlots[idx];
    const w = wepMap[origWids[k]];
    return sl.ref || (w?.r === "S" ? 1 : 5);
  });
  const origFourPcs = activeIndices.map((idx, k) => {
    const sl = origSlots[idx];
    const sr = beforeSim.slotResults.find((r: any) => r.slotIdx === idx);
    return sr?.fourPc || ((!sl.fourPc || sl.fourPc === "默认") ? activeChars[k].def4pc : sl.fourPc);
  });
  const origTwoPcs = activeIndices.map((idx, k) => {
    const sl = origSlots[idx];
    const sr = beforeSim.slotResults.find((r: any) => r.slotIdx === idx);
    return sr?.twoPc || ((!sl.twoPc || sl.twoPc === "默认") ? activeChars[k].def2pc : sl.twoPc);
  });

  type WepChoice = { wid: string; ref: number };
  const slotWepCands: WepChoice[][] = activeIndices.map((idx, k) => {
    if (!includeWeapons) {
      return [{ wid: origWids[k], ref: origRefs[k] }];
    }
    const cands = getOptWeaponCandidatesForAgent(activeChars[k], origSlots[idx], wepMap, onlyFourStarWeapons);
    if (cands.length === 0) return [{ wid: origWids[k], ref: origRefs[k] }];
    return cands.map((c) => ({ wid: c.wid, ref: c.ref }));
  });

  // Detect whether any active slot violates the requested weapon pool constraint
  // (e.g., holds an S-rank weapon while user checked "only 4-star / A-rank weapons").
  const hasWeaponConstraintViolation =
    includeWeapons &&
    activeIndices.some((_idx, k) => {
      const cands = slotWepCands[k];
      if (cands.length === 0) return false;
      return !cands.some((c) => c.wid === origWids[k]);
    });

  // Base optimization template: auto mode + auto [4][5][6] mains + exact 1-roll substats (preserve panel mode if chosen)
  const workBase = origSlots.map((s, idx) => {
    if (!s || !s.cid || !charMap[s.cid]) return s;
    const ch = charMap[s.cid];
    const aPos = activeIndices.indexOf(idx);
    const fp = aPos >= 0 ? origFourPcs[aPos] : ch.def4pc;
    const tp = aPos >= 0 ? origTwoPcs[aPos] : ch.def2pc;
    if (s.buildMode === "panel") {
      return { ...s, fourPc: fp, twoPc: tp };
    }
    return {
      ...s,
      buildMode: "auto",
      discAuto: true,
      subAuto: true,
      subAllocMode: "optimal",
      fourPc: fp,
      twoPc: pickNonCollidingTwoPc(ch, fp, tp, discSets)
    };
  });

  const curWeps: WepChoice[] = activeIndices.map((_idx, k) => {
    const matchOrig = slotWepCands[k].find((c) => c.wid === origWids[k]);
    return matchOrig ? { ...matchOrig } : { ...slotWepCands[k][0] };
  });

  const buildCandidateSlots = (fps: string[], tps: string[], weps: WepChoice[] = curWeps) => {
    const cand = workBase.map((s) => (s ? { ...s } : s));
    for (let k = 0; k < activeIndices.length; k++) {
      const idx = activeIndices[k];
      const sl = cand[idx];
      const ch = activeChars[k];
      sl.wid = weps[k].wid;
      sl.ref = weps[k].ref;
      sl.fourPc = fps[k];
      if (sl.buildMode !== "panel") {
        sl.twoPc = pickNonCollidingTwoPc(ch, fps[k], tps[k], discSets);
      }
    }
    return cand;
  };

  // Helper: count changes vs starting build for tie-breaking (prefer stability on near-ties)
  const countBuildDiffs = (fps: string[], tps: string[], weps: WepChoice[]) => {
    let diff = 0;
    for (let k = 0; k < activeIndices.length; k++) {
      if (weps[k].wid !== origWids[k]) diff += 1.5;
      else if (weps[k].ref !== origRefs[k]) diff += 0.2;
      if (fps[k] !== origFourPcs[k]) diff += 1;
      if (origSlots[activeIndices[k]].buildMode !== "panel" && tps[k] !== origTwoPcs[k]) diff += 0.5;
    }
    return diff;
  };

  const countCanonicalMatch = (fps: string[], tps: string[], weps: WepChoice[]) => {
    let match = 0;
    for (let k = 0; k < activeIndices.length; k++) {
      if (weps[k].wid === activeChars[k].sig) match += 1;
      if (fps[k] === activeChars[k].def4pc) match += 1;
      if (tps[k] === activeChars[k].def2pc) match += 0.5;
    }
    return match;
  };

  const fastSimOpts = {
    fastMode: true,
    skipSoloBaseline: true,
    keepTimeline: Boolean(env?.timelineCoupled)
  };
  const origCarryIsHormone = origFourPcs[0] === "激素";
  let hormoneAltEnv: any = null;
  const getEnvForCand = (candSlots: any[]) => {
    if (!env?.timelineCoupled || !env?.timelineAutoManaged) return env;
    const carryIdx = activeIndices[0];
    const candCarryIsHormone = candSlots[carryIdx]?.fourPc === "激素";
    if (candCarryIsHormone === origCarryIsHormone) return env;
    if (!hormoneAltEnv) {
      const altActive = activeIndices.map((idx, k) => ({
        slotIdx: idx,
        ch: activeChars[k],
        m: candSlots[idx]?.m ?? (activeChars[k].r === "A" ? 6 : 0),
        cfg: candSlots[idx]
      }));
      const altBlocks = generateSmartTimeline(altActive, env.swapConfig, env);
      hormoneAltEnv = {
        ...env,
        timelineBlocks: altBlocks,
        timelineCids: altActive.map((x) => x.ch.id),
        timelineAnalysis: null
      };
    }
    return hormoneAltEnv;
  };

  // Lossless per-invocation fastMode memo keyed by exact resolved (wid:ref, fourPc, twoPc) tuple
  const fastScoreCache = new Map<string, number>();
  const evalFastScore = (fps: string[], tps: string[], weps: WepChoice[] = curWeps): number => {
    let key = "";
    for (let k = 0; k < activeIndices.length; k++) {
      const idx = activeIndices[k];
      const effTp =
        workBase[idx].buildMode === "panel"
          ? tps[k]
          : pickNonCollidingTwoPc(activeChars[k], fps[k], tps[k], discSets);
      if (k > 0) key += "|";
      key += `${weps[k].wid}:${weps[k].ref}:${fps[k]}:${effTp}`;
    }
    const hit = fastScoreCache.get(key);
    if (hit !== undefined) return hit;
    const cand = buildCandidateSlots(fps, tps, weps);
    const r = simulateTeamV2(cand, getEnvForCand(cand), charMap, wepMap, fastSimOpts);
    evaluatedCount++;
    const sc = getMetricScore(r, env);
    fastScoreCache.set(key, sc);
    return sc;
  };

  // ========================================================================
  // PHASE 0 (Optional): Joint W-Engine Screening & Non-Colliding Search (fastMode)
  // ========================================================================
  const isUniqueActiveWepForSlot = (k: number, wid: string) => {
    const w = wepMap[wid];
    if (!w || !isSquadUniqueTeamWep(w)) return false;
    const sl = origSlots[activeIndices[k]];
    return w.wt === activeChars[k].wt || Boolean(sl?.allowCrossWep);
  };

  const hasSquadWepCollision = (weps: WepChoice[]) => {
    const seen = new Set<string>();
    for (let k = 0; k < activeIndices.length; k++) {
      const wid = weps[k]?.wid;
      if (!wid || !isUniqueActiveWepForSlot(k, wid)) continue;
      if (seen.has(wid)) return true;
      seen.add(wid);
    }
    return false;
  };

  const topWepsBySlot: Array<Array<{ wid: string; ref: number; score: number }>> = activeIndices.map((_idx, k) => [
    { ...curWeps[k], score: 0 }
  ]);
  let wepCollidingSlotMask = activeIndices.map(() => false);

  if (includeWeapons) {
    const baseTps = activeChars.map((c, j) => pickNonCollidingTwoPc(c, origFourPcs[j], origTwoPcs[j], discSets));
    // Pass 1: Exhaustive per-slot weapon screen with unblocked squad-unique W-Engine auras
    for (let k = 0; k < activeIndices.length; k++) {
      const ch = activeChars[k];
      const cands = slotWepCands[k];
      const slotKCandIds = new Set(cands.map((c) => c.wid));
      const baseWepsForScreen = curWeps.map((x, j) => {
        if (j === k) return x;
        if (!slotKCandIds.has(x.wid) || !isUniqueActiveWepForSlot(j, x.wid)) return x;
        const nonUniqueAlt = slotWepCands[j].find((c) => !isUniqueActiveWepForSlot(j, c.wid));
        if (nonUniqueAlt) return nonUniqueAlt;
        const disjointAlt = slotWepCands[j].find((c) => !slotKCandIds.has(c.wid));
        if (disjointAlt) return disjointAlt;
        const crossWid = Object.keys(wepMap).find((id) => wepMap[id] && wepMap[id].wt !== activeChars[j].wt);
        return crossWid ? { wid: crossWid, ref: 1 } : x;
      });
      const rankedW: Array<{ wid: string; ref: number; score: number }> = [];
      for (const wc of cands) {
        const testWeps = baseWepsForScreen.map((x, j) => (j === k ? wc : x));
        const sc = evalFastScore(origFourPcs, baseTps, testWeps);
        rankedW.push({ wid: wc.wid, ref: wc.ref, score: sc });
      }
      rankedW.sort((a, b) => {
        if (Math.abs(b.score - a.score) > Math.max(1, a.score) * 0.0002) return b.score - a.score;
        const aKeep = a.wid === origWids[k] ? 2 : a.wid === ch.sig ? 1 : 0;
        const bKeep = b.wid === origWids[k] ? 2 : b.wid === ch.sig ? 1 : 0;
        return bKeep - aKeep;
      });
      topWepsBySlot[k] = rankedW.slice(0, 4);
      if (rankedW.length > 0) {
        curWeps[k] = { wid: rankedW[0].wid, ref: rankedW[0].ref };
      }
    }

    // Detect overlapping squad-unique team-aura W-Engines across slots (e.g., double Support / Stun / Defense)
    const uniqueWepSlots = new Map<string, number[]>();
    for (let k = 0; k < activeIndices.length; k++) {
      for (const wc of topWepsBySlot[k]) {
        if (!isUniqueActiveWepForSlot(k, wc.wid)) continue;
        const arr = uniqueWepSlots.get(wc.wid) || [];
        if (!arr.includes(k)) arr.push(k);
        uniqueWepSlots.set(wc.wid, arr);
      }
    }
    wepCollidingSlotMask = activeIndices.map(() => false);
    uniqueWepSlots.forEach((slotList) => {
      if (slotList.length >= 2) slotList.forEach((s) => { wepCollidingSlotMask[s] = true; });
    });
    const collidingCount = wepCollidingSlotMask.filter(Boolean).length;

    // Joint non-colliding weapon tuple search whenever 2+ slots compete for the same squad-unique W-Engine
    if (collidingCount >= 2) {
      const jointPools: WepChoice[][] = activeIndices.map((_idx, k) => {
        if (!wepCollidingSlotMask[k]) return [{ ...curWeps[k] }];
        const lim = collidingCount >= 3 ? 3 : 4;
        return topWepsBySlot[k].slice(0, lim).map((x) => ({ wid: x.wid, ref: x.ref }));
      });
      let bestJointScore = -1;
      let bestJointWeps: WepChoice[] | null = null;
      const enumJointWeps = (depth: number, picked: WepChoice[]) => {
        if (depth === activeIndices.length) {
          if (hasSquadWepCollision(picked)) return;
          const sc = evalFastScore(origFourPcs, baseTps, picked);
          if (
            !bestJointWeps ||
            sc > bestJointScore + Math.max(1, bestJointScore) * 0.00015 ||
            (Math.abs(sc - bestJointScore) <= Math.max(1, bestJointScore) * 0.00015 &&
              countBuildDiffs(origFourPcs, baseTps, picked) < countBuildDiffs(origFourPcs, baseTps, bestJointWeps))
          ) {
            bestJointScore = sc;
            bestJointWeps = picked.map((x) => ({ ...x }));
          }
          return;
        }
        for (const wc of jointPools[depth]) {
          picked.push(wc);
          enumJointWeps(depth + 1, picked);
          picked.pop();
        }
      };
      enumJointWeps(0, []);
      if (bestJointWeps) {
        for (let k = 0; k < activeIndices.length; k++) {
          curWeps[k] = { ...bestJointWeps[k] };
        }
      }
    }

    // Pass 2: Coordinate re-check on top contenders to capture Carry x Support/Stun weapon synergies (collision-free)
    if (activeIndices.length > 1) {
      let curTeamFast = evalFastScore(origFourPcs, baseTps, curWeps);
      for (let k = 0; k < activeIndices.length; k++) {
        for (const wc of topWepsBySlot[k]) {
          if (wc.wid === curWeps[k].wid && wc.ref === curWeps[k].ref) continue;
          const testWeps = curWeps.map((x, j) => (j === k ? { wid: wc.wid, ref: wc.ref } : x));
          if (hasSquadWepCollision(testWeps)) continue;
          const sc = evalFastScore(origFourPcs, baseTps, testWeps);
          if (sc > curTeamFast * 1.0001) {
            curWeps[k] = { wid: wc.wid, ref: wc.ref };
            curTeamFast = sc;
          }
        }
      }
    }
  }

  // ========================================================================
  // PHASE 1: Per-slot 4pc Screening (fastMode) with unblocked squad auras
  // ========================================================================
  const slot4Pools: string[][] = [];
  for (let k = 0; k < activeIndices.length; k++) {
    const ch = activeChars[k];
    const all4 = getFourPcCandidatesForAgent(ch, origFourPcs[k], activeChars, discSets);
    const scored: Array<{ fp: string; score: number; isAura: boolean }> = [];

    // Temporarily clear other slots' colliding squad-aura 4pc sets during single-slot screening
    // so no valid squad-aura set is unfairly penalized by an existing clash!
    const baseFpsForScreen = origFourPcs.map((fp, j) => (j !== k && isSquadAura4Pc(fp, discSets) ? "无" : fp));

    for (const fp of all4) {
      const testFps = [...baseFpsForScreen];
      testFps[k] = fp;
      const testTps = activeChars.map((c, j) => pickNonCollidingTwoPc(c, testFps[j], origTwoPcs[j], discSets));
      const sc = evalFastScore(testFps, testTps, curWeps);
      scored.push({ fp, score: sc, isAura: isSquadAura4Pc(fp, discSets) || fp === "自由" });
    }
    scored.sort((a, b) => b.score - a.score);

    const isSupportLike = ch.wt === "Support" || ch.wt === "Stun" || ch.wt === "Defense";
    const pool = new Set<string>();
    // Always keep top performers for this slot
    scored.slice(0, isSupportLike ? 4 : 3).forEach((x) => pool.add(x.fp));
    // Unconditionally retain top valid squad-aura sets so Phase 2 tests ALL non-colliding aura swaps!
    const auraCap = isSupportLike ? 4 : 2;
    scored.filter((x) => x.isAura).slice(0, auraCap).forEach((x) => pool.add(x.fp));
    // Always retain current 4pc and canonical def4pc (if valid)
    if (all4.includes(origFourPcs[k])) pool.add(origFourPcs[k]);
    if (all4.includes(ch.def4pc)) pool.add(ch.def4pc);

    // Trim cleanly while preserving highest-scoring personal & non-colliding squad-aura candidates
    const finalPool = scored.map((x) => x.fp).filter((fp) => pool.has(fp)).slice(0, isSupportLike ? 5 : 4);
    slot4Pools.push(finalPool.length > 0 ? finalPool : [origFourPcs[k]]);
  }

  // ========================================================================
  // PHASE 2: Exhaustive Joint Non-Colliding 4pc Search (fastMode)
  // ========================================================================
  const beam: Array<{ fps: string[]; tps: string[]; score: number }> = [];
  const BEAM_SIZE = 3;

  const enumerateJoint4Pc = (depth: number, curFps: string[]) => {
    if (depth === activeIndices.length) {
      if (hasSquadAuraCollision(curFps, activeChars, discSets)) return;
      const tps = activeChars.map((ch, j) => pickNonCollidingTwoPc(ch, curFps[j], origTwoPcs[j], discSets));
      const score = evalFastScore(curFps, tps, curWeps);
      beam.push({ fps: [...curFps], tps, score });
      return;
    }
    for (const fp of slot4Pools[depth]) {
      curFps.push(fp);
      enumerateJoint4Pc(depth + 1, curFps);
      curFps.pop();
    }
  };
  enumerateJoint4Pc(0, []);

  // Ensure baseline 4pc tuple is also present if non-colliding
  if (!hasSquadAuraCollision(origFourPcs, activeChars, discSets)) {
    const keyOrig = origFourPcs.join("|");
    if (!beam.some((b) => b.fps.join("|") === keyOrig)) {
      const tps = activeChars.map((ch, j) => pickNonCollidingTwoPc(ch, origFourPcs[j], origTwoPcs[j], discSets));
      const score = evalFastScore(origFourPcs, tps, curWeps);
      beam.push({ fps: [...origFourPcs], tps, score });
    }
  }

  beam.sort((a, b) => b.score - a.score);
  const topBeam = beam.slice(0, BEAM_SIZE);

  // ========================================================================
  // PHASE 3a: Joint 2pc Equivalence-Class Coordinate Ascent on Top Beam (fastMode)
  // ========================================================================
  const refinedBeam: Array<{
    fps: string[];
    tps: string[];
    weps: WepChoice[];
    fastScore: number;
    top2PcBySlot: Array<Array<{ tp: string; score: number }>>;
  }> = [];

  for (let bIdx = 0; bIdx < topBeam.length; bIdx++) {
    const entry = topBeam[bIdx];
    const curTps = [...entry.tps];
    const entryWeps = curWeps.map((x) => ({ ...x }));
    let curScore = entry.score;
    const top2PcBySlot: Array<Array<{ tp: string; score: number }>> = activeIndices.map(() => []);

    for (let pass = 0; pass < 2; pass++) {
      let anyChanged = false;
      for (let k = 0; k < activeIndices.length; k++) {
        const idx = activeIndices[k];
        if (workBase[idx].buildMode === "panel") continue;
        const ch = activeChars[k];
        const twoCands = getTwoPcCandidatesForAgent(ch, entry.fps[k], curTps[k], discSets);
        const ranked2: Array<{ tp: string; score: number }> = [];

        for (const tp of twoCands) {
          const testTps = [...curTps];
          testTps[k] = tp;
          const sc = evalFastScore(entry.fps, testTps, entryWeps);
          ranked2.push({ tp, score: sc });
        }
        ranked2.sort((a, b) => {
          if (Math.abs(b.score - a.score) > Math.max(1, a.score) * 0.0002) return b.score - a.score;
          // Tie-break: keep original 2pc or canonical def2pc
          const aKeep = a.tp === origTwoPcs[k] ? 2 : (a.tp === ch.def2pc ? 1 : 0);
          const bKeep = b.tp === origTwoPcs[k] ? 2 : (b.tp === ch.def2pc ? 1 : 0);
          return bKeep - aKeep;
        });
        top2PcBySlot[k] = ranked2.slice(0, 4);
        if (ranked2.length > 0 && ranked2[0].tp !== curTps[k] && ranked2[0].score > curScore * 1.0001) {
          curTps[k] = ranked2[0].tp;
          curScore = ranked2[0].score;
          anyChanged = true;
        }
      }
      if (!anyChanged) break;
    }

    // Re-check top weapon contenders on the top beam entry after optimal 4pc+2pc sets are selected
    if (includeWeapons && bIdx === 0) {
      for (let k = 0; k < activeIndices.length; k++) {
        for (const wc of topWepsBySlot[k]) {
          if (wc.wid === entryWeps[k].wid && wc.ref === entryWeps[k].ref) continue;
          const testWeps = entryWeps.map((x, j) => (j === k ? { wid: wc.wid, ref: wc.ref } : x));
          if (hasSquadWepCollision(testWeps)) continue;
          const sc = evalFastScore(entry.fps, curTps, testWeps);
          if (sc > curScore * 1.0001) {
            entryWeps[k] = { wid: wc.wid, ref: wc.ref };
            curScore = sc;
          }
        }
      }
    }

    refinedBeam.push({ fps: entry.fps, tps: curTps, weps: entryWeps, fastScore: curScore, top2PcBySlot });
  }

  // ========================================================================
  // PHASE 3b: Full-Precision Exact 1-Roll Substat Verification (fastMode: false)
  // ========================================================================
  const exactCache = new Map<string, { sim: any; metric: number; slots: any[] }>();
  const evalExact = (fps: string[], tps: string[], weps: WepChoice[]) => {
    const wepKey = weps.map((w) => `${w.wid}:${w.ref}`).join(",");
    const key = `${wepKey}__${fps.join(",")}__${tps.join(",")}`;
    const hit = exactCache.get(key);
    if (hit) return hit;
    const cand = buildCandidateSlots(fps, tps, weps);
    const sim = simulateTeamV2(cand, getEnvForCand(cand), charMap, wepMap, { skipSoloBaseline: true });
    evaluatedCount++;
    const rec = { sim, metric: getMetricScore(sim, env), slots: cand };
    exactCache.set(key, rec);
    return rec;
  };

  type ExactCandidateRec = {
    fps: string[];
    tps: string[];
    weps: WepChoice[];
    sim: any;
    metric: number;
    slots: any[];
    top2PcBySlot: Array<Array<{ tp: string; score: number }>>;
  };

  let bestExact: ExactCandidateRec | null = null;

  const isBetterCandidate = (
    candMetric: number,
    candFps: string[],
    candTps: string[],
    candWeps: WepChoice[],
    curMetric: number,
    curFps: string[],
    curTps: string[],
    curWepsArg: WepChoice[]
  ) => {
    const relTol = Math.max(1, curMetric) * 0.00015;
    if (candMetric > curMetric + relTol) return true;
    if (candMetric < curMetric - relTol) return false;
    const dCand = countBuildDiffs(candFps, candTps, candWeps);
    const dCur = countBuildDiffs(curFps, curTps, curWepsArg);
    if (dCand !== dCur) return dCand < dCur;
    return countCanonicalMatch(candFps, candTps, candWeps) > countCanonicalMatch(curFps, curTps, curWepsArg);
  };

  const exactBeamResults: ExactCandidateRec[] = [];

  for (const cand of refinedBeam) {
    const ex = evalExact(cand.fps, cand.tps, cand.weps);
    const rec: ExactCandidateRec = {
      ...ex,
      fps: [...cand.fps],
      tps: [...cand.tps],
      weps: cand.weps.map((x) => ({ ...x })),
      top2PcBySlot: cand.top2PcBySlot
    };
    exactBeamResults.push(rec);
    if (
      !bestExact ||
      isBetterCandidate(
        ex.metric,
        cand.fps,
        cand.tps,
        cand.weps,
        bestExact.metric,
        bestExact.fps,
        bestExact.tps,
        bestExact.weps
      )
    ) {
      bestExact = rec;
    }
  }

  // Fine-tune Top-4 2pc choices under exact 1-roll substats (up to 2 coordinate passes)
  // on the winning 4pc triple and any runner-up triple within 1.5%.
  exactBeamResults.sort((a, b) => b.metric - a.metric);
  const topMetricBeforeTune = bestExact ? bestExact.metric : 0;
  const tuneTargets = exactBeamResults.filter(
    (rec, idx) => idx === 0 || (idx < 2 && topMetricBeforeTune > 0 && rec.metric >= topMetricBeforeTune * 0.985)
  );

  for (const target of tuneTargets) {
    let curRec = target;
    for (let pass = 0; pass < 2; pass++) {
      let improvedInPass = false;
      for (let k = 0; k < activeIndices.length; k++) {
        const idx = activeIndices[k];
        if (workBase[idx].buildMode === "panel") continue;
        const top2s = curRec.top2PcBySlot[k] || [];
        const topFast = top2s[0]?.score || 0;
        for (const opt of top2s) {
          if (opt.tp === curRec.tps[k]) continue;
          if (topFast > 0 && opt.score < topFast * 0.96) continue;
          const testTps = [...curRec.tps];
          testTps[k] = opt.tp;
          const ex = evalExact(curRec.fps, testTps, curRec.weps);
          if (
            isBetterCandidate(
              ex.metric,
              curRec.fps,
              testTps,
              curRec.weps,
              curRec.metric,
              curRec.fps,
              curRec.tps,
              curRec.weps
            )
          ) {
            curRec = { ...curRec, ...ex, tps: testTps };
            improvedInPass = true;
          }
          if (
            bestExact &&
            isBetterCandidate(
              ex.metric,
              curRec.fps,
              testTps,
              curRec.weps,
              bestExact.metric,
              bestExact.fps,
              bestExact.tps,
              bestExact.weps
            )
          ) {
            bestExact = { ...curRec, ...ex, tps: testTps };
          }
        }
      }
      if (!improvedInPass) break;
    }
  }

  // Exact-precision weapon verification on close contenders (within 3% of #1 fast score),
  // followed by a targeted 2pc re-check on any slot whose winning weapon changed.
  if (includeWeapons && bestExact) {
    for (let k = 0; k < activeIndices.length; k++) {
      const idx = activeIndices[k];
      const topWs = topWepsBySlot[k] || [];
      const topFast = topWs[0]?.score || 0;
      let wepChangedInSlot = false;
      for (const wc of topWs) {
        if (wc.wid === bestExact.weps[k].wid && wc.ref === bestExact.weps[k].ref) continue;
        if (topFast > 0 && wc.score < topFast * 0.97) continue;
        const testWeps = bestExact.weps.map((x, j) => (j === k ? { wid: wc.wid, ref: wc.ref } : x));
        if (hasSquadWepCollision(testWeps)) continue;
        const ex = evalExact(bestExact.fps, bestExact.tps, testWeps);
        if (
          isBetterCandidate(
            ex.metric,
            bestExact.fps,
            bestExact.tps,
            testWeps,
            bestExact.metric,
            bestExact.fps,
            bestExact.tps,
            bestExact.weps
          )
        ) {
          bestExact = { ...bestExact, ...ex, weps: testWeps };
          wepChangedInSlot = true;
        }
      }
      if (wepChangedInSlot && workBase[idx].buildMode !== "panel") {
        const top2s = bestExact.top2PcBySlot[k] || [];
        for (const opt of top2s) {
          if (opt.tp === bestExact.tps[k]) continue;
          const testTps = [...bestExact.tps];
          testTps[k] = opt.tp;
          const ex = evalExact(bestExact.fps, testTps, bestExact.weps);
          if (
            isBetterCandidate(
              ex.metric,
              bestExact.fps,
              testTps,
              bestExact.weps,
              bestExact.metric,
              bestExact.fps,
              bestExact.tps,
              bestExact.weps
            )
          ) {
            bestExact = { ...bestExact, ...ex, tps: testTps };
          }
        }
      }
    }

    // For colliding slots (e.g. double Support / Stun / Defense), verify exact pairwise weapon swaps too
    const collidingIdxs = activeIndices.map((_idx, k) => k).filter((k) => wepCollidingSlotMask[k]);
    for (let p = 0; p < collidingIdxs.length; p++) {
      for (let q = p + 1; q < collidingIdxs.length; q++) {
        const a = collidingIdxs[p];
        const b = collidingIdxs[q];
        const candA = slotWepCands[a].find((c) => c.wid === bestExact!.weps[b].wid);
        const candB = slotWepCands[b].find((c) => c.wid === bestExact!.weps[a].wid);
        if (!candA || !candB) continue;
        const swapWeps = bestExact.weps.map((x, j) => (j === a ? { ...candA } : j === b ? { ...candB } : x));
        if (hasSquadWepCollision(swapWeps)) continue;
        const ex = evalExact(bestExact.fps, bestExact.tps, swapWeps);
        if (
          isBetterCandidate(
            ex.metric,
            bestExact.fps,
            bestExact.tps,
            swapWeps,
            bestExact.metric,
            bestExact.fps,
            bestExact.tps,
            bestExact.weps
          )
        ) {
          bestExact = { ...bestExact, ...ex, weps: swapWeps };
        }
      }
    }
  }

  // Monotonicity check: never regress vs starting configuration UNLESS the starting
  // configuration violates the explicit weapon rarity constraint (e.g. S-rank -> 4-star only).
  const bestMetric = bestExact ? bestExact.metric : beforeMetric;
  const isStrictlyBetter = !!bestExact && bestMetric > beforeMetric * 1.0001;
  const isSameWepRefUpgrade =
    includeWeapons &&
    !!bestExact &&
    bestMetric >= beforeMetric * 0.9999 &&
    activeIndices.some((_idx, k) => bestExact!.weps[k].wid === origWids[k] && bestExact!.weps[k].ref > origRefs[k]);

  // Also check if original had a squad aura clash (4pc or team-aura W-Engine) resolved at equal/better damage
  const origWeps: WepChoice[] = activeIndices.map((_idx, k) => ({ wid: origWids[k], ref: origRefs[k] }));
  const origHadWepClash = includeWeapons && hasSquadWepCollision(origWeps);
  const origHadClash = hasSquadAuraCollision(origFourPcs, activeChars, discSets) || origHadWepClash;
  const acceptNew =
    !!bestExact &&
    (hasWeaponConstraintViolation ||
      isStrictlyBetter ||
      isSameWepRefUpgrade ||
      (origHadClash && bestMetric >= beforeMetric * 0.9999));

  const finalSlots = acceptNew ? deepClone(bestExact!.slots) : origSlots;
  const finalSim = acceptNew ? bestExact!.sim : beforeSim;

  // Sync optimal [4][5][6] mains onto auto slots so manual override starts from the exact optimum
  if (acceptNew) {
    for (const idx of activeIndices) {
      const sl = finalSlots[idx];
      if (!sl || sl.buildMode === "panel") continue;
      const sr = finalSim.slotResults.find((r: any) => r.slotIdx === idx);
      if (sr?.st) {
        sl.d4 = sr.st.d4 || sl.d4;
        sl.d5 = sr.st.d5 || sl.d5;
        sl.d6 = sr.st.d6 || sl.d6;
      }
    }
  }

  const slotDiffs: GlobalDiscOptSlotDiff[] = activeIndices.map((idx, k) => {
    const ch = activeChars[k];
    const beforeSr = beforeSim.slotResults.find((r: any) => r.slotIdx === idx);
    const afterSr = finalSim.slotResults.find((r: any) => r.slotIdx === idx);
    const beforeBuildMode = origSlots[idx].buildMode || "auto";
    const afterBuildMode = finalSlots[idx].buildMode || "auto";
    const beforeWid = origWids[k];
    const afterWid = finalSlots[idx].wid || beforeWid;
    const beforeRef = origRefs[k];
    const afterRef = finalSlots[idx].ref || beforeRef;
    const beforeW = wepMap[beforeWid];
    const afterW = wepMap[afterWid];
    const wepChanged = beforeWid !== afterWid || beforeRef !== afterRef;
    const beforeFourPc = origFourPcs[k];
    const afterFourPc = afterSr?.fourPc || finalSlots[idx].fourPc || beforeFourPc;
    const beforeTwoPc = origTwoPcs[k];
    const afterTwoPc = afterSr?.twoPc || finalSlots[idx].twoPc || beforeTwoPc;
    const beforeDisc = beforeSr?.bestDisc || "";
    const afterDisc = afterSr?.bestDisc || "";
    const changed =
      beforeBuildMode !== afterBuildMode ||
      wepChanged ||
      beforeFourPc !== afterFourPc ||
      beforeTwoPc !== afterTwoPc ||
      beforeDisc !== afterDisc;
    return {
      slotIdx: idx,
      cid: ch.id,
      name: ch.n,
      eb: ch.eb,
      beforeBuildMode,
      afterBuildMode,
      beforeWid,
      afterWid,
      beforeRef,
      afterRef,
      beforeWepName: beforeW?.n || beforeWid,
      afterWepName: afterW?.n || afterWid,
      beforeWepRank: beforeW?.r || "S",
      afterWepRank: afterW?.r || "S",
      wepChanged,
      beforeFourPc,
      afterFourPc,
      beforeTwoPc,
      afterTwoPc,
      beforeDisc,
      afterDisc,
      changed
    };
  });

  const finalMetric = getMetricScore(finalSim, env);
  const finalGainPct = beforeMetric > 0 ? finalMetric / beforeMetric - 1 : 0;
  const anySlotChanged = slotDiffs.some((d) => d.changed);
  const switchedFromPieces = slotDiffs.some((d) => d.beforeBuildMode === "pieces" && d.afterBuildMode === "auto");

  return {
    optimizedSlots: finalSlots,
    metricMode,
    includeWeapons,
    onlyFourStarWeapons,
    switchedForConstraint: acceptNew && hasWeaponConstraintViolation && anySlotChanged,
    beforeMetric,
    afterMetric: finalMetric,
    beforeTeamDps: beforeSim.teamActualDps ?? beforeSim.teamDps ?? 0,
    afterTeamDps: finalSim.teamActualDps ?? finalSim.teamDps ?? 0,
    beforeTeamDpr: beforeSim.teamDpr || 0,
    afterTeamDpr: finalSim.teamDpr || 0,
    gainPct: acceptNew ? finalGainPct : 0,
    evaluatedCount,
    alreadyOptimal: !acceptNew || !anySlotChanged,
    switchedFromPieces,
    slotDiffs
  };
}

export function autoOptimizeTeamDiscs(slots, env, charMap = CHAR_MAP, wepMap = SC_WEPS) {
  return optimizeTeamDiscsGlobal(slots, env, charMap, wepMap, DISC_SETS, { includeWeapons: false }).optimizedSlots;
}

export function rankWeaponsForSlot(
  slots,
  targetSlotIdx,
  env,
  charMap = CHAR_MAP,
  wepMap = SC_WEPS,
  aRankRef = 5,
  opts: { onlyFourStar?: boolean } = {}
) {
  const sl = slots[targetSlotIdx];
  if (!sl || !sl.cid || !charMap[sl.cid]) return [];
  const ch = charMap[sl.cid];
  const onlyFourStar = Boolean(opts?.onlyFourStar);
  const sameWt = Object.values(wepMap).filter((w) => w.wt === ch.wt && w.r !== "B");
  const customWepIds = Object.keys(customDB.weps || {}).filter((id) => wepMap[id]?.wt === ch.wt);
  const allCandIds = [...new Set([ch.sig, sl.wid, ...customWepIds, ...(ch.cands || []), ...sameWt.map((w) => w.id)])]
    .filter((id) => wepMap[id]);
  const candIds = onlyFourStar
    ? allCandIds.filter((id) => wepMap[id]?.r === "A")
    : allCandIds;

  const sigW = wepMap[ch.sig] || wepMap[allCandIds[0]];
  const sigRef = sigW?.r === "S" ? (sigW.id === "14155" ? 5 : 1) : 5;
  const sigSlots = slots.map((s, idx) => (idx === targetSlotIdx ? { ...s, wid: sigW.id, ref: sigRef } : s));
  const sigSim = simulateTeamV2(sigSlots, env, charMap, wepMap, { skipSoloBaseline: true });
  const sigSr = sigSim.slotResults.find((x) => x.slotIdx === targetSlotIdx);
  const baseTeam = Math.max(1, sigSim.teamDps);
  const baseSelf = Math.max(1, sigSr ? sigSr.rawDmg : 1);

  const resolveRefForLadder = (wid: string, w: WEngineDef) => {
    if (wid === sl.wid && sl.ref) return sl.ref;
    if (w.r === "S") return wid === "14155" ? 5 : 1;
    return aRankRef;
  };

  // For large specialty pools (>12 weapons, e.g. Attack with 23 S+A), screen in fastMode first
  // and run full-precision exact 1-roll verification on Top-10 + current + signature (~2.3x faster, 0% accuracy loss on Top-10).
  const exactSet = new Set<string>();
  const fastMap = new Map<string, any>();
  if (candIds.length > 12) {
    const fastRanked: Array<{ wid: string; score: number }> = [];
    for (const wid of candIds) {
      const w = wepMap[wid];
      const testRef = resolveRefForLadder(wid, w);
      const r = (wid === sigW.id && testRef === sigRef)
        ? sigSim
        : simulateTeamV2(
            slots.map((s, idx) => (idx === targetSlotIdx ? { ...s, wid, ref: testRef } : s)),
            env,
            charMap,
            wepMap,
            { fastMode: true, skipSoloBaseline: true, keepTimeline: Boolean(env?.timelineCoupled) }
          );
      fastMap.set(wid, r);
      fastRanked.push({ wid, score: r.teamDps || 0 });
    }
    fastRanked.sort((a, b) => b.score - a.score);
    fastRanked.slice(0, 10).forEach((x) => exactSet.add(x.wid));
    if (sl.wid && candIds.includes(sl.wid)) exactSet.add(sl.wid);
    if (ch.sig && candIds.includes(ch.sig)) exactSet.add(ch.sig);
  } else {
    candIds.forEach((id) => exactSet.add(id));
  }

  const list = [];
  for (const wid of candIds) {
    const w = wepMap[wid];
    const testRef = resolveRefForLadder(wid, w);
    const r = (wid === sigW.id && testRef === sigRef)
      ? sigSim
      : exactSet.has(wid)
      ? simulateTeamV2(
          slots.map((s, idx) => (idx === targetSlotIdx ? { ...s, wid, ref: testRef } : s)),
          env,
          charMap,
          wepMap,
          { skipSoloBaseline: true }
        )
      : fastMap.get(wid);
    const sr = r.slotResults.find((x) => x.slotIdx === targetSlotIdx);
    const dupAuraSuppressed = Boolean(sr?.st?.eff?.dupAuraSuppressed);
    const ownerCid = dupAuraSuppressed ? r.ctx?.teamWepAuraOwnerByWid?.[wid]?.cid : null;
    const clashOwnerName = ownerCid && charMap[ownerCid] ? charMap[ownerCid].n : null;
    const isFree = w.r !== "S" || NON_LIM_S_WEPS.has(wid);
    const subTxt = `${SN_ZH[w.sn] || w.sn}${w.sv < 2 ? '+' + Math.round(w.sv * 100) + '%' : '+' + Math.round(w.sv)}`;
    const baseTxt = w.bdef > 0 ? `基防${w.bdef}` : `基攻${w.batk}`;
    list.push({
      wid, w, ref: testRef,
      isSig: wid === ch.sig,
      isCur: wid === sl.wid && testRef === sl.ref,
      isFree,
      isPelFree: wid === "14155",
      isStdS: w.r === "S" && NON_LIM_S_WEPS.has(wid) && wid !== "14155",
      dupAuraSuppressed,
      clashOwnerName,
      statTxt: `${baseTxt} · ${subTxt}`,
      teamDps: r.teamDps,
      selfDmg: sr ? sr.rawDmg : 0,
      teamPct: r.teamDps / baseTeam,
      selfPct: (sr ? sr.rawDmg : 0) / baseSelf
    });
  }
  list.sort((a, b) => b.teamDps - a.teamDps);
  return list;
}

export function computeMindscapeLadder(slots, targetSlotIdx, env, charMap = CHAR_MAP, wepMap = SC_WEPS) {
  const sl = slots[targetSlotIdx];
  if (!sl || !sl.cid || !charMap[sl.cid]) return [];
  const ch = charMap[sl.cid];
  const out = [];
  let baseTeam = 1, baseSelf = 1, prevTeam = 1;
  for (let m = 0; m <= 6; m++) {
    const tSlots = slots.map((s, idx) => idx === targetSlotIdx ? { ...s, m } : s);
    const r = simulateTeamV2(tSlots, env, charMap, wepMap, { skipSoloBaseline: true });
    const sr = r.slotResults.find(x => x.slotIdx === targetSlotIdx);
    const selfVal = sr ? sr.rawDmg : 0;
    if (m === 0) {
      baseTeam = Math.max(1, r.teamDps);
      baseSelf = Math.max(1, selfVal);
      prevTeam = baseTeam;
    }
    const stepGain = m === 0 ? 0 : (r.teamDps / prevTeam) - 1;
    const rawDesc = ch.m_stages?.[m - 1]?.desc || "技能倍率与面板提升";
    const survTag = (m > 0 && Math.abs(stepGain) < 0.0005 && ch.id !== "1551") ? " · [生存/范围功能项，直伤0%]" : "";
    out.push({
      m,
      isCur: (sl.m ?? 0) === m,
      isFree: ch.r === "A" || (ch.id === "1551" && m > 0),
      isKeySpike: m > 0 && stepGain >= 0.115,
      teamDps: r.teamDps,
      selfDmg: selfVal,
      teamGain: (r.teamDps / baseTeam) - 1,
      selfGain: (selfVal / baseSelf) - 1,
      stepGain,
      desc: m === 0 ? `M0 基础完全体 · 抽取建议：${ch.m_rec || "自由规划"}` : (rawDesc + survTag)
    });
    prevTeam = Math.max(1, r.teamDps);
  }
  return out;
}

export function computeNextGoldROI(slots, env, charMap = CHAR_MAP, wepMap = SC_WEPS, includeRefinement = false) {
  const cur = simulateTeamV2(slots, env, charMap, wepMap, { skipSoloBaseline: true });
  const curGold = analyzeTeamGoldCost(slots, charMap, wepMap).totalGold;
  const cands = [];
  for (let i = 0; i < 3; i++) {
    const sl = slots[i];
    if (!sl || !sl.cid || !charMap[sl.cid]) continue;
    const ch = charMap[sl.cid];
    const sigW = wepMap[ch.sig];
    if (sl.wid !== ch.sig && sigW && sigW.r === "S") {
      const sigRef = ch.sig === "14155" ? 5 : 1;
      const nextSlots = slots.map((s, idx) => idx === i ? { ...s, wid: ch.sig, ref: sigRef } : s);
      const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
      const deltaGold = analyzeTeamGoldCost(nextSlots, charMap, wepMap).totalGold - curGold;
      const isZero = deltaGold <= 0 || NON_LIM_S_WEPS.has(ch.sig);
      cands.push({
        slot: i + 1, who: ch.n, isZeroGold: isZero, deltaGold,
        badge: ch.id === "1551" ? "[主线0金]" : (isZero ? "[0金/免金]" : `[+${deltaGold}限定金]`),
        action: `换上专武 R${sigRef}【${sigW.n}】`,
        desc: "补齐专属音擎面板与团队/自身特效",
        gain: (r.teamDps / Math.max(1, cur.teamDps)) - 1,
        apply: { idx: i, patch: { wid: ch.sig, ref: sigRef } }
      });
    } else if (includeRefinement && sl.wid && wepMap[sl.wid]?.r === "S" && (sl.ref || 1) < 5) {
      const nextRef = (sl.ref || 1) + 1;
      const nextSlots = slots.map((s, idx) => idx === i ? { ...s, ref: nextRef } : s);
      const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
      const deltaGold = analyzeTeamGoldCost(nextSlots, charMap, wepMap).totalGold - curGold;
      const isZero = deltaGold <= 0 || NON_LIM_S_WEPS.has(sl.wid);
      cands.push({
        slot: i + 1, who: ch.n, isZeroGold: isZero, deltaGold,
        badge: isZero ? "[常驻精炼]" : `[+${deltaGold}限定金]`,
        action: `音擎精炼 R${sl.ref || 1} -> R${nextRef}`,
        desc: `提升【${wepMap[sl.wid].n}】特效倍率`,
        gain: (r.teamDps / Math.max(1, cur.teamDps)) - 1,
        apply: { idx: i, patch: { ref: nextRef } }
      });
    }
    const curM = sl.m ?? (ch.r === "A" ? 6 : 0);
    if (curM < 6) {
      const nextM = curM + 1;
      const nextSlots = slots.map((s, idx) => idx === i ? { ...s, m: nextM } : s);
      const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
      const deltaGold = analyzeTeamGoldCost(nextSlots, charMap, wepMap).totalGold - curGold;
      const isPelFree = ch.id === "1551" && nextM <= 6;
      const isStd = NON_LIM_S_CHARS.has(ch.id) && ch.id !== "1551";
      const isZero = deltaGold <= 0 || ch.r === "A" || isPelFree || isStd;
      cands.push({
        slot: i + 1, who: ch.n, isARank: ch.r === "A", isZeroGold: isZero, deltaGold,
        badge: isPelFree ? "[主线0金]" : (ch.r === "A" ? "[A级补星]" : (isStd ? "[常驻歪星]" : (isZero ? "[0金/免金]" : `[+${deltaGold}限定金]`))),
        action: `影画 M${curM} -> M${nextM}`,
        desc: ch.m_stages?.[nextM - 1]?.desc || "",
        gain: (r.teamDps / Math.max(1, cur.teamDps)) - 1,
        apply: { idx: i, patch: { m: nextM } }
      });
    }
  }
  cands.sort((a, b) => (a.isARank === b.isARank ? b.gain - a.gain : (a.isARank ? 1 : -1)));
  return { cur, cands };
}

export function calcLimitedGold(slots, charMap = CHAR_MAP, wepMap = SC_WEPS) {
  return analyzeTeamGoldCost(slots, charMap, wepMap).totalGold;
}

export function findViableTeams(anchorCid, ownedSet, env, charMap = CHAR_MAP, wepMap = SC_WEPS, options: any = {}) {
  const requireAllAA = !!options.requireAllAA;
  const useF2PWeps = !!options.useF2PWeps;
  const maxSGold = options.maxSGold ?? 99;
  const limit = options.limit || 12;
  const syncedMap = options.syncedSlotsByCid || null;
  const makeSlot = cid => {
    if (syncedMap && syncedMap[cid]) {
      return { discAuto: false, aaMode: "auto", ...deepClone(syncedMap[cid]), cid };
    }
    const ch = charMap[cid], sigW = wepMap[ch.sig] || Object.values(wepMap)[0];
    let wid = sigW.id, ref = sigW.r === "S" ? (sigW.id === "14155" ? 5 : 1) : 5;
    if (useF2PWeps && sigW.r === "S" && cid !== "1551") {
      const f2p = pickBestF2PWeaponForAgent(ch, wepMap);
      wid = f2p.wid;
      ref = f2p.ref;
    }
    return { cid, m: ch.r === "A" || cid === "1551" ? 6 : 0, wid, ref, discAuto: true, aaMode: "auto" };
  };
  const pool = Object.values(charMap).filter(c => !ownedSet || ownedSet.has(c.id));
  if (pool.length < 3) return [];
  const anchors = anchorCid && charMap[anchorCid] ? [charMap[anchorCid]]
    : pool.filter(c => ["Attack","Anomaly","Rupture","Armorer"].includes(c.wt)).slice(0, 12);
  const candidates = [];
  const seenKeys = new Set();
  for (const anc of anchors) {
    const partners = pool.filter(c => c.id !== anc.id);
    const scoredAll = partners.map(p => {
      let sc = (p.r === "S" ? 12 : 7);
      if ((anc.aa?.roles || []).includes(p.wt)) sc += 20;
      if (anc.aa?.sameElem && p.eb === anc.eb) sc += 15;
      if (anc.aa?.sameCamp && p.campId === anc.campId) sc += 15;
      if ((p.aa?.roles || []).includes(anc.wt)) sc += 15;
      if (p.aa?.sameElem && p.eb === anc.eb) sc += 10;
      if (p.aa?.sameCamp && p.campId === anc.campId) sc += 10;
      if (p.id === "1311" || p.id === "1031" || p.id === "1411" || p.id === "1491") sc += 14;
      if (anc.wt === "Rupture" && (p.id === "1451" || p.id === "1421" || p.id === "1391")) sc += 30;
      if (anc.wt === "Armorer" && (p.id === "1661" || p.id === "1621" || p.id === "1571" || p.id === "1211" || p.id === "1101")) sc += 30;
      if (anc.wt === "Anomaly" && (p.wt === "Anomaly" || p.id === "1411" || p.id === "1511")) sc += 22;
      if (anc.id === "1431" && p.prof?.has_ether_veil) sc += 25;
      if (anc.id === "1631" && p.eb === "Wind") sc += 25;
      return { p, sc };
    }).sort((a, b) => b.sc - a.sc);

    // Role-stratified partner pool guarantees top Supports, Stunners, Defenses, and Sub-DPS are never crowded out (#6 H8)
    const maxP = anchorCid ? 18 : 10;
    const pSet = new Set<string>();
    const pList: any[] = [];
    const addByFilter = (pred: (p: any) => boolean, capCount: number) => {
      let added = 0;
      for (const x of scoredAll) {
        if (added >= capCount || pList.length >= maxP) break;
        if (!pSet.has(x.p.id) && pred(x.p)) {
          pSet.add(x.p.id);
          pList.push(x.p);
          added++;
        }
      }
    };
    addByFilter((p) => p.wt === "Support", anchorCid ? 5 : 3);
    addByFilter((p) => p.wt === "Stun", anchorCid ? 5 : 3);
    addByFilter((p) => p.wt === "Defense", anchorCid ? 3 : 2);
    addByFilter((p) => ["Attack", "Anomaly", "Rupture", "Armorer"].includes(p.wt), anchorCid ? 5 : 2);
    addByFilter(() => true, maxP);

    for (let i = 0; i < pList.length; i++) {
      for (let j = i + 1; j < pList.length; j++) {
        const trio = [anc, pList[i], pList[j]];
        const roleOrder = { Attack: 1, Rupture: 1, Armorer: 1, Anomaly: 2, Stun: 3, Defense: 4, Support: 5 };
        const ordered = [...trio].sort((a, b) => {
          if (anchorCid && a.id === anchorCid && roleOrder[a.wt] <= 2) return -1;
          if (anchorCid && b.id === anchorCid && roleOrder[b.wt] <= 2) return 1;
          return (roleOrder[a.wt] || 9) - (roleOrder[b.wt] || 9);
        });
        const key = ordered.map(x => x.id).sort().join("-");
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        if (!ordered.some(x => ["Attack","Anomaly","Rupture","Armorer"].includes(x.wt))) continue;
        // Deduplicate both non-stacking squad-aura 4pc sets AND non-stacking squad-unique team-aura W-Engines
        const testSlots = deduplicateSquadUniqueWeapons(
          deduplicateSquadAuraSets(ordered.map(x => makeSlot(x.id)), charMap, DISC_SETS),
          charMap,
          wepMap
        );
        const limGold = calcLimitedGold(testSlots, charMap, wepMap);
        if (limGold > maxSGold) continue;
        const res = simulateTeamV2(testSlots, env, charMap, wepMap, { fastMode: true, skipSoloBaseline: true });
        if (requireAllAA && res.aaLitCount < 3) continue;
        if (ordered.some(x => x.id === "1561") && !res.ctx.velinaVortexOk) continue;
        candidates.push({
          ids: ordered.map(x => x.id),
          names: ordered.map(x => x.n).join(" + "),
          camps: [...new Set(ordered.map(x => x.camp))].join("/"),
          slots: testSlots,
          teamDps: res.teamDps,
          cycleSec: res.cycleSec,
          aaLitCount: res.aaLitCount,
          limGold,
          shares: res.slotResults.map(s => ({ n: s.ch.n, pct: s.dpsShare, aa: s.aa.active }))
        });
      }
    }
  }
  candidates.sort((a, b) => b.teamDps - a.teamDps);
  return candidates.slice(0, limit);
}

/**
 * Generates 6 concrete, 100% ZZZ-legal Drive Disc pieces (0 main/sub collisions,
 * <= 4 lines/disc, <= 5 upgrades/disc, and 3 distinct 2pc sets when fourPc === "无").
 */
export function buildDefaultSixPieces(ch, fourPcId, twoPcId, d4, d5, d6, totalSubRolls = {}) {
  return buildLegalDefaultSixPieces(ch, fourPcId, twoPcId, d4, d5, d6, totalSubRolls);
}


