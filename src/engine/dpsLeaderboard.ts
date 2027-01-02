// ============================================================================
// ZZZ v3.4 Gold-Cost & Limited-S DPS Leaderboard Engine (Gensri-Style)
// ============================================================================
// Evaluates curated meta + F2P / zero-limited-S squad archetypes across
// realistic investment tiers under the user's current Boss / Stage / Env
// configuration, applying exact ZZZ v1.4-v3.4 free/gifted S-rank exemptions.
// ============================================================================

import {
  BANGBOO_MAP,
  CHAR_MAP,
  NON_LIM_S_CHARS,
  NON_LIM_S_WEPS,
  PRESET_TEAMS,
  SC_WEPS,
  WEP_LIST,
  deepClone
} from "../data/store";
import {
  ANNIV_31_SELECTOR_POOL,
  PERMA_FREE_FULL_S_CHARS,
  type TeamGoldBreakdown,
  analyzeTeamGoldCost
} from "./goldCost";
import { deduplicateSquadAuraSets as deduplicateSquadAuraSetsShared } from "./formulas";
import { deduplicateSquadUniqueWeapons, getDefaultBangbooStar, simulateTeamV2 } from "./simulator";
import type { AgentDef, BangbooDef, EnvConfig, SlotConfig, WEngineDef } from "../types";

export const LEADERBOARD_GOLD_MIN = 0;
export const LEADERBOARD_GOLD_MAX = 36;

export type GoldBucketId = "all" | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7-8" | "9-12" | "13+";
export type GoldMatchMode = "exact" | "max";
export type LimitedSFilterMode = "all" | "with" | "without";
export type LeaderboardViewMode = "perCarry" | "allTeams";
export type LeaderboardSortBy = "dps" | "dpr" | "efficiency";

export interface LeaderboardFilter {
  goldMin?: number;
  goldMax?: number;
  goldBucket?: GoldBucketId;
  goldMode?: GoldMatchMode;
  limitedS: LimitedSFilterMode;
  viewMode: LeaderboardViewMode;
  roleFilter: string; // "ALL" | "Attack" | "Anomaly" | "Rupture" | "Armorer"
  elemFilter: string; // "ALL" | "Physical" | ...
  search: string;
  sortBy: LeaderboardSortBy;
}

export interface LeaderboardSlotBrief {
  cid: string;
  name: string;
  eb: string;
  wt: string;
  rank: string;
  m: number;
  wid: string;
  wepName: string;
  wepRank: string;
  ref: number;
  fourPc: string;
  twoPc: string;
  investLabel: string; // e.g. "0+1", "2+1", "6+5", "0+0"
  exemptTag: string | null; // short badge: "3.1自选" | "赠礼0影" | "主线满配" | "常驻S"
  countsAsLimitedS: boolean;
  slotGold: number;
}

export interface LeaderboardEntry {
  id: string;
  templateId: string;
  teamName: string;
  profileTag: string;
  cat: string;
  bangbooId: string;
  bangbooName: string;
  carryCid: string;
  carryName: string;
  carryEb: string;
  carryWt: string;
  carryWtZh: string;
  slots: SlotConfig[];
  slotBriefs: LeaderboardSlotBrief[];
  goldBreakdown: TeamGoldBreakdown;
  totalGold: number;
  hasLimitedS: boolean;
  limitedSAgentCount: number;
  teamActualDps: number;
  teamDpr: number;
  cycleSec: number;
  aaLitCount: number;
  activeCount: number;
  goldEfficiency: number; // DPS per gold (for 0 gold, equals full DPS for display; sorted separately/capped)
  searchHaystack: string;
}

export interface RankedLeaderboardRow {
  rank: number;
  tier: "T0" | "T0.5" | "T1" | "T2" | "T3";
  pctOfTop: number; // 0..100
  entry: LeaderboardEntry;
  altEntries: LeaderboardEntry[]; // populated in perCarry mode (other qualifying builds for same carry)
}

export interface LeaderboardComputeResult {
  entries: LeaderboardEntry[];
  totalSimulated: number;
  elapsedMs: number;
}

interface ArchetypeTemplate {
  id: string;
  name: string;
  cat: string;
  cids: [string, string, string];
  bangboo: string;
  fourPcs?: [string | null, string | null, string | null];
  isFlagship?: boolean;
  isF2PFocus?: boolean;
}

export const GOLD_BUCKETS: Array<{ id: GoldBucketId; label: string; min: number; max: number }> = [
  { id: "all", label: "全金数", min: 0, max: 99 },
  { id: "0", label: "0金", min: 0, max: 0 },
  { id: "1", label: "1金", min: 1, max: 1 },
  { id: "2", label: "2金", min: 2, max: 2 },
  { id: "3", label: "3金", min: 3, max: 3 },
  { id: "4", label: "4金", min: 4, max: 4 },
  { id: "5", label: "5金", min: 5, max: 5 },
  { id: "6", label: "6金", min: 6, max: 6 },
  { id: "7-8", label: "7~8金", min: 7, max: 8 },
  { id: "9-12", label: "9~12金", min: 9, max: 12 },
  { id: "13+", label: "13金+", min: 13, max: 99 }
];

// Additional curated archetypes beyond PRESET_TEAMS:
// Ensures comprehensive Zero-Limited-S (0金平民), Low-Gold (1~3金), and all S/A-rank Carry coverage.
const EXTRA_ARCHETYPES: ArchetypeTemplate[] = [
  // ---- Zero-Limited-S / F2P Flagships (0金零限S & 低金无限定S) ----
  { id: "f2p_pei_trig_rob", name: "【佩扳知】佩洛伊斯 + 「扳机」 + 知更鸟", cat: "零限平民·强攻", cids: ["1551", "1361", "1661"], bangboo: "b_snap", isF2PFocus: true },
  { id: "f2p_pei_trig_nic", name: "【佩扳妮】佩洛伊斯 + 「扳机」 + 妮可", cat: "零限平民·强攻", cids: ["1551", "1361", "1031"], bangboo: "b_resonaboo", isF2PFocus: true },
  { id: "f2p_pei_luc_rob", name: "【佩卢知】佩洛伊斯 + 卢西娅 + 知更鸟", cat: "零限平民·强攻", cids: ["1551", "1451", "1661"], bangboo: "b_resonaboo", isF2PFocus: true },
  { id: "f2p_pei_lyc_nic", name: "【佩狼妮】佩洛伊斯 + 莱卡恩 + 妮可", cat: "零限平民·强攻", cids: ["1551", "1141", "1031"], bangboo: "b_snap", isF2PFocus: true },
  { id: "f2p_hugo_lyc_zhao", name: "【雨狼照】雨果 + 莱卡恩 + 照", cat: "零限平民·强攻", cids: ["1291", "1141", "1341"], bangboo: "b_sharkboo", isF2PFocus: true },
  { id: "f2p_hugo_lyc_skk", name: "【雨狼苍】雨果 + 莱卡恩 + 苍角", cat: "零限平民·强攻", cids: ["1291", "1141", "1131"], bangboo: "b_sharkboo", isF2PFocus: true },
  { id: "f2p_sanby_pul_rob", name: "【安波知】零号·安比 + 波可娜 + 知更鸟", cat: "零限平民·强攻", cids: ["1381", "1351", "1661"], bangboo: "b_plugboo", isF2PFocus: true },
  { id: "f2p_sanby_nic_rob", name: "【安妮知】零号·安比 + 妮可 + 知更鸟", cat: "零限平民·强攻", cids: ["1381", "1031", "1661"], bangboo: "b_plugboo", isF2PFocus: true },
  { id: "f2p_haru_trig_rob", name: "【悠扳知】悠真 + 「扳机」 + 知更鸟", cat: "零限平民·强攻", cids: ["1201", "1361", "1661"], bangboo: "b_plugboo", isF2PFocus: true },
  { id: "f2p_haru_trig_rina", name: "【悠扳丽】悠真 + 「扳机」 + 丽娜", cat: "零限平民·强攻", cids: ["1201", "1361", "1211"], bangboo: "b_plugboo", isF2PFocus: true },
  { id: "f2p_haru_anby_nic", name: "【悠安妮】悠真 + 安比 + 妮可", cat: "零限平民·强攻", cids: ["1201", "1011", "1031"], bangboo: "b_plugboo", isF2PFocus: true },
  { id: "f2p_jane_grace_rob", name: "【简格知】简 + 格莉丝 + 知更鸟", cat: "零限平民·异常", cids: ["1261", "1181", "1661"], bangboo: "b_revolver", isF2PFocus: true },
  { id: "f2p_jane_seth_lucy", name: "【简赛露】简 + 赛斯 + 露西", cat: "零限平民·异常", cids: ["1261", "1271", "1151"], bangboo: "b_cui", isF2PFocus: true },
  { id: "f2p_jane_piper_lucy", name: "【简派露】简 + 派派 + 露西", cat: "零限平民·异常", cids: ["1261", "1281", "1151"], bangboo: "b_revolver", isF2PFocus: true },
  { id: "f2p_manato_pan_luc", name: "【真潘卢】真斗 + 潘引壶 + 卢西娅", cat: "零限平民·命破", cids: ["1441", "1421", "1451"], bangboo: "b_belion", isF2PFocus: true },
  { id: "f2p_manato_pul_luc", name: "【真波卢】真斗 + 波可娜 + 卢西娅", cat: "零限平民·命破", cids: ["1441", "1351", "1451"], bangboo: "b_belion", isF2PFocus: true },
  { id: "f2p_s11_trig_rob", name: "【11扳知】「11号」 + 「扳机」 + 知更鸟", cat: "零限平民·强攻", cids: ["1041", "1361", "1661"], bangboo: "b_rocketboo", isF2PFocus: true },
  { id: "f2p_s11_kol_lucy", name: "【11珂露】「11号」 + 珂蕾妲 + 露西", cat: "零限平民·强攻", cids: ["1041", "1101", "1151"], bangboo: "b_rocketboo", isF2PFocus: true },
  { id: "f2p_neko_trig_rob", name: "【猫扳知】猫又 + 「扳机」 + 知更鸟", cat: "零限平民·强攻", cids: ["1021", "1361", "1661"], bangboo: "b_amillion", isF2PFocus: true },
  { id: "f2p_neko_pul_nic", name: "【猫波妮】猫又 + 波可娜 + 妮可", cat: "零限平民·强攻", cids: ["1021", "1351", "1031"], bangboo: "b_amillion", isF2PFocus: true },
  { id: "f2p_piper_grace_lucy", name: "【派格露】派派 + 格莉丝 + 露西", cat: "零限平民·异常", cids: ["1281", "1181", "1151"], bangboo: "b_redmoccus", isF2PFocus: true },
  { id: "f2p_billy_pul_nic", name: "【比波妮】比利 + 波可娜 + 妮可", cat: "零限平民·强攻", cids: ["1081", "1351", "1031"], bangboo: "b_amillion", isF2PFocus: true },
  { id: "f2p_corin_lyc_rob", name: "【可狼知】可琳 + 莱卡恩 + 知更鸟", cat: "零限平民·强攻", cids: ["1061", "1141", "1661"], bangboo: "b_butler", isF2PFocus: true },
  { id: "f2p_anton_grace_rina", name: "【安格丽】安东 + 格莉丝 + 丽娜", cat: "零限平民·强攻", cids: ["1111", "1181", "1211"], bangboo: "b_plugboo", isF2PFocus: true },

  // ---- Low-Gold (1~2金) Entry Teams for Top Limited S Carries ----
  { id: "low_wz_kol_rob", name: "【挽珂知】挽昼 + 珂蕾妲 + 知更鸟", cat: "低金入门·锋御", cids: ["1601", "1101", "1661"], bangboo: "b_sleepwalker" },
  { id: "low_wz_trig_rob", name: "【挽扳知】挽昼 + 「扳机」 + 知更鸟", cat: "低金入门·锋御", cids: ["1601", "1361", "1661"], bangboo: "b_sleepwalker" },
  { id: "low_cla_kol_rob", name: "【克珂知】克拉蕾 + 珂蕾妲 + 知更鸟", cat: "低金入门·锋御", cids: ["1611", "1101", "1661"], bangboo: "b_plugboo" },
  { id: "low_miyabi_lyc_skk", name: "【雅狼苍】雅 + 莱卡恩 + 苍角", cat: "低金入门·异常", cids: ["1091", "1141", "1131"], bangboo: "b_sharkboo", isFlagship: true },
  { id: "low_miyabi_pip_lucy", name: "【雅派露】雅 + 派派 + 露西", cat: "低金入门·异常", cids: ["1091", "1281", "1151"], bangboo: "b_sharkboo" },
  { id: "low_yx_pan_luc", name: "【仪潘卢】仪玄 + 潘引壶 + 卢西娅", cat: "低金入门·命破", cids: ["1371", "1421", "1451"], bangboo: "b_belion" },
  { id: "low_ysg_trig_zhao", name: "【叶扳照】叶瞬光 + 「扳机」 + 照", cat: "低金入门·强攻", cids: ["1431", "1361", "1341"], bangboo: "b_belion" },
  { id: "low_rem_jane_rob", name: "【蕾简知】蕾米埃尔 + 简 + 知更鸟", cat: "低金入门·异常", cids: ["1581", "1261", "1661"], bangboo: "b_ariel" },
  { id: "low_kfk_grace_rob", name: "【卡格知】卡芙卡 + 格莉丝 + 知更鸟", cat: "低金入门·异常", cids: ["1651", "1181", "1661"], bangboo: "b_pompom" },
  { id: "low_kfk_jane_rob", name: "【卡简知】卡芙卡 + 简 + 知更鸟", cat: "低金入门·异常", cids: ["1651", "1261", "1661"], bangboo: "b_pompom" },
  { id: "low_sev_trig_rob", name: "【赛扳知】赛维里安 + 「扳机」 + 知更鸟", cat: "低金入门·强攻", cids: ["1631", "1361", "1661"], bangboo: "b_ultrajake" },
  { id: "low_sig_lyc_zhao", name: "【希狼照】希格莉德 + 莱卡恩 + 照", cat: "低金入门·强攻", cids: ["1591", "1141", "1341"], bangboo: "b_sharkboo" },
  { id: "low_sbilly_pan_luc", name: "【星潘卢】星徽·比利 + 潘引壶 + 卢西娅", cat: "低金入门·命破", cids: ["1531", "1421", "1451"], bangboo: "b_belion" },
  { id: "low_eve_kol_lucy", name: "【伊珂露】伊芙琳 + 珂蕾妲 + 露西", cat: "低金入门·强攻", cids: ["1321", "1101", "1151"], bangboo: "b_rocketboo" },
  { id: "low_zy_trig_nic", name: "【朱扳妮】朱鸢 + 「扳机」 + 妮可", cat: "低金入门·强攻", cids: ["1241", "1361", "1031"], bangboo: "b_resonaboo" },

  // ---- Additional Meta Carries Not in Default PRESET_TEAMS ----
  { id: "meta_ellen_lt_lyc", name: "【艾莱狼】艾莲 + 莱特 + 莱卡恩", cat: "强攻·冰系", cids: ["1191", "1161", "1141"], bangboo: "b_sharkboo" },
  { id: "meta_ellen_lyc_skk", name: "【艾狼苍】艾莲 + 莱卡恩 + 苍角", cat: "低金入门·强攻", cids: ["1191", "1141", "1131"], bangboo: "b_sharkboo" },
  { id: "meta_yanagi_viv_yz", name: "【柳薇柚】柳 + 薇薇安 + 柚叶", cat: "异常·极性紊乱", cids: ["1221", "1331", "1411"], bangboo: "b_gulliver", isFlagship: true },
  { id: "meta_yanagi_bur_yz", name: "【柳柏柚】柳 + 柏妮思 + 柚叶", cat: "异常·极性紊乱", cids: ["1221", "1171", "1411"], bangboo: "b_gulliver" },
  { id: "meta_yanagi_seth_rina", name: "【柳赛丽】柳 + 赛斯 + 丽娜", cat: "低金入门·异常", cids: ["1221", "1271", "1211"], bangboo: "b_plugboo" },
  { id: "meta_alice_viv_yz", name: "【爱薇柚】爱丽丝 + 薇薇安 + 柚叶", cat: "异常·极性紊乱", cids: ["1401", "1331", "1411"], bangboo: "b_revolver", isFlagship: true },
  { id: "meta_alice_jane_yz", name: "【爱简柚】爱丽丝 + 简 + 柚叶", cat: "异常·极性紊乱", cids: ["1401", "1261", "1411"], bangboo: "b_revolver" },
  { id: "meta_yidhari_dial_luc", name: "【伊琉卢】伊德海莉 + 琉音 + 卢西娅", cat: "命破公式", cids: ["1051", "1481", "1451"], bangboo: "b_sharkboo" },
  { id: "meta_yidhari_lyc_luc", name: "【伊狼卢】伊德海莉 + 莱卡恩 + 卢西娅", cat: "低金入门·命破", cids: ["1051", "1141", "1451"], bangboo: "b_sharkboo" },
  { id: "meta_banyue_jff_luc", name: "【般橘卢】般岳 + 橘福福 + 卢西娅", cat: "命破公式", cids: ["1471", "1391", "1451"], bangboo: "b_belion" },
  { id: "meta_banyue_pan_luc", name: "【般潘卢】般岳 + 潘引壶 + 卢西娅", cat: "低金入门·命破", cids: ["1471", "1421", "1451"], bangboo: "b_belion" },
  { id: "meta_jane_viv_yz", name: "【简薇柚】简 + 薇薇安 + 柚叶", cat: "异常·紊乱公式", cids: ["1261", "1331", "1411"], bangboo: "b_revolver" },
  { id: "meta_haru_qy_ast", name: "【悠青耀】悠真 + 青衣 + 耀嘉音", cat: "强攻·失衡爆发", cids: ["1201", "1251", "1311"], bangboo: "b_plugboo" },
  { id: "meta_sanby_trig_ast", name: "【安扳耀】零号·安比 + 「扳机」 + 耀嘉音", cat: "强攻·追击", cids: ["1381", "1361", "1311"], bangboo: "b_plugboo" },
  { id: "meta_s11_lt_ast", name: "【11莱耀】「11号」 + 莱特 + 耀嘉音", cat: "强攻·常驻主C", cids: ["1041", "1161", "1311"], bangboo: "b_rocketboo" }
];

function pickBestNonLimitedWeapon(ch: AgentDef, wepMap: Record<string, WEngineDef>): { wid: string; ref: number } {
  // 1) Permanent free full S (佩洛伊斯) -> own sig R5
  if (PERMA_FREE_FULL_S_CHARS.has(ch.id) && wepMap[ch.sig]) {
    return { wid: ch.sig, ref: 5 };
  }
  // 2) Standard S agents -> own standard S sig R1 (0 limited gold!)
  if (ch.r === "S" && NON_LIM_S_CHARS.has(ch.id) && wepMap[ch.sig] && NON_LIM_S_WEPS.has(ch.sig)) {
    return { wid: ch.sig, ref: 1 };
  }
  // 3) A-rank agents -> own A-rank sig R5
  if (ch.r === "A" && wepMap[ch.sig] && wepMap[ch.sig].r === "A") {
    return { wid: ch.sig, ref: 5 };
  }
  // 4) Specific defense/support scaling matches
  if (ch.id === "1661" && wepMap["13010"]) return { wid: "13010", ref: 5 }; // 知更鸟: 兔能环 (DEF+40%)
  if (ch.id === "1341" && wepMap["13007"]) return { wid: "13007", ref: 5 }; // 照: 正版变身器 (HP+25%)
  if (ch.id === "1071" && wepMap["13016"]) return { wid: "13016", ref: 5 }; // 凯撒: 光影刻刀 (Impact)

  // 5) Best accessible A-rank W-Engine by specialty (R5)
  const prefByWt: Record<string, string[]> = {
    Attack: ["13015", "13004", "13013", "13001"],
    Anomaly: ["13008", "13009", "13128", "13003"],
    Rupture: ["13019", "13144", "13014", "13012"],
    Armorer: ["13022", "13021", "13017"],
    Stun: ["13005", "13006", "13020", "13101"],
    Support: ["13115", "13103", "13113", "13002"],
    Defense: ["13010", "13007", "13112", "13142"]
  };
  const prefs = prefByWt[ch.wt] || [];
  for (const wid of prefs) {
    if (wepMap[wid]) return { wid, ref: 5 };
  }
  const anyA = WEP_LIST.find((w) => w.wt === ch.wt && w.r === "A");
  if (anyA) return { wid: anyA.id, ref: 5 };
  const anyStd = WEP_LIST.find((w) => w.wt === ch.wt && NON_LIM_S_WEPS.has(w.id));
  if (anyStd) return { wid: anyStd.id, ref: 1 };
  const sig = wepMap[ch.sig];
  return { wid: sig ? sig.id : WEP_LIST[0].id, ref: sig?.r === "S" ? 1 : 5 };
}

function pickSigWeapon(ch: AgentDef, wepMap: Record<string, WEngineDef>, ref = 1): { wid: string; ref: number } {
  if (PERMA_FREE_FULL_S_CHARS.has(ch.id) && wepMap[ch.sig]) {
    return { wid: ch.sig, ref: 5 };
  }
  if (wepMap[ch.sig]) {
    const w = wepMap[ch.sig];
    return { wid: w.id, ref: w.r === "S" ? ref : 5 };
  }
  return pickBestNonLimitedWeapon(ch, wepMap);
}

function createBenchmarkSlot(
  cid: string,
  m: number,
  wid: string,
  ref: number,
  fourPcOverride: string | null,
  charMap: Record<string, AgentDef>,
  rollBudget: number
): SlotConfig {
  const ch = charMap[cid];
  return {
    cid,
    m,
    wid,
    ref,
    fourPc: fourPcOverride || ch.def4pc || "啄木",
    twoPc: ch.def2pc || "折枝",
    buildMode: "auto",
    discAuto: true,
    d4: "CR",
    d5: "ELEM",
    d6: "ATK%",
    subAuto: true,
    subAllocMode: "optimal",
    rolls: rollBudget,
    subRollCap: 18,
    sub: { CR: 10, CD: 10, "ATK%": 8 },
    activePieceIdx: 0,
    pieces: null,
    panel: null,
    uptime: 1.0,
    fourPcUptime: 1.0,
    wepUptime: 1.0,
    allowCrossWep: false,
    agentLv: 60,
    wepLv: 60,
    skillLv: 12,
    coreLv: 6,
    aaMode: "auto",
    potOverride: "auto",
    weightMode: "auto",
    weight: 1.0,
    mvMult: 1.0,
    stunShareOverride: null,
    customSharesEnabled: false,
    customShares: null,
    customAnomSplitEnabled: false,
    customAnomSplit: null,
    slotExtra: {
      atk_pct: 0,
      atk_flat: 0,
      hp_pct: 0,
      def_pct: 0,
      sheer: 0,
      cr: 0,
      cd: 0,
      dmg: 0,
      def_shred: 0,
      pen: 0,
      res_shred: 0,
      ap: 0,
      anom_dmg: 0,
      lac_dmg: 0,
      final_mult: 0
    }
  };
}

function getTeamAnniv31Candidates(cids: string[]): string[] {
  const out: string[] = [];
  for (const cid of cids) {
    if (ANNIV_31_SELECTOR_POOL[cid] && !out.includes(cid)) out.push(cid);
  }
  return out;
}

function buildArchetypeTemplates(charMap: Record<string, AgentDef>): ArchetypeTemplate[] {
  const out: ArchetypeTemplate[] = [];
  const seenTrio = new Set<string>();

  // 1) All 31 curated PRESET_TEAMS first (marked flagship)
  PRESET_TEAMS.forEach((p, idx) => {
    if (!Array.isArray(p.slots) || p.slots.length < 3) return;
    const cids = p.slots.slice(0, 3).map((s) => s[0]) as [string, string, string];
    if (!cids.every((cid) => Boolean(charMap[cid]))) return;
    const trioKey = cids.join("-");
    if (seenTrio.has(trioKey)) return;
    seenTrio.add(trioKey);
    out.push({
      id: `preset_${idx}`,
      name: p.name,
      cat: p.cat || "主流配队",
      cids,
      bangboo: p.bangboo || "b_snap",
      fourPcs: [p.slots[0]?.[4] || null, p.slots[1]?.[4] || null, p.slots[2]?.[4] || null],
      isFlagship: true
    });
  });

  // 2) Additional zero-limited-S, low-gold, and missing-carry archetypes
  for (const tpl of EXTRA_ARCHETYPES) {
    if (!tpl.cids.every((cid) => Boolean(charMap[cid]))) continue;
    const trioKey = tpl.cids.join("-");
    if (seenTrio.has(trioKey)) continue;
    seenTrio.add(trioKey);
    out.push(tpl);
  }

  return out;
}

type LeaderboardSlotMode = "f2p" | "01" | "11" | "21" | "61" | "65";

interface BuildCandidateSpec {
  tpl: ArchetypeTemplate;
  trioKey: string;
  profileTag: string;
  slots: SlotConfig[];
}

function expandTemplateCandidates(
  tpl: ArchetypeTemplate,
  charMap: Record<string, AgentDef>,
  wepMap: Record<string, WEngineDef>,
  rollBudget: number
): BuildCandidateSpec[] {
  const chars = tpl.cids.map((cid) => charMap[cid]);
  const annivCids = getTeamAnniv31Candidates(tpl.cids);
  const carry = chars[0];
  const carryIsS = carry.r === "S";
  const carryIsFreeFull = PERMA_FREE_FULL_S_CHARS.has(carry.id);
  const carryIsStdS = NON_LIM_S_CHARS.has(carry.id) && !carryIsFreeFull;
  const trioKey = `${tpl.cids.join("-")}|${tpl.bangboo}`;

  // Precompute trio-invariant aura-deduplicated 4pc/2pc assignments ONCE per trio!
  const baseTemplateSlots = [0, 1, 2].map((i) => {
    const ch = chars[i];
    const w = pickBestNonLimitedWeapon(ch, wepMap);
    return createBenchmarkSlot(ch.id, ch.r === "A" ? 6 : 0, w.wid, w.ref, tpl.fourPcs?.[i] || null, charMap, rollBudget);
  });
  const dedupedBase = deduplicateSquadAuraSetsShared(baseTemplateSlots, charMap) as SlotConfig[];
  if (dedupedBase[1]?.cid === "1311" && dedupedBase[2]?.cid && charMap[dedupedBase[2].cid]?.wt === "Support") {
    dedupedBase[1].fourPc = "静听";
    if (dedupedBase[1].twoPc === "静听") dedupedBase[1].twoPc = "摇摆";
    dedupedBase[2].fourPc = "月光";
    if (dedupedBase[2].twoPc === "月光") dedupedBase[2].twoPc = "摇摆";
  }

  const makeSlotWithMode = (
    idx: number,
    mode: LeaderboardSlotMode,
    annivBeneficiaryCid: string | null
  ): SlotConfig => {
    const ch = chars[idx];
    const baseSl = dedupedBase[idx];
    if (ch.r === "A") {
      const w = pickBestNonLimitedWeapon(ch, wepMap);
      return { ...baseSl, m: 6, wid: w.wid, ref: w.ref };
    }
    if (PERMA_FREE_FULL_S_CHARS.has(ch.id)) {
      const w = pickSigWeapon(ch, wepMap, 5);
      return { ...baseSl, m: 6, wid: w.wid, ref: w.ref };
    }
    if (NON_LIM_S_CHARS.has(ch.id)) {
      const w = pickBestNonLimitedWeapon(ch, wepMap);
      const stdM = mode === "65" ? 6 : mode === "61" ? 2 : 0;
      const stdRef = mode === "65" ? 5 : 1;
      return { ...baseSl, m: stdM, wid: w.wid, ref: stdRef };
    }
    // 3.1 Anniversary 5-pick-1 beneficiary gets free 0+1 even in F2P mode!
    if (mode === "f2p") {
      if (annivBeneficiaryCid && ch.id === annivBeneficiaryCid) {
        const w = pickSigWeapon(ch, wepMap, 1);
        return { ...baseSl, m: 0, wid: w.wid, ref: w.ref };
      }
      const w = pickBestNonLimitedWeapon(ch, wepMap);
      return { ...baseSl, m: 0, wid: w.wid, ref: w.ref };
    }
    const mLv = mode === "01" ? 0 : mode === "11" ? 1 : mode === "21" ? 2 : 6;
    const refLv = mode === "65" ? 5 : 1;
    const w = pickSigWeapon(ch, wepMap, refLv);
    return { ...baseSl, m: mLv, wid: w.wid, ref: w.ref };
  };

  const specs: Array<{ tag: string; modes: [LeaderboardSlotMode, LeaderboardSlotMode, LeaderboardSlotMode] }> = [];
  const slot2IsGiveaway = chars[2].id === "1661" || chars[2].id === "1341" || chars[2].id === "1201";

  // 1) Low-gold F2P baseline (0+0替武, 3.1自选0+1, 佩洛伊斯6+5)
  specs.push({ tag: "低金替武", modes: ["f2p", "f2p", "f2p"] });

  // 2) Carry 0+1 + F2P teammates (classic 1~3 gold sweet spot)
  if (carryIsS && !carryIsFreeFull && !carryIsStdS) {
    specs.push({ tag: "主C 0+1", modes: ["01", "f2p", "f2p"] });
  }

  // 3) Carry 0+1 + Sub/Stun 0+1 + Giveaway Support 0+0 (iconic 4-gold meta e.g. 挽洛知 / 叶千照)
  if (slot2IsGiveaway && chars[1].r === "S" && !NON_LIM_S_CHARS.has(chars[1].id)) {
    specs.push({ tag: "双核 0+1 · 赠礼0+0", modes: ["01", "01", "f2p"] });
  }

  // 4) All 0+1 standard full-sig
  specs.push({ tag: "全队 0+1", modes: ["01", "01", "01"] });

  // 5) Carry vertical 2+1 with F2P teammates (competitive 3~5 gold vertical carry vs horizontal 0+1)
  if (carryIsS && !carryIsFreeFull && !carryIsStdS && !tpl.isF2PFocus) {
    specs.push({ tag: "主C 2+1 · 低金队", modes: ["21", "f2p", "f2p"] });
  }

  // 6) Carry 2+1 + Sub/Stun 0+1 + Giveaway Support 0+0 (iconic 6-gold meta)
  if (carryIsS && !carryIsFreeFull && !carryIsStdS && slot2IsGiveaway && chars[1].r === "S" && !NON_LIM_S_CHARS.has(chars[1].id)) {
    specs.push({ tag: "主C 2+1 · 赠礼0+0", modes: ["21", "01", "f2p"] });
  }

  // 7) Classic mid-gold 2+1 carry + 0+1 teammates (5~8 gold)
  if (carryIsS && !carryIsFreeFull && !carryIsStdS && !tpl.isF2PFocus) {
    specs.push({ tag: "主C 2+1 · 队0+1", modes: ["21", "01", "01"] });
  }

  // 8) Flagship high-gold tiers (6+1 + 0+1/2+1 & 6+5 ceiling)
  if (tpl.isFlagship && carryIsS && !carryIsFreeFull && !carryIsStdS) {
    specs.push({ tag: "高金 6+1 · 队0+1", modes: ["61", "01", "01"] });
    specs.push({ tag: "顶配 6+1 · 队2+1", modes: ["61", "21", "21"] });
    specs.push({ tag: "满配 6+5", modes: ["65", "65", "65"] });
  }

  const results: BuildCandidateSpec[] = [];
  for (const sp of specs) {
    // Per-beneficiary 3.1 Anniversary Selector expansion (#6 M1):
    // When 2+ eligible 3.1 characters are in "f2p" mode, expand one candidate per beneficiary
    // instead of naively picking cids[0], so the highest-ROI 0-gold 3.1 assignment always wins!
    const f2pAnnivEligible = annivCids.filter((cid) => {
      const sIdx = tpl.cids.indexOf(cid);
      return sIdx >= 0 && sp.modes[sIdx] === "f2p";
    });
    const beneficiaryChoices: Array<string | null> =
      f2pAnnivEligible.length >= 2
        ? f2pAnnivEligible
        : [f2pAnnivEligible[0] ?? annivCids[0] ?? null];

    for (const chosenBeneficiary of beneficiaryChoices) {
      const slots = deduplicateSquadUniqueWeapons(
        [0, 1, 2].map((i) => makeSlotWithMode(i, sp.modes[i], chosenBeneficiary)),
        charMap,
        wepMap
      );
      const tag =
        f2pAnnivEligible.length >= 2 && chosenBeneficiary && charMap[chosenBeneficiary]
          ? `${sp.tag}·选${charMap[chosenBeneficiary].n}`
          : sp.tag;
      results.push({ tpl, trioKey, profileTag: tag, slots });
    }
  }
  return results;
}

function getShortExemptTag(reason: string | null): string | null {
  if (!reason) return null;
  if (reason.includes("3.1")) return "3.1自选";
  if (reason.includes("主线")) return "主线满配";
  if (reason.includes("常驻")) return "常驻S";
  if (reason.includes("3.4")) return "赠礼0影";
  if (reason.includes("1.4") || reason.includes("2.5")) return "往期赠礼";
  return reason;
}

/**
 * Computes the complete DPS Leaderboard dataset under the active environment.
 * Safe to invoke inside the Web Worker or on main thread as fallback.
 */
export function computeDpsLeaderboard(
  env: EnvConfig,
  charMap: Record<string, AgentDef> = CHAR_MAP,
  wepMap: Record<string, WEngineDef> = SC_WEPS,
  bangbooMap: Record<string, BangbooDef> = BANGBOO_MAP
): LeaderboardComputeResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const templates = buildArchetypeTemplates(charMap);
  const rollBudget = Math.max(12, Math.min(42, Number(env?.rollBudget) || 28));

  // Build deduplicated candidate specs grouped by trioKey for warm cache locality & shared trio setup
  const seenBuildKeys = new Set<string>();
  const uniqueSpecs: BuildCandidateSpec[] = [];
  for (const tpl of templates) {
    const expanded = expandTemplateCandidates(tpl, charMap, wepMap, rollBudget);
    for (const spec of expanded) {
      const key = spec.slots.map((s) => `${s.cid}:${s.m}:${s.wid}:${s.ref}`).join("|");
      if (seenBuildKeys.has(key)) continue;
      seenBuildKeys.add(key);
      uniqueSpecs.push(spec);
    }
  }

  // Clone base env once; detach custom squad-specific timeline coupling so every squad uses its native rotation
  const baseEnv: EnvConfig = deepClone(env);
  baseEnv.timelineCoupled = false;
  delete baseEnv.timelineBlocks;
  delete baseEnv.timelineAnalysis;

  // Cache trio-invariant environment & Bangboo metadata across all 4-10 gold tiers of the same trio!
  interface TrioSharedSetup {
    bbId: string;
    bb: BangbooDef | undefined;
    teamEnv: EnvConfig;
    carry: AgentDef | undefined;
  }
  const trioSetupCache = new Map<string, TrioSharedSetup>();

  const entries: LeaderboardEntry[] = [];
  for (let idx = 0; idx < uniqueSpecs.length; idx++) {
    const spec = uniqueSpecs[idx];
    let trioSetup = trioSetupCache.get(spec.trioKey);
    if (!trioSetup) {
      const bbId = bangbooMap[spec.tpl.bangboo] ? spec.tpl.bangboo : "none";
      const bb = bangbooMap[bbId];
      const teamEnv: EnvConfig = {
        ...baseEnv,
        bangbooId: bbId,
        bangbooStar: bb ? getDefaultBangbooStar(bb) : 1
      };
      trioSetup = {
        bbId,
        bb,
        teamEnv,
        carry: charMap[spec.slots[0].cid]
      };
      trioSetupCache.set(spec.trioKey, trioSetup);
    }

    const { bbId, bb, teamEnv, carry } = trioSetup;
    if (!carry) continue;

    const sim = simulateTeamV2(spec.slots, teamEnv, charMap, wepMap, {
      fastMode: true,
      skipSoloBaseline: true
    });
    const goldBreakdown = analyzeTeamGoldCost(spec.slots, charMap, wepMap);

    const slotBriefs: LeaderboardSlotBrief[] = spec.slots.map((sl, si) => {
      const ch = charMap[sl.cid];
      const w = wepMap[sl.wid];
      const gd = goldBreakdown.slots[si];
      const isStdOrLimS = ch.r === "S";
      const investLabel = isStdOrLimS
        ? w?.r === "S"
          ? `${sl.m}+${sl.ref}`
          : `${sl.m}+0`
        : w?.r === "S"
          ? `M${sl.m}·S${sl.ref}`
          : `M${sl.m}`;
      return {
        cid: ch.id,
        name: ch.n,
        eb: ch.eb,
        wt: ch.wt,
        rank: ch.r,
        m: sl.m,
        wid: sl.wid,
        wepName: w?.n || "",
        wepRank: w?.r || "A",
        ref: sl.ref,
        fourPc: sl.fourPc,
        twoPc: sl.twoPc,
        investLabel,
        exemptTag: getShortExemptTag(gd?.exemptReason || null),
        countsAsLimitedS: Boolean(gd?.countsAsLimitedSAgent),
        slotGold: gd?.totalGold || 0
      };
    });

    const teamActualDps = Number(sim.teamActualDps) || 0;
    const teamDpr = Number(sim.teamDpr) || 0;
    const cycleSec = Number(sim.cycleSec) || 20;
    const goldEff = goldBreakdown.totalGold > 0 ? teamActualDps / goldBreakdown.totalGold : teamActualDps;

    const searchHaystack = [
      spec.tpl.name,
      spec.tpl.cat,
      spec.profileTag,
      carry.p,
      carry.eb,
      ...slotBriefs.map((b) => `${b.name} ${b.wepName} ${b.investLabel} ${b.exemptTag || ""}`)
    ]
      .join(" ")
      .toLowerCase();

    entries.push({
      id: `lb_${idx}_${spec.tpl.id}_${goldBreakdown.totalGold}g`,
      templateId: spec.tpl.id,
      teamName: spec.tpl.name,
      profileTag: spec.profileTag,
      cat: spec.tpl.cat,
      bangbooId: bbId,
      bangbooName: bb?.n || "无邦布",
      carryCid: carry.id,
      carryName: carry.n,
      carryEb: carry.eb,
      carryWt: carry.wt,
      carryWtZh: carry.p || carry.wt,
      slots: spec.slots,
      slotBriefs,
      goldBreakdown,
      totalGold: goldBreakdown.totalGold,
      hasLimitedS: goldBreakdown.hasLimitedS,
      limitedSAgentCount: goldBreakdown.limitedSAgentCount,
      teamActualDps,
      teamDpr,
      cycleSec,
      aaLitCount: Number(sim.aaLitCount) || 0,
      activeCount: Number(sim.activeCount) || 3,
      goldEfficiency: goldEff,
      searchHaystack
    });
  }

  const elapsedMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0).toFixed(1));
  return {
    entries,
    totalSimulated: entries.length,
    elapsedMs
  };
}

function parseOptionalGold(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return Number.NaN;
  return Number(raw);
}

export function normalizeGoldRange(minRaw?: number, maxRaw?: number): { min: number; max: number } {
  const rawMin = parseOptionalGold(minRaw);
  const rawMax = parseOptionalGold(maxRaw);
  const min = Number.isFinite(rawMin)
    ? Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX, Math.round(rawMin)))
    : LEADERBOARD_GOLD_MIN;
  const max = Number.isFinite(rawMax)
    ? Math.max(LEADERBOARD_GOLD_MIN, Math.min(LEADERBOARD_GOLD_MAX, Math.round(rawMax)))
    : LEADERBOARD_GOLD_MAX;
  return min <= max ? { min, max } : { min: max, max: min };
}

export function matchesGoldRange(totalGold: number, minGold?: number, maxGold?: number): boolean {
  if (!Number.isFinite(totalGold) || totalGold < 0) return false;
  const { min, max } = normalizeGoldRange(minGold, maxGold);
  if (min <= LEADERBOARD_GOLD_MIN && max >= LEADERBOARD_GOLD_MAX) return true;
  if (max >= LEADERBOARD_GOLD_MAX) return totalGold >= min;
  return totalGold >= min && totalGold <= max;
}

export function bucketToGoldRange(bucketId?: GoldBucketId, mode: GoldMatchMode = "exact"): { min: number; max: number } {
  if (!bucketId || bucketId === "all") {
    return { min: LEADERBOARD_GOLD_MIN, max: LEADERBOARD_GOLD_MAX };
  }
  const b = GOLD_BUCKETS.find((x) => x.id === bucketId);
  if (!b) return { min: LEADERBOARD_GOLD_MIN, max: LEADERBOARD_GOLD_MAX };
  const clampedMax = Math.min(LEADERBOARD_GOLD_MAX, b.max);
  if (mode === "max") {
    return { min: LEADERBOARD_GOLD_MIN, max: clampedMax };
  }
  return { min: Math.max(LEADERBOARD_GOLD_MIN, b.min), max: clampedMax };
}

export function matchesGoldBucket(totalGold: number, bucketId: GoldBucketId, mode: GoldMatchMode): boolean {
  if (!Number.isFinite(totalGold) || totalGold < 0) return false;
  if (bucketId === "all") return true;
  const b = GOLD_BUCKETS.find((x) => x.id === bucketId);
  if (!b) return true;
  if (b.id === "13+") {
    return mode === "max" ? true : totalGold >= b.min;
  }
  if (mode === "max") {
    return totalGold <= b.max;
  }
  return totalGold >= b.min && totalGold <= b.max;
}

function matchesFilterGold(totalGold: number, filter: LeaderboardFilter): boolean {
  if (Number.isFinite(filter.goldMin) || Number.isFinite(filter.goldMax)) {
    return matchesGoldRange(totalGold, filter.goldMin, filter.goldMax);
  }
  return matchesGoldBucket(totalGold, filter.goldBucket ?? "all", filter.goldMode ?? "exact");
}

export function getEntrySortMetric(entry: LeaderboardEntry, sortBy: LeaderboardSortBy): number {
  const raw =
    sortBy === "dpr"
      ? entry.teamDpr
      : sortBy === "efficiency"
      ? entry.goldEfficiency
      : entry.teamActualDps;
  return Number.isFinite(raw) ? raw : 0;
}

function compareLeaderboardEntries(
  a: LeaderboardEntry,
  b: LeaderboardEntry,
  sortBy: LeaderboardSortBy
): number {
  const va = getEntrySortMetric(a, sortBy);
  const vb = getEntrySortMetric(b, sortBy);
  if (vb !== va) return vb - va;
  if (a.totalGold !== b.totalGold) return a.totalGold - b.totalGold;
  const da = Number.isFinite(a.teamActualDps) ? a.teamActualDps : 0;
  const db = Number.isFinite(b.teamActualDps) ? b.teamActualDps : 0;
  if (db !== da) return db - da;
  return a.id.localeCompare(b.id);
}

function passesNonGoldFilters(entry: LeaderboardEntry, filter: LeaderboardFilter): boolean {
  if (filter.limitedS === "with" && !entry.hasLimitedS) return false;
  if (filter.limitedS === "without" && entry.hasLimitedS) return false;
  if (filter.roleFilter && filter.roleFilter !== "ALL" && entry.carryWt !== filter.roleFilter) return false;
  if (filter.elemFilter && filter.elemFilter !== "ALL" && entry.carryEb !== filter.elemFilter) return false;
  const q = (filter.search || "").trim().toLowerCase();
  if (q) {
    const terms = q.split(/\s+/).filter(Boolean);
    for (const term of terms) {
      if (!entry.searchHaystack.includes(term)) return false;
    }
  }
  return true;
}

function classifyTier(pctOfTop: number): "T0" | "T0.5" | "T1" | "T2" | "T3" {
  if (pctOfTop >= 90) return "T0";
  if (pctOfTop >= 78) return "T0.5";
  if (pctOfTop >= 65) return "T1";
  if (pctOfTop >= 52) return "T2";
  return "T3";
}

/**
 * Pure instant filtering, per-carry deduplication, and ranking over pre-simulated entries.
 */
export function filterAndRankLeaderboard(
  entries: LeaderboardEntry[],
  filter: LeaderboardFilter
): RankedLeaderboardRow[] {
  const matched = entries.filter(
    (e) => passesNonGoldFilters(e, filter) && matchesFilterGold(e.totalGold, filter)
  );
  if (matched.length === 0) return [];

  matched.sort((a, b) => compareLeaderboardEntries(a, b, filter.sortBy));

  if (filter.viewMode === "perCarry") {
    const byCarry = new Map<string, LeaderboardEntry[]>();
    for (const e of matched) {
      const list = byCarry.get(e.carryCid);
      if (list) list.push(e);
      else byCarry.set(e.carryCid, [e]);
    }
    const carryBest: Array<{ best: LeaderboardEntry; alts: LeaderboardEntry[] }> = [];
    for (const list of byCarry.values()) {
      carryBest.push({ best: list[0], alts: list.slice(1, 7) });
    }
    carryBest.sort((a, b) => compareLeaderboardEntries(a.best, b.best, filter.sortBy));
    const rawTop = getEntrySortMetric(carryBest[0].best, filter.sortBy);
    const topVal = rawTop > 0 ? rawTop : 1;
    return carryBest.map((item, idx) => {
      const pct = rawTop > 0 ? (getEntrySortMetric(item.best, filter.sortBy) / topVal) * 100 : 0;
      return {
        rank: idx + 1,
        tier: classifyTier(pct),
        pctOfTop: pct,
        entry: item.best,
        altEntries: item.alts
      };
    });
  }

  const rawTop = getEntrySortMetric(matched[0], filter.sortBy);
  const topVal = rawTop > 0 ? rawTop : 1;
  return matched.map((entry, idx) => {
    const pct = rawTop > 0 ? (getEntrySortMetric(entry, filter.sortBy) / topVal) * 100 : 0;
    return {
      rank: idx + 1,
      tier: classifyTier(pct),
      pctOfTop: pct,
      entry,
      altEntries: []
    };
  });
}

function getExactGoldBucketIdx(totalGold: number): number {
  if (!Number.isFinite(totalGold) || totalGold < 0) return -1;
  const g = Math.round(totalGold);
  if (g <= 6) return g + 1; // 1..7 ("0".."6")
  if (g <= 8) return 8;     // "7-8"
  if (g <= 12) return 9;    // "9-12"
  return 10;                // "13+"
}

/**
 * Counts how many ranked rows exist in each Gold Bucket under the current non-gold filters & viewMode.
 * Single-pass O(N) over `entries` with zero nested array filters.
 */
export function computeGoldBucketCounts(
  entries: LeaderboardEntry[],
  filter: LeaderboardFilter
): Record<GoldBucketId, number> {
  const counts = {} as Record<GoldBucketId, number>;
  for (const b of GOLD_BUCKETS) counts[b.id] = 0;

  if (filter.viewMode === "perCarry") {
    const carryMask = new Map<string, number>();
    const carryMinIdx = new Map<string, number>();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!passesNonGoldFilters(e, filter)) continue;
      const bIdx = getExactGoldBucketIdx(e.totalGold);
      if (bIdx < 1) continue;
      const prevMask = carryMask.get(e.carryCid) || 0;
      carryMask.set(e.carryCid, prevMask | (1 << bIdx));
      const prevMin = carryMinIdx.get(e.carryCid);
      if (prevMin === undefined || bIdx < prevMin) carryMinIdx.set(e.carryCid, bIdx);
    }
    counts.all = carryMask.size;
    if (filter.goldMode === "max") {
      const starts = new Int32Array(GOLD_BUCKETS.length + 1);
      for (const minIdx of carryMinIdx.values()) {
        starts[minIdx]++;
      }
      let running = 0;
      for (let i = 1; i < GOLD_BUCKETS.length; i++) {
        running += starts[i];
        counts[GOLD_BUCKETS[i].id] = running;
      }
    } else {
      for (const mask of carryMask.values()) {
        for (let i = 1; i < GOLD_BUCKETS.length; i++) {
          if (mask & (1 << i)) counts[GOLD_BUCKETS[i].id]++;
        }
      }
    }
    return counts;
  }

  // viewMode === "allTeams"
  const exactCounts = new Int32Array(GOLD_BUCKETS.length);
  let totalAll = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!passesNonGoldFilters(e, filter)) continue;
    const bIdx = getExactGoldBucketIdx(e.totalGold);
    if (bIdx < 1) continue;
    totalAll++;
    exactCounts[bIdx]++;
  }
  counts.all = totalAll;
  if (filter.goldMode === "max") {
    let running = 0;
    for (let i = 1; i < GOLD_BUCKETS.length; i++) {
      running += exactCounts[i];
      counts[GOLD_BUCKETS[i].id] = running;
    }
  } else {
    for (let i = 1; i < GOLD_BUCKETS.length; i++) {
      counts[GOLD_BUCKETS[i].id] = exactCounts[i];
    }
  }
  return counts;
}

