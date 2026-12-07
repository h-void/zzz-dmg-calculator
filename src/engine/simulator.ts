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
  deepClone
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
  ANOMALY_BAR_SPECS,
  type SlotAnomalyTelemetry,
  computeBarDurationExtMap,
  computeTeamAnomalyContext,
  evalOwnAnomalyRealization,
  resolveAgentAnomalyBar
} from "./anomalyEngine";
import {
  REF_HUGO_TOTALIZE_MV_PCT,
  REF_HUGO_TOTALIZE_REM_SEC,
  calcClaretMaimMult,
  calcHugoTotalizeDazeRefundRatio,
  calcHugoTotalizeMvPct,
  calcSunbringerJinmieProfile
} from "./settlements";
import { analyzeTimeline, evalSwapCancelEngine, makeDefaultSwapConfig } from "./swapTimeline";
import type { BangbooDef, GlobalDiscOptResult, GlobalDiscOptSlotDiff } from "../types";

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

export function getWeaponEffects(ch, w, refLevel = 1, ctx: any = {}, slotCfg = null) {
  const allowCross = !!(slotCfg && slotCfg.allowCrossWep);
  const cross = (w.wt !== ch.wt) && !allowCross;
  const rClamped = Math.round(safeFiniteNum(refLevel, 1, 5, 1));
  const safeWepLv = safeFiniteNum(slotCfg?.wepLv, 1, 60, 60);
  const wepLvMult = safeWepLv !== 60 ? calcBaseStatLvMult(safeWepLv) : 1.0;
  const passiveUptime = safeFiniteNum(slotCfg?.wepUptime, 0, 1.0, 1.0);
  const scale = (w.r === "S" ? (1.0 + (rClamped - 1) * 0.15) : (0.625 + (rClamped - 1) * (0.375 / 4)));

  const eff = {
    base_atk: (w.batk || 0) * wepLvMult,
    base_def: (w.bdef || 0) * wepLvMult,
    init_atk: 0, init_hp: 0, init_def: 0, init_cr: 0, init_cd: 0, init_pen: 0,
    init_imp_pct: 0, init_imp_flat: 0, init_am_pct: 0, init_am_flat: 0, init_ap: 0, init_er_pct: 0,
    c_atk: 0, c_cr: 0, c_cd: 0, c_def: 0, c_sheer: 0, c_ap: 0, c_am_flat: 0,
    c_imp_pct: 0, c_imp_flat: 0, c_er_flat: 0, c_er_rate: 0,
    dmg_all: 0, dmg_basic: 0, dmg_dash: 0, dmg_ex: 0, dmg_ult: 0,
    dmg_anom: 0, dmg_disorder: 0, dmg_abloom: 0, dmg_vortex: 0, dmg_sharp_mult: 0,
    def_ign: 0, def_ign_bu: 0, res_ign: 0, res_ign_cu: 0, daze_pct: 0, buildup: 0,
    t_atk_pct: 0, t_hp_pct: 0, t_dmg: 0, t_cr: 0, t_cd: 0, t_def_shred: 0,
    t_ap: 0, t_daze: 0, t_anom_dmg: 0, t_ice_fire_cd: 0, t_lac_dmg: 0, t_decibel: false,
    cross, scale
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

  // Snapshot pure out-of-combat W-Engine secondary stat (excludes in-combat passive talents)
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

  const sInit = v => v * scale;
  const s = v => v * scale * passiveUptime;

  // Custom weapon passive override or new custom weapon
  if (w.customMods && w.customMods.enabled) {
    const cm = w.customMods;
    const initKeys = ["init_atk", "init_hp", "init_def", "init_cr", "init_cd", "init_pen", "init_imp_pct", "init_imp_flat", "init_am_pct", "init_am_flat", "init_ap", "init_er_pct"];
    for (const [k, val] of Object.entries(cm)) {
      if (k === "enabled" || k === "replaceBuiltin" || typeof val !== "number") continue;
      if (eff[k] !== undefined) {
        eff[k] += initKeys.includes(k) ? sInit(val) : s(val);
      }
    }
    if (cm.replaceBuiltin) return eff;
  }

  const prof = ch.prof || {}, cid = ch.id, wid = w.id, elem = ch.eb;
  const hasAs = !!prof.has_aftershock, hasEv = !!(prof.has_ether_veil || ctx.teamHasVeil), losesHp = !!prof.loses_hp;
  const sh = prof.shares || {};

  if (wid === "14102") { if (elem === "Physical") eff.dmg_all += s(0.20); eff.dmg_all += s(prof.back_hit ? 0.25 : 0.125); }
  else if (wid === "14104") { const shb = (sh.basic || 0) + (sh.dash || 0); eff.c_atk += s(shb >= 0.45 ? 0.245 : 0.175); }
  else if (wid === "14119") { if (elem === "Ice") { eff.dmg_all += s(0.25); eff.c_cr += s((sh.dash || 0) > 0.05 ? 0.20 : 0.10); } }
  else if (wid === "14120") { eff.init_cr += sInit(0.10); eff.c_cr += s(0.10); if (elem === "Electric") eff.dmg_dash += s(0.40); }
  else if (wid === "14124") { eff.init_cr += sInit(0.15); if (elem === "Ether") { eff.dmg_basic += s(0.35); eff.dmg_dash += s(0.35); } }
  else if (wid === "14129") { eff.init_cd += sInit(0.45); if (elem === "Ice") eff.def_ign += s(0.25 * (cid === "1291" ? 0.90 : 0.65)); }
  else if (wid === "14130") { eff.init_cr += sInit(0.20); if (elem === "Fire" && hasAs) eff.def_ign += s(0.30); }
  else if (wid === "14132") { eff.init_cd += sInit(0.50); if (elem === "Fire") eff.res_ign_cu += s(0.25); }
  else if (wid === "14138") { eff.init_cd += sInit(0.30); eff.c_cd += s(0.30); if (elem === "Electric") eff.dmg_all += s(0.20); }
  else if (wid === "14143") { if (elem === "Physical") eff.res_ign += s(0.20); if (hasEv) { eff.dmg_all += s(0.25); eff.c_cd += s(0.25); } }
  else if (wid === "14146") { eff.init_cr += sInit(0.15); if (elem === "Electric") { eff.dmg_all += s(0.25); eff.def_ign_bu += s(0.20); } }
  else if (wid === "14152") { eff.init_cr += sInit(0.25); if (elem === "Electric") eff.def_ign += s(0.28 * (cid === "1521" ? 0.95 : 0.70)); }
  else if (wid === "14155") { eff.init_cr += sInit(0.20); if (cid === "1551") eff.res_ign += s(0.16); }
  else if (wid === "14159") { if (elem === "Ice") { eff.c_cd += s(0.64); eff.res_ign += s(0.20); } else { eff.c_cd += s(0.32); } }
  else if (wid === "14163") { eff.init_cr += sInit(0.20); eff.c_atk += s(0.10); if (elem === "Wind") eff.res_ign += s(0.15); }
  else if (wid === "13001") { eff.dmg_ult += s(0.72); }
  else if (wid === "13004") { eff.c_atk += s(0.192 * (prof.dodge_qa ? 1.0 : 0.85)); }
  else if (wid === "13013") { eff.c_atk += s(0.096); eff.dmg_ex += s(0.24); }
  else if (wid === "13015") { eff.c_atk += s(0.096 + 0.048); }
  else if (wid === "13106") { eff.c_er_flat += s(0.72); if (elem === "Physical") eff.dmg_all += s(0.45 * (cid === "1061" ? 0.65 : 0.20)); }
  else if (wid === "13108") { if (elem === "Physical") eff.dmg_all += s(0.575 * (prof.ranged_6m ? 0.90 : 0.15)); }
  else if (wid === "13111") { if (elem === "Electric") { eff.dmg_basic += s(0.80 * 0.67); eff.dmg_dash += s(0.80 * 0.67); } }
  else if (wid === "14001") { eff.c_atk += s(0.12); }
  else if (wid === "14109") { eff.init_cd += sInit(0.50); if (elem === "Ice") eff.dmg_all += s(0.40); }
  else if (wid === "14117") { eff.c_er_flat += s(0.60); eff.dmg_all += s(cid === "1171" || cid === "1581" ? 0.35 : (cid === "1331" ? 0.35 * 0.65 : 0.175)); eff.c_ap += s(50); }
  else if (wid === "14118") { eff.c_atk += s(0.12); eff.c_ap += s(75 * (["1221","1181","1541","1561","1651"].includes(cid) ? 0.85 : 0.65)); }
  else if (wid === "14122") { if (elem === "Electric") eff.buildup += s(0.30); eff.c_ap += s(75); eff.dmg_disorder += s(0.25); }
  else if (wid === "14126") { if (elem === "Physical") eff.dmg_all += s(0.36 * 0.90); eff.buildup += s(0.40 * 0.90); }
  else if (wid === "14133") { eff.buildup += s(0.40); if (elem === "Ether") eff.c_ap += s(120 * 0.85); }
  else if (wid === "14140") { eff.init_am_flat += sInit(60); if (elem === "Physical") eff.dmg_all += s(0.40); }
  else if (wid === "14150") { eff.init_ap += sInit(90); if (elem === "Ether") { const up = cid === "1501" ? 0.95 : 0.30; eff.dmg_all += s(0.20 * up); eff.dmg_anom += s(0.10 * up); eff.dmg_disorder += s(0.10 * up); } }
  else if (wid === "14154") { if (elem === "Ice") { eff.dmg_all += s(0.40); if (prof.triggers_abloom) eff.dmg_abloom += s(0.35); } }
  else if (wid === "14156") { eff.init_ap += sInit(70); if (elem === "Wind") { eff.dmg_vortex += s(0.14); eff.t_ap += s(60); eff.c_ap += s(60); } }
  else if (wid === "14158") { eff.init_ap += sInit(96); if (prof.triggers_refringe || cid === "1581") { eff.dmg_anom += s(0.20); eff.t_dmg += s(0.30); eff.dmg_all += s(0.30); } }
  else if (wid === "14164") { eff.init_ap += sInit(90); if (elem === "Fire" && (prof.phoenix_crit || cid === "1641" || ctx.teamHasPhoenix || ctx.teamHasJane)) eff.dmg_all += s(0.40); }
  else if (wid === "14165") { if (elem === "Electric") { eff.c_ap += s(90); eff.dmg_all += s(0.35); eff.dmg_disorder += s(0.15); } }
  else if (wid === "13003") { eff.c_atk += s(0.04 * (["1221","1281","1561","1651"].includes(cid) ? 7.0 : 5.0)); }
  else if (wid === "13008") { eff.c_ap += s(144); }
  else if (wid === "13009") { eff.c_atk += s(0.16); eff.dmg_all += s(0.25); }
  else if (wid === "13018") { eff.dmg_all += s(0.184); }
  else if (wid === "13128") { const up = ["1281","1171","1181","1561","1651"].includes(cid) ? 0.85 : 0.55; eff.c_atk += s(0.128 * up); eff.c_ap += s(64 * up); eff.buildup += s(0.40 * up); }
  else if (wid === "14105") { if (elem === "Ice" && losesHp) eff.dmg_all += s(0.18); if (losesHp) eff.c_cr += s(0.20 * (cid === "1051" ? 0.85 : 0.40)); }
  else if (wid === "14137") { eff.init_cr += sInit(0.20); if (elem === "Ether") { eff.dmg_all += s(0.16); eff.dmg_ex += s(0.20); eff.dmg_ult += s(0.20); } }
  else if (wid === "14147") { eff.init_cr += sInit(0.20); if (elem === "Fire") eff.dmg_all += s(0.18); }
  else if (wid === "14153") { eff.init_cr += sInit(0.20); if (elem === "Physical") eff.dmg_all += s(0.20); }
  else if (wid === "13144") { if (elem === "Fire") eff.dmg_all += s(0.24); if (losesHp) eff.c_cr += s(0.24); }
  else if (wid === "13019") { eff.dmg_all += s(0.192); eff.c_cr += s(0.104); }
  else if (wid === "13014") { eff.c_sheer += s(320); }
  else if (wid === "13012") { eff.c_cd += s(0.256 * 0.85); eff.dmg_ex += s(0.16); }
  else if (wid === "14160") { const crScale14 = 1 + (rClamped - 1) * 0.10; eff.init_cr += 0.20 * crScale14; if (elem === "Fire") { eff.dmg_all += s(0.20); eff.dmg_sharp_mult += s(0.10); } }
  else if (wid === "14161") { eff.init_cr += sInit(0.25); if (elem === "Electric") { eff.dmg_all += s(0.15); eff.dmg_sharp_mult += s(0.10); } }
  else if (wid === "13017") { eff.init_def += sInit(0.12); eff.c_def += s(0.12); }
  else if (wid === "13021") { eff.dmg_all += s(0.40); }
  else if (wid === "13022") { eff.c_cr += s(0.128); eff.dmg_all += s(0.12); }
  else if (wid === "12016") { eff.dmg_basic += s(0.30); }
  else if (wid === "14110") { eff.c_er_flat += s(0.60); eff.c_imp_pct += s(0.20); }
  else if (wid === "14114") { eff.dmg_basic += s(0.30); eff.daze_pct += s(0.30 * (sh.basic || 0.3)); }
  else if (wid === "14116") { eff.c_imp_pct += s(0.25); eff.t_ice_fire_cd += s(0.30); if (elem === "Ice" || elem === "Fire") eff.c_cd += s(0.30); }
  else if (wid === "14125") { eff.c_imp_pct += s(0.21); eff.t_dmg += s(0.20); eff.dmg_all += s(0.20); }
  else if (wid === "14136") { if (elem === "Electric" && hasAs) { eff.t_def_shred += s(0.25); eff.def_ign += s(0.25); eff.c_imp_pct += s(0.20); } }
  else if (wid === "14139") { eff.daze_pct += s(0.28 * ((sh.ex || 0.3) + (sh.chain || 0.1) + (sh.ult || 0.15))); if (elem === "Fire") { eff.t_dmg += s(0.20); eff.dmg_all += s(0.20); } }
  else if (wid === "14148") { eff.c_er_flat += s(1.50); if (elem === "Physical") { eff.daze_pct += s(0.27); eff.t_cd += s(0.30); eff.c_cd += s(0.30); } }
  else if (wid === "14151") { eff.init_ap += sInit(90); if (elem === "Ether") { eff.t_dmg += s(0.30); eff.dmg_all += s(0.30); eff.c_ap += s(60); } }
  else if (wid === "14157") { eff.init_imp_flat += sInit(30); eff.c_er_flat += s(0.40); if (elem === "Fire") { const up157 = cid === "1571" ? 1.0 : 0.65; eff.res_ign += s(0.15 * up157); eff.t_dmg += s(0.25 * up157); eff.dmg_all += s(0.25 * up157); } }
  else if (wid === "14162") { eff.init_cr += sInit(0.24); if (elem === "Wind") { eff.res_ign += s(0.15); eff.daze_pct += s(0.16); eff.t_dmg += s(0.20); eff.dmg_all += s(0.20); } }
  else if (wid === "13005") { eff.c_imp_pct += s(0.192); }
  else if (wid === "13006") { eff.daze_pct += s(0.24); }
  else if (wid === "13020") { eff.daze_pct += s(0.115); eff.dmg_all += s(0.115); }
  else if (wid === "13101") { if (elem === "Electric") eff.dmg_all += s(0.24); eff.c_er_rate += s(0.1375); }
  else if (wid === "13135") { if (hasAs) { if (elem === "Physical") eff.dmg_all += s(0.24); eff.daze_pct += s(0.16); } }
  else if (wid === "14003") { eff.daze_pct += s(0.384 * (sh.ex || 0.30)); }
  else if (wid === "14121") { eff.c_er_flat += s(0.60); eff.t_dmg += s(0.185); eff.dmg_all += s(0.185); }
  else if (wid === "14131") { eff.c_er_flat += s(0.55); eff.t_dmg += s(0.20); eff.dmg_all += s(0.20); }
  else if (wid === "14141") { if (elem === "Physical") eff.c_am_flat += s(30); if (hasAs) eff.t_ap += s(60); }
  else if (wid === "14145") { eff.c_er_flat += s(0.40); if (prof.has_ether_veil) { eff.t_dmg += s(0.25); eff.t_hp_pct += s(0.15); eff.dmg_all += s(0.25); } }
  else if (wid === "14149") { eff.c_er_flat += s(0.60); if (elem === "Physical") { eff.t_dmg += s(0.25); eff.t_atk_pct += s(0.10); eff.dmg_all += s(0.25); eff.c_atk += s(0.10); } }
  else if (wid === "13002") { eff.t_decibel = true; }
  else if (wid === "13103") { if (elem === "Ether") { const up = cid === "1031" ? 0.75 : (cid === "1311" ? 0.70 : 0.50); eff.t_dmg += s(0.24 * up); eff.dmg_all += s(0.24 * up); eff.c_er_flat += s(0.80 * up); } }
  else if (wid === "13113") { const bdSt = cid === "1131" ? 3.8 : 2.0; if (elem === "Ice") eff.dmg_all += s(0.24); eff.t_atk_pct += s(0.032 * bdSt); eff.c_atk += s(0.032 * bdSt); }
  else if (wid === "13115") { const st = ["1151","1411"].includes(cid) ? 3.8 : 2.3; eff.t_atk_pct += s(0.04 * st); eff.c_atk += s(0.04 * st); }
  else if (wid === "14002") { eff.t_cr += s(0.08); eff.c_cr += s(0.08); }
  else if (wid === "14107") { eff.t_dmg += s(0.18); eff.t_daze += s(0.12); eff.dmg_all += s(0.18); eff.daze_pct += s(0.12); }
  else if (wid === "14134") { eff.c_er_flat += s(0.46); eff.t_atk_pct += s(0.10); eff.t_hp_pct += s(0.10); eff.c_atk += s(0.10); if (prof.has_ether_veil) { eff.t_cd += s(0.30); eff.c_cd += s(0.30); } }
  else if (wid === "14166") { eff.t_lac_dmg += s(0.15); if (hasAs || cid === "1661") { eff.t_dmg += s(0.17); eff.dmg_all += s(0.17); } }
  else if (wid === "13007") { eff.init_hp += sInit(0.125); eff.c_imp_pct += s(0.096); }
  else if (wid === "13010") { eff.init_hp += sInit(0.128); eff.c_atk += s(0.16); }
  else if (wid === "13011") { eff.c_er_rate += s(0.08); }
  else if (wid === "13016") { eff.daze_pct += s(0.05); }
  else if (wid === "13112") { eff.dmg_all += s(0.15); }
  else if (wid === "13127") { eff.c_er_flat += s(0.64); }
  else if (wid === "13142") { eff.dmg_ex += s(0.40); eff.dmg_ult += s(0.40); }
  else if (wid === "12001") { eff.dmg_basic += s(0.12); eff.dmg_dash += s(0.12); }
  else if (wid === "12002") { eff.dmg_ult += s(0.15); eff.dmg_all += s(0.15 * (sh.chain || 0.10)); }
  else if (wid === "12003") { eff.c_er_flat += s(0.25); eff.dmg_ex += s(0.10); }
  else if (wid === "12004") { eff.c_imp_pct += s(0.08); eff.t_daze += s(0.06); }
  else if (wid === "12005") { eff.t_ap += s(10); eff.c_ap += s(10); eff.c_am_flat += s(10); }
  else if (wid === "12006") { eff.t_atk_pct += s(0.08); eff.c_atk += s(0.08); }
  else if (wid === "12007") { eff.daze_pct += s(0.10 * (sh.ex || 0.35)); }
  else if (wid === "12008") { eff.daze_pct += s(0.08); }
  else if (wid === "12009") { eff.c_imp_pct += s(0.08); }
  else if (wid === "12010") { eff.c_am_flat += s(25); }
  else if (wid === "12011") { eff.c_ap += s(25); }
  else if (wid === "12012") { eff.c_er_flat += s(0.30); eff.buildup += s(0.08); }
  else if (wid === "12013") { eff.c_def += s(0.20); }
  else if (wid === "12014") { eff.daze_pct += s(0.04); }
  else if (wid === "12015") { eff.c_atk += s(0.072); }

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
    "init_cr", "init_cd", "init_ap", "init_atk", "init_hp", "init_def", "init_am_flat", "init_imp_flat",
    "c_atk", "c_cr", "c_cd", "c_def", "c_sheer", "c_ap", "c_er_flat", "c_imp_pct",
    "dmg_all", "dmg_basic", "dmg_dash", "dmg_ex", "dmg_ult", "dmg_anom", "dmg_disorder", "dmg_abloom",
    "def_ign", "res_ign", "daze_pct", "buildup",
    "t_atk_pct", "t_hp_pct", "t_dmg", "t_cr", "t_cd", "t_def_shred", "t_ap", "t_daze", "t_lac_dmg"
  ];
  const out = { enabled: false, replaceBuiltin: true };
  keys.forEach(k => { out[k] = Number((eff[k] || 0).toFixed(4)); });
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
  const b = { init_cr: 0, init_cd: 0, init_atk: 0, init_hp: 0, init_def: 0, init_pen: 0, init_imp: 0, init_ap: 0, init_am: 0, init_er: 0, daze_pct: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0 };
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
  else if (setId === "如影") b.dmg_dash += 0.15;
  else if ((setId === "沧浪" || setId === "獠牙") && eb === "Physical") b.dmg_elem += 0.10;
  else if (setId === "炎狱" && eb === "Fire") b.dmg_elem += 0.10;
  else if ((setId === "极地" || setId === "囚徒") && eb === "Ice") b.dmg_elem += 0.10;
  else if (setId === "雷暴" && eb === "Electric") b.dmg_elem += 0.10;
  else if (setId === "呼啸" && eb === "Wind") b.dmg_elem += 0.10;
  else if ((setId === "混沌重" || setId === "流光" || setId === "拂晓行纪") && eb === "Ether") b.dmg_elem += 0.10;
  return b;
}

export function getFourPcSelfBonus(fourPc, ch, initStats, ctx, slotCfg = null) {
  const f = { c_atk: 0, c_cr: 0, c_cd: 0, c_ap: 0, dmg_all: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0, dmg_ex: 0, dmg_ult: 0, dmg_anom: 0, dmg_disorder: 0, dmg_sheer: 0, def_ign: 0, daze_pct: 0 };
  if (!fourPc || fourPc === "无") return f;

  let fUptime = slotCfg?.fourPcUptime !== undefined ? Math.max(0, Math.min(1.0, Number(slotCfg.fourPcUptime))) : 1.0;
  // Swap-cancel / coupled-timeline Hormone Punk 4pc (10s window / 20s CD) coverage scaling
  if (fourPc === "激素" && (slotCfg?.fourPcUptime === undefined || slotCfg?.fourPcUptime === 1.0) && ctx.qaSwap) {
    const exactHCov = ctx.qaSwap.hormoneCovByCid?.[ch.id];
    fUptime *= exactHCov !== undefined ? exactHCov : (0.82 + 0.18 * (ctx.qaSwap.hormoneCov || 0.90));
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
  const u = v => v * fUptime;

  if (fourPc === "啄木") f.c_atk += u(0.18);
  else if (fourPc === "河豚") { f.dmg_ult += u(0.20); f.c_atk += u(0.12); }
  else if (fourPc === "震星") f.daze_pct += u(0.20);
  else if (fourPc === "激素") f.c_atk += u(ch.id === "1291" ? 0.25 : 0.18);
  else if (fourPc === "混沌爵士") { if (eb === "Fire" || eb === "Electric") f.dmg_elem += 0.15; f.dmg_ex += u(0.20); }
  else if (fourPc === "炎狱") { if (te.has("Fire")) f.c_cr += u(0.28 * (wt === "Armorer" && (ctx.anomCount || 0) === 0 ? 0.55 : 1.0)); }
  else if (fourPc === "混沌重") { f.c_cd += 0.20 + (te.has("Ether") ? u(0.28) : 0); }
  else if (fourPc === "雷暴") { if (te.has("Electric")) f.c_atk += u(0.28); }
  else if (fourPc === "极地") { const add = 0.20 + (te.has("Ice") ? u(0.20) : 0); f.dmg_basic += add; f.dmg_dash += add; }
  else if (fourPc === "獠牙") { if (te.has("Physical")) f.dmg_all += u(0.35); }
  else if (fourPc === "折枝") { if (initStats.init_am >= 115) f.c_cd += 0.30; if (te.has("Ice")) f.c_cr += u(0.12); }
  else if (fourPc === "如影") { if (prof.has_aftershock || ((prof.shares || {}).dash || 0) >= 0.10) { f.c_atk += u(0.12); f.c_cr += u(0.12); } }
  else if (fourPc === "法厄同") { f.c_ap += u(45); if (eb === "Ether" && ctx.activeCount >= 2) f.dmg_elem += u(0.25); }
  else if (fourPc === "云岿") { f.c_cr += u(0.12); if (wt === "Rupture") f.dmg_sheer += u(0.10); }
  else if (fourPc === "拂晓") { f.dmg_basic += 0.20 + (wt === "Attack" ? u(0.20) : 0); }
  else if (fourPc === "沧浪") { if (ctx.teamHasVeil || prof.has_ether_veil) { f.c_cr += u(0.10 + (wt === "Attack" ? 0.10 : 0)); if (wt === "Attack") f.c_atk += u(0.10); } }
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
  const total = { init_cr: 0, init_cd: 0, init_atk: 0, init_hp: 0, init_def: 0, init_pen: 0, init_imp: 0, init_ap: 0, init_am: 0, init_er: 0, daze_pct: 0, dmg_elem: 0, dmg_basic: 0, dmg_dash: 0 };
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

    const initStats = {
      init_hp: sheetHp,
      init_atk: sheetAtk,
      init_def: sheetDef,
      init_cr: sheetCr,
      init_cd: sheetCd,
      init_pen: sheetPen + (ch.prof?.self_pen || 0) + (mods.c_pen || 0),
      s_pen_flat: sheetPenFlat,
      init_ap: sheetAp,
      init_am: sheetAm,
      init_imp: sheetImp,
      init_er: sheetEr
    };
    let m_elem = sheetElem;
    if (!pn.includesEnterCombat) {
      // Authentic out-of-combat Character Detail Sheet: add in-combat W-Engine/Mindscape passives & enter-combat conversions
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
      m_elem = Math.max(0, sheetElem - (d2a.dmg_elem || 0) - (d2b.dmg_elem || 0));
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
      sheer: Math.floor(0.1 * sheetHp) + Math.floor(0.3 * sheetAtk)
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
    d2extra = fourPc === "无" ? { init_atk: 0.10 } : {};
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

  const init_atk = b_atk * (1 + (ch.cp_atk || 0) * coreStatScale + eff.init_atk + d2a.init_atk + d2b.init_atk + (d2extra.init_atk || 0) + m_atk_pct + s_atk_pct) + flat_atk + s_atk_flat;
  const init_hp = b_hp * (1 + (ch.cp_hp || 0) * coreStatScale + eff.init_hp + d2a.init_hp + d2b.init_hp + m_hp_pct + s_hp_pct) + flat_hp + s_hp_flat;
  const init_def = b_def * (1 + eff.init_def + d2a.init_def + d2b.init_def + m_def_pct + s_def_pct) + flat_def + s_def_flat;
  const init_cr = ch.cr + eff.init_cr + d2a.init_cr + d2b.init_cr + m_cr + s_cr + armorerCrConv;
  const init_cd = ch.cd + eff.init_cd + d2a.init_cd + d2b.init_cd + m_cd + s_cd;
  const init_pen = ch.pen + eff.init_pen + d2a.init_pen + d2b.init_pen + m_pen + (ch.prof?.self_pen || 0) + rinaPotPen + (mods.c_pen || 0);
  const init_ap = ch.ap + eff.init_ap + d2a.init_ap + d2b.init_ap + m_ap + s_ap;
  const init_am = ch.am * (1 + eff.init_am_pct + d2a.init_am + d2b.init_am + m_am_pct) + eff.init_am_flat;
  const er2pc = ctx.er2pcCountsInit === false ? 0 : (d2a.init_er + d2b.init_er);
  const init_er = ch.er * (1 + eff.init_er_pct + er2pc + m_er_pct);
  const init_imp = ch.imp * (1 + eff.init_imp_pct + d2a.init_imp + d2b.init_imp + m_imp_pct) + eff.init_imp_flat;

  const initStats = { init_atk, init_hp, init_def, init_cr, init_cd, init_pen, init_ap, init_am, init_er, init_imp, s_pen_flat };

  // Pure in-game out-of-combat Character Detail Sheet (includes Armorer CD×0.35→CR conversion shown live on sheet; excludes in-combat W-Engine passives & enter-combat conversions)
  const sheet_atk = b_atk * (1 + (ch.cp_atk || 0) * coreStatScale + ws.init_atk + d2a.init_atk + d2b.init_atk + (d2extra.init_atk || 0) + m_atk_pct + s_atk_pct) + flat_atk + s_atk_flat;
  const sheet_hp = b_hp * (1 + (ch.cp_hp || 0) * coreStatScale + ws.init_hp + d2a.init_hp + d2b.init_hp + m_hp_pct + s_hp_pct) + flat_hp + s_hp_flat;
  const sheet_def = b_def * (1 + ws.init_def + d2a.init_def + d2b.init_def + m_def_pct + s_def_pct) + flat_def + s_def_flat;
  const sheet_cr = ch.cr + ws.init_cr + d2a.init_cr + d2b.init_cr + m_cr + s_cr + armorerCrConv;
  const sheet_pen = ch.pen + ws.init_pen + d2a.init_pen + d2b.init_pen + m_pen + rinaPotPen;
  const sheet_ap = ch.ap + ws.init_ap + d2a.init_ap + d2b.init_ap + m_ap + s_ap;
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
    sheer: Math.floor(0.1 * sheet_hp) + Math.floor(0.3 * sheet_atk)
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
      b.refringe_mult += (estAp * 0.0002 + (ctx.anomCount >= 3 ? 0.10 : 0)) * up * coreScale;
    }
  }
  if (cid === "1641") {
    const pcr = Math.min(1.0, 0.30 + Math.max(0, st.init_am - 155) * 0.007) * coreScale;
    const pcd = 0.25 + (aa ? 0.15 : 0) + (mods.anom_crit_cd_add || 0);
    b.phoenix_crit = { cr: pcr * up, cd: pcd };
  }
  if (cid === "1541" && aa) b.def_ign_abloom += 0.40 * up;
  if (cid === "1301" && aa) b.def_ign_aftershock += 0.25 * up;

  if (isSelf) {
    b.hp_pct += (eff.t_hp_pct || 0) * up;
    if (src.w.id === "14141") b.ap += (eff.t_ap || 0) * up;
    if (cid === "1031") {
      b.def_shred += 0.40 * up * coreScale; if (aa && tb === "Ether") b.dmg += 0.25 * up;
    } else if (cid === "1131") {
      b.atk_flat += Math.min(1000, st.init_atk * 0.40) * up * coreScale; if (aa && tb === "Ice") b.dmg += 0.20 * up;
    } else if (cid === "1151") {
      b.atk_flat += Math.min(600, st.init_atk * 0.258 + 104) * up * coreScale;
      if (aa) b.extra_mult *= 1.12;
      if (m >= 6) b.dmg += 0.05 * up;
    } else if (cid === "1211") {
      const basePen = Math.min(0.30, st.init_pen * 0.25 + 0.12) * coreScale;
      b.pen += Math.min(0.39, basePen * mods.tb_pen_mult) * up;
      if (potOn) { b.atk_flat += Math.min(576, st.init_pen * 800) * up; b.def_flat += Math.min(468, st.init_pen * 650) * up; }
      if (aa && tb === "Electric") b.dmg += 0.10 * up;
    } else if (cid === "1311") {
      b.atk_flat += (Math.min(1200, st.init_atk * 0.35) * coreScale + (mods.tb_atk_flat || 0)) * up;
      b.dmg += (mods.tb_astra_dmg_add || 0) * up; b.cd += (mods.tb_astra_cd_add || 0) * up;
    } else if (cid === "1411") {
      b.atk_flat += Math.min(1200, st.init_atk * 0.40) * up * coreScale;
      if (aa) {
        const am_over = Math.max(0, Math.min(100, (st.init_am + eff.c_am_flat) - 100));
        b.anom_dmg += am_over * 0.002 * mods.tb_anom_aa_mult * up;
        b.buildup += am_over * 0.002 * up;
      }
    } else if (cid === "1451") {
      b.hp_pct += 0.05 * up;
    } else if (cid === "1491") {
      b.atk_flat += (Math.min(1050, st.init_atk * 0.30) + 50) * up * coreScale; if (aa) b.stun_mult += 0.30 * up;
    } else if (cid === "1071") {
      if (aa) b.dmg += 0.25 * up;
    } else if (cid === "1271") {
      if (aa) b.buildup += 0.20 * up;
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
        b.dmg_chain += 0.10 * up;
        const ultSh = dst.ch.prof?.shares?.ult || 0.25;
        b.extra_mult *= (1 + 0.25 * ultSh * up);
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
      if (aa) { b.stun_mult += (0.30 + (mods.tb_stun_mult || 0)) * up; b.dmg += 0.08 * up; }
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
    b.def_shred += 0.40 * coreScale * up * nCov; if (aa && tb === "Ether") b.dmg += 0.25 * up * nCov;
  } else if (cid === "1131") {
    b.atk_flat += Math.min(1000, st.init_atk * 0.40) * coreScale * up; if (aa && tb === "Ice") b.dmg += 0.20 * up;
  } else if (cid === "1151") {
    b.atk_flat += Math.min(600, st.init_atk * 0.258 + 104) * coreScale * up;
  } else if (cid === "1211") {
    const rCov = ctx.qaSwap ? (ctx.qaSwap.rinaCovByCid?.[dst.ch.id] ?? (m === 0 ? ctx.qaSwap.rinaCovM0 : 1.0)) : 1.0;
    const basePen = Math.min(0.30, st.init_pen * 0.25 + 0.12) * coreScale;
    b.pen += Math.min(0.39, basePen * mods.tb_pen_mult) * up * rCov;
    if (potOn) { b.atk_flat += Math.min(576, st.init_pen * 800) * up * rCov; b.def_flat += Math.min(468, st.init_pen * 650) * up * rCov; }
    if (aa && tb === "Electric") b.dmg += 0.10 * up * rCov;
  } else if (cid === "1311") {
    b.atk_flat += (Math.min(1200, st.init_atk * 0.35) * coreScale + mods.tb_atk_flat) * up;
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
    if (twt === "Rupture") b.sheer += Math.min(cap, 12 + Math.floor(st.init_hp / 200) * rate) * up;
    else if (dst.idx === 0) notes.push(`[说明] 卢西娅 +${Math.round(cap)} 贯穿力仅对【命破】角色生效`);
    b.dmg += 0.20 * coreScale * up; b.hp_pct += 0.05 * up; if (aa) b.cd += 0.30 * up;
  } else if (cid === "1491") {
    b.atk_flat += (Math.min(1050, st.init_atk * 0.30) + 50) * coreScale * up; if (aa) b.stun_mult += 0.30 * up;
  } else if (cid === "1071") {
    b.atk_flat += 1000 * coreScale * up; if (aa) b.dmg += 0.25 * up;
  } else if (cid === "1121") {
    if (aa) b.cr += 0.16 * up;
  } else if (cid === "1271") {
    b.ap += 100 * coreScale * up; if (aa) b.buildup += 0.20 * up;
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
    if (aa && (twt === "Attack" || twt === "Rupture")) {
      const ultSh = dst.ch.prof?.shares?.ult || 0.20;
      b.extra_mult *= (1 + (0.035 + 0.14 * ultSh) * up);
    }
    if (potOn) {
      if (aa) b.stun_mult += 0.20 * coreScale * up;
      b.dmg_chain += 0.10 * up;
      const ultSh = dst.ch.prof?.shares?.ult || 0.20;
      b.extra_mult *= (1 + 0.25 * ultSh * up);
    }
  } else if (cid === "1481") {
    b.stun_mult += 0.30 * coreScale * up;
    if (aa) {
      b.dmg += 0.40 * up;
      if (twt === "Attack" || twt === "Rupture") {
        const ultSh = dst.ch.prof?.shares?.ult || 0.20;
        b.extra_mult *= (1 + (0.06 + 0.24 * ultSh) * up);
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
    if (aa) { b.stun_mult += 0.30 * up; if (tb === "Wind" || ctx.teamHasContam) b.dmg += 0.08 * up; }
  } else if (cid === "1301") {
    b.atk_flat += (st.init_er >= 1.6 ? Math.min(700, 280 + ((st.init_er - 1.6) / 0.1) * 20) : 280) * coreScale * up;
  } else if (cid === "1461") {
    if (twt === "Attack") { b.atk_flat += 1000 * coreScale * up; b.cd += 0.30 * up; b.dmg += 0.25 * up; if (m >= 2) b.def_shred += 0.20 * up; }
    else if (dst.idx === 0) notes.push(`[注意] 「席德」强攻包夹拐仅对【强攻】队友生效`);
  } else if (cid === "1521") {
    if (aa) b.cd += 0.40 * up;
    b.def_shred += (0.06 + (st.init_er > 1.4 ? Math.min(0.19, (st.init_er - 1.4) / 0.12 * 0.01) : 0)) * coreScale * up;
  } else if (cid === "1561") {
    if (ctx.velinaVortexOk) b.buildup += (0.14 + (aa ? 0.07 : 0)) * up;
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

  if (!(cid === "1451" && twt !== "Rupture")) {
    let mDmg = mods.tb_dmg || 0;
    if (cid === "1211" && m >= 6 && tb !== "Electric") mDmg -= 0.15;
    b.dmg += mDmg * up;
  }
  if (cid === "1161" && m >= 1 && tb !== "Ice" && tb !== "Fire") {
  } else if (cid === "1131" && m >= 4 && tb !== "Ice") {
  } else if (cid === "1521" && m >= 1 && tb !== "Electric") {
    b.def_shred += (mods.tb_def_shred || 0) * up;
  } else {
    b.res_shred += (mods.tb_res_shred || 0) * up;
    b.def_shred += (mods.tb_def_shred || 0) * up;
  }
  if (cid !== "1461" && cid !== "1311") b.atk_flat += (mods.tb_atk_flat || 0) * up;
  b.atk_pct += (mods.tb_atk_pct || 0) * up; b.cd += (mods.tb_cd || 0) * up;
  const nicCrCov = cid === "1031" && ctx.qaSwap ? (ctx.qaSwap.nicoleCovByCid?.[dst.ch.id] ?? ctx.qaSwap.nicoleCov ?? 1.0) : 1.0;
  b.cr += (mods.tb_cr || 0) * up * nicCrCov;
  b.pen += (mods.tb_pen || 0) * up;
  if (cid === "1361") b.stun_mult_alltime += (mods.tb_stun_mult || 0) * up;
  else b.stun_mult += (mods.tb_stun_mult || 0) * up;
  b.anom_dmg += (mods.tb_anom_dmg || 0) * up; b.disorder_dmg += (mods.tb_disorder_dmg || 0) * up; b.buildup += (mods.tb_buildup || 0) * up;
  if (twt === "Rupture") b.sheer += (mods.tb_sheer || 0) * up;
  if (twt === "Armorer") b.sharp_mult += (mods.tb_sharp_mult || 0) * up;
  if (cid === "1461") {
    if (twt === "Attack") b.extra_mult *= (1 + ((mods.tb_extra_mult || 1) - 1) * up);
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
  const baseSh = { basic: 0.35, dash: 0.10, ex: 0.25, chain: 0.10, ult: 0.20, aftershock: 0, ...(ch.prof?.shares || {}) };
  let sh = { ...baseSh };

  // Timeline direct override
  if (ctx.qaSwap?.timelineSharesByCid && ctx.qaSwap.timelineSharesByCid[ch.id]) {
    sh = { ...sh, ...ctx.qaSwap.timelineSharesByCid[ch.id] };
  }
  // User manual per-slot custom shares override (highest priority!)
  if (slotCfg?.customSharesEnabled && slotCfg?.customShares) {
    const cs = slotCfg.customShares;
    const sumMain = Math.max(0.01, (Number(cs.basic) || 0) + (Number(cs.dash) || 0) + (Number(cs.ex) || 0) + (Number(cs.chain) || 0) + (Number(cs.ult) || 0));
    sh.basic = (Number(cs.basic) || 0) / sumMain;
    sh.dash = (Number(cs.dash) || 0) / sumMain;
    sh.ex = (Number(cs.ex) || 0) / sumMain;
    sh.chain = (Number(cs.chain) || 0) / sumMain;
    sh.ult = (Number(cs.ult) || 0) / sumMain;
    if (cs.aftershock !== undefined) sh.aftershock = Math.max(0, Math.min(1.0, Number(cs.aftershock) / 100.0));
    return sh;
  }

  // Apply Swap-Cancel Chain Tech & Decibel Ult dynamic redistribution
  if (ctx.qaSwap && !ctx.qaSwap.timelineSharesByCid) {
    const cMult = ctx.qaSwap.chainShareMult?.[memberIdx] ?? 1.0;
    const uMult = ctx.qaSwap.ultShareMult?.[memberIdx] ?? 1.0;
    if (Math.abs(cMult - 1.0) > 0.02 || Math.abs(uMult - 1.0) > 0.02) {
      const bVal = sh.basic || 0, dVal = sh.dash || 0, eVal = sh.ex || 0;
      const cVal = (sh.chain || 0) * cMult;
      const uVal = (sh.ult || 0) * uMult;
      const tot = Math.max(0.01, bVal + dVal + eVal + cVal + uVal);
      sh.basic = bVal / tot; sh.dash = dVal / tot; sh.ex = eVal / tot; sh.chain = cVal / tot; sh.ult = uVal / tot;
    }
  }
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
    critDmgResMult: 1.0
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
        else if (r.requireTeam === "armorer" && (ctx?.armorerCount || 0) < 1) continue;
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
    if (roomMods.roomSharpDmg && ch.wt === "Armorer") out.sharp_dmg += Number(roomMods.roomSharpDmg) || 0;
    if (roomMods.roomLacDmg && ch.wt === "Armorer") out.lac_dmg += Number(roomMods.roomLacDmg) || 0;
    if (roomMods.roomStunMult) out.stun_mult += Number(roomMods.roomStunMult) || 0;
    if (roomMods.buildupBonus) out.buildup += Number(roomMods.buildupBonus) || 0;
    if (roomMods.abloomBonusIfAnom && (ctx?.anomCount || 0) >= 1) {
      out.abloom_dmg += Number(roomMods.abloomBonusIfAnom) || 0;
    }
    if (typeof roomMods.anomDmgTakenMult === "number" && Number.isFinite(roomMods.anomDmgTakenMult)) {
      out.anomTakenMult *= Math.max(0.1, roomMods.anomDmgTakenMult);
    }
    if (Array.isArray(roomMods.anomDmgTakenMultByAnom) && roomMods.anomDmgTakenMultByAnom.length >= 3) {
      const idx = Math.min(2, Math.max(0, ctx?.anomCount || 0));
      const mVal = Number(roomMods.anomDmgTakenMultByAnom[idx]);
      if (Number.isFinite(mVal) && mVal > 0) out.anomTakenMult *= mVal;
    }
    if (typeof roomMods.critDmgResMult === "number" && Number.isFinite(roomMods.critDmgResMult)) {
      const applies = !roomMods.critDmgResOnlyWithoutAnom || (ctx?.anomCount || 0) === 0;
      if (applies) out.critDmgResMult *= Math.max(0.2, Math.min(1.0, roomMods.critDmgResMult));
    }
  }

  return out;
}

export function evalSlotDamage(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, aaActive, tbInput, env, ctx, slotCfg = null, memberIdx = 0, selfMemberCtx: any = null) {
  const mods = getMindscapeMods(ch, m, slotCfg);
  const st = evalMemberSheet(ch, m, w, refLevel, fourPc, twoPc, d4, d5, d6, sub, mods, ctx, slotCfg);
  const { eff, d2a, d2b, f4, init_atk, init_hp, init_def, init_cr, init_cd, init_pen, init_ap, init_am, init_er, init_imp, s_pen_flat, m_elem, coreBuffScale } = st;
  const prof = ch.prof || {}, cid = ch.id, wt = ch.wt;
  const sh = getEffectiveSlotShares(ch, slotCfg, ctx, memberIdx);
  const potOn = slotCfg?.potOverride === "on" ? true : (slotCfg?.potOverride === "off" ? false : (ctx.potAwakening !== false));
  const stage = resolveEffectiveStageBuff(env.stageBuffs || STAGE_BUFFS.none, ch, ctx, env.bossRoomMods || null);

  // Merge candidate-sheet self-buff (if separated from tbInput) + per-slot custom extra combat buffs
  const tb = { ...tbInput };
  if (selfMemberCtx) {
    const selfSrc = { ...selfMemberCtx, sheet: st };
    mergeBuffs(tb, computePairBuff(selfSrc, selfMemberCtx, ctx, []));
    // Reflect King of the Summit 4pc 50% CR cliff (+15% -> +30% CD) dynamically on the wearer too
    if (selfMemberCtx.fourPc === "山大王" && wt === "Stun" && selfMemberCtx.sheet) {
      const uKots = (selfMemberCtx.uptime ?? 1) * (slotCfg?.fourPcUptime !== undefined ? Number(slotCfg.fourPcUptime) : 1.0);
      const oldCr = selfMemberCtx.sheet.init_cr + (prof.self_cr || 0) + (selfMemberCtx.sheet.eff?.c_cr || 0);
      const newCr = st.init_cr + (prof.self_cr || 0) + (st.eff?.c_cr || 0);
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

  let aa_cr = 0, aa_cd = 0, aa_catk = 0, aa_catk_flat = 0, aa_dmg = 0, aa_ex = 0, aa_ult = 0, aa_anom = 0, aa_lac = 0, aa_res_ign = 0, aa_buildup = 0, aa_proc = 1.0;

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
    // Anton (1111) AA (+45% original Shock every 4 CRITs in Burst) is now explicitly modeled as `subParts.shock_proc` below!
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
    else if (cid === "1331") { if (aaActive) aa_anom += 0.12; if (potOn) aa_buildup += 0.28; }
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
  const combat_hp = init_hp * (1 + tb.hp_pct + (stage.hp_pct || 0));
  const combat_def = init_def * (1 + eff.c_def + tb.def_pct + (stage.def_pct || 0)) + (wt === "Armorer" ? 250.0 * coreBuffScale : 0.0) + tb.def_flat;

  const c_cr = init_cr + (prof.self_cr || 0) * coreBuffScale + aa_cr + f4.c_cr + eff.c_cr + tb.cr + (stage.cr || 0);
  const normaCoreCd = (cid === "1571" && init_cr > 0.50) ? Math.min(0.85, (init_cr - 0.50) * 1.7) * coreBuffScale : 0;
  let c_cd = init_cd + (prof.self_cd || 0) * coreBuffScale + aa_cd + normaCoreCd + f4.c_cd + eff.c_cd + tb.cd + (stage.cd || 0);
  if (cid === "1321" && aaActive && c_cr >= 0.80) aa_proc *= 1.12;

  let c_ap = init_ap + (prof.self_ap || 0) * coreBuffScale + f4.c_ap + eff.c_ap + tb.ap + (stage.ap || 0);
  if (cid === "1401" && aaActive && init_am > 140) c_ap += (init_am - 140) * 1.6;
  if (cid === "1541" && init_am > 150) c_ap += (init_am - 150) * 1.5 * coreBuffScale;

  const c_am_extra = (cid === "1561" && init_er > 1.2) ? Math.min(84, (init_er - 1.2) * 50) * coreBuffScale : 0;
  const kafkaAmExtra = (cid === "1651" && aaActive && init_er > 1.2) ? Math.min(140, ((init_er - 1.2) / 0.12) * 10) * coreBuffScale : 0;
  const disorder_extra = ((w.id === "14122" && c_ap < 375) ? 0 : eff.dmg_disorder) + f4.dmg_disorder + tb.disorder_dmg + (stage.disorder_dmg || 0);
  let combat_am = init_am + eff.c_am_flat + c_am_extra + kafkaAmExtra + (cid === "1331" && potOn ? 18 : 0);
  let burn_pot_dmg = 0, vel_pot_dmg = 0;
  if (cid === "1171" && potOn && init_er >= 1.8) { combat_am += Math.min(25, ((init_er - 1.8) / 0.1) * 2.5); burn_pot_dmg = Math.min(0.20, ((init_er - 1.8) / 0.1) * 0.02); }
  if (cid === "1561" && init_er > 1.2) vel_pot_dmg = Math.min(0.35, (init_er - 1.2) * 0.21) * coreBuffScale;
  const eff_er = (init_er + eff.c_er_flat) * (1 + eff.c_er_rate);

  const asDmgAdd = prof.has_aftershock ? tb.dmg_aftershock : 0;
  const chainDmgAdd = (sh.chain || 0) * tb.dmg_chain;
  const base_dmg_bonus = d2a.dmg_elem + d2b.dmg_elem + f4.dmg_elem + f4.dmg_all + m_elem +
    (prof.self_dmg || 0) * coreBuffScale + (prof.self_elem || 0) * coreBuffScale + aa_dmg + eff.dmg_all + burn_pot_dmg + vel_pot_dmg +
    tb.dmg + asDmgAdd + chainDmgAdd + (stage.dmg || 0);

  let cissia_def_ign = 0;
  if (cid === "1521") cissia_def_ign = (0.06 + (init_er > 1.4 ? Math.min(0.19, (init_er - 1.4) / 0.12 * 0.01) : 0)) * coreBuffScale;
  const asDefIgn = prof.has_aftershock ? tb.def_ign_aftershock : 0;
  const totalPen = Math.min(1.0, init_pen + tb.pen);
  const baseShred = tb.def_shred + (stage.def_shred || 0) + (prof.self_def_ign || 0) * coreBuffScale + cissia_def_ign + asDefIgn + eff.def_ign + (f4.def_ign || 0);

  const safeDmgAgentLv = safeFiniteNum(slotCfg?.agentLv, 1, 60, 60);
  const safeEnemyDef = safeFiniteNum(env.enemyDef, 50, 4000, 953);
  const defLvFactor = calcDefLevelFactor(safeDmgAgentLv);
  const anomLvMult = calcAnomLevelMult(safeDmgAgentLv);
  const miasmaMult = safeFiniteNum(env.miasmaFactor, 0.2, 1.0, 1.0);

  const calcDefMult = (extraShred = 0) => {
    const shred = Math.min(1.0, baseShred + extraShred);
    const effDef = Math.max(0, safeEnemyDef * (1 - shred) * (1 - totalPen) - s_pen_flat);
    return defLvFactor / (defLvFactor + effDef);
  };

  // Independent per-element enemy resistance!
  const enemyElemRes = (env.elemResMap && env.elemResMap[ch.eb] !== undefined)
    ? safeFiniteNum(env.elemResMap[ch.eb], -0.6, 0.8, 0)
    : safeFiniteNum(env.enemyRes, -0.6, 0.8, 0);
  const totalResIgn = (prof.self_res_ign || 0) * coreBuffScale + aa_res_ign + eff.res_ign + tb.res_shred + (stage.res_shred || 0);
  const calcResMult = (extraResIgn = 0) => Math.max(0.2, 1.0 - enemyElemRes + totalResIgn + extraResIgn);

  const safeStunMultBase = safeFiniteNum(env.stunMultBase, 1.0, 3.0, 1.5);
  const inStunVal = prof.veil_vuln
    ? (mods.stun_mult_override || 2.05) + tb.stun_mult_alltime + tb.stun_mult + (stage.stun_mult || 0)
    : safeStunMultBase + (prof.self_stun_mult_add || 0) + tb.stun_mult + tb.stun_mult_alltime + (stage.stun_mult || 0);
  const outStunVal = prof.veil_vuln
    ? (mods.stun_mult_override || 2.05) + tb.stun_mult_alltime
    : 1.0 + tb.stun_mult_alltime;
  let stunMult;
  if (prof.veil_vuln) {
    const baseV = mods.stun_mult_override || 2.05;
    stunMult = baseV + tb.stun_mult_alltime + sShare * (tb.stun_mult + (stage.stun_mult || 0));
  } else {
    stunMult = sShare * inStunVal + (1 - sShare) * outStunVal;
  }

  let rawDmg = 0;
  let breakdown: any = {};
  const subParts: Record<string, number> = {};
  const anomSplit = getEffectiveAnomSplit(ch, slotCfg);
  const cdResM = stage.critDmgResMult ?? 1.0;
  const anomTakenM = stage.anomTakenMult ?? 1.0;

  const catSpecBonus = {
    basic: eff.dmg_basic + d2a.dmg_basic + d2b.dmg_basic + f4.dmg_basic + (stage.dmg_basic || 0),
    dash: eff.dmg_dash + d2a.dmg_dash + d2b.dmg_dash + f4.dmg_dash,
    ex: eff.dmg_ex + f4.dmg_ex + aa_ex,
    chain: tb.dmg_chain + (mods.dmg_chain || 0),
    ult: eff.dmg_ult + f4.dmg_ult + aa_ult,
    aftershock: prof.has_aftershock ? tb.dmg_aftershock : 0
  };
  const skillCatWeighted =
    (sh.basic || 0) * catSpecBonus.basic +
    (sh.dash || 0) * catSpecBonus.dash +
    (sh.ex || 0) * catSpecBonus.ex +
    (sh.ult || 0) * catSpecBonus.ult;

  if (wt === "Rupture") {
    const sheer = Math.floor(0.1 * combat_hp) + Math.floor(0.3 * combat_atk) + (prof.self_sheer_flat || 0) * coreBuffScale + eff.c_sheer + tb.sheer;
    const critM = 1.0 + Math.min(1.0, Math.max(0, c_cr)) * (c_cd * cdResM);
    const resM = calcResMult(0);
    const sheerIndepM = 1.0 + f4.dmg_sheer + (stage.sheer_dmg || 0);
    const dmgM = (1.0 + base_dmg_bonus + (sh.basic || 0) * catSpecBonus.basic + (sh.ex || 0) * catSpecBonus.ex + (sh.ult || 0) * catSpecBonus.ult) * sheerIndepM;
    rawDmg = sheer * critM * dmgM * resM * stunMult * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    subParts.sheer = rawDmg;
    breakdown = { formulaType: "命破·贯穿直伤", baseLabel: "贯穿力", baseVal: sheer, combat_atk, combat_hp, critM, dmgM, defM: 1.0, resM, stunMult, sShare, c_cr, c_cd, totalPen, shred: 1.0, enemyElemRes, sheerIndepM, subParts };
  } else if (wt === "Armorer") {
    const rawLacDmg = ch.scd + (prof.self_lac_dmg || 0) * coreBuffScale + aa_lac + tb.lac_dmg + (stage.lac_dmg || 0);
    // On non-Armorer-favored bosses (no roomSharpDmg, e.g. Phaethon Blazing or Trivia barrier), Armorer CRIT/Laceration also faces the room's CRIT/barrier resistance.
    const armorerCdResM = env.bossRoomMods?.roomSharpDmg ? 1.0 : cdResM;
    const lacDmg = rawLacDmg * armorerCdResM;
    const cr1 = Math.min(1.0, Math.max(0, c_cr)), cr2 = Math.max(0, Math.min(1.0, c_cr - 1.0));
    const critM = (1 - cr1) + cr1 * (1 - cr2) * (1 + lacDmg) + cr1 * cr2 * Math.pow(1 + lacDmg, 2);
    const defM = calcDefMult(0), resM = calcResMult(0);
    const sharpIndepM = 1 + eff.dmg_sharp_mult + (tb.sharp_mult || 0) + (stage.sharp_dmg || 0);
    const dmgM = (1 + base_dmg_bonus + skillCatWeighted) * sharpIndepM * miasmaMult;

    const maimShare = Math.max(0, Math.min(0.65, Number(sh.maim) || 0));
    const directShare = Math.max(0.05, 1.0 - maimShare);
    const armorerUnit = combat_def * critM * dmgM * defM * resM * stunMult * mods.proc_mult * aa_proc;
    const directSharpBase = armorerUnit * directShare * mods.skill_lv_mult;
    // Armorer Core Maim ("毁伤 / 痛击") scales from Core Passive, independent of regular combat skill Lv.1-12 & M3/M5!
    const claretMaimM = cid === "1611" ? calcClaretMaimMult(m) : 1.0;
    const maimBase = armorerUnit * maimShare * coreBuffScale * claretMaimM;

    if (cid === "1601") {
      // Sunbringer (1601) 「烬痕 → 烬灭」: 60% qualifying moves + 40% Maim (+M2/M4/M6) true-DMG HP-loss settlement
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
        combat_def, critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd: rawLacDmg, cr2, totalPen, shred: Math.min(1, baseShred), enemyElemRes, sharpIndepM, subParts,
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
          teammateJinmieSource: null as string | null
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
        combat_def, critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd: rawLacDmg, cr2, totalPen, shred: Math.min(1, baseShred), enemyElemRes, sharpIndepM, subParts,
        ...(cid === "1611" ? {
          settlementTelemetry: {
            kind: "maim",
            maimShare,
            claretMaimMult: claretMaimM,
            skillLvIndependent: true
          }
        } : {})
      };
    }
  } else if (anomSplit) {
    const sp = anomSplit;
    const critM = 1.0 + Math.min(1.0, Math.max(0, c_cr)) * (c_cd * cdResM);
    const defM = calcDefMult(0), resM = calcResMult(0);
    const directDmgM = (1.0 + base_dmg_bonus + (sh.basic || 0) * catSpecBonus.basic + (sh.dash || 0) * catSpecBonus.dash + (sh.ex || 0) * catSpecBonus.ex + (sh.ult || 0) * catSpecBonus.ult) * miasmaMult;
    const directVal = combat_atk * critM * directDmgM * defM * resM * stunMult;
    const freeBuildup = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
    const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
    const buildupBonus = eff.buildup + aa_buildup + tb.buildup + (stage.buildup || 0) + freeBuildup + bbBuildup + (prof.cr_to_buildup ? Math.min(0.80, Math.min(1.0, Math.max(0, c_cr))) : 0);
    const anomResScale = Math.max(0.5, Number(env.anomThresholdScale) || 1.0);
    const amFactor = Math.pow(combat_am / (130.0 * anomResScale), 0.55) * Math.pow(1 + Math.max(0, buildupBonus), 0.45);
    const anomDmgM = (1.0 + base_dmg_bonus + f4.dmg_anom + (prof.self_anom || 0) + aa_anom + tb.anom_dmg + eff.dmg_anom + (stage.anom_dmg || 0)) * miasmaMult;

    let ownAnomCrit = 1.0;
    if (prof.jane_crit) {
      const jcr = Math.min(1.0, 0.40 + c_ap * 0.0016);
      const jcd = (potOn ? 0.80 : 0.50) + (mods.anom_crit_cd_add || 0);
      ownAnomCrit = 1.0 + jcr * jcd;
    } else if (cid === "1501" && (mods.anom_crit_cr_add || 0) > 0) {
      const acr = Math.min(1.0, 0.25 + Math.max(0, init_am - 100) * 0.005);
      ownAnomCrit = 1.0 + acr * 0.25;
    }
    const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
    const anomCrit = Math.max(ownAnomCrit, phxCritM);
    const refringeM = 1.0 + (tb.refringe_mult || 0);

    const ownBar = resolveAgentAnomalyBar(ch);
    const ownDurExt = ctx.barDurExt?.[ownBar] ?? 0;
    const ownReal = evalOwnAnomalyRealization(ownBar, ownDurExt, amFactor, ctx.canDisorder, cid);
    const charAnomInfo = ctx.anomCtx?.perChar?.[cid];
    const dilutionMult = charAnomInfo?.dilutionMult ?? 1.0;

    const swapDisBonus = ctx.qaSwap?.disorderBonusSec || 0;
    const effDisSec = charAnomInfo
      ? charAnomInfo.underlayEffRemSec
      : Math.min(13, Math.max(0, (env.disorderSec ?? 7) + ownDurExt + swapDisBonus));
    const disDurM = charAnomInfo
      ? charAnomInfo.disorderScaleMult
      : (0.72 + 0.04 * effDisSec);
    const canSelfPolDis = (cid === "1221" || cid === "1401" || cid === "1511" || cid === "1651" || ctx.hasNangongPol);
    const disAvailM = (ctx.canDisorder || canSelfPolDis) ? 1.0 : 0.15;

    let anomMechM = 1.0;
    if (cid === "1561") anomMechM = ctx.velinaVortexOk ? (1.0 + eff.dmg_vortex) : 0.42;
    else if (cid === "1581") {
      const lumApScale = 1.0 + Math.max(0, c_ap - 300) * 0.0006 + (ctx.anomCount >= 3 ? 0.10 : 0);
      anomMechM = (ctx.activeCount >= 2 ? lumApScale : 0.55) * (mods.rem_lum_mult || 1);
    }

    const disStunMult = cid === "1651"
      ? (sShare * inStunVal + (1 - sShare) * (outStunVal + Math.max(0, (env.stunMultBase ?? 1.50) - 1.0) * 0.72))
      : stunMult;
    const kafkaErLoop = cid === "1651" ? Math.pow(Math.min(3.4, Math.max(1.2, eff_er)) / 2.6, 0.20) : 1.0;
    const anomVal = combat_atk * (c_ap / 100) * anomLvMult * anomDmgM * defM * resM * stunMult * anomCrit * refringeM * amFactor * 0.45 * ownReal.anomRealizationMult * dilutionMult * anomMechM * kafkaErLoop * anomTakenM;
    const disDmgM = anomDmgM + disorder_extra * miasmaMult;
    const disVal = combat_atk * (c_ap / 100) * anomLvMult * disDmgM * defM * resM * disStunMult * anomCrit * refringeM * amFactor * 0.45 * disDurM * disAvailM * (mods.yanagi_pol_mult || 1) * (ctx.hasNangongPol ? 1.14 : 1.0) * kafkaErLoop * anomTakenM;
    const abDefM = calcDefMult(tb.def_ign_abloom || 0);
    const abMult = 1 + eff.dmg_abloom + (stage.abloom_dmg || 0) + (cid === "1541" ? Math.max(0, init_am - 150) * 0.0035 : 0) + (cid === "1331" && potOn ? 0.65 : 0);
    const abScale = cid === "1501" ? (init_am / 150) : 1.0;
    const abFac = Math.pow(1 + Math.max(0, buildupBonus), 0.25);
    const abModMult = cid === "1641" ? (mods.phx_ab_mult || 1) : 1.0;
    const abAvailM = (cid === "1561" && !ctx.velinaVortexOk) ? 0.65 : 1.0;
    // Cross-teammate Abloom underlay snapshot coupling (element ratio + contributor ATK*AP + Jane Assault Crit inheritance without double-stacking Phione Crit)
    const rawAbCouplingM = charAnomInfo?.abloomScaleMult ?? 1.0;
    const abCritNoDouble = charAnomInfo?.abloomInheritsJaneCrit && anomCrit > 1.01 ? Math.max(1.0, anomCrit / 1.25) : anomCrit;
    const abVal = combat_atk * (c_ap / 100) * anomLvMult * anomDmgM * abDefM * resM * stunMult * abCritNoDouble * refringeM * abMult * abScale * abFac * 0.45 * abModMult * abAvailM * rawAbCouplingM * anomTakenM;

    const pDirect = (sp.direct || 0) * directVal * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    const pAnom   = (sp.anom || 0) * anomVal * mods.proc_mult * aa_proc;
    const pDis    = (sp.disorder || 0) * disVal * mods.proc_mult * aa_proc;
    const pAb     = (sp.abloom || 0) * abVal * mods.proc_mult * aa_proc;
    rawDmg = pDirect + pAnom + pDis + pAb;
    subParts.direct = pDirect;
    if (pAnom > 0) subParts[cid === "1581" ? "luminize" : (cid === "1561" ? "vortex" : "anom")] = pAnom;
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
      abloomUnderlayBar: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomUnderlayBar ?? ownBar) : null,
      abloomUnderlayZh: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomUnderlayZh ?? ownReal.spec.zhName) : undefined,
      abloomSourceName: (sp.abloom || 0) > 0 ? (charAnomInfo?.abloomSourceName ?? ch.n) : undefined,
      abloomScaleMult: (sp.abloom || 0) > 0 ? rawAbCouplingM : undefined,
      abloomInheritsJaneCrit: (sp.abloom || 0) > 0 ? Boolean(charAnomInfo?.abloomInheritsJaneCrit) : false
    };

    breakdown = {
      formulaType: cid === "1581" ? "异常·流明耀化" : (cid === "1561" ? "异常·风化涡流异放" : (cid === "1651" ? "异常·极性紊乱特化" : "异常·紊乱/异放混合")),
      baseLabel: "局内攻击", baseVal: combat_atk, combat_atk, c_ap, combat_am, init_er, eff_er,
      critM, anomCrit, refringeM, dmgM: anomDmgM, directDmgM, defM, abDefM, resM, stunMult, sShare,
      c_cr, c_cd, totalPen, shred: Math.min(1, baseShred), enemyElemRes, effDisSec, anomTelemetry, subParts
    };
  } else {
    let critM = 1.0 + Math.min(1.0, Math.max(0, c_cr)) * (c_cd * cdResM);
    if (cid === "1481" && aaActive) critM = (1 - (sh.ex || 0)) * critM + (sh.ex || 0) * (1 + Math.min(1, Math.max(0, c_cr)) * ((c_cd + 0.50) * cdResM));
    const defM = calcDefMult(((sh.basic || 0) + (sh.ult || 0)) * eff.def_ign_bu);
    const resM = calcResMult(((sh.chain || 0) + (sh.ult || 0)) * eff.res_ign_cu);
    const dmgM = (1.0 + base_dmg_bonus + (sh.basic || 0) * catSpecBonus.basic + (sh.dash || 0) * catSpecBonus.dash + (sh.ex || 0) * catSpecBonus.ex + (sh.ult || 0) * catSpecBonus.ult) * miasmaMult;
    const baseDirectStat = cid === "1661" ? (combat_atk * 0.30 + combat_hp * 0.115) : combat_atk;
    rawDmg = baseDirectStat * critM * dmgM * defM * resM * stunMult * mods.skill_lv_mult * mods.proc_mult * aa_proc;
    if (cid === "1301" || cid === "1521") rawDmg *= Math.pow(Math.min(4.0, Math.max(1.8, eff_er)) / 2.6, 0.14);
    if (cid === "1031") rawDmg *= Math.pow(Math.min(4.8, Math.max(1.4, eff_er)) / 2.80, 0.28);
    if (w.id === "14001") rawDmg *= 1.02;
    if (w.id === "13112") rawDmg += combat_def * 0.35 * eff.scale;
    if (mods.dmg_chain > 0) rawDmg *= (1 + (sh.chain || 0) * mods.dmg_chain / 2.2);
    subParts.direct = rawDmg;

    let settlementTelemetry: any = null;
    if (cid === "1291") {
      // Hugo (1291) Totalize ("决算"): official remaining-stun dynamic MV (+1000% + 280%*min(5,t) + 100%*max(0,min(10,t-5)), cap +3400%)
      const hugoRemSec = ctx.qaSwap?.hugoTotalizeRemSec ?? Math.max(1.0, (env.stunDurationBase ?? 12.0) - 3.3);
      const hugoMvPct = calcHugoTotalizeMvPct(hugoRemSec);
      const hugoTotScale = hugoMvPct / REF_HUGO_TOTALIZE_MV_PCT;
      const totShare = m >= 2 ? 0.68 : 0.62;
      const pDirect = rawDmg * (1.0 - totShare);
      const pTotalize = rawDmg * totShare * hugoTotScale;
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
      // Anton (1111) AA: Every 4 CRIT hits during Burst Mode against a Shocked enemy triggers an extra 45% original Shock settlement!
      const shockSnap = ctx.anomCtx?.shockSnapshot;
      const shockUptime = shockSnap?.shockUptime ?? (ctx.elecAnomCov || 0.35);
      const shockAtk = Math.max(combat_atk * 0.85, shockSnap?.shockAtk ?? combat_atk);
      const shockAp = Math.max(c_ap, shockSnap?.shockAp ?? c_ap);
      const critTriggerRate = Math.min(1.0, Math.max(0.15, c_cr));
      const shockDmgM = (1.0 + base_dmg_bonus + f4.dmg_anom + tb.anom_dmg + eff.dmg_anom + (stage.anom_dmg || 0)) * miasmaMult;
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const shockProcDmg = shockAtk * (shockAp / 100) * anomLvMult * shockDmgM * defM * resM * stunMult * phxCritM * anomTakenM * shockUptime * critTriggerRate * 0.18;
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
      const freeBuildup = ctx.freedomBluesElems.has(ch.eb) ? 0.20 : 0;
      const bbBuildup = ctx.bangboo?.elemBuildup?.[ch.eb] || 0;
      const buildupBonus = eff.buildup + tb.buildup + (stage.buildup || 0) + freeBuildup + bbBuildup;
      const erCastFactor = Math.pow(Math.min(4.8, Math.max(1.4, eff_er)) / 2.80, 0.22);
      const amFactor = Math.pow(combat_am / 95.0, 0.55) * Math.pow(1 + Math.max(0, buildupBonus), 0.45) * erCastFactor;
      const anomDmgM = (1.0 + base_dmg_bonus + f4.dmg_anom + tb.anom_dmg + eff.dmg_anom + (stage.anom_dmg || 0)) * miasmaMult;
      const phxCritM = tb.phoenix_crit ? (1.0 + tb.phoenix_crit.cr * tb.phoenix_crit.cd) : 1.0;
      const hasAnomMate = ctx.anomCount >= 1 || ctx.freedomBluesElems.size >= 1;
      const disRate = !ctx.canDisorder ? 0 : (hasAnomMate ? 0.28 : 0.04);
      const disBonus = disRate * (anomDmgM + disorder_extra) / Math.max(1, anomDmgM);
      const corrDmg = combat_atk * (c_ap / 100) * anomLvMult * anomDmgM * defM * resM * stunMult * phxCritM * amFactor * (0.14 + disBonus) * anomTakenM;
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
      critM, dmgM, defM, resM, stunMult, sShare, c_cr, c_cd, totalPen, shred: Math.min(1, baseShred), enemyElemRes, subParts,
      ...(settlementTelemetry ? { settlementTelemetry } : {})
    };
  }

  const mvMult = (ch.mvScale || 1.0) * (ctx.slotMvMult?.[cid] ?? 1.0) * tb.extra_mult;
  rawDmg *= mvMult;
  for (const k of Object.keys(subParts)) subParts[k] *= mvMult;
  breakdown.mvScale = mvMult;
  breakdown.shares = sh;
  breakdown.baseDmgBonus = base_dmg_bonus;
  breakdown.baseShred = baseShred;
  breakdown.totalResIgn = totalResIgn;
  breakdown.defLvFactor = defLvFactor;
  breakdown.miasmaMult = miasmaMult;
  breakdown.anomTakenMult = anomTakenM;
  breakdown.critDmgResMult = cdResM;
  breakdown.inStunVal = inStunVal;
  breakdown.outStunVal = outStunVal;
  breakdown.s_pen_flat = s_pen_flat;
  breakdown.catSpecBonus = catSpecBonus;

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

  // Structured Multiplier Source Ledger for transparent per-multiplier inspection
  breakdown.ledger = {
    base: {
      label: breakdown.baseLabel,
      outCombatVal: wt === "Armorer" ? init_def : (wt === "Rupture" ? Math.floor(0.1 * init_hp + 0.3 * init_atk) : init_atk),
      initHp: init_hp,
      initAtk: init_atk,
      initDef: init_def,
      selfPct: wt === "Armorer" ? 0 : (prof.self_catk || 0) * coreBuffScale + aa_catk,
      setPct: wt === "Armorer" ? 0 : f4.c_atk,
      wepPct: wt === "Armorer" ? eff.c_def : eff.c_atk,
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
      set4pc: f4.dmg_elem + f4.dmg_all + (anomSplit ? f4.dmg_anom : 0),
      selfAndAA: (prof.self_dmg || 0) * coreBuffScale + (prof.self_elem || 0) * coreBuffScale + aa_dmg + burn_pot_dmg + vel_pot_dmg + (anomSplit ? (prof.self_anom || 0) + aa_anom : 0),
      wep: eff.dmg_all + (anomSplit ? eff.dmg_anom : 0),
      team: tb.dmg + asDmgAdd + chainDmgAdd + (anomSplit ? tb.anom_dmg : 0),
      stage: (stage.dmg || 0) + (anomSplit ? (stage.anom_dmg || 0) : 0),
      skillCatWeighted,
      indepMult: wt === "Rupture" ? (breakdown.sheerIndepM || 1) : (wt === "Armorer" ? (breakdown.sharpIndepM || 1) : 1.0),
      miasmaMult: wt === "Rupture" ? 1.0 : miasmaMult,
      totalMult: breakdown.dmgM
    },
    def: {
      isRupture: wt === "Rupture",
      enemyDef: env.enemyDef ?? 953,
      defLvFactor,
      selfAndWepIgn: (prof.self_def_ign || 0) * coreBuffScale + cissia_def_ign + eff.def_ign + (f4.def_ign || 0),
      teamShred: tb.def_shred + asDefIgn,
      stageShred: stage.def_shred || 0,
      totalShred: wt === "Rupture" ? 1.0 : Math.min(1.0, baseShred),
      initPen: init_pen,
      teamPen: tb.pen,
      totalPen,
      penFlat: s_pen_flat,
      mult: breakdown.defM
    },
    res: {
      enemyElemRes,
      selfAndAAIgn: (prof.self_res_ign || 0) * coreBuffScale + aa_res_ign,
      wepIgn: eff.res_ign,
      teamShred: tb.res_shred,
      stageShred: stage.res_shred || 0,
      totalIgn: totalResIgn,
      mult: breakdown.resM
    },
    stun: {
      baseStunMult: env.stunMultBase ?? 1.50,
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

  // Weighted per-skill-category contribution breakdown
  const catKeys = ["basic", "dash", "ex", "chain", "ult", "aftershock", "maim"];
  const catWeightsRaw = catKeys.map((ck) => {
    const baseSh = Math.max(0, Number(sh[ck]) || 0);
    if (baseSh <= 0) return { key: ck, share: 0, effBonus: 0, w: 0 };
    const spec = Number((catSpecBonus as any)[ck] || 0);
    const dmgRatio = (1.0 + base_dmg_bonus + spec) / Math.max(0.5, 1.0 + base_dmg_bonus + skillCatWeighted);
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
  if (isArmorer && pureCrRolls > subCap && cdToCrPerRoll > 1e-6) {
    cappedCrRolls = subCap;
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
      const availCrSlots = Math.max(0, subCap - Math.floor(curCrRolls));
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
      const wpCapped = Math.min(subCap, wpPure);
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
    subCap,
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
    exceedsCap: isArmorer ? extraCdRolls > subCap : pureCrRolls > subCap,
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

export function getSubAllocs(ch, rollBudget = 28, maxSingleCap = 18) {
  const b = Math.max(0, Math.min(45, Math.round(rollBudget)));
  const cap = Math.max(4, Math.min(36, Math.round(maxSingleCap || 18)));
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
      let bestKey = keys[0];
      let bestEval = cur;
      let bestSc = -1e18;
      for (const k of keys) {
        if ((alloc[k] || 0) >= cap) continue;
        alloc[k] = (alloc[k] || 0) + 1;
        const cand = evalFn(alloc);
        if (cand.score > bestSc) {
          bestSc = cand.score;
          bestKey = k;
          bestEval = cand;
        }
        alloc[k] -= 1;
      }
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
  const lvScale = calcBaseStatLvMult(safeFiniteNum(m.cfg?.agentLv, 1, 60, 60));
  const atkPerRoll = (m.ch.atk * lvScale + baseSt.eff.base_atk) * 0.03;
  const hpPerRoll = (m.ch.hp * lvScale) * 0.03;

  const extraSeeds: Array<Record<string, number>> = [];
  if ((m.fourPc === "山大王" || m.fourPc === "赤翼") && m.ch.wt === "Stun") {
    const crNow = baseSt.init_cr + (m.ch.prof?.self_cr || 0) + baseSt.eff.c_cr;
    if (crNow < 0.50) {
      extraSeeds.push({ CR: Math.min(cap, Math.min(b, Math.ceil((0.50 - crNow) / 0.024))) });
    }
  }
  if (cid === "1391" && baseSt.init_atk < 3400 && atkPerRoll > 1) {
    const need3400 = Math.min(cap, Math.min(b, Math.ceil((3400 - baseSt.init_atk) / atkPerRoll)));
    if (need3400 > 0) extraSeeds.push({ "ATK%": need3400 });
    if (m.fourPc === "山大王" || m.fourPc === "赤翼") {
      const crNow = baseSt.init_cr + (m.ch.prof?.self_cr || 0) + baseSt.eff.c_cr;
      const needCr = crNow < 0.50 ? Math.min(cap, Math.ceil((0.50 - crNow) / 0.024)) : 0;
      if (needCr > 0 && need3400 > 0) extraSeeds.push({ CR: needCr, "ATK%": Math.min(cap, Math.min(b - needCr, need3400)) });
    }
  }
  if ((cid === "1451" || cid === "1661" || cid === "1341") && hpPerRoll > 1) {
    const hpTarget = cid === "1451" ? 24000 : cid === "1661" ? 26000 : 27000;
    if (baseSt.init_hp < hpTarget) {
      extraSeeds.push({ "HP%": Math.min(cap, Math.min(b, Math.ceil((hpTarget - baseSt.init_hp) / hpPerRoll))) });
    }
  }
  for (const sd of extraSeeds) {
    const cand = runGreedy(sd);
    if (cand.score > best.score) best = cand;
  }
  return { st: best.st, util: best.util };
}

/**
 * Pass-2 exact 1-roll marginal hill-climbing + full pairwise & 2-for-2 Crit synergy polish
 * + multi-start step-threshold guards. Solves optimal substat distribution to 1-roll precision.
 */
const SUB_OPT_CACHE = new Map<
  string,
  { chRef: any; wRef: any; fourPcRef: any; twoPcRef: any; res: any }
>();
const SUB_OPT_CACHE_MAX = 600;

function buildSubOptCacheKey(
  m: any,
  d4: string,
  d5: string,
  d6: string,
  b: number,
  cap: number,
  tb: any,
  env: any,
  ctx: any,
  memberIdx: number,
  rotWeight: number,
  activeMembers: any[],
  estTeamRef: number,
  dynamicSelfBuff: boolean
): string {
  const cfg = m.cfg || {};
  const qs = ctx?.qaSwap || {};
  const ac = ctx?.anomCtx || {};
  const charAnom = ac.perChar?.[m.ch.id];
  return JSON.stringify([
    m.ch.id,
    m.m,
    m.w?.id || "",
    m.ref,
    m.fourPc || "",
    m.twoPc || "",
    d4,
    d5,
    d6,
    b,
    cap,
    m.aa?.active ? 1 : 0,
    Math.round((m.uptime ?? 1) * 1000),
    memberIdx,
    Math.round(rotWeight * 1e6),
    Math.round(estTeamRef),
    Math.round((m.baseBuffUtil || 0) * 1e6),
    dynamicSelfBuff ? 1 : 0,
    cfg.agentLv ?? 60,
    cfg.wepLv ?? 60,
    cfg.skillLv ?? 12,
    cfg.coreLv ?? 6,
    cfg.mvMult ?? 1,
    cfg.uptime ?? 1,
    cfg.fourPcUptime ?? 1,
    cfg.wepUptime ?? 1,
    cfg.fourPcStacks ?? 1,
    cfg.wepStacks ?? 1,
    cfg.potOverride ?? null,
    cfg.stunShareOverride ?? null,
    cfg.useCustomShares ? cfg.customShares : null,
    cfg.slotExtra || null,
    tb,
    env.enemyDef,
    env.elemResMap?.[m.ch.eb] ?? 0,
    env.stunMultBase,
    env.stunShare ?? null,
    env.dazeThreshold,
    env.stunDurationBase,
    env.anomThresholdScale,
    env.disorderSec,
    env.miasmaFactor ?? 1,
    env.highAggro ? 1 : 0,
    env.potAwakening !== false ? 1 : 0,
    env.er2pcCountsInit !== false ? 1 : 0,
    env.stunPhysicsMode || "physics",
    env.stageBuffs || null,
    env.bossRoomMods || null,
    `${ctx?.bangboo?.id || "none"}:${ctx?.bangboo?.star ?? 0}`,
    Math.round((ctx?.effStunShare?.[m.ch.id] ?? 0) * 1e5),
    Math.round((ctx?.teamDazeBuff ?? 0) * 1e4),
    ctx?.freedomBluesElems ? [...ctx.freedomBluesElems].sort().join(",") : "",
    qs.cycleSec ?? 0,
    qs.stunShare ?? 0,
    qs.liveStunCov ?? 0,
    qs.nicoleCov ?? 0,
    qs.rinaCov ?? 0,
    qs.hormoneCov ?? 0,
    qs.slotStunCov?.[memberIdx] ?? 0,
    qs.hugoTotalizeRemSec ?? 0,
    ac.totalDisorderMult ?? 0,
    ac.frostbiteUptime ?? 0,
    ac.icefireUptime ?? 0,
    ac.shockSnapshot ? `${Math.round((ac.shockSnapshot.shockUptime ?? 0) * 1e3)}:${Math.round(ac.shockSnapshot.shockAtk ?? 0)}:${Math.round(ac.shockSnapshot.shockAp ?? 0)}` : "",
    charAnom ? `${Math.round((charAnom.dilutionMult ?? 1) * 1e4)}:${Math.round((charAnom.underlayEffRemSec ?? 7) * 100)}:${Math.round((charAnom.disorderScaleMult ?? 1) * 1e4)}:${Math.round((charAnom.abloomScaleMult ?? 1) * 1e4)}` : "",
    activeMembers.map((x) => `${x.ch.id}:${x.m}:${x.fourPc}`).join(",")
  ]);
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
  const b = Math.max(0, Math.min(45, Math.round(m.rolls ?? 28)));
  const cap = Math.max(4, Math.min(36, Math.round(m.subCap || 18)));
  const cacheKey = buildSubOptCacheKey(
    m, d4, d5, d6, b, cap, tb, env, ctx, memberIdx, rotWeight, activeMembers, estTeamRef, Boolean(selfMemberCtx)
  );
  const fourPcRef = DISC_SETS[m.fourPc];
  const twoPcRef = DISC_SETS[m.twoPc];
  const hit = SUB_OPT_CACHE.get(cacheKey);
  if (hit && hit.chRef === m.ch && hit.wRef === m.w && hit.fourPcRef === fourPcRef && hit.twoPcRef === twoPcRef) {
    // Refresh LRU order
    SUB_OPT_CACHE.delete(cacheKey);
    SUB_OPT_CACHE.set(cacheKey, hit);
    return hit.res;
  }

  const keys = getCandidateSubKeys(m.ch);
  const hasCrKey = keys.includes("CR");
  const hasCdKey = keys.includes("CD");

  const scoreAlloc = (sub: Record<string, number>) => {
    const r = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, sub, m.aa.active, tb, env, ctx, m.cfg, memberIdx, selfMemberCtx);
    const utilDelta = (calcMemberTeamBuffUtil(m, r.st, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef;
    return { r, comb: r.rawDmg * rotWeight + utilDelta };
  };

  const runFromSeed = (seed: Record<string, number>) => {
    const alloc: Record<string, number> = {};
    let used = 0;
    for (const [k, v] of Object.entries(seed)) {
      const clamped = Math.max(0, Math.min(cap, Math.min(b - used, Math.round(v || 0))));
      if (clamped > 0) {
        alloc[k] = clamped;
        used += clamped;
      }
    }

    let cur = scoreAlloc(alloc);
    for (let step = used; step < b; step++) {
      let bestK = keys[0];
      let bestPair = cur;
      let bestSc = -1e18;
      for (const k of keys) {
        if ((alloc[k] || 0) >= cap) continue;
        alloc[k] = (alloc[k] || 0) + 1;
        const cand = scoreAlloc(alloc);
        if (cand.comb > bestSc) {
          bestSc = cand.comb;
          bestK = k;
          bestPair = cand;
        }
        alloc[k] -= 1;
      }
      alloc[bestK] = (alloc[bestK] || 0) + 1;
      cur = bestPair;
    }

    // Pairwise 1-roll + 2-for-2 Crit synergy local swap polish (full budget bound, breaks immediately on convergence)
    const maxPolish = Math.max(18, b);
    for (let iter = 0; iter < maxPolish; iter++) {
      let improved = false;
      let bestFrom = "";
      let bestTo = "";
      let bestPair = cur;
      for (const a of keys) {
        if ((alloc[a] || 0) <= 0) continue;
        for (const to of keys) {
          if (to === a || (alloc[to] || 0) >= cap) continue;
          alloc[a] -= 1;
          alloc[to] = (alloc[to] || 0) + 1;
          const cand = scoreAlloc(alloc);
          if (cand.comb > bestPair.comb + 1e-6) {
            bestPair = cand;
            bestFrom = a;
            bestTo = to;
            improved = true;
          }
          alloc[to] -= 1;
          alloc[a] += 1;
        }
      }
      if (improved) {
        alloc[bestFrom] -= 1;
        alloc[bestTo] = (alloc[bestTo] || 0) + 1;
        cur = bestPair;
        continue;
      }

      // 2-for-2 synergy escape: swapping 2 non-crit rolls -> (+1 CR, +1 CD) simultaneously
      if (hasCrKey && hasCdKey && m.ch.wt !== "Armorer" && (alloc.CR || 0) < cap && (alloc.CD || 0) < cap) {
        let bestDoubleFrom = "";
        let bestDoublePair = cur;
        for (const a of keys) {
          if (a === "CR" || a === "CD" || (alloc[a] || 0) < 2) continue;
          alloc[a] -= 2;
          alloc.CR = (alloc.CR || 0) + 1;
          alloc.CD = (alloc.CD || 0) + 1;
          const cand = scoreAlloc(alloc);
          if (cand.comb > bestDoublePair.comb + 1e-6) {
            bestDoublePair = cand;
            bestDoubleFrom = a;
          }
          alloc.CR -= 1;
          alloc.CD -= 1;
          alloc[a] += 2;
        }
        if (bestDoubleFrom) {
          alloc[bestDoubleFrom] -= 2;
          alloc.CR = (alloc.CR || 0) + 1;
          alloc.CD = (alloc.CD || 0) + 1;
          cur = bestDoublePair;
          continue;
        }
      }
      break;
    }

    const cleaned = cleanZeroSubs(alloc);
    return scoreAlloc(cleaned);
  };

  let best = runFromSeed({});

  // Multi-start non-convex step-threshold & basin-escape seeds
  const extraSeeds: Array<Record<string, number>> = [];
  const cid = m.ch.id;
  const wt = m.ch.wt;

  // Basin escape for low-base-crit units where greedy starts in ATK%/HP% before Crit synergy kicks in
  if (hasCrKey && hasCdKey && wt !== "Armorer" && !m.ch.prof?.anom_split) {
    const curSub = best.r.st.sub || {};
    const critRolls = (curSub.CR || 0) + (curSub.CD || 0);
    if (critRolls < Math.min(b, 12)) {
      const crSeed = Math.min(cap, Math.floor(b * 0.45));
      const cdSeed = Math.min(cap, Math.floor(b * 0.45));
      extraSeeds.push({ CR: crSeed, CD: cdSeed });
    }
  }

  const needsBaseEval =
    ((m.fourPc === "山大王" || m.fourPc === "赤翼") && wt === "Stun") ||
    wt === "Armorer" ||
    cid === "1391" ||
    cid === "1321" ||
    cid === "1571" ||
    cid === "1481" ||
    cid === "1361" ||
    cid === "1451" ||
    cid === "1661" ||
    cid === "1341" ||
    m.w?.id === "14122";

  if (needsBaseEval) {
    const baseEval = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, {}, m.aa.active, tb, env, ctx, m.cfg, memberIdx, selfMemberCtx);
    const bst = baseEval.st;
    const lvScale = calcBaseStatLvMult(safeFiniteNum(m.cfg?.agentLv, 1, 60, 60));

    // King of the Summit / Bloodwing Nocturne 4pc >= 50% CR cliff
    if ((m.fourPc === "山大王" || m.fourPc === "赤翼") && wt === "Stun") {
      const crNow = bst.init_cr + (m.ch.prof?.self_cr || 0) + bst.eff.c_cr;
      if (crNow < 0.50) {
        const needCrRolls = Math.min(cap, Math.min(b, Math.ceil((0.50 - crNow) / 0.024)));
        if (needCrRolls > 0) extraSeeds.push({ CR: needCrRolls });
      }
    }

    // Ju Fufu (1391): 100-ATK discrete step function from 2800 to 3400 ATK (+5% team CD & +3.4 IMP per 100 ATK)
    if (cid === "1391") {
      const atkPerRoll = (m.ch.atk * lvScale + bst.eff.base_atk) * 0.03;
      if (atkPerRoll > 1 && bst.init_atk < 3400) {
        const maxAtkRolls = Math.min(cap, b);
        const maxReachAtk = bst.init_atk + atkPerRoll * maxAtkRolls;
        const topStep = Math.min(3400, Math.floor(maxReachAtk / 100) * 100);
        const triedSteps = new Set<number>();
        for (const stepTarget of [topStep, Math.min(3400, topStep - 200), 2800]) {
          if (stepTarget < 2800 || stepTarget <= bst.init_atk || triedSteps.has(stepTarget)) continue;
          triedSteps.add(stepTarget);
          const needAtk = Math.min(cap, Math.min(b, Math.ceil((stepTarget - bst.init_atk) / atkPerRoll)));
          if (needAtk > 0) extraSeeds.push({ "ATK%": needAtk });
        }
      }
    }

    // Evelyn (1321): 80% CR multiplicative proc cliff (*1.12)
    if (cid === "1321" && m.aa.active && baseEval.breakdown.c_cr < 0.80) {
      const needCr = Math.min(cap, Math.min(b, Math.ceil((0.80 - baseEval.breakdown.c_cr) / 0.024)));
      if (needCr > 0) extraSeeds.push({ CR: needCr });
    }

    // Norma (1571) / Dialyn (1481) / Trigger (1361): CR threshold conversions above 50% / 40%
    if (cid === "1571" || cid === "1481" || cid === "1361") {
      const thresh = cid === "1361" ? 0.40 : 0.50;
      const curCr = cid === "1361" ? (bst.init_cr + (m.ch.prof?.self_cr || 0) + bst.eff.c_cr) : bst.init_cr;
      if (curCr < thresh) {
        const needCr = Math.min(cap, Math.min(b, Math.ceil((thresh - curCr) / 0.024)));
        if (needCr > 0) extraSeeds.push({ CR: needCr });
      }
    }

    // Lucia (1451) / Robin (1661) / Zhao (1341): HP conversion caps
    if (cid === "1451" || cid === "1661" || cid === "1341") {
      const hpPerRoll = (m.ch.hp * lvScale) * 0.03;
      const hpTarget = cid === "1451" ? 24000 : cid === "1661" ? 26000 : 27000;
      if (hpPerRoll > 1 && bst.init_hp < hpTarget) {
        const needHp = Math.min(cap, Math.min(b, Math.ceil((hpTarget - bst.init_hp) / hpPerRoll)));
        if (needHp > 0) extraSeeds.push({ "HP%": needHp });
      }
    }

    // Armorer (1611/1601): Thorn 4pc 1800 DEF cliff + explicit 200% double-laceration seed
    if (wt === "Armorer") {
      const defPerRoll = (m.ch.def * lvScale + bst.eff.base_def) * 0.048;
      if (m.fourPc === "荆棘" && defPerRoll > 1 && bst.init_def < 1800) {
        const needDef = Math.min(cap, Math.min(b, Math.ceil((1800 - bst.init_def) / defPerRoll)));
        if (needDef > 0) extraSeeds.push({ "DEF%": needDef });
      }
      if ((best.r.breakdown?.c_cr || 0) < 1.995) {
        const gap200 = Math.max(0, 2.0 - baseEval.breakdown.c_cr);
        if (gap200 > 0.005) {
          const crRolls = Math.min(cap, Math.min(b, Math.ceil(gap200 / 0.024)));
          const remGap = Math.max(0, gap200 - crRolls * 0.024);
          const cdPerRoll = 0.048 * 0.35 * (bst.coreBuffScale ?? 1.0);
          const cdRolls = remGap > 0.001 && cdPerRoll > 0 ? Math.min(cap, Math.min(b - crRolls, Math.ceil(remGap / cdPerRoll))) : 0;
          if (crRolls > 0 || cdRolls > 0) extraSeeds.push({ CR: crRolls, ...(cdRolls > 0 ? { CD: cdRolls } : {}) });
        }
      }
    }

    // Timeweaver (14122): 375 AP disorder cliff
    if (m.w?.id === "14122" && (baseEval.breakdown.c_ap || 0) < 375) {
      const needAp = Math.min(cap, Math.min(b, Math.ceil((375 - (baseEval.breakdown.c_ap || 0)) / 9)));
      if (needAp > 0) extraSeeds.push({ AP: needAp });
    }
  }

  for (const sd of extraSeeds) {
    const seeded = runFromSeed(sd);
    if (seeded.comb > best.comb + 1e-6) best = seeded;
  }

  if (SUB_OPT_CACHE.size >= SUB_OPT_CACHE_MAX) {
    const firstKey = SUB_OPT_CACHE.keys().next().value;
    if (firstKey !== undefined) SUB_OPT_CACHE.delete(firstKey);
  }
  SUB_OPT_CACHE.set(cacheKey, { chRef: m.ch, wRef: m.w, fourPcRef, twoPcRef, res: best });
  return best;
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
    atk_flat: 0, atk_pct: 0, hp_pct: 0, def_flat: 0, def_pct: 0, sheer: 0,
    dmg: 0, dmg_chain: 0, dmg_aftershock: 0, cr: 0, cd: 0,
    def_shred: 0, def_ign_abloom: 0, def_ign_aftershock: 0, pen: 0, res_shred: 0,
    stun_mult: 0, stun_mult_alltime: 0,
    ap: 0, anom_dmg: 0, disorder_dmg: 0, buildup: 0, lac_dmg: 0, sharp_mult: 0,
    refringe_mult: 0, extra_mult: 1.0, phoenix_crit: null
  };
}

export function mergeBuffs(target, add) {
  target.atk_flat += add.atk_flat; target.atk_pct += add.atk_pct;
  target.hp_pct += add.hp_pct; target.def_flat += add.def_flat; target.def_pct += add.def_pct;
  target.sheer += add.sheer; target.dmg += add.dmg;
  target.dmg_chain += add.dmg_chain; target.dmg_aftershock += add.dmg_aftershock;
  target.cr += add.cr; target.cd += add.cd;
  target.def_shred += add.def_shred;
  target.def_ign_abloom = Math.max(target.def_ign_abloom, add.def_ign_abloom);
  target.def_ign_aftershock = Math.max(target.def_ign_aftershock, add.def_ign_aftershock);
  target.pen += add.pen; target.res_shred += add.res_shred;
  target.stun_mult += add.stun_mult; target.stun_mult_alltime += add.stun_mult_alltime;
  target.ap += add.ap; target.anom_dmg += add.anom_dmg; target.disorder_dmg += add.disorder_dmg;
  target.buildup += add.buildup; target.lac_dmg += add.lac_dmg; target.sharp_mult += (add.sharp_mult || 0);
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
  const impBuff = eff.c_imp_pct + (cid === "1161" && m.aa.active ? 0.20 : 0) + (cid === "1141" && potOn ? 0.15 : 0);
  const effImp = (st.init_imp + eff.c_imp_flat) * (1 + impBuff);
  let dazeAdd = st.d2a.daze_pct + st.d2b.daze_pct + st.f4.daze_pct + eff.daze_pct + (ctx.teamDazeBuff || 0);
  if (cid === "1361" && m.aa.active) {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) + eff.c_cr;
    if (crNow > 0.40) dazeAdd += Math.min(0.75, (crNow - 0.40) * 1.5) * 0.65;
  } else if (cid === "1251" && m.aa.active) {
    dazeAdd += 0.20 * 0.55;
  } else if (cid === "1391" && potOn) {
    dazeAdd += 0.25;
  } else if (cid === "1011" && m.aa.active) {
    dazeAdd += 0.08;
  }
  return (effImp / 165.0) * ((1 + dazeAdd) / 1.18) * (st.mods.daze_lv_mult || 1);
}

export function calcMemberTeamBuffUtil(m, st, activeMembers, ctx) {
  if (activeMembers.length <= 1) {
    return m.ch.wt === "Stun" ? (calcStunnerDazePower(m, st, ctx) - 1.0) * 0.25 : 0;
  }
  const cid = m.ch.id, wt = m.ch.wt, aa = m.aa.active, mods = st.mods, eff = st.eff;
  const potOn = ctx.potAwakening !== false;
  let u = 0;
  const hasRupMate = activeMembers.some((x, j) => j !== m.idx && x.ch.wt === "Rupture");
  const hasArmMate = activeMembers.some((x, j) => j !== m.idx && x.ch.wt === "Armorer");
  const hasIceFireMate = activeMembers.some((x, j) => j !== m.idx && (x.ch.eb === "Ice" || x.ch.eb === "Fire"));
  if (st.fourPc === "山大王" && wt === "Stun") {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) + eff.c_cr;
    if (crNow >= 0.50) u += 0.068 * m.uptime;
    else u += Math.max(0, crNow / 0.50) * 0.020 * m.uptime;
  } else if (st.fourPc === "赤翼" && wt === "Stun") {
    const crNow = st.init_cr + (m.ch.prof?.self_cr || 0) + eff.c_cr;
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
    u += (Math.min(1200, st.init_atk * 0.35) / 3600) * 0.90;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.055, Math.max(0, effEr - 1.5) * 0.045);
  } else if (cid === "1491") {
    u += (Math.min(1050, st.init_atk * 0.30) / 3600) * 0.90;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.052, Math.max(0, effEr - 1.5) * 0.042);
  } else if (cid === "1131") {
    u += (Math.min(1000, st.init_atk * 0.40) / 3600) * 0.85;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.040, Math.max(0, effEr - 1.4) * 0.032);
  } else if (cid === "1151") {
    u += (Math.min(600, st.init_atk * 0.258 + 104) / 3600) * 0.80;
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.040, Math.max(0, effEr - 1.4) * 0.032);
  } else if (cid === "1411") {
    u += (Math.min(1200, st.init_atk * 0.40) / 3600) * 0.95;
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
    const basePen = Math.min(0.30, st.init_pen * 0.25 + 0.12);
    u += Math.min(0.39, basePen * mods.tb_pen_mult) * 0.60;
    if (potOn) u += (Math.min(576, st.init_pen * 800) / 3600) * 0.5 + (hasArmMate ? (Math.min(468, st.init_pen * 650) / 3200) * 0.6 : 0);
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.035, Math.max(0, effEr - 1.4) * 0.028);
  } else if (cid === "1391") {
    const extraCd = st.init_atk >= 2800 ? Math.min(0.30, Math.floor((st.init_atk - 2800) / 100) * 0.05) : 0;
    u += extraCd * 0.48;
    if (potOn && st.init_atk >= 2800) {
      u += Math.min(20, Math.floor((st.init_atk - 2800) / 100) * 3.4) * 0.0012;
    }
  } else if (cid === "1161" && aa && hasIceFireMate) {
    const cImp = (st.init_imp + eff.c_imp_flat) * (1 + 0.20 + eff.c_imp_pct);
    u += Math.min(0.75, 0.25 + Math.max(0, cImp - 170) / 10 * 0.05) * mods.tb_lighter_elation_mult * 0.52;
  } else if (cid === "1621") {
    u += (hasArmMate ? Math.min(0.20, st.init_cr * 0.20) * 0.60 : Math.min(0.40, st.init_cr * 0.40) * 0.48);
    const effEr = (st.init_er + eff.c_er_flat) * (1 + eff.c_er_rate);
    u += Math.min(0.035, Math.max(0, effEr - 1.5) * 0.028);
  } else if (cid === "1581" && activeMembers.length >= 2) {
    if (aa) {
      const rate = ctx.anomCount >= 3 ? 0.40 : (ctx.anomCount === 2 ? 0.12 : 0.06);
      u += (Math.min(1600, st.init_atk * rate) / 3600) * 0.65;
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
    u += (atkBuff / 3600) * 0.65 * m.uptime;
  } else if (cid === "1521" && activeMembers.length >= 2) {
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

export function simulateTeamV2(slots, env, charMap = CHAR_MAP, wepMap = SC_WEPS, opts: any = {}) {
  const fastMode = !!opts.fastMode;
  const defaultRolls = env.rollBudget ?? 28;
  const notes = [];
  const activeMembers = [];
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
      subCap: sl.subRollCap !== undefined ? Number(sl.subRollCap) : (env.subRollCap || 18)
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
  const anomBars = new Set(activeMembers.map(m => m.ch.anomBar || m.ch.eb));
  const anomCount = activeMembers.filter(m => m.ch.wt === "Anomaly").length;
  const armorerCount = activeMembers.filter(m => m.ch.wt === "Armorer").length;
  const stunCount = activeMembers.filter(m => m.ch.wt === "Stun").length;
  const attackCount = activeMembers.filter(m => m.ch.wt === "Attack").length;
  const windCount = activeMembers.filter(m => m.ch.eb === "Wind").length;
  const nonWindCount = activeMembers.filter(m => m.ch.eb !== "Wind").length;
  const hasAtkOrRup = activeMembers.some(m => m.ch.wt === "Attack" || m.ch.wt === "Rupture");
  const teamHasVeil = activeMembers.some(m => m.ch.prof?.has_ether_veil);
  const teamHasPhoenix = activeMembers.some(m => m.ch.id === "1641");
  const teamHasJane = activeMembers.some(m => m.ch.id === "1261");
  const teamHasAnomCrit = teamHasPhoenix || teamHasJane || activeMembers.some(m => m.ch.id === "1501" && m.m >= 2);
  const elecAnomCov = activeMembers.some(m => m.ch.eb === "Electric" && m.ch.wt === "Anomaly")
    ? 1.0
    : (activeMembers.some(m => m.ch.eb === "Electric") ? 0.35 : 0);
  const fireAnomCov = activeMembers.some(m => m.ch.eb === "Fire" && m.ch.wt === "Anomaly")
    ? 1.0
    : (activeMembers.some(m => m.ch.eb === "Fire") ? 0.35 : 0);
  const velinaVortexOk = nonWindCount >= 1 && activeMembers.length >= 2;
  const teamHasContam = windCount >= 1 && nonWindCount >= 1;
  const canDisorder = anomBars.size >= 2;

  const mateHasVeil = {};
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

  // Evaluate 8-Dimension Swap-Cancel Engine (+ optional Timeline Coupling when team matches)
  const swapCfg = env.swapConfig || makeDefaultSwapConfig(env.swapMode || "standard");
  const tlCidsMatch = !env.timelineCids || env.timelineCids.length === 0 || env.timelineCids.join(",") === activeMembers.map(m => m.ch.id).join(",");
  const tlMatch = !fastMode && !!env.timelineCoupled && tlCidsMatch && !!(
    (Array.isArray(env.timelineBlocks) && env.timelineBlocks.length > 0) ||
    (env.timelineAnalysis && env.timelineAnalysis.active)
  );
  let qaSwap = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, tlMatch ? env.timelineAnalysis : null);

  const effStunShare: Record<string, number> = {};
  const hasStunExt = activeMembers.some(m => ["1161","1471"].includes(m.ch.id) || (m.aa.active && ["1511","1571","1621"].includes(m.ch.id)));
  const recomputeBaseStunShares = () => {
    activeMembers.forEach(m => {
      let baseS = m.ch.prof?.stun_share || 0.50;
      if (env.stunPhysicsMode === "physics" && qaSwap.realStunShare[m.ch.id] !== undefined) {
        baseS = qaSwap.realStunShare[m.ch.id];
      } else {
        if (stunCount === 0) baseS *= (m.ch.prof?.veil_vuln ? 1.0 : 0.76);
        else if (stunCount === 1) baseS = Math.min(0.85, baseS * 1.04 + (hasStunExt ? 0.06 : 0));
        else if (stunCount >= 2) baseS = Math.min(0.92, baseS * 1.12 + (hasStunExt ? 0.06 : 0));
      }
      effStunShare[m.ch.id] = baseS;
    });
  };
  recomputeBaseStunShares();

  const freedomBluesElems = new Set<string>();
  activeMembers.forEach(m => {
    const fp = m.cfg?.buildMode === "pieces"
      ? (m.cfg.pieces?.filter(p => p?.set === "自由").length >= 4 ? "自由" : m.fourPc)
      : m.fourPc;
    if (fp === "自由") freedomBluesElems.add(m.ch.eb);
  });

  const ctx: any = {
    qaSwap,
    bangboo,
    activeCount: activeMembers.length,
    teamElems, anomCount, armorerCount, stunCount, attackCount, windCount, nonWindCount,
    hasAtkOrRup, teamHasVeil, mateHasVeil, teamHasPhoenix, teamHasJane, teamHasAnomCrit,
    elecAnomCov, fireAnomCov,
    velinaVortexOk, teamHasContam, canDisorder, anomDurBonus, barDurExt, hasNangongPol,
    effStunShare, freedomBluesElems, teamDazeBuff: bangboo?.dazeBonus || 0,
    slotMvMult: Object.fromEntries(activeMembers.map(m => [m.ch.id, safeFiniteNum(m.cfg.mvMult, 0.2, 3.0, 1.0)])),
    potAwakening: env.potAwakening !== false,
    er2pcCountsInit: env.er2pcCountsInit !== false,
    anomCtx: null
  };

  activeMembers.forEach(m => {
    const weff = getWeaponEffects(m.ch, m.w, m.ref, ctx, m.cfg);
    ctx.teamDazeBuff += (weff.t_daze || 0) * m.uptime;
  });
  const baseTeamDazeBuff = ctx.teamDazeBuff;

  // Pass 1: Optimize/Evaluate each member's initial out-of-combat sheet for team-buff conversions
  const HYBRID_BUFF_CIDS = new Set(["1581", "1641", "1301", "1521"]);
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
    const dOpts = isLockedDisc ? [[m.cfg.d4], [m.cfg.d5], [m.cfg.d6]] : getDiscCandidates(m.ch);
    const subMode = resolveSubAllocMode(m.cfg);
    const useExactP1 = !fastMode && subMode === "optimal" && (
      m.ch.wt === "Support" || m.ch.wt === "Defense" || m.ch.wt === "Stun" || HYBRID_BUFF_CIDS.has(m.ch.id)
    );
    const allocs = subMode === "custom" && m.cfg.sub
      ? [m.cfg.sub]
      : (fastMode ? getSubAllocs(m.ch, m.rolls, m.subCap).slice(0, 4) : getSubAllocs(m.ch, m.rolls, m.subCap));
    let bestSt = null, bestScore = -1e18;
    for (const d4 of dOpts[0]) {
      for (const d5 of dOpts[1]) {
        for (const d6 of dOpts[2]) {
          const bdMatch = `${d4}/${d5}/${d6}` === m.ch.base_disc ? 0.0005 : 0;
          if (useExactP1) {
            const solved = optimizeSheetSubstatAlloc(m, d4, d5, d6, mods, activeMembers, ctx);
            const sc = solved.util + bdMatch;
            if (sc > bestScore) { bestScore = sc; bestSt = solved.st; }
          } else {
            for (const sub of allocs) {
              const st = evalMemberSheet(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, sub, mods, ctx, m.cfg);
              const util = calcMemberTeamBuffUtil(m, st, activeMembers, ctx);
              const sc = util + bdMatch;
              if (sc > bestScore) { bestScore = sc; bestSt = st; }
            }
          }
        }
      }
    }
    m.sheet = bestSt;
    m.baseBuffUtil = calcMemberTeamBuffUtil(m, bestSt, activeMembers, ctx);
  });

  // Live Timeline State-Machine Sync using Pass-1 equipped sheets (ER / IMP / AM / 4pc)!
  if (!fastMode && !opts.skipSoloBaseline && Array.isArray(env.timelineBlocks) && env.timelineBlocks.length > 0) {
    const cidsKey = activeMembers.map(m => m.ch.id).join(",");
    const tlKey = (env.timelineCids || []).join(",");
    if (cidsKey === tlKey) {
      const liveTl = analyzeTimeline(env.timelineBlocks, activeMembers, env, bangboo);
      env.timelineAnalysis = liveTl;
      if (tlMatch) {
        qaSwap = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, liveTl);
        ctx.qaSwap = qaSwap;
        recomputeBaseStunShares();
      }
    }
  } else if (tlMatch && Array.isArray(env.timelineBlocks) && env.timelineBlocks.length > 0) {
    const liveTl = analyzeTimeline(env.timelineBlocks, activeMembers, env, bangboo);
    qaSwap = evalSwapCancelEngine(activeMembers, swapCfg, env, bangboo, liveTl);
    ctx.qaSwap = qaSwap;
    recomputeBaseStunShares();
  }
  qaSwap.diagnostics.forEach(d => notes.push(d));

  const baseQaOutStunSec = qaSwap.outStunSec;
  const baseQaCycleSec = qaSwap.cycleSec;
  const baseQaCycleSpeedup = qaSwap.cycleSpeedup;
  const stunMembers = activeMembers.filter(m => m.ch.wt === "Stun");
  const autoWeights = getAutoRotationWeights(activeMembers);

  const recomputeSquadContext = (emitNotes: boolean) => {
    const ctxNotes: string[] = [];
    ctx.teamDazeBuff = baseTeamDazeBuff;
    qaSwap.outStunSec = baseQaOutStunSec;
    qaSwap.cycleSec = baseQaCycleSec;
    qaSwap.cycleSpeedup = baseQaCycleSpeedup;
    recomputeBaseStunShares();

    // Team Anomaly Physics: Snapshot Dilution, Underlay t_rem Disorder, 3.0s ICD & Secondary Debuffs
    const anomCtx = computeTeamAnomalyContext(activeMembers, env, qaSwap, freedomBluesElems, bangboo);
    ctx.anomCtx = anomCtx;
    if (emitNotes && !fastMode) {
      anomCtx.diagnostics.forEach(d => ctxNotes.push(d));
    }
    // Physical Flinch (畏缩): +7.5% Daze taken by enemy!
    ctx.teamDazeBuff += anomCtx.flinchUptime * 0.075;

    // Stunner Daze Power -> Stun Window Share shift + Cycle Speedup refinement!
    let dazeShift = 0;
    if (stunMembers.length > 0) {
      const avgDp = stunMembers.reduce((s, m) => s + calcStunnerDazePower(m, m.sheet, ctx), 0) / stunMembers.length;
      dazeShift = (avgDp - 1.0) * 0.10 + Math.min(0.08, qaSwap.parryCount * 0.012);
      // Daze power also refines out-of-stun duration (unless user locked exact timeline length)!
      if (qaSwap.mode !== "timeline_exact") {
        const newOutSec = Math.max(4.0, qaSwap.outStunSec / Math.max(0.65, avgDp));
        const deltaOut = qaSwap.outStunSec - newOutSec;
        qaSwap.outStunSec = newOutSec;
        qaSwap.cycleSec = Math.max(10.5, qaSwap.cycleSec - deltaOut * 0.65);
        qaSwap.cycleSpeedup = Math.max(0.65, Math.min(1.65, 20.0 / qaSwap.cycleSec));
      }
    } else {
      let nonStunDaze = ctx.teamDazeBuff;
      activeMembers.forEach(m => {
        nonStunDaze += (m.sheet.eff.daze_pct || 0) * 0.35 + (m.sheet.f4.daze_pct || 0) * 0.35;
      });
      dazeShift = nonStunDaze * 0.18 + Math.min(0.06, qaSwap.parryCount * 0.01);
    }

    activeMembers.forEach(m => {
      const cap = stunCount >= 2 ? 0.93 : (stunCount === 1 ? 0.88 : 0.75);
      effStunShare[m.ch.id] = Math.max(0.18, Math.min(cap, effStunShare[m.ch.id] + dazeShift));
    });

    // Squad Aura 4pc Sets (including custom 4pc team aura sets!)
    const squadSetBuff = { dmg: 0, cd: 0, atk_pct: 0, ap: 0, res_shred: 0, sharp_mult: 0 };
    const seenSquadSets = new Set();
    activeMembers.forEach(m => {
      const fp = m.fourPc;
      const ds = DISC_SETS[fp];
      if (!ds) return;
      const isTeamSet = ["月光","山大王","赤翼","静听","雪兔","原始","摇摆"].includes(fp) || !!(ds.customMods?.enabled && ds.customMods?.d4Team);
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
        const mlCov = qaSwap.mode === "timeline_exact" ? (qaSwap.moonlightCov ?? 1.0) : 1.0;
        squadSetBuff.dmg += 0.18 * mlCov * u;
      }
      else if (fp === "山大王") {
        const crNow = m.sheet.init_cr + (m.ch.prof?.self_cr || 0) + m.sheet.eff.c_cr;
        const kotsCd = crNow >= 0.50 ? 0.30 : 0.15;
        if (emitNotes && crNow < 0.50) ctxNotes.push(`[阈值未满] ${m.ch.n} 携带【山大王4】当前暴击 ${(crNow * 100).toFixed(1)}% < 50%，仅触发 +15% 暴伤（堆满50%暴击可得+30%）`);
        squadSetBuff.cd += kotsCd * u;
      }
      else if (fp === "赤翼") {
        const crNow = m.sheet.init_cr + (m.ch.prof?.self_cr || 0) + m.sheet.eff.c_cr;
        if (crNow >= 0.50) {
          squadSetBuff.sharp_mult += 0.08 * u;
        } else if (emitNotes) {
          ctxNotes.push(`[阈值未满] ${m.ch.n} 携带【赤翼夜曲4】当前暴击 ${(crNow * 100).toFixed(1)}% < 50%，未触发全队 +8% 锐化伤害（堆满50%暴击可触发）`);
        }
      }
      else if (fp === "静听") {
        squadSetBuff.dmg += qaSwap.astralDmg * u;
        if (emitNotes && activeMembers.length >= 2 && qaSwap.astralStacks < 2.2) {
          const hasArmorer = activeMembers.some(x => x.ch.wt === "Armorer");
          const altHint = m.ch.wt === "Stun"
            ? (hasArmorer ? "击破位建议改带【赤翼夜曲4(+8%独立锐化)】" : "击破位建议改带【山大王4(+30%暴伤)】或【摇摆爵士4(+15%)】")
            : m.ch.wt === "Support"
            ? "支援位建议改带【月光骑士颂4(+18%)】"
            : "建议改带【摇摆爵士4(+15%)】或【原始朋克4】";
          ctxNotes.push(`[叠层偏低] 当前队伍每轮真实快速支援约 ${qaSwap.totalQA.toFixed(1)} 次（招架支援不叠层），【静听嘉音4】受 15s 刷新限制平均仅维持 ${qaSwap.astralStacks.toFixed(1)}/3 层 (+${(qaSwap.astralDmg * 100).toFixed(1)}%)，${altHint}`);
        }
      }
      else if (fp === "雪兔") squadSetBuff.dmg += 0.18 * u;
      else if (fp === "原始") squadSetBuff.dmg += (activeMembers.some(x => x.ch.defAssist) ? 0.15 : 0.08) * Math.min(1.0, 0.45 + 0.55 * qaSwap.protoCov) * u;
      else if (fp === "摇摆") {
        const swCov = qaSwap.mode === "timeline_exact" ? (qaSwap.swingCov ?? 1.0) : 1.0;
        squadSetBuff.dmg += 0.15 * swCov * u;
      }
    });

    return { anomCtx, squadSetBuff, ctxNotes };
  };

  const runPass2 = (
    anomCtx: any,
    squadSetBuff: any,
    estTeamRefByIdx: number[],
    freezeBuild: boolean,
    emitNotes: boolean
  ) => {
    const passSlotResults: any[] = [];
    const passNotes: string[] = [];

    activeMembers.forEach((m, i) => {
      const tbOther = emptyTeamBuffs();
      const fbCov = qaSwap.frostbiteCovByCid?.[m.ch.id] ?? anomCtx.frostbiteUptime;
      tbOther.dmg += squadSetBuff.dmg + (bangboo?.teamDmg || 0);
      tbOther.cd += squadSetBuff.cd + fbCov * 0.10; // Ice / Frost Frostbite (霜寒): +10% CRIT DMG taken!
      tbOther.atk_pct += squadSetBuff.atk_pct;
      tbOther.atk_flat += bangboo?.teamAtkFlat || 0;
      tbOther.ap += squadSetBuff.ap + (bangboo?.teamAp || 0);
      tbOther.res_shred += squadSetBuff.res_shred;
      if (m.ch.wt === "Armorer") tbOther.sharp_mult += squadSetBuff.sharp_mult;
      if (m.ch.id !== "1091") {
        tbOther.buildup += anomCtx.icefireUptime * 0.20; // Miyabi Icefire (冰焰): +20% teammate Anomaly Buildup!
      }
      if (m.ch.wt === "Rupture") tbOther.sheer += bangboo?.teamSheer || 0;
      if (bangboo?.id === "b_sleepwalker" && m.ch.id === "1601") tbOther.extra_mult *= bangboo.sleepwalkerMult ?? 1.04;
      if (bangboo?.id === "b_pompom" && m.ch.campId === "18") tbOther.extra_mult *= bangboo.pompomMult ?? 1.015;

      // Merge teammate buffs ONLY; self-buff is evaluated dynamically from each candidate sheet inside evalSlotDamage!
      activeMembers.forEach(src => {
        if (src.idx === m.idx) return;
        mergeBuffs(tbOther, computePairBuff(src, m, ctx, emitNotes ? passNotes : []));
      });
      tbOther.extra_mult *= qaSwap.slotActionMult[i];

      const rotWeight = (m.cfg.weightMode === "manual" && m.cfg.weight !== undefined)
        ? Math.max(0, Math.min(2.5, Number(m.cfg.weight)))
        : (autoWeights[i] * qaSwap.weightMult[i]);
      const estTeamRef = estTeamRefByIdx[i] ?? (activeMembers.length >= 2 ? 62000 : 0);

      const bm = m.cfg.buildMode || "auto";
      let best = null;
      const discTop = [];

      if (bm === "pieces" || bm === "panel") {
        best = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.cfg.d4, m.cfg.d5, m.cfg.d6, m.cfg.sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
        discTop.push({
          disc: bm === "pieces" ? "6盘实体精调" : "局外面板直填",
          rawDmg: best.rawDmg, combScore: best.rawDmg * rotWeight, sub: best.st.sub, bd: best.breakdown
        });
      } else if (freezeBuild && m.sheet) {
        best = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, m.sheet.d4, m.sheet.d5, m.sheet.d6, m.sheet.sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
        discTop.push({
          disc: `${best.st.d4}/${best.st.d5}/${best.st.d6}`,
          rawDmg: best.rawDmg, combScore: best.rawDmg * rotWeight, sub: best.st.sub, bd: best.breakdown
        });
      } else {
        const isLockedDisc = m.cfg.discAuto === false && m.cfg.d4 && m.cfg.d5 && m.cfg.d6;
        const [d4Opts, d5Opts, d6Opts] = isLockedDisc ? [[m.cfg.d4], [m.cfg.d5], [m.cfg.d6]] : getDiscCandidates(m.ch);
        const subMode = resolveSubAllocMode(m.cfg);
        const useExactOpt = !fastMode && subMode === "optimal";
        const allocs = subMode === "custom" && m.cfg.sub
          ? [m.cfg.sub]
          : (fastMode || useExactOpt
              ? getSubAllocs(m.ch, m.rolls, m.subCap).slice(0, 5)
              : getSubAllocs(m.ch, m.rolls, m.subCap));

        let bestCombined = -1e18;
        const coarseDiscs: Array<{ d4: string; d5: string; d6: string; r: any; comb: number }> = [];
        for (const d4 of d4Opts) {
          for (const d5 of d5Opts) {
            for (const d6 of d6Opts) {
              let bestForDisc = null, bestForDiscComb = -1e18;
              for (const sub of allocs) {
                const r = evalSlotDamage(m.ch, m.m, m.w, m.ref, m.fourPc, m.twoPc, d4, d5, d6, sub, m.aa.active, tbOther, env, ctx, m.cfg, i, m);
                const utilDelta = (calcMemberTeamBuffUtil(m, r.st, activeMembers, ctx) - m.baseBuffUtil) * estTeamRef;
                const comb = r.rawDmg * rotWeight + utilDelta;
                if (comb > bestForDiscComb) { bestForDiscComb = comb; bestForDisc = r; }
                if (!useExactOpt && comb > bestCombined) { bestCombined = comb; best = r; }
              }
              if (useExactOpt) {
                coarseDiscs.push({ d4, d5, d6, r: bestForDisc, comb: bestForDiscComb });
              } else if (!fastMode) {
                discTop.push({ disc: `${d4}/${d5}/${d6}`, rawDmg: bestForDisc.rawDmg, combScore: bestForDiscComb, sub: bestForDisc.st.sub, bd: bestForDisc.breakdown });
              }
            }
          }
        }

        if (useExactOpt) {
          coarseDiscs.sort((a, b) => b.comb - a.comb);
          const leaderComb = coarseDiscs[0]?.comb || 0;
          for (let ci = 0; ci < coarseDiscs.length; ci++) {
            const item = coarseDiscs[ci];
            let finalR = item.r;
            let finalComb = item.comb;
            const shouldSolveExact =
              ci < 4 ||
              (ci < 7 && leaderComb > 0 && item.comb >= leaderComb * 0.96) ||
              `${item.d4}/${item.d5}/${item.d6}` === m.ch.base_disc;
            if (shouldSolveExact) {
              const solved = optimizeSubstatAllocForDisc(
                m, item.d4, item.d5, item.d6, tbOther, env, ctx, i, rotWeight, activeMembers, estTeamRef, m
              );
              if (solved.comb >= finalComb) {
                finalR = solved.r;
                finalComb = solved.comb;
              }
            }
            if (finalComb > bestCombined) {
              bestCombined = finalComb;
              best = finalR;
            }
            discTop.push({ disc: `${item.d4}/${item.d5}/${item.d6}`, rawDmg: finalR.rawDmg, combScore: finalComb, sub: finalR.st.sub, bd: finalR.breakdown });
          }
        }
        if (!fastMode) discTop.sort((a, b) => b.combScore - a.combScore);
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
        rotWeight, autoWeight: autoWeights[i] * qaSwap.weightMult[i],
        rawDmg: best.rawDmg, weightedDmg: best.rawDmg * rotWeight,
        bestDisc: bestDiscStr,
        bestSub: best.st.sub, bd: best.breakdown, st: best.st, tb: fullTb,
        discTop: discTop.slice(0, 6)
      });
    });

    // Cross-Teammate Dual-Armorer Coupling: Sunbringer (1601) records 40% (scaled by M2/M6) of ALL-squad Maim damage into 「烬痕 → 烬灭」!
    const sunSlot = passSlotResults.find((r) => r.ch.id === "1601");
    if (sunSlot && sunSlot.bd?.settlementTelemetry?.kind === "jinmie") {
      const maimMates = passSlotResults.filter((r) => r.ch.id !== "1601" && (r.bd?.subParts?.maim || 0) > 0);
      if (maimMates.length > 0) {
        const mateMaimWeighted = maimMates.reduce((s, r) => s + (r.bd.subParts.maim || 0) * r.rotWeight, 0);
        const recRate = Number(sunSlot.bd.settlementTelemetry.teammateMaimRecordRate) || 0.40;
        const crossJinmieWeighted = mateMaimWeighted * recRate;
        const crossJinmieRaw = crossJinmieWeighted / Math.max(0.20, sunSlot.rotWeight);
        if (crossJinmieRaw > 0) {
          sunSlot.bd.subParts.jinmie = (sunSlot.bd.subParts.jinmie || 0) + crossJinmieRaw;
          sunSlot.rawDmg += crossJinmieRaw;
          sunSlot.weightedDmg = sunSlot.rawDmg * sunSlot.rotWeight;
          const mateNames = maimMates.map((r) => r.ch.n).join("/");
          sunSlot.bd.settlementTelemetry.teammateJinmieDmg = crossJinmieRaw;
          sunSlot.bd.settlementTelemetry.teammateJinmieSource = mateNames;
          if (emitNotes && !fastMode) {
            passNotes.push(
              `[双锋御烬灭联动] 挽昼核心被动跨人记录队友【${mateNames}】的毁伤/痛击实伤 (${(recRate * 100).toFixed(0)}% 有效转化)，额外转化为烬灭真伤扣血 +${Math.round(crossJinmieWeighted).toLocaleString()} 加权输出`
            );
          }
        }
      }
    }

    return { slotResults: passSlotResults, passNotes };
  };

  const relDiff = (x: number, y: number) => Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
  const ATK_BUFF_CIDS = new Set(["1311", "1491", "1131", "1151", "1411", "1421", "1391", "1581"]);
  const HP_BUFF_CIDS = new Set(["1451", "1661", "1341"]);
  const ER_BUFF_CIDS = new Set(["1301", "1521"]);
  const CR_SQUAD_CIDS = new Set(["1621", "1361", "1481"]);
  const hasAntonSquad = activeMembers.some((x) => x.ch.id === "1111");

  // Check ONLY stats of member m that actually feed into teammates' buffs, stunner daze physics, or squad anomaly physics
  const squadRelevantStatsDrifted = (m: any, a: any, b: any) => {
    if (!a || !b) return true;
    const cid = m.ch.id;
    const wt = m.ch.wt;
    // Anomaly mastery changes elemental bar buildup for any agent
    if (relDiff(a.init_am || 0, b.init_am || 0) > 0.004) return true;
    // When an Anomaly agent (or Anton Shock-proc team) is on the squad, teammate ATK/AP affects snapshot dilution / Shock snapshot
    if ((anomCount >= 1 || hasAntonSquad) && (relDiff(a.init_atk || 0, b.init_atk || 0) > 0.004 || relDiff(a.init_ap || 0, b.init_ap || 0) > 0.004)) {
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

  // Fixed-point Pass 2 execution: guarantees Pass-1 team-buff sheets match Pass-2 final equipped builds (0% phantom drift)
  const initialEstTeamRef = activeMembers.map((m) => (activeMembers.length >= 2 ? 62000 : (m.ch.wt === "Stun" ? 8000 : 0)));
  let squadCtx = recomputeSquadContext(!fastMode);
  let passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, initialEstTeamRef, false, !fastMode);

  const anyDriftedAfterP2 = () =>
    activeMembers.some((m, i) => {
      if ((m.cfg.buildMode || "auto") !== "auto") return false;
      if (activeMembers.length === 1) {
        // In solo, only Stunners (dazeShift/山大王) can alter squadCtx when Pass-2 differs from Pass-1
        return m.ch.wt === "Stun" && squadRelevantStatsDrifted(m, m.sheet, passRes.slotResults[i]?.st);
      }
      return squadRelevantStatsDrifted(m, m.sheet, passRes.slotResults[i]?.st);
    });

  if (anyDriftedAfterP2()) {
    if (fastMode) {
      // Lightweight self-consistency resync in fastMode (only 1 eval per slot) to eliminate phantom buff inflation
      activeMembers.forEach((m, i) => {
        m.sheet = passRes.slotResults[i].st;
        m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
      });
      squadCtx = recomputeSquadContext(false);
      passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, initialEstTeamRef, true, false);
    } else if (activeMembers.length === 1) {
      // Solo Stunner (e.g. 山大王/Dialyn dazeShift): sync m.sheet once so self squadCtx is 100% self-consistent
      activeMembers[0].sheet = passRes.slotResults[0].st;
      const savedDiscTops = passRes.slotResults.map((r) => r.discTop);
      squadCtx = recomputeSquadContext(true);
      passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, initialEstTeamRef, true, true);
      if (savedDiscTops[0]?.length > 1) passRes.slotResults[0].discTop = savedDiscTops[0];
    } else {
      // Exact fixed-point convergence with true per-slot teammate weighted DPS as estTeamRef
      const evalFrozenTeam = (sheets: any[]) => {
        activeMembers.forEach((m, i) => {
          m.sheet = sheets[i];
          m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
        });
        const sc = recomputeSquadContext(false);
        const pr = runPass2(sc.anomCtx, sc.squadSetBuff, initialEstTeamRef, true, false);
        const wSum = pr.slotResults.reduce((acc, r) => acc + r.weightedDmg, 0);
        const score = env.metricMode === "dpr" ? wSum : (wSum * 20.0) / Math.max(8.0, qaSwap.cycleSec || 20.0);
        return { sheets, sc, pr, score };
      };

      const prevSheets = activeMembers.map((_, i) => passRes.slotResults[i].st);
      const prevEval = evalFrozenTeam(prevSheets);
      const curTotalW = prevEval.pr.slotResults.reduce((acc, r) => acc + r.weightedDmg, 0);
      const dynamicEstRef = prevEval.pr.slotResults.map((r) => Math.max(15000, curTotalW - r.weightedDmg));

      squadCtx = prevEval.sc;
      passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, dynamicEstRef, false, false);

      if (anyDriftedAfterP2()) {
        // Re-sync with newly converged sheets and keep whichever self-consistent build produces higher REAL team output
        const nextSheets = activeMembers.map((_, i) => passRes.slotResults[i].st);
        const nextEval = evalFrozenTeam(nextSheets);
        const winner = nextEval.score >= prevEval.score ? nextEval : prevEval;
        activeMembers.forEach((m, i) => {
          m.sheet = winner.sheets[i];
          m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
        });
        const savedDiscTops = passRes.slotResults.map((r) => r.discTop);
        squadCtx = recomputeSquadContext(true);
        passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, dynamicEstRef, true, true);
        passRes.slotResults.forEach((r, i) => {
          if (savedDiscTops[i]?.length > 1) r.discTop = savedDiscTops[i];
        });
      } else {
        // Converged cleanly: sync final sheets and emit diagnostics once
        activeMembers.forEach((m, i) => {
          m.sheet = passRes.slotResults[i].st;
          m.baseBuffUtil = calcMemberTeamBuffUtil(m, m.sheet, activeMembers, ctx);
        });
        const savedDiscTops = passRes.slotResults.map((r) => r.discTop);
        squadCtx = recomputeSquadContext(true);
        passRes = runPass2(squadCtx.anomCtx, squadCtx.squadSetBuff, dynamicEstRef, true, true);
        passRes.slotResults.forEach((r, i) => {
          if (savedDiscTops[i]?.length > 1) r.discTop = savedDiscTops[i];
        });
      }
    }
  }

  squadCtx.ctxNotes.forEach(d => notes.push(d));
  passRes.passNotes.forEach(d => notes.push(d));
  const slotResults = passRes.slotResults;

  // Bangboo direct chain/active damage contribution (scaled accurately relative to squad output)
  const safeTeamEnemyDef = safeFiniteNum(env.enemyDef, 50, 4000, 953);
  const bangbooDmg = (env.includeBangbooDmg !== false && bangboo && bangboo.chainMv > 0)
    ? bangboo.chainMv * 3.1 * (794.0 / (794.0 + safeTeamEnemyDef))
    : 0;

  const baseWeightedSum = slotResults.reduce((acc, r) => acc + r.weightedDmg, 0) + bangbooDmg;
  // Standard 20s cycle DPR vs Cycle-Compressed Real DPS!
  const cycleSec = Math.max(8.0, qaSwap.cycleSec || 20.0);
  const teamDpr = baseWeightedSum * 20.0;              // Single full rotation damage (~140w-240w)
  const teamActualDps = teamDpr / cycleSec;            // Real Damage Per Second = DPR / T_cycle!

  // Primary ranking metric selectable by user ("dps" includes cycle compression; "dpr" compares single-cycle total)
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
    qaSwap, ctx, notes: [...new Set(notes)]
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
  return env?.metricMode === "dpr" ? (sim.teamDpr || 0) : (sim.teamDps || 0);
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

export function optimizeTeamDiscsGlobal(
  slots,
  env,
  charMap = CHAR_MAP,
  wepMap = SC_WEPS,
  discSets = DISC_SETS
): GlobalDiscOptResult {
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

  const buildCandidateSlots = (fps: string[], tps: string[]) => {
    const cand = deepClone(workBase);
    for (let k = 0; k < activeIndices.length; k++) {
      const idx = activeIndices[k];
      const sl = cand[idx];
      const ch = activeChars[k];
      sl.fourPc = fps[k];
      if (sl.buildMode !== "panel") {
        sl.twoPc = pickNonCollidingTwoPc(ch, fps[k], tps[k], discSets);
      }
    }
    return cand;
  };

  // Helper: count changes vs starting sets for tie-breaking (prefer stability on near-ties)
  const countSetDiffs = (fps: string[], tps: string[]) => {
    let diff = 0;
    for (let k = 0; k < activeIndices.length; k++) {
      if (fps[k] !== origFourPcs[k]) diff += 1;
      if (origSlots[activeIndices[k]].buildMode !== "panel" && tps[k] !== origTwoPcs[k]) diff += 0.5;
    }
    return diff;
  };

  const countCanonicalMatch = (fps: string[], tps: string[]) => {
    let match = 0;
    for (let k = 0; k < activeIndices.length; k++) {
      if (fps[k] === activeChars[k].def4pc) match += 1;
      if (tps[k] === activeChars[k].def2pc) match += 0.5;
    }
    return match;
  };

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
      const cand = buildCandidateSlots(testFps, testTps);
      const r = simulateTeamV2(cand, env, charMap, wepMap, { fastMode: true, skipSoloBaseline: true });
      evaluatedCount++;
      scored.push({ fp, score: getMetricScore(r, env), isAura: isSquadAura4Pc(fp, discSets) || fp === "自由" });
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

    // Trim cleanly while preserving highest-scoring candidates
    const finalPool = scored.map((x) => x.fp).filter((fp) => pool.has(fp)).slice(0, isSupportLike ? 6 : 5);
    slot4Pools.push(finalPool.length > 0 ? finalPool : [origFourPcs[k]]);
  }

  // ========================================================================
  // PHASE 2: Exhaustive Joint Non-Colliding 4pc Search (fastMode)
  // ========================================================================
  const beam: Array<{ fps: string[]; tps: string[]; score: number }> = [];
  const BEAM_SIZE = 4;

  const enumerateJoint4Pc = (depth: number, curFps: string[]) => {
    if (depth === activeIndices.length) {
      if (hasSquadAuraCollision(curFps, activeChars, discSets)) return;
      const tps = activeChars.map((ch, j) => pickNonCollidingTwoPc(ch, curFps[j], origTwoPcs[j], discSets));
      const cand = buildCandidateSlots(curFps, tps);
      const r = simulateTeamV2(cand, env, charMap, wepMap, { fastMode: true, skipSoloBaseline: true });
      evaluatedCount++;
      const score = getMetricScore(r, env);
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
      const r = simulateTeamV2(buildCandidateSlots(origFourPcs, tps), env, charMap, wepMap, { fastMode: true, skipSoloBaseline: true });
      evaluatedCount++;
      beam.push({ fps: [...origFourPcs], tps, score: getMetricScore(r, env) });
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
    fastScore: number;
    top2PcBySlot: Array<Array<{ tp: string; score: number }>>;
  }> = [];

  for (const entry of topBeam) {
    const curTps = [...entry.tps];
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
          const r = simulateTeamV2(buildCandidateSlots(entry.fps, testTps), env, charMap, wepMap, { fastMode: true, skipSoloBaseline: true });
          evaluatedCount++;
          ranked2.push({ tp, score: getMetricScore(r, env) });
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

    refinedBeam.push({ fps: entry.fps, tps: curTps, fastScore: curScore, top2PcBySlot });
  }

  // ========================================================================
  // PHASE 3b: Full-Precision Exact 1-Roll Substat Verification (fastMode: false)
  // ========================================================================
  const exactCache = new Map<string, { sim: any; metric: number; slots: any[] }>();
  const evalExact = (fps: string[], tps: string[]) => {
    const key = `${fps.join(",")}__${tps.join(",")}`;
    const hit = exactCache.get(key);
    if (hit) return hit;
    const cand = buildCandidateSlots(fps, tps);
    const sim = simulateTeamV2(cand, env, charMap, wepMap, { skipSoloBaseline: true });
    evaluatedCount++;
    const rec = { sim, metric: getMetricScore(sim, env), slots: cand };
    exactCache.set(key, rec);
    return rec;
  };

  let bestExact: {
    fps: string[];
    tps: string[];
    sim: any;
    metric: number;
    slots: any[];
    top2PcBySlot: Array<Array<{ tp: string; score: number }>>;
  } | null = null;

  const isBetterCandidate = (
    candMetric: number,
    candFps: string[],
    candTps: string[],
    curMetric: number,
    curFps: string[],
    curTps: string[]
  ) => {
    const relTol = Math.max(1, curMetric) * 0.00015;
    if (candMetric > curMetric + relTol) return true;
    if (candMetric < curMetric - relTol) return false;
    const dCand = countSetDiffs(candFps, candTps);
    const dCur = countSetDiffs(curFps, curTps);
    if (dCand !== dCur) return dCand < dCur;
    return countCanonicalMatch(candFps, candTps) > countCanonicalMatch(curFps, curTps);
  };

  const exactBeamResults: Array<{
    fps: string[];
    tps: string[];
    sim: any;
    metric: number;
    slots: any[];
    top2PcBySlot: Array<Array<{ tp: string; score: number }>>;
  }> = [];

  for (const cand of refinedBeam) {
    const ex = evalExact(cand.fps, cand.tps);
    const rec = { ...ex, fps: [...cand.fps], tps: [...cand.tps], top2PcBySlot: cand.top2PcBySlot };
    exactBeamResults.push(rec);
    if (!bestExact || isBetterCandidate(ex.metric, cand.fps, cand.tps, bestExact.metric, bestExact.fps, bestExact.tps)) {
      bestExact = rec;
    }
  }

  // Fine-tune Top-4 2pc choices under exact 1-roll substats (up to 2 coordinate passes)
  // on the winning 4pc triple and any runner-up triple within 1.5%.
  exactBeamResults.sort((a, b) => b.metric - a.metric);
  const topMetricBeforeTune = bestExact ? bestExact.metric : 0;
  const tuneTargets = exactBeamResults
    .filter((rec, idx) => idx === 0 || (idx < 2 && topMetricBeforeTune > 0 && rec.metric >= topMetricBeforeTune * 0.985));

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
          const ex = evalExact(curRec.fps, testTps);
          if (isBetterCandidate(ex.metric, curRec.fps, testTps, curRec.metric, curRec.fps, curRec.tps)) {
            curRec = { ...curRec, ...ex, tps: testTps };
            improvedInPass = true;
          }
          if (bestExact && isBetterCandidate(ex.metric, curRec.fps, testTps, bestExact.metric, bestExact.fps, bestExact.tps)) {
            bestExact = { ...curRec, ...ex, tps: testTps };
          }
        }
      }
      if (!improvedInPass) break;
    }
  }

  // Monotonicity check: never regress vs starting configuration!
  const bestMetric = bestExact ? bestExact.metric : beforeMetric;
  const gainPct = beforeMetric > 0 ? bestMetric / beforeMetric - 1 : 0;
  const isStrictlyBetter = !!bestExact && bestMetric > beforeMetric * 1.0001;

  // Also check if original had a squad aura clash that was resolved at equal damage
  const origHadClash = hasSquadAuraCollision(origFourPcs, activeChars, discSets);
  const acceptNew = !!bestExact && (isStrictlyBetter || (origHadClash && bestMetric >= beforeMetric * 0.9999));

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
    const beforeFourPc = origFourPcs[k];
    const afterFourPc = afterSr?.fourPc || finalSlots[idx].fourPc || beforeFourPc;
    const beforeTwoPc = origTwoPcs[k];
    const afterTwoPc = afterSr?.twoPc || finalSlots[idx].twoPc || beforeTwoPc;
    const beforeDisc = beforeSr?.bestDisc || "";
    const afterDisc = afterSr?.bestDisc || "";
    const changed =
      beforeBuildMode !== afterBuildMode ||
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
    beforeMetric,
    afterMetric: finalMetric,
    beforeTeamDps: beforeSim.teamDps || 0,
    afterTeamDps: finalSim.teamDps || 0,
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
  return optimizeTeamDiscsGlobal(slots, env, charMap, wepMap, DISC_SETS).optimizedSlots;
}

export function rankWeaponsForSlot(slots, targetSlotIdx, env, charMap = CHAR_MAP, wepMap = SC_WEPS, aRankRef = 5) {
  const sl = slots[targetSlotIdx];
  if (!sl || !sl.cid || !charMap[sl.cid]) return [];
  const ch = charMap[sl.cid];
  const sameWt = Object.values(wepMap).filter(w => w.wt === ch.wt && w.r !== "B");
  const customWepIds = Object.keys(customDB.weps || {}).filter(id => wepMap[id]?.wt === ch.wt);
  const candIds = [...new Set([ch.sig, sl.wid, ...customWepIds, ...(ch.cands || []), ...sameWt.map(w => w.id)])].filter(id => wepMap[id]);

  const sigW = wepMap[ch.sig] || wepMap[candIds[0]];
  const sigRef = sigW?.r === "S" ? 1 : 5;
  const sigSlots = slots.map((s, idx) => idx === targetSlotIdx ? { ...s, wid: sigW.id, ref: sigRef } : s);
  const sigSim = simulateTeamV2(sigSlots, env, charMap, wepMap, { skipSoloBaseline: true });
  const sigSr = sigSim.slotResults.find(x => x.slotIdx === targetSlotIdx);
  const baseTeam = Math.max(1, sigSim.teamDps);
  const baseSelf = Math.max(1, sigSr ? sigSr.rawDmg : 1);

  const list = [];
  for (const wid of candIds.slice(0, 18)) {
    const w = wepMap[wid];
    const testRef = (wid === sl.wid && sl.ref) ? sl.ref : (w.r === "S" ? 1 : aRankRef);
    const tSlots = slots.map((s, idx) => idx === targetSlotIdx ? { ...s, wid, ref: testRef } : s);
    const r = simulateTeamV2(tSlots, env, charMap, wepMap, { skipSoloBaseline: true });
    const sr = r.slotResults.find(x => x.slotIdx === targetSlotIdx);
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
  const cur = simulateTeamV2(slots, env, charMap, wepMap);
  const cands = [];
  for (let i = 0; i < 3; i++) {
    const sl = slots[i];
    if (!sl || !sl.cid || !charMap[sl.cid]) continue;
    const ch = charMap[sl.cid];
    const sigW = wepMap[ch.sig];
    if (sl.wid !== ch.sig && sigW && sigW.r === "S") {
      const nextSlots = slots.map((s, idx) => idx === i ? { ...s, wid: ch.sig, ref: 1 } : s);
      const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
      const isZero = NON_LIM_S_WEPS.has(ch.sig);
      cands.push({
        slot: i + 1, who: ch.n, isZeroGold: isZero,
        badge: ch.id === "1551" ? "[主线0金]" : (isZero ? "[常驻0金]" : "[1限定金]"),
        action: `换上专武 R1【${sigW.n}】`,
        desc: "补齐专属音擎面板与团队/自身特效",
        gain: (r.teamDps / Math.max(1, cur.teamDps)) - 1,
        apply: { idx: i, patch: { wid: ch.sig, ref: 1 } }
      });
    } else if (includeRefinement && sl.wid && wepMap[sl.wid]?.r === "S" && (sl.ref || 1) < 5) {
      const nextRef = (sl.ref || 1) + 1;
      const nextSlots = slots.map((s, idx) => idx === i ? { ...s, ref: nextRef } : s);
      const r = simulateTeamV2(nextSlots, env, charMap, wepMap, { skipSoloBaseline: true });
      const isZero = NON_LIM_S_WEPS.has(sl.wid);
      cands.push({
        slot: i + 1, who: ch.n, isZeroGold: isZero,
        badge: isZero ? "[常驻精炼]" : "[1限定金]",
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
      const isPelFree = ch.id === "1551" && nextM <= 6;
      const isStd = NON_LIM_S_CHARS.has(ch.id) && ch.id !== "1551";
      const isZero = ch.r === "A" || isPelFree || isStd;
      cands.push({
        slot: i + 1, who: ch.n, isARank: ch.r === "A", isZeroGold: isZero,
        badge: isPelFree ? "[主线0金]" : (ch.r === "A" ? "[A级补星]" : (isStd ? "[常驻歪星]" : "[1限定金]")),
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
  let g = 0;
  for (const sl of slots) {
    if (!sl || !sl.cid || !charMap[sl.cid]) continue;
    const ch = charMap[sl.cid];
    if (ch.r === "S" && !NON_LIM_S_CHARS.has(ch.id)) g += 1 + (Number(sl.m) || 0);
    const w = sl.wid ? wepMap[sl.wid] : null;
    if (w && w.r === "S" && !NON_LIM_S_WEPS.has(w.id)) g += Math.max(1, Number(sl.ref) || 1);
  }
  return g;
}

export function findViableTeams(anchorCid, ownedSet, env, charMap = CHAR_MAP, wepMap = SC_WEPS, options: any = {}) {
  const requireAllAA = !!options.requireAllAA;
  const useF2PWeps = !!options.useF2PWeps;
  const maxSGold = options.maxSGold ?? 99;
  const limit = options.limit || 12;
  const F2P_WEP_BY_WT = { Attack: "13015", Anomaly: "13009", Rupture: "13019", Armorer: "13021", Stun: "13006", Support: "13115", Defense: "13010" };
  const syncedMap = options.syncedSlotsByCid || null;
  const makeSlot = cid => {
    if (syncedMap && syncedMap[cid]) {
      return { discAuto: false, aaMode: "auto", ...deepClone(syncedMap[cid]), cid };
    }
    const ch = charMap[cid], sigW = wepMap[ch.sig] || Object.values(wepMap)[0];
    let wid = sigW.id, ref = sigW.r === "S" ? 1 : 5;
    if (useF2PWeps && sigW.r === "S" && cid !== "1551") { wid = F2P_WEP_BY_WT[ch.wt] || wid; ref = 5; }
    return { cid, m: ch.r === "A" ? 6 : 0, wid, ref, discAuto: true, aaMode: "auto" };
  };
  const pool = Object.values(charMap).filter(c => !ownedSet || ownedSet.has(c.id));
  if (pool.length < 3) return [];
  const anchors = anchorCid && charMap[anchorCid] ? [charMap[anchorCid]]
    : pool.filter(c => ["Attack","Anomaly","Rupture","Armorer"].includes(c.wt)).slice(0, 12);
  const candidates = [];
  const seenKeys = new Set();
  for (const anc of anchors) {
    const partners = pool.filter(c => c.id !== anc.id);
    const scoredPartners = partners.map(p => {
      let sc = (p.r === "S" ? 12 : 7);
      if ((anc.aa?.roles || []).includes(p.wt)) sc += 20;
      if (anc.aa?.sameElem && p.eb === anc.eb) sc += 15;
      if (anc.aa?.sameCamp && p.campId === anc.campId) sc += 15;
      if ((p.aa?.roles || []).includes(anc.wt)) sc += 15;
      if (p.aa?.sameElem && p.eb === anc.eb) sc += 10;
      if (p.aa?.sameCamp && p.campId === anc.campId) sc += 10;
      if (p.id === "1311" || p.id === "1031") sc += 14;
      if (anc.wt === "Rupture" && (p.id === "1451" || p.id === "1421" || p.id === "1391")) sc += 30;
      if (anc.wt === "Armorer" && (p.id === "1661" || p.id === "1621" || p.id === "1571" || p.id === "1211" || p.id === "1101")) sc += 30;
      if (anc.wt === "Anomaly" && (p.wt === "Anomaly" || p.id === "1411" || p.id === "1511")) sc += 22;
      if (anc.id === "1431" && p.prof?.has_ether_veil) sc += 25;
      if (anc.id === "1631" && p.eb === "Wind") sc += 25;
      return { p, sc };
    }).sort((a, b) => b.sc - a.sc).slice(0, anchorCid ? 18 : 8);
    const pList = scoredPartners.map(x => x.p);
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
        const testSlots = ordered.map(x => makeSlot(x.id));
        if (testSlots[1]?.cid === "1311" && testSlots[2]?.cid && charMap[testSlots[2].cid]?.wt === "Support") {
          testSlots[1].fourPc = "静听";
          testSlots[2].fourPc = "月光";
        }
        const limGold = calcLimitedGold(testSlots, charMap, wepMap);
        if (limGold > maxSGold) continue;
        const res = simulateTeamV2(testSlots, env, charMap, wepMap, { fastMode: true });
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
 * Generates 6 concrete Drive Disc pieces from a character's optimal/current auto allocation
 */
export function buildDefaultSixPieces(ch, fourPcId, twoPcId, d4, d5, d6, totalSubRolls = {}) {
  const s4 = (!fourPcId || fourPcId === "默认") ? ch.def4pc : fourPcId;
  const s2 = (!twoPcId || twoPcId === "默认") ? ch.def2pc : twoPcId;
  const sets = s4 === "无"
    ? ["啄木", "啄木", s2, s2, "激素", "激素"]
    : [s4, s4, s4, s4, s2, s2];
  const mains = ["HP_FLAT", "ATK_FLAT", "DEF_FLAT", d4 || "CR", d5 || "ELEM", d6 || "ATK%"];
  const pcs = mains.map((mn, idx) => ({
    set: sets[idx],
    main: mn,
    subs: { CR: 0, CD: 0, "ATK%": 0, ATK_FLAT: 0, "HP%": 0, HP_FLAT: 0, "DEF%": 0, DEF_FLAT: 0, AP: 0, PEN: 0 }
  }));
  let cursor = 0;
  for (const [k, v] of Object.entries(totalSubRolls || {})) {
    let rem = Math.max(0, Math.round(Number(v) || 0));
    while (rem > 0) {
      pcs[cursor % 6].subs[k] = (pcs[cursor % 6].subs[k] || 0) + 1;
      cursor++;
      rem--;
    }
  }
  return pcs;
}


