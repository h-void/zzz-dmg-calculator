// ============================================================================
// ZZZ v3.4 Multi-Team Endgame Roster & Gear Assignment Solver (F1)
// ============================================================================
// Solves mutually exclusive 3-room / 4-room Deadly Assault & Shiyu Defense
// team assignment (disjoint agents, disjoint Bangboos, global single v3.1
// anniversary exemption, automatic DA 3-pick-1 stage buff selection) plus
// optional Phase-3 multi-team non-overlapping Drive Disc allocation.
//
// Engineering guardrails:
//   - 0 DOM dependencies, 0 runtime external dependencies
//   - Strict TypeScript clean (`tsc --noEmit --strict` = 0 errors)
//   - Cooperative async yielding (`yieldFn` + `shouldCancel` + `onProgress`)
// ============================================================================

import {
  BANGBOOS,
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  PRESET_TEAMS,
  SC_WEPS,
  STAGE_BUFFS,
  WEP_LIST,
  deepClone
} from "../data/store";
import {
  ENDGAME_BOSS_PRESETS,
  type EndgameBossPreset,
  type EndgameEstimate,
  type EndgameSquadMeta,
  buildEndgameSquadMeta,
  buildEnvPatchForEndgamePreset,
  estimateEndgamePerformance
} from "./endgameBenchmarks";
import { SQUAD_AURA_4PC_SETS, deduplicateSquadAuraSets } from "./formulas";
import { ANNIV_31_SELECTOR_POOL, type TeamGoldBreakdown, analyzeTeamGoldCost } from "./goldCost";
import {
  buildCompiledSlotKernel,
  deduplicateSquadUniqueWeapons,
  evalSlotDamage,
  getCandidateSubKeys,
  getDefaultBangbooStar,
  pickBestF2PWeaponForAgent,
  resolveScaledBangboo,
  simulateTeamV2
} from "./simulator";
import {
  type EvalSubState,
  SUB_KEY_INDEX,
  evalCompiledKernelVec,
  optimizeDiscPoolExact
} from "./substatOptimizer";
import { getEffectiveSubWeightsForAgent } from "../enka/mappings";
import type {
  AgentDef,
  BangbooDef,
  DiscPiece,
  DiscSetDef,
  DiscSubKey,
  EnvConfig,
  SlotConfig,
  StageBuffDef,
  WEngineDef
} from "../types";

export type MultiTeamObjective = "max_total" | "max_min" | "threshold_clear";

export interface RoomConstraint {
  /** Agent CIDs that MUST be deployed in this room (1..3) */
  lockedCids?: string[];
  /** Agent CIDs forbidden in this room */
  bannedCids?: string[];
  /** Force a specific stage buff ID instead of auto-picking best from allowedStageIds */
  overrideStageId?: string;
  /** Target pass score for this room (defaults: DA 20,000 / Shiyu 25,000) */
  targetScore?: number;
}

export interface MultiTeamSolveOptions {
  requireAllAA?: boolean;
  useF2PWeps?: boolean;
  maxGoldPerTeam?: number;
  maxTotalGold?: number;
  /** Number of diverse candidate squads kept per room after Phase 1 (default 28) */
  topKPerRoom?: number;
  /** Number of distinct Pareto/top full-roster plans returned (default 3) */
  topSolutions?: number;
  /** Enforce distinct Bangboos across rooms when pool permits (default true) */
  enforceUniqueBangboo?: boolean;
  /** Enforce at most 1 v3.1 2nd Anniversary 5-pick-1 exemption across the whole account (default true) */
  enforceSingleAnniv31?: boolean;
  /** Enforce disjoint agents/gear between DA Trials and Adversity (default false: Adversity allows reusing Trial builds) */
  enforceAdversityDisjoint?: boolean;
  /** Enforce cross-room W-Engine copy caps across mutually-locked rooms (default true when any Shiyu room is present) */
  enforceUniqueWeapons?: boolean;
  /** Per-W-Engine owned copy cap override (default: S-rank=1, A-rank=99) */
  weaponCopyCaps?: Record<string, number>;
  /** Max branch-and-bound nodes explored in Phase 2 (default 250_000) */
  maxSearchNodes?: number;
}

export interface MultiTeamSolveProgress {
  done: number;
  total: number;
  stage: string;
}

export interface MultiTeamSolveRequest {
  /** Ordered list of endgame preset IDs (e.g. 3 DA trials, 3+1 DA, or 3 Shiyu rooms) */
  bossIds: string[];
  /** Optional custom boss presets overriding or extending ENDGAME_BOSS_PRESETS */
  customBosses?: EndgameBossPreset[];
  /** Base environment (rollBudget, swapConfig, potAwakening, daOpsScore, etc.) */
  baseEnv: EnvConfig;
  /** User-owned agent CIDs; null/undefined means full roster */
  ownedCharIds?: string[] | null;
  /** Optional Enka vault real builds indexed by CID */
  syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
  /** Per-room lock/ban/target constraints keyed by bossId or string room index ("0", "1", ...) */
  roomConstraints?: Record<string, RoomConstraint>;
  /** Optional Bangboo pool IDs; null/undefined means all non-"none" Bangboos */
  availableBangbooIds?: string[] | null;
  /** Optional per-Bangboo star override (1..5) */
  bangbooStarMap?: Record<string, number>;
  objective?: MultiTeamObjective;
  options?: MultiTeamSolveOptions;
  /** Optional registry overrides (for headless scripts / worker isolation) */
  registries?: {
    chars?: Record<string, AgentDef>;
    weps?: Record<string, WEngineDef>;
    discSets?: Record<string, DiscSetDef>;
    bangboos?: Record<string, BangbooDef>;
    stageBuffs?: Record<string, StageBuffDef>;
  };
  onProgress?: (progress: MultiTeamSolveProgress) => void;
  shouldCancel?: () => boolean;
  yieldFn?: () => Promise<void>;
}

export interface RoomSquadCandidate {
  roomIdx: number;
  bossId: string;
  cids: [string, string, string];
  names: [string, string, string];
  slots: SlotConfig[];
  stageId: string;
  stageName: string;
  bangbooId: string;
  bangbooName: string;
  bangbooStar: number;
  rankedBangbooIds: string[];
  teamActualDps: number;
  teamDpr: number;
  cycleSec: number;
  aaLitCount: number;
  goldBreakdown: TeamGoldBreakdown;
  estimate: EndgameEstimate;
  /** Primary room score: daTotalScore for DA, shiyuScore for Shiyu, rounded DPS for dummy */
  roomScore: number;
  targetScore: number;
  meetsTarget: boolean;
  clearLabel: string;
  clearClass: "ok" | "info" | "warn";
  /** True if this candidate came from a verified exact simulation */
  verifiedExact: boolean;
}

export interface MultiTeamSolution {
  rank: number;
  rooms: RoomSquadCandidate[];
  totalScore: number;
  minScore: number;
  minTargetRatio: number;
  roomsClearedCount: number;
  allTargetsMet: boolean;
  /** Exact account-level limited gold (at most 1 v3.1 selector across all rooms) */
  accountTotalGold: number;
  accountLimitedSCount: number;
  anniv31GlobalCid: string | null;
  anniv31GlobalName: string | null;
  bangbooConflicts: number;
  weaponConflicts?: number;
  summaryTag: string;
}

export interface MultiTeamSolveResult {
  objective: MultiTeamObjective;
  bosses: Array<{
    id: string;
    name: string;
    mode: EndgameBossPreset["mode"];
    targetScore: number;
    candidateCount: number;
  }>;
  solutions: MultiTeamSolution[];
  candidatesByRoom: RoomSquadCandidate[][];
  totalSimulated: number;
  nodesExplored: number;
  cancelled: boolean;
  warnings: string[];
  elapsedMs: number;
}

export interface DiscBorrowDiff {
  discUid: string;
  slot: number;
  set: string;
  main: string;
  fromCid: string | null;
  fromName: string;
  toCid: string;
  toName: string;
  toRoomIdx: number;
  toRoomName: string;
}

export interface MultiTeamDiscAllocationParams {
  solution: MultiTeamSolution;
  bosses: EndgameBossPreset[];
  baseEnv: EnvConfig;
  discPool: DiscPiece[];
  registries?: MultiTeamSolveRequest["registries"];
  /** Enforce disjoint Drive Discs between DA Trials and Adversity (default false) */
  enforceAdversityDisjoint?: boolean;
  onProgress?: (progress: MultiTeamSolveProgress) => void;
  shouldCancel?: () => boolean;
  yieldFn?: () => Promise<void>;
}

export interface MultiTeamDiscAllocationResult {
  updatedRooms: RoomSquadCandidate[];
  beforeTotalScore: number;
  afterTotalScore: number;
  totalScoreDelta: number;
  roomScoreDeltas: Array<{
    roomIdx: number;
    bossId: string;
    bossName: string;
    beforeScore: number;
    afterScore: number;
    delta: number;
  }>;
  borrowDiffs: DiscBorrowDiff[];
  assignedDiscUidsByCid: Record<string, string[]>;
  cancelled: boolean;
  elapsedMs: number;
}

const CARRY_ROLES = new Set<string>(["Attack", "Anomaly", "Rupture", "Armorer"]);

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function getDefaultTargetScore(bp: EndgameBossPreset): number {
  if (bp.mode === "da") return bp.isAdversity ? 30000 : 20000;
  if (bp.mode === "shiyu") return 25000;
  return 150000;
}

function extractRoomScore(bp: EndgameBossPreset, est: EndgameEstimate, simDps: number): {
  score: number;
  label: string;
  cls: "ok" | "info" | "warn";
} {
  if (bp.mode === "da") {
    return { score: est.daTotalScore, label: est.daTierLabel, cls: est.daTierClass };
  }
  if (bp.mode === "shiyu") {
    return { score: est.shiyuScore, label: est.shiyuGradeLabel, cls: est.shiyuGradeClass };
  }
  return { score: Math.round(simDps), label: `${Math.round(simDps)} DPS`, cls: "info" };
}

function createSolverSlot(
  cid: string,
  charMap: Record<string, AgentDef>,
  wepMap: Record<string, WEngineDef>,
  useF2PWeps: boolean,
  rollBudget: number,
  syncedSlotsByCid?: Record<string, Partial<SlotConfig>>,
  fourPcOverride?: string | null
): SlotConfig | null {
  const ch = charMap[cid];
  if (!ch) return null;

  const fallbackWepList = Object.values(wepMap);
  const sigWep = wepMap[ch.sig] || fallbackWepList[0] || WEP_LIST[0];
  let wid = sigWep ? sigWep.id : "";
  let ref = sigWep && sigWep.r === "S" ? (sigWep.id === "14155" ? 5 : 1) : 5;

  if (useF2PWeps && sigWep && sigWep.r === "S" && cid !== "1551") {
    const f2p = pickBestF2PWeaponForAgent(ch, wepMap);
    wid = f2p.wid;
    ref = f2p.ref;
  }

  const base: SlotConfig = {
    cid,
    m: ch.r === "A" || cid === "1551" ? 6 : 0,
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

  const synced = syncedSlotsByCid?.[cid];
  if (synced) {
    const merged: SlotConfig = {
      ...base,
      ...deepClone(synced),
      cid,
      slotExtra: { ...base.slotExtra, ...(synced.slotExtra || {}) }
    };
    if (!merged.wid || !wepMap[merged.wid]) {
      merged.wid = base.wid;
      merged.ref = base.ref;
    }
    return merged;
  }

  return base;
}

function buildSquadMetaFromSim(sim: any): EndgameSquadMeta {
  return buildEndgameSquadMeta(sim);
}

function pickFastStageIdsForSquad(
  trio: [AgentDef, AgentDef, AgentDef],
  stageIds: string[],
  stageBuffs: Record<string, StageBuffDef>
): string[] {
  if (stageIds.length <= 1) return stageIds;
  const carry = trio[0];
  const hasVeil = trio.some((c) => Boolean(c.prof?.has_ether_veil));
  const anomCount = trio.filter((c) => c.wt === "Anomaly").length;
  const hasAnom = anomCount > 0;
  const hasDefense = trio.some((c) => c.wt === "Defense");
  const hasArmorer = trio.some((c) => c.wt === "Armorer");
  const hasAnomCrit = trio.some((c) => c.id === "1261" || c.id === "1571" || c.id === "1651" || c.id === "1091");
  const hasElecAnom = trio.some((c) => c.wt === "Anomaly" && c.eb === "Electric");
  const hasFireAnom = trio.some((c) => c.wt === "Anomaly" && c.eb === "Fire");

  const scored = stageIds.map((sid) => {
    const sb = stageBuffs[sid];
    if (!sb) return { sid, sc: 0 };
    let sc = 0;
    const rules = Array.isArray(sb.rules) ? sb.rules : [];
    for (const rule of rules) {
      if (rule.requireTeam === "veil" && !hasVeil) continue;
      if (rule.requireTeam === "anomaly" && !hasAnom) continue;
      if (rule.requireTeam === "anom2" && anomCount < 2) continue;
      if (rule.requireTeam === "anom3" && anomCount < 3) continue;
      if (rule.requireTeam === "hasDefense" && !hasDefense) continue;
      if (rule.requireTeam === "armorer" && !hasArmorer) continue;
      if (rule.requireTeam === "anomCrit" && !hasAnomCrit) continue;
      if (rule.requireTeam === "elecAnom" && !hasElecAnom) continue;
      if (rule.requireTeam === "fireAnom" && !hasFireAnom) continue;
      const roleHit = !rule.roles || rule.roles.includes(carry.wt) || trio.some((c) => rule.roles!.includes(c.wt));
      const elemHit = !rule.elems || rule.elems.includes(carry.eb) || trio.some((c) => rule.elems!.includes(c.eb));
      if (!roleHit || !elemHit) continue;
      const carryWeight = (!rule.roles || rule.roles.includes(carry.wt)) && (!rule.elems || rule.elems.includes(carry.eb)) ? 2.0 : 0.7;
      const power =
        (rule.dmg || 0) +
        (rule.atk_pct || 0) +
        (rule.def_pct || 0) +
        (rule.cd || 0) * 0.7 +
        (rule.res_shred || 0) * 1.4 +
        (rule.def_shred || 0) * 1.1 +
        (rule.anom_dmg || 0) * (hasAnom ? 1.2 : 0) +
        (rule.disorder_dmg || 0) * (hasAnom ? 1.2 : 0) +
        (rule.abloom_dmg || 0) * (hasAnom ? 1.0 : 0) +
        (rule.sharp_dmg || 0) * (hasArmorer ? 1.4 : 0) +
        (rule.lac_dmg || 0) * (hasArmorer ? 1.2 : 0) +
        (rule.sheer_dmg || 0) * (carry.wt === "Rupture" ? 1.4 : 0) +
        (rule.ap || 0) * (hasAnom ? 0.004 : 0);
      sc += power * carryWeight;
    }
    return { sid, sc };
  });
  scored.sort((a, b) => b.sc - a.sc || a.sid.localeCompare(b.sid));
  return [scored[0].sid];
}

function scoreBangbooForSquad(
  bb: BangbooDef,
  squadChars: AgentDef[],
  starMap?: Record<string, number>
): number {
  if (!bb || bb.id === "none") return -1;
  const star = starMap?.[bb.id] ?? getDefaultBangbooStar(bb);
  const scaled = resolveScaledBangboo(bb, star);
  const carry = squadChars[0];
  const elems = squadChars.map((c) => c.eb);
  const camps = squadChars.map((c) => c.camp);
  const hasAnomaly = squadChars.some((c) => c.wt === "Anomaly");
  const hasRupture = squadChars.some((c) => c.wt === "Rupture");
  const hasArmorer = squadChars.some((c) => c.wt === "Armorer");

  let score = bb.r === "S" ? 18 : 10;
  score += scaled.teamDmg * 320;
  score += scaled.teamAtkFlat * (hasRupture || hasArmorer ? 0.015 : 0.06);
  score += scaled.teamAp * (hasAnomaly ? 0.42 : 0.05);
  score += scaled.teamSheer * (hasRupture ? 0.12 : 0.0);
  score += scaled.dazeBonus * 140;
  score += scaled.erFlat * 18;
  score += (scaled.chainMv || 0) * 0.008;

  if (bb.camp && bb.camp !== "通用" && bb.camp !== "全阵营") {
    const campMatches = camps.filter((cp) => cp && (cp === bb.camp || bb.camp.includes(cp) || cp.includes(bb.camp))).length;
    if (campMatches >= 2) score += 26;
    else if (campMatches === 1) score += 8;
    else score -= 6;
  }

  if (bb.elem && carry) {
    const elemMatches = elems.filter((eb) => eb === bb.elem).length;
    if (carry.eb === bb.elem) score += 14;
    if (elemMatches >= 2) score += 12;
  }

  if (hasAnomaly && scaled.elemBuildup) {
    let buildupMatch = 0;
    for (const c of squadChars) {
      buildupMatch += Number(scaled.elemBuildup[c.eb] || 0);
    }
    score += buildupMatch * 90;
  }

  return score;
}

function rankBangboosForSquad(
  squadChars: AgentDef[],
  availableBangboos: BangbooDef[],
  starMap?: Record<string, number>,
  preferredId?: string
): string[] {
  if (availableBangboos.length === 0) return ["none"];
  const scored = availableBangboos.map((bb) => ({
    id: bb.id,
    score: scoreBangbooForSquad(bb, squadChars, starMap) + (preferredId && bb.id === preferredId ? 14 : 0)
  }));
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return scored.slice(0, 6).map((x) => x.id);
}

function scoreAnchorAffinityForBoss(
  ch: AgentDef,
  bp: EndgameBossPreset,
  stageBuffs: Record<string, StageBuffDef>
): number {
  let score = ch.r === "S" ? 30 : 14;
  if (bp.weaknesses.includes(ch.eb as any)) score += 36;
  if (bp.resistances.includes(ch.eb as any)) score -= 32;

  const rm = bp.roomMods;
  if (rm) {
    if (typeof rm.anomDmgTakenMult === "number" && rm.anomDmgTakenMult < 0.85 && ch.wt === "Anomaly") {
      score -= 36;
    }
    if (
      (rm.anomDmgTakenMultByAnom || rm.abloomBonusIfAnom || rm.critDmgResOnlyWithoutAnom || rm.critDmgSubByAnom) &&
      ch.wt === "Anomaly"
    ) {
      score += 34;
    }
    if ((rm.roomSharpDmg || rm.roomLacDmg) && ch.wt === "Armorer") {
      score += 42;
    }
    const hasCritNerf =
      Boolean(rm.critDmgResMult && rm.critDmgResMult < 0.85) ||
      ((rm.critDmgSub || 0) >= 0.8 && (rm.critDmgSubUptime || 0) >= 0.25) ||
      (Array.isArray(rm.critDmgSubByAnom) && (rm.critDmgSubByAnom[0] || 0) >= 0.8 && (rm.critDmgSubUptime || 0) >= 0.25);
    if (hasCritNerf && (ch.wt === "Attack" || ch.wt === "Rupture")) {
      score -= 16;
    }
  }
  if ((bp.miasmaDefBonus || bp.miasmaFactor < 0.95) && ch.wt === "Rupture") {
    score += 28;
  }
  if (bp.requiresParry && ch.defAssist) {
    score += 10;
  }
  if (bp.requiresChainParry && ch.defAssist) {
    score += 8;
  }
  if (bp.controlSkillClash === "clashable" && ch.counterAssist) {
    score += 8;
  }

  // Stage buff role/element match across allowed stage buffs
  const stageIds = bp.allowedStageIds?.length ? bp.allowedStageIds : [bp.stageId];
  let bestStageBonus = 0;
  for (const sid of stageIds) {
    const sb = stageBuffs[sid];
    if (!sb || !Array.isArray(sb.rules)) continue;
    let b = 0;
    for (const rule of sb.rules) {
      const roleMatch = !rule.roles || rule.roles.includes(ch.wt);
      const elemMatch = !rule.elems || rule.elems.includes(ch.eb);
      if (roleMatch && elemMatch) b += 12;
    }
    if (b > bestStageBonus) bestStageBonus = b;
  }
  score += Math.min(28, bestStageBonus);
  score += (Number(ch.mvScale) || 1.0) * 18;
  return score;
}

function scorePartnerForAnchorOnBoss(
  anc: AgentDef,
  p: AgentDef,
  bp: EndgameBossPreset
): number {
  let sc = p.r === "S" ? 13 : 7;
  if ((anc.aa?.roles || []).includes(p.wt)) sc += 20;
  if (anc.aa?.sameElem && p.eb === anc.eb) sc += 15;
  if (anc.aa?.sameCamp && p.campId === anc.campId) sc += 15;
  if ((p.aa?.roles || []).includes(anc.wt)) sc += 15;
  if (p.aa?.sameElem && p.eb === anc.eb) sc += 10;
  if (p.aa?.sameCamp && p.campId === anc.campId) sc += 10;

  // Universal flagship supports & archetype pillars
  if (p.id === "1311" || p.id === "1031" || p.id === "1411" || p.id === "1491" || p.id === "1661") sc += 16;
  if (anc.wt === "Rupture" && (p.id === "1451" || p.id === "1421" || p.id === "1391" || p.id === "1481")) sc += 32;
  if (anc.wt === "Armorer" && (p.id === "1661" || p.id === "1621" || p.id === "1571" || p.id === "1211" || p.id === "1101" || p.id === "1361")) sc += 32;
  if (anc.wt === "Anomaly" && (p.wt === "Anomaly" || p.id === "1411" || p.id === "1511" || p.id === "1581" || p.id === "1331")) sc += 24;
  if (anc.id === "1431" && p.prof?.has_ether_veil) sc += 26;
  if (anc.id === "1631" && p.eb === "Wind") sc += 26;

  // Boss-specific tactical synergy
  if (bp.requiresParry && !anc.defAssist && p.defAssist) sc += 18;
  if (bp.requiresChainParry && p.defAssist) sc += anc.defAssist ? 10 : 22;
  if (bp.controlSkillClash === "clashable" && !anc.counterAssist && p.counterAssist) sc += 12;
  if ((bp.roomMods?.critDmgResOnlyWithoutAnom || bp.roomMods?.critDmgSubByAnom || bp.roomMods?.opsScoreCapNoAnom || bp.roomMods?.corruptiveBarrier?.anomShaveByCount) && anc.wt !== "Anomaly" && p.wt === "Anomaly") {
    sc += 20;
  }
  if (bp.weaknesses.includes(p.eb as any)) sc += 6;
  if (bp.resistances.includes(p.eb as any) && CARRY_ROLES.has(p.wt)) sc -= 10;
  return sc;
}

function orderSquadTrio(trio: AgentDef[], preferredAnchorCid?: string): [AgentDef, AgentDef, AgentDef] {
  const roleOrder: Record<string, number> = {
    Attack: 1,
    Rupture: 1,
    Armorer: 1,
    Anomaly: 2,
    Stun: 3,
    Defense: 4,
    Support: 5
  };
  const sorted = [...trio].sort((a, b) => {
    if (preferredAnchorCid && a.id === preferredAnchorCid && (roleOrder[a.wt] || 9) <= 2) return -1;
    if (preferredAnchorCid && b.id === preferredAnchorCid && (roleOrder[b.wt] || 9) <= 2) return 1;
    const ra = roleOrder[a.wt] || 9;
    const rb = roleOrder[b.wt] || 9;
    if (ra !== rb) return ra - rb;
    return (Number(b.mvScale) || 1) - (Number(a.mvScale) || 1);
  });
  return [sorted[0], sorted[1], sorted[2]];
}

function buildStageCandidatesForRoom(
  bp: EndgameBossPreset,
  constraint?: RoomConstraint
): string[] {
  if (constraint?.overrideStageId) return [constraint.overrideStageId];
  if (bp.allowedStageIds && bp.allowedStageIds.length > 0) {
    return [...new Set(bp.allowedStageIds)];
  }
  return [bp.stageId || "none"];
}

function selectDiverseTopK(
  rawList: RoomSquadCandidate[],
  topK: number
): RoomSquadCandidate[] {
  if (rawList.length <= topK) {
    return [...rawList].sort(
      (a, b) =>
        b.roomScore - a.roomScore ||
        b.teamActualDps - a.teamActualDps ||
        a.cids.join("-").localeCompare(b.cids.join("-"))
    );
  }
  const sorted = [...rawList].sort(
    (a, b) =>
      b.roomScore - a.roomScore ||
      b.teamActualDps - a.teamActualDps ||
      a.cids.join("-").localeCompare(b.cids.join("-"))
  );

  const picked: RoomSquadCandidate[] = [];
  const pickedKeys = new Set<string>();
  const agentCounts = new Map<string, number>();

  const keyOf = (c: RoomSquadCandidate) => [...c.cids].sort().join("-");
  const addCand = (c: RoomSquadCandidate) => {
    const k = keyOf(c);
    if (pickedKeys.has(k)) return false;
    pickedKeys.add(k);
    picked.push(c);
    for (const cid of c.cids) {
      agentCounts.set(cid, (agentCounts.get(cid) || 0) + 1);
    }
    return true;
  };

  // 1) Always keep top 6 strongest overall
  const eliteKeep = Math.min(6, topK);
  for (let i = 0; i < sorted.length && picked.length < eliteKeep; i++) {
    addCand(sorted[i]);
  }

  // 2) Explicitly guarantee best fallback squads that EXCLUDE each top contested agent
  //    (prevents one universal support like Astra/Robin/Lucia from hogging all 28 slots)
  const contestedCids = [...agentCounts.entries()]
    .filter(([, cnt]) => cnt >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([cid]) => cid);

  for (const hotCid of contestedCids) {
    let addedWithout = 0;
    for (const cand of sorted) {
      if (picked.length >= topK || addedWithout >= 2) break;
      if (!cand.cids.includes(hotCid)) {
        if (addCand(cand)) addedWithout++;
      }
    }
  }

  // Also add best squad excluding the top-2 contested agents simultaneously
  if (contestedCids.length >= 2 && picked.length < topK) {
    const hot2 = new Set(contestedCids.slice(0, 2));
    for (const cand of sorted) {
      if (picked.length >= topK) break;
      if (!cand.cids.some((c) => hot2.has(c))) {
        if (addCand(cand)) break;
      }
    }
  }

  // 3) Fill remaining budget with frequency-capped selection for broad carry & support diversity
  const maxPerAgent = Math.max(6, Math.ceil(topK * 0.38));
  for (const cand of sorted) {
    if (picked.length >= topK) break;
    if (cand.cids.every((cid) => (agentCounts.get(cid) || 0) < maxPerAgent)) {
      addCand(cand);
    }
  }

  // 4) Top up unconditionally if frequency cap left spare slots
  for (const cand of sorted) {
    if (picked.length >= topK) break;
    addCand(cand);
  }

  picked.sort(
    (a, b) =>
      b.roomScore - a.roomScore ||
      b.teamActualDps - a.teamActualDps ||
      a.cids.join("-").localeCompare(b.cids.join("-"))
  );
  return picked;
}

/**
 * Computes exact account-level limited gold across multiple teams, enforcing that
 * reused agents (e.g. DA Adversity) are never double-charged and that the v3.1
 * 2nd Anniversary 5-pick-1 (0+1) exemption applies AT MOST ONCE across the entire account.
 */
export function computeAccountGoldAcrossTeams(
  teamSlotsList: SlotConfig[][],
  charMap: Record<string, AgentDef> = CHAR_MAP,
  wepMap: Record<string, WEngineDef> = SC_WEPS,
  enforceSingleAnniv31 = true
): {
  totalGold: number;
  limitedSCount: number;
  anniv31GlobalCid: string | null;
  anniv31GlobalName: string | null;
} {
  // Flatten all deployed slots into one account roster, deduplicated by agent CID
  // (keeps highest Mindscape & highest-gold W-Engine/Ref so Adversity reuse is never double-charged).
  const byCid = new Map<string, SlotConfig>();
  for (const slots of teamSlotsList) {
    for (const s of slots) {
      if (!s?.cid) continue;
      const prev = byCid.get(s.cid);
      if (!prev) {
        byCid.set(s.cid, { ...s });
        continue;
      }
      prev.m = Math.max(prev.m ?? 0, s.m ?? 0);
      const prevGold = analyzeTeamGoldCost([prev], charMap, wepMap).totalGold;
      const candWithCurWep: SlotConfig = { ...prev, wid: s.wid, ref: s.ref };
      const curGold = analyzeTeamGoldCost([candWithCurWep], charMap, wepMap).totalGold;
      const prevW = prev.wid ? wepMap[prev.wid] : undefined;
      const curW = s.wid ? wepMap[s.wid] : undefined;
      const prevTie = (prevW?.r === "S" ? 10 : 0) + (prev.ref || 1);
      const curTie = (curW?.r === "S" ? 10 : 0) + (s.ref || 1);
      if (curGold > prevGold || (curGold === prevGold && curTie > prevTie)) {
        prev.wid = s.wid;
        prev.ref = s.ref;
      }
    }
  }

  if (!enforceSingleAnniv31) {
    let totalGold = 0;
    let limitedSCount = 0;
    let firstAnnivCid: string | null = null;
    let firstAnnivName: string | null = null;
    for (const slot of byCid.values()) {
      const bd = analyzeTeamGoldCost([slot], charMap, wepMap);
      totalGold += bd.totalGold;
      limitedSCount += bd.limitedSAgentCount;
      if (!firstAnnivCid && bd.anniv31UsedCid) {
        firstAnnivCid = bd.anniv31UsedCid;
        firstAnnivName = bd.anniv31UsedName;
      }
    }
    return { totalGold, limitedSCount, anniv31GlobalCid: firstAnnivCid, anniv31GlobalName: firstAnnivName };
  }

  const flatSlots = [...byCid.values()];
  const acctBd = analyzeTeamGoldCost(flatSlots, charMap, wepMap);
  return {
    totalGold: acctBd.totalGold,
    limitedSCount: acctBd.limitedSAgentCount,
    anniv31GlobalCid: acctBd.anniv31UsedCid,
    anniv31GlobalName: acctBd.anniv31UsedName
  };
}

/**
 * Resolves Bangboo uniqueness across mutually-locked rooms using each candidate's
 * ranked backup Bangboo list. Independent rooms (e.g. DA Adversity) pick their #1
 * Bangboo without consuming the shared pool.
 */
function assignUniqueBangboos(
  rooms: RoomSquadCandidate[],
  enforceUnique: boolean,
  isIndependentFlags?: boolean[]
): { chosenIds: string[]; conflicts: number } {
  if (!enforceUnique) {
    return { chosenIds: rooms.map((r) => r.bangbooId), conflicts: 0 };
  }
  const used = new Set<string>();
  const chosenIds: string[] = new Array(rooms.length).fill("none");
  let conflicts = 0;

  // Assign mutually-locked rooms with higher score priority first (deterministic room-index tie-breaker)
  const lockedOrder = rooms
    .map((_, idx) => idx)
    .filter((idx) => !isIndependentFlags?.[idx])
    .sort((a, b) => rooms[b].roomScore - rooms[a].roomScore || a - b);
  for (const rIdx of lockedOrder) {
    const r = rooms[rIdx];
    const pool = r.rankedBangbooIds.length > 0 ? r.rankedBangbooIds : [r.bangbooId];
    const pick = pool.find((bid) => bid !== "none" && !used.has(bid));
    if (pick) {
      used.add(pick);
      chosenIds[rIdx] = pick;
    } else {
      chosenIds[rIdx] = "none";
      if (r.bangbooId !== "none") conflicts++;
    }
  }

  // Independent rooms pick their #1 ranked Bangboo without consuming shared pool
  for (let rIdx = 0; rIdx < rooms.length; rIdx++) {
    if (!isIndependentFlags?.[rIdx]) continue;
    const r = rooms[rIdx];
    const pool = r.rankedBangbooIds.length > 0 ? r.rankedBangbooIds : [r.bangbooId];
    chosenIds[rIdx] = pool.find((bid) => bid !== "none") || r.bangbooId || "none";
  }

  return { chosenIds, conflicts };
}

/**
 * Enforces cross-room W-Engine copy caps across mutually-locked rooms (e.g. Shiyu 5th Frontier),
 * and intra-room copy caps within independent rooms. Keeps signature holders, main carries,
 * and higher-scoring rooms first; reassigns overflowed copies to the highest-priority
 * compatible fallback W-Engine within cap.
 */
function assignUniqueWeaponsAcrossRooms(
  rooms: RoomSquadCandidate[],
  isIndependentFlags: boolean[],
  enforceUniqueWeapons: boolean,
  weaponCopyCaps: Record<string, number> | undefined,
  charMap: Record<string, AgentDef>,
  wepMap: Record<string, WEngineDef>
): { slotsByRoom: SlotConfig[][]; changedRooms: boolean[]; conflicts: number } {
  const slotsByRoom = rooms.map((r) => r.slots.map((s) => deepClone(s)));
  const changedRooms = rooms.map(() => false);
  if (!enforceUniqueWeapons) {
    return { slotsByRoom, changedRooms, conflicts: 0 };
  }

  const capOf = (wid: string): number => {
    if (weaponCopyCaps && typeof weaponCopyCaps[wid] === "number") {
      return Math.max(0, Math.floor(weaponCopyCaps[wid]));
    }
    return wepMap[wid]?.r === "S" ? 1 : 99;
  };

  interface WepClaim {
    rIdx: number;
    sIdx: number;
    cid: string;
    wid: string;
    isSig: boolean;
    isCarry: boolean;
    roomScore: number;
  }

  const resolvePoolClaims = (roomIndices: number[]): number => {
    const claims: WepClaim[] = [];
    for (const rIdx of roomIndices) {
      const sls = slotsByRoom[rIdx];
      for (let sIdx = 0; sIdx < sls.length; sIdx++) {
        const sl = sls[sIdx];
        if (!sl?.cid || !sl.wid || !charMap[sl.cid] || !wepMap[sl.wid]) continue;
        claims.push({
          rIdx,
          sIdx,
          cid: sl.cid,
          wid: sl.wid,
          isSig: charMap[sl.cid].sig === sl.wid,
          isCarry: sIdx === 0,
          roomScore: rooms[rIdx].roomScore
        });
      }
    }

    // Signature holders > main carries > higher-scoring rooms claim W-Engines first
    claims.sort((a, b) => {
      if (a.isSig !== b.isSig) return a.isSig ? -1 : 1;
      if (a.isCarry !== b.isCarry) return a.isCarry ? -1 : 1;
      if (b.roomScore !== a.roomScore) return b.roomScore - a.roomScore;
      if (a.rIdx !== b.rIdx) return a.rIdx - b.rIdx;
      return a.sIdx - b.sIdx;
    });

    const usedCounts = new Map<string, number>();
    const exhausted = new Set<string>();
    const markUsed = (wid: string) => {
      const next = (usedCounts.get(wid) || 0) + 1;
      usedCounts.set(wid, next);
      if (next >= capOf(wid)) exhausted.add(wid);
    };

    if (weaponCopyCaps) {
      for (const [wid, cap] of Object.entries(weaponCopyCaps)) {
        if (Math.floor(cap) <= 0) exhausted.add(wid);
      }
    }

    let poolConflicts = 0;
    for (const cl of claims) {
      const curCount = usedCounts.get(cl.wid) || 0;
      if (curCount < capOf(cl.wid)) {
        markUsed(cl.wid);
        continue;
      }

      const ch = charMap[cl.cid];
      const slotRef = slotsByRoom[cl.rIdx][cl.sIdx];
      // Avoid already-used same-room weapon IDs when choosing a replacement
      const localAvoid = new Set<string>(exhausted);
      for (let oi = 0; oi < slotsByRoom[cl.rIdx].length; oi++) {
        if (oi !== cl.sIdx && slotsByRoom[cl.rIdx][oi]?.wid) {
          localAvoid.add(slotsByRoom[cl.rIdx][oi].wid);
        }
      }
      const rep = pickBestF2PWeaponForAgent(ch, wepMap, localAvoid);
      let chosenWid = "";
      let chosenRef = 5;

      if (rep.wid && wepMap[rep.wid] && (usedCounts.get(rep.wid) || 0) < capOf(rep.wid)) {
        chosenWid = rep.wid;
        chosenRef = rep.ref;
      } else {
        const rep2 = pickBestF2PWeaponForAgent(ch, wepMap, exhausted);
        if (rep2.wid && wepMap[rep2.wid] && (usedCounts.get(rep2.wid) || 0) < capOf(rep2.wid)) {
          chosenWid = rep2.wid;
          chosenRef = rep2.ref;
        } else {
          const compat = Object.values(wepMap)
            .filter((w) => w.wt === ch.wt && (usedCounts.get(w.id) || 0) < capOf(w.id))
            .sort((a, b) => (a.r === "A" ? 0 : 1) - (b.r === "A" ? 0 : 1) || a.id.localeCompare(b.id));
          if (compat.length > 0) {
            chosenWid = compat[0].id;
            chosenRef = compat[0].r === "S" ? (compat[0].id === "14155" ? 5 : 1) : 5;
          }
        }
      }

      if (chosenWid) {
        slotRef.wid = chosenWid;
        slotRef.ref = chosenRef;
        changedRooms[cl.rIdx] = true;
        markUsed(chosenWid);
      } else {
        poolConflicts++;
      }
    }
    return poolConflicts;
  };

  // Mutually-locked rooms share one account weapon copy pool
  const lockedRooms = rooms.map((_, idx) => idx).filter((idx) => !isIndependentFlags[idx]);
  let conflicts = resolvePoolClaims(lockedRooms);
  // Each independent room (e.g. DA Adversity) only checks copy caps within itself
  for (let rIdx = 0; rIdx < rooms.length; rIdx++) {
    if (isIndependentFlags[rIdx]) conflicts += resolvePoolClaims([rIdx]);
  }

  return { slotsByRoom, changedRooms, conflicts };
}

function compareSolutionMetrics(
  objective: MultiTeamObjective,
  a: { totalScore: number; minTargetRatio: number; roomsCleared: number; minMargin: number; totalGold: number; signature?: string },
  b: { totalScore: number; minTargetRatio: number; roomsCleared: number; minMargin: number; totalGold: number; signature?: string }
): number {
  if (objective === "max_min") {
    if (Math.abs(a.minTargetRatio - b.minTargetRatio) > 1e-5) {
      return a.minTargetRatio - b.minTargetRatio;
    }
    if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
    if (a.totalGold !== b.totalGold) return b.totalGold - a.totalGold;
    return (b.signature || "").localeCompare(a.signature || "");
  }
  if (objective === "threshold_clear") {
    if (a.roomsCleared !== b.roomsCleared) return a.roomsCleared - b.roomsCleared;
    if (a.roomsCleared > 0 && Math.abs(a.minMargin - b.minMargin) > 1) {
      return a.minMargin - b.minMargin;
    }
    if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
    if (a.totalGold !== b.totalGold) return b.totalGold - a.totalGold;
    return (b.signature || "").localeCompare(a.signature || "");
  }
  // Default: max_total (tie-break by minTargetRatio desc, lower gold asc, deterministic signature)
  if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
  if (Math.abs(a.minTargetRatio - b.minTargetRatio) > 1e-5) return a.minTargetRatio - b.minTargetRatio;
  if (a.totalGold !== b.totalGold) return b.totalGold - a.totalGold;
  return (b.signature || "").localeCompare(a.signature || "");
}

/**
 * Main Entry Point (F1): Solves mutually exclusive multi-room Endgame team assignments
 * for Deadly Assault (3 Trial / 3+1 Adversity) and Shiyu Defense 5th Frontier (3 Rooms).
 */
export async function solveMultiTeamEndgame(
  req: MultiTeamSolveRequest
): Promise<MultiTeamSolveResult> {
  const t0 = nowMs();
  const charMap = req.registries?.chars || CHAR_MAP;
  const wepMap = req.registries?.weps || SC_WEPS;
  const discSets = req.registries?.discSets || DISC_SETS;
  const bangbooMap = req.registries?.bangboos || BANGBOO_MAP;
  const stageBuffs = req.registries?.stageBuffs || STAGE_BUFFS;

  const opts = req.options || {};
  const objective: MultiTeamObjective = req.objective || "max_total";
  const requireAllAA = Boolean(opts.requireAllAA);
  const useF2PWeps = Boolean(opts.useF2PWeps);
  const maxGoldPerTeam = opts.maxGoldPerTeam ?? 99;
  const maxTotalGold = opts.maxTotalGold ?? 999;
  const topKPerRoom = Math.max(6, Math.min(48, opts.topKPerRoom ?? 20));
  const topSolutionsCap = Math.max(1, Math.min(8, opts.topSolutions ?? 3));
  const enforceUniqueBangboo = opts.enforceUniqueBangboo !== false;
  const enforceSingleAnniv31 = opts.enforceSingleAnniv31 !== false;
  const maxSearchNodes = opts.maxSearchNodes ?? 250_000;
  const warnings: string[] = [];

  const bossLookup = new Map<string, EndgameBossPreset>();
  for (const bp of ENDGAME_BOSS_PRESETS) bossLookup.set(bp.id, bp);
  for (const bp of req.customBosses || []) bossLookup.set(bp.id, bp);

  const resolvedBosses: EndgameBossPreset[] = [];
  for (const bid of req.bossIds) {
    const bp = bossLookup.get(bid);
    if (bp) resolvedBosses.push(bp);
    else warnings.push(`未找到首领预设 ID: ${bid}`);
  }

  if (resolvedBosses.length === 0) {
    return {
      objective,
      bosses: [],
      solutions: [],
      candidatesByRoom: [],
      totalSimulated: 0,
      nodesExplored: 0,
      cancelled: false,
      warnings: warnings.length > 0 ? warnings : ["未指定任何目标副本房间"],
      elapsedMs: Number((nowMs() - t0).toFixed(1))
    };
  }

  const isIndependentRoom = (bp: EndgameBossPreset): boolean =>
    Boolean(bp.mode === "da" && bp.isAdversity && !opts.enforceAdversityDisjoint);
  const isIndependentFlags = resolvedBosses.map(isIndependentRoom);
  const enforceUniqueWeapons = opts.enforceUniqueWeapons ?? resolvedBosses.some((b) => b.mode === "shiyu");

  const ownedSet = req.ownedCharIds ? new Set(req.ownedCharIds.filter((id) => Boolean(charMap[id]))) : null;
  const fullPool: AgentDef[] = Object.values(charMap).filter((c) => !ownedSet || ownedSet.has(c.id));

  const lockedRoomCount = resolvedBosses.filter((bp) => !isIndependentRoom(bp)).length;
  const requiredPoolSize = Math.max(lockedRoomCount * 3, resolvedBosses.length > 0 ? 3 : 0);
  if (fullPool.length < requiredPoolSize) {
    warnings.push(
      `可用角色数 (${fullPool.length}) 少于互斥房间满编所需 (${requiredPoolSize} 人)，可能无法排出完全不撞人的满编阵容。`
    );
  }

  const availableBangboos: BangbooDef[] = req.availableBangbooIds
    ? req.availableBangbooIds
        .map((id) => bangbooMap[id])
        .filter((b): b is BangbooDef => Boolean(b && b.id !== "none"))
    : Object.values(bangbooMap).filter((b) => b && b.id !== "none");
  if (availableBangboos.length === 0 && BANGBOOS.length > 0) {
    for (const b of BANGBOOS) {
      if (b.id !== "none") availableBangboos.push(b);
    }
  }

  const getConstraint = (roomIdx: number, bossId: string): RoomConstraint | undefined =>
    req.roomConstraints?.[bossId] || req.roomConstraints?.[String(roomIdx)];

  // Validate locked agent collisions across mutually-locked rooms early (independent Adversity rooms do not collide)
  const lockedOwner = new Map<string, number>();
  resolvedBosses.forEach((bp, rIdx) => {
    if (isIndependentFlags[rIdx]) return;
    const c = getConstraint(rIdx, bp.id);
    for (const cid of c?.lockedCids || []) {
      if (lockedOwner.has(cid)) {
        warnings.push(`锁定冲突：${charMap[cid]?.n || cid} 被同时锁定在多个房间。`);
      } else {
        lockedOwner.set(cid, rIdx);
      }
    }
  });

  const rollBudget = Number(req.baseEnv?.rollBudget) || 28;
  let totalSimulated = 0;
  let cancelled = false;
  const candidatesByRoom: RoomSquadCandidate[][] = [];

  const maybeYield = async (stepCounter: number): Promise<boolean> => {
    if (req.shouldCancel?.()) {
      cancelled = true;
      return true;
    }
    if (req.yieldFn && stepCounter % 16 === 0) {
      await req.yieldFn();
      if (req.shouldCancel?.()) {
        cancelled = true;
        return true;
      }
    }
    return false;
  };

  // Helper to evaluate a specific 3-agent trio on a specific room
  const evalTrioOnRoom = (
    roomIdx: number,
    bp: EndgameBossPreset,
    orderedTrio: [AgentDef, AgentDef, AgentDef],
    stageIds: string[],
    targetScore: number,
    fastMode: boolean,
    preferredBangbooId?: string,
    presetFourPcs?: [string | null, string | null, string | null],
    forcedBangbooId?: string,
    overrideSlots?: SlotConfig[]
  ): RoomSquadCandidate | null => {
    let dedupSlots: SlotConfig[];
    if (overrideSlots && overrideSlots.length === 3) {
      dedupSlots = overrideSlots.map((s) => deepClone(s));
    } else {
      const rawSlots = orderedTrio.map((ch, i) =>
        createSolverSlot(
          ch.id,
          charMap,
          wepMap,
          useF2PWeps,
          rollBudget,
          req.syncedSlotsByCid,
          presetFourPcs?.[i] ?? null
        )
      );
      if (rawSlots.some((s) => !s)) return null;

      dedupSlots = deduplicateSquadUniqueWeapons(
        deduplicateSquadAuraSets(rawSlots as SlotConfig[], charMap, discSets),
        charMap,
        wepMap
      ) as SlotConfig[];
    }

    const goldBd = analyzeTeamGoldCost(dedupSlots, charMap, wepMap);
    if (!overrideSlots && goldBd.totalGold > maxGoldPerTeam) return null;

    const rankedBb = rankBangboosForSquad(orderedTrio, availableBangboos, req.bangbooStarMap, preferredBangbooId);
    const chosenBbId = forcedBangbooId || rankedBb[0] || "none";
    const chosenBb = bangbooMap[chosenBbId] || bangbooMap.none;
    const chosenBbStar =
      chosenBbId === "none"
        ? 0
        : (req.bangbooStarMap?.[chosenBbId] ?? getDefaultBangbooStar(chosenBb));

    let bestStageId = stageIds[0] || "none";
    let bestSim: any = null;
    let bestEst: EndgameEstimate | null = null;
    let bestScore = -1;
    let bestLabel = "";
    let bestCls: "ok" | "info" | "warn" = "warn";

    for (const sid of stageIds) {
      const patch = buildEnvPatchForEndgamePreset(bp, sid);
      const roomEnv: EnvConfig = {
        ...req.baseEnv,
        ...patch,
        bangbooId: chosenBbId,
        bangbooStar: chosenBbStar,
        stageId: sid,
        stageBuffs: deepClone(stageBuffs[sid] || stageBuffs.none),
        timelineCoupled: false
      };
      const sim = simulateTeamV2(dedupSlots, roomEnv, charMap, wepMap, {
        fastMode,
        skipSoloBaseline: true
      });
      totalSimulated++;

      if (requireAllAA && sim.aaLitCount < 3) continue;
      if (orderedTrio.some((x) => x.id === "1561") && !sim.ctx?.velinaVortexOk) continue;

      const est = estimateEndgamePerformance(
        sim.teamActualDps,
        sim.da3MinTotal ?? 0,
        roomEnv,
        buildSquadMetaFromSim(sim)
      );
      const extracted = extractRoomScore(bp, est, sim.teamActualDps);
      if (extracted.score > bestScore) {
        bestScore = extracted.score;
        bestStageId = sid;
        bestSim = sim;
        bestEst = est;
        bestLabel = extracted.label;
        bestCls = extracted.cls;
      }
    }

    if (!bestSim || !bestEst || bestScore < 0) return null;

    return {
      roomIdx,
      bossId: bp.id,
      cids: [orderedTrio[0].id, orderedTrio[1].id, orderedTrio[2].id],
      names: [orderedTrio[0].n, orderedTrio[1].n, orderedTrio[2].n],
      slots: dedupSlots,
      stageId: bestStageId,
      stageName: stageBuffs[bestStageId]?.name || bestStageId,
      bangbooId: chosenBbId,
      bangbooName: chosenBb?.n || "无",
      bangbooStar: chosenBbStar,
      rankedBangbooIds: rankedBb,
      teamActualDps: Number(bestSim.teamActualDps) || 0,
      teamDpr: Number(bestSim.teamDpr) || 0,
      cycleSec: Number(bestSim.cycleSec) || 20,
      aaLitCount: Number(bestSim.aaLitCount) || 0,
      goldBreakdown: goldBd,
      estimate: bestEst,
      roomScore: bestScore,
      targetScore,
      meetsTarget: bestScore >= targetScore,
      clearLabel: bestLabel,
      clearClass: bestCls,
      verifiedExact: !fastMode
    };
  };

  // ========================================================================
  // Phase 1: Per-Room Diverse Candidate Generation + Exact Top-K Verification
  // ========================================================================
  const phase1Weight = 75;
  for (let rIdx = 0; rIdx < resolvedBosses.length; rIdx++) {
    if (await maybeYield(0)) break;
    const bp = resolvedBosses[rIdx];
    const constraint = getConstraint(rIdx, bp.id);
    const targetScore = constraint?.targetScore ?? getDefaultTargetScore(bp);
    const stageIds = buildStageCandidatesForRoom(bp, constraint);

    req.onProgress?.({
      done: Math.round((rIdx / resolvedBosses.length) * phase1Weight),
      total: 100,
      stage: `推演第 ${rIdx + 1}/${resolvedBosses.length} 路候选队：${bp.name}`
    });

    const bannedSet = new Set<string>(constraint?.bannedCids || []);
    // Agents locked in OTHER mutually-locked rooms are unavailable here; independent Adversity rooms can reuse them
    if (!isIndependentFlags[rIdx]) {
      for (const [lCid, ownerRoom] of lockedOwner.entries()) {
        if (ownerRoom !== rIdx) bannedSet.add(lCid);
      }
    }

    const rawLockedCids = [...new Set(constraint?.lockedCids || [])];
    const lockedCids: string[] = [];
    for (const id of rawLockedCids) {
      if (!charMap[id]) {
        warnings.push(`第 ${rIdx + 1} 路锁定角色 ${id} 不存在，已忽略。`);
      } else if (ownedSet && !ownedSet.has(id)) {
        warnings.push(`第 ${rIdx + 1} 路锁定角色 ${charMap[id].n} 不在当前可用角色池中，已忽略。`);
      } else if (bannedSet.has(id)) {
        warnings.push(`第 ${rIdx + 1} 路锁定角色 ${charMap[id].n} 同时被禁用或已在其他互斥房间锁定，已忽略。`);
      } else {
        lockedCids.push(id);
      }
    }
    const roomPool = fullPool.filter((c) => !bannedSet.has(c.id));

    if (roomPool.length < 3) {
      candidatesByRoom.push([]);
      warnings.push(`第 ${rIdx + 1} 路（${bp.name}）可用角色不足 3 人。`);
      continue;
    }

    const roomHasCarry = roomPool.some((c) => CARRY_ROLES.has(c.wt));
    const allowNoCarry = !roomHasCarry || lockedCids.length >= 3;

    const seenTrioKeys = new Set<string>();
    const rawTrios: Array<{
      trio: [AgentDef, AgentDef, AgentDef];
      prefBb?: string;
      presetFourPcs?: [string | null, string | null, string | null];
      isPreset?: boolean;
      heuristicScore: number;
    }> = [];

    const registerTrio = (
      agents: AgentDef[],
      anchorCid?: string,
      prefBb?: string,
      presetFourPcs?: [string | null, string | null, string | null],
      isPreset = false
    ) => {
      if (agents.length !== 3) return;
      const ids = agents.map((a) => a.id);
      if (new Set(ids).size !== 3) return;
      if (lockedCids.some((lc) => !ids.includes(lc))) return;
      if (!allowNoCarry && !agents.some((a) => CARRY_ROLES.has(a.wt))) return;
      const key = [...ids].sort().join("-");
      if (seenTrioKeys.has(key)) return;
      seenTrioKeys.add(key);
      const ordered = orderSquadTrio(agents, anchorCid);
      const hScore =
        (isPreset ? 500 : 0) +
        scoreAnchorAffinityForBoss(ordered[0], bp, stageBuffs) +
        scorePartnerForAnchorOnBoss(ordered[0], ordered[1], bp) +
        scorePartnerForAnchorOnBoss(ordered[0], ordered[2], bp);
      rawTrios.push({ trio: ordered, prefBb, presetFourPcs, isPreset, heuristicScore: hScore });
    };

    // 1A. Seed with curated PRESET_TEAMS that fit user's Box & room locks
    const roomPoolMap = new Map(roomPool.map((c) => [c.id, c]));
    for (const preset of PRESET_TEAMS) {
      if (!Array.isArray(preset.slots) || preset.slots.length < 3) continue;
      const pChars = preset.slots.slice(0, 3).map((sp) => roomPoolMap.get(sp[0]));
      if (pChars.every((c): c is AgentDef => Boolean(c))) {
        const fourPcs: [string | null, string | null, string | null] = [
          preset.slots[0]?.[4] ?? null,
          preset.slots[1]?.[4] ?? null,
          preset.slots[2]?.[4] ?? null
        ];
        registerTrio(pChars, pChars[0].id, preset.bangboo, fourPcs, true);
      }
    }

    // 1B. Combinatorial synergy expansion around room-affinity anchors (respecting lockedCids)
    if (lockedCids.length >= 3) {
      const trio = lockedCids.slice(0, 3).map((id) => charMap[id]);
      registerTrio(trio, trio[0].id);
    } else if (lockedCids.length === 2) {
      const a0 = charMap[lockedCids[0]];
      const a1 = charMap[lockedCids[1]];
      const thirdPool = roomPool
        .filter((p) => p.id !== a0.id && p.id !== a1.id)
        .map((p) => ({
          p,
          sc: scorePartnerForAnchorOnBoss(a0, p, bp) + scorePartnerForAnchorOnBoss(a1, p, bp)
        }))
        .sort((x, y) => y.sc - x.sc || x.p.id.localeCompare(y.p.id))
        .slice(0, 18);
      for (const { p } of thirdPool) {
        registerTrio([a0, a1, p], CARRY_ROLES.has(a0.wt) ? a0.id : a1.id);
      }
    } else {
      const lockedOnly = lockedCids.length === 1 ? charMap[lockedCids[0]] : null;
      const anchorCandidates = roomHasCarry ? roomPool.filter((c) => CARRY_ROLES.has(c.wt)) : roomPool;
      const anchorPool = lockedOnly && (CARRY_ROLES.has(lockedOnly.wt) || !roomHasCarry)
        ? [lockedOnly]
        : anchorCandidates
            .map((c) => ({ c, sc: scoreAnchorAffinityForBoss(c, bp, stageBuffs) }))
            .sort((a, b) => b.sc - a.sc || a.c.id.localeCompare(b.c.id))
            .slice(0, lockedOnly ? 8 : 10)
            .map((x) => x.c);

      for (const anc of anchorPool) {
        if (lockedOnly && lockedOnly.id !== anc.id) {
          const thirdCands = roomPool
            .filter((p) => p.id !== anc.id && p.id !== lockedOnly.id)
            .map((p) => ({ p, sc: scorePartnerForAnchorOnBoss(anc, p, bp) }))
            .sort((a, b) => b.sc - a.sc)
            .slice(0, 10);
          for (const { p } of thirdCands) {
            registerTrio([anc, lockedOnly, p], anc.id);
          }
          continue;
        }

        // Role-stratified partner list so diverse supports/stunners/sub-DPS are always explored
        const partnersScored = roomPool
          .filter((p) => p.id !== anc.id)
          .map((p) => ({ p, sc: scorePartnerForAnchorOnBoss(anc, p, bp) }))
          .sort((a, b) => b.sc - a.sc);

        const pList: AgentDef[] = [];
        const pSet = new Set<string>();
        const maxPartners = 8;
        const takeBy = (pred: (p: AgentDef) => boolean, cap: number) => {
          let added = 0;
          for (const item of partnersScored) {
            if (added >= cap || pList.length >= maxPartners) break;
            if (!pSet.has(item.p.id) && pred(item.p)) {
              pSet.add(item.p.id);
              pList.push(item.p);
              added++;
            }
          }
        };
        takeBy((p) => p.wt === "Support", 3);
        takeBy((p) => p.wt === "Stun", 3);
        takeBy((p) => p.wt === "Defense", 2);
        takeBy((p) => CARRY_ROLES.has(p.wt), 2);
        takeBy(() => true, maxPartners);

        for (let i = 0; i < pList.length; i++) {
          for (let j = i + 1; j < pList.length; j++) {
            registerTrio([anc, pList[i], pList[j]], anc.id);
          }
        }
      }
    }

    // Keep all curated presets plus highest-synergy combinatorial trios (capped for <= 3s Worker budget)
    rawTrios.sort((a, b) => b.heuristicScore - a.heuristicScore);
    const maxFastTrios = Math.max(60, topKPerRoom * 3);
    const trimmedTrios = rawTrios.length > maxFastTrios ? rawTrios.slice(0, maxFastTrios) : rawTrios;

    // 1C. Fast-mode screening using single best-matched stage buff per trio (3x speedup on DA!)
    const fastScreened: RoomSquadCandidate[] = [];
    for (let idx = 0; idx < trimmedTrios.length; idx++) {
      if (await maybeYield(idx + 1)) break;
      const item = trimmedTrios[idx];
      const fastStages = pickFastStageIdsForSquad(item.trio, stageIds, stageBuffs);
      const cand = evalTrioOnRoom(
        rIdx,
        bp,
        item.trio,
        fastStages,
        targetScore,
        true,
        item.prefBb,
        item.presetFourPcs
      );
      if (cand) fastScreened.push(cand);
    }
    if (cancelled) break;

    // 1D. Diverse Top-K pruning (calibrated fastMode <=0.6% error; final Top-N plans are 100% exact-verified below!)
    const diverseTop = selectDiverseTopK(fastScreened, topKPerRoom);
    diverseTop.sort((a, b) => b.roomScore - a.roomScore || b.teamActualDps - a.teamActualDps);
    candidatesByRoom.push(diverseTop);
  }

  if (cancelled) {
    return {
      objective,
      bosses: resolvedBosses.map((bp, i) => ({
        id: bp.id,
        name: bp.name,
        mode: bp.mode,
        targetScore: getConstraint(i, bp.id)?.targetScore ?? getDefaultTargetScore(bp),
        candidateCount: candidatesByRoom[i]?.length || 0
      })),
      solutions: [],
      candidatesByRoom,
      totalSimulated,
      nodesExplored: 0,
      cancelled: true,
      warnings,
      elapsedMs: Number((nowMs() - t0).toFixed(1))
    };
  }

  // ========================================================================
  // Phase 2: BigInt Bitmask Branch-and-Bound Disjoint Assignment
  // ========================================================================
  req.onProgress?.({ done: 78, total: 100, stage: "全局不撞人分支定界排班中..." });

  const cidToBit = new Map<string, bigint>();
  let nextBit = 0n;
  for (const roomCands of candidatesByRoom) {
    for (const c of roomCands) {
      for (const cid of c.cids) {
        if (!cidToBit.has(cid)) {
          cidToBit.set(cid, 1n << nextBit);
          nextBit += 1n;
        }
      }
    }
  }

  const maskOfCand = (c: RoomSquadCandidate): bigint =>
    (cidToBit.get(c.cids[0]) || 0n) | (cidToBit.get(c.cids[1]) || 0n) | (cidToBit.get(c.cids[2]) || 0n);

  const roomCount = resolvedBosses.length;
  const anyEmptyRoom = candidatesByRoom.some((arr) => arr.length === 0);
  let nodesExplored = 0;

  interface RawSolutionPick {
    pickedByOrigRoom: RoomSquadCandidate[];
    totalScore: number;
    minScore: number;
    minTargetRatio: number;
    roomsCleared: number;
    minMargin: number;
    totalGold: number;
    limitedSCount: number;
    anniv31GlobalCid: string | null;
    anniv31GlobalName: string | null;
    signature: string;
  }

  const searchSolutionsCap = Math.min(8, topSolutionsCap + 2);
  const topPicks: RawSolutionPick[] = [];

  if (!anyEmptyRoom) {
    // MRV ordering: explore rooms with fewer candidates first for faster branch-and-bound pruning
    const searchOrder = resolvedBosses
      .map((_, i) => i)
      .sort((a, b) => candidatesByRoom[a].length - candidatesByRoom[b].length || a - b);

    const indexedRoomCands = searchOrder.map((origIdx) =>
      candidatesByRoom[origIdx].map((cand) => ({
        cand,
        mask: maskOfCand(cand),
        ratio: cand.targetScore > 0 ? cand.roomScore / cand.targetScore : 1.0,
        margin: cand.roomScore - cand.targetScore
      }))
    );

    // Precompute optimistic suffix bounds for Branch-and-Bound pruning
    const suffixMaxScore = new Array<number>(roomCount + 1).fill(0);
    const suffixMaxClears = new Array<number>(roomCount + 1).fill(0);
    for (let d = roomCount - 1; d >= 0; d--) {
      const topScore = indexedRoomCands[d][0]?.cand.roomScore || 0;
      suffixMaxScore[d] = suffixMaxScore[d + 1] + topScore;
      const canClear = indexedRoomCands[d].some((x) => x.cand.meetsTarget) ? 1 : 0;
      suffixMaxClears[d] = suffixMaxClears[d + 1] + canClear;
    }

    const curPicked: Array<RoomSquadCandidate | null> = new Array(roomCount).fill(null);

    const getCutoff = (): RawSolutionPick | null =>
      topPicks.length >= searchSolutionsCap ? topPicks[topPicks.length - 1] : null;

    const tryInsertSolution = (pick: RawSolutionPick) => {
      const dupIdx = topPicks.findIndex((x) => x.signature === pick.signature);
      if (dupIdx >= 0) {
        if (compareSolutionMetrics(objective, pick, topPicks[dupIdx]) > 0) {
          topPicks[dupIdx] = pick;
          topPicks.sort((a, b) => compareSolutionMetrics(objective, b, a));
        }
        return;
      }
      topPicks.push(pick);
      topPicks.sort((a, b) => compareSolutionMetrics(objective, b, a));
      if (topPicks.length > searchSolutionsCap) {
        topPicks.length = searchSolutionsCap;
      }
    };

    const dfs = (
      depth: number,
      usedMask: bigint,
      accScore: number,
      accMinScore: number,
      accMinRatio: number,
      accMinMargin: number,
      accCleared: number
    ): void => {
      if (nodesExplored >= maxSearchNodes) return;
      nodesExplored++;

      const cutoff = getCutoff();
      if (cutoff) {
        if (objective === "max_total" && accScore + suffixMaxScore[depth] < cutoff.totalScore) {
          return;
        }
        if (objective === "max_min" && accMinRatio < cutoff.minTargetRatio - 1e-5) {
          return;
        }
        if (objective === "threshold_clear" && accCleared + suffixMaxClears[depth] < cutoff.roomsCleared) {
          return;
        }
      }

      if (depth === roomCount) {
        const orderedRooms = curPicked as RoomSquadCandidate[];
        const goldInfo = computeAccountGoldAcrossTeams(
          orderedRooms.map((r) => r.slots),
          charMap,
          wepMap,
          enforceSingleAnniv31
        );
        if (goldInfo.totalGold > maxTotalGold) return;

        const signature = orderedRooms.map((r) => [...r.cids].sort().join("-")).join("|");
        tryInsertSolution({
          pickedByOrigRoom: [...orderedRooms],
          totalScore: accScore,
          minScore: accMinScore,
          minTargetRatio: accMinRatio,
          roomsCleared: accCleared,
          minMargin: accMinMargin,
          totalGold: goldInfo.totalGold,
          limitedSCount: goldInfo.limitedSCount,
          anniv31GlobalCid: goldInfo.anniv31GlobalCid,
          anniv31GlobalName: goldInfo.anniv31GlobalName,
          signature
        });
        return;
      }

      const origRoomIdx = searchOrder[depth];
      const isIndep = isIndependentFlags[origRoomIdx];
      const list = indexedRoomCands[depth];
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!isIndep && (usedMask & entry.mask) !== 0n) continue;
        curPicked[origRoomIdx] = entry.cand;
        dfs(
          depth + 1,
          isIndep ? usedMask : (usedMask | entry.mask),
          accScore + entry.cand.roomScore,
          Math.min(accMinScore, entry.cand.roomScore),
          Math.min(accMinRatio, entry.ratio),
          Math.min(accMinMargin, entry.margin),
          accCleared + (entry.cand.meetsTarget ? 1 : 0)
        );
      }
      curPicked[origRoomIdx] = null;
    };

    dfs(0, 0n, 0, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 0);
  }

  // Finalize Top-N plans with unique Bangboo resolution + cross-room W-Engine lock + exact simulation
  req.onProgress?.({ done: 86, total: 100, stage: "精确复核邦布/音擎互斥、最优增益与终局分数..." });
  const finalSolutions: MultiTeamSolution[] = [];
  const exactRoomCache = new Map<string, RoomSquadCandidate>();

  for (let sIdx = 0; sIdx < topPicks.length; sIdx++) {
    if (await maybeYield(sIdx + 1)) break;
    const pick = topPicks[sIdx];
    const { chosenIds, conflicts } = assignUniqueBangboos(
      pick.pickedByOrigRoom,
      enforceUniqueBangboo,
      isIndependentFlags
    );
    const {
      slotsByRoom,
      conflicts: weaponConflicts
    } = assignUniqueWeaponsAcrossRooms(
      pick.pickedByOrigRoom,
      isIndependentFlags,
      enforceUniqueWeapons,
      opts.weaponCopyCaps,
      charMap,
      wepMap
    );

    const finalizedRooms: RoomSquadCandidate[] = [];
    for (let rIdx = 0; rIdx < pick.pickedByOrigRoom.length; rIdx++) {
      const roomCand = pick.pickedByOrigRoom[rIdx];
      const assignedBbId = chosenIds[rIdx];
      // Always pass slotsByRoom[rIdx] so curated preset fourPcs (e.g. 赤翼/星碑) & conflict-resolved W-Engines survive exact re-sim!
      const resolvedSlots = slotsByRoom[rIdx];
      const gearSig = resolvedSlots.map((s) => `${s.wid}:${s.ref}:${s.fourPc}:${s.twoPc}`).join(",");
      const exactKey = `${rIdx}|${roomCand.cids.join(",")}|${assignedBbId}|${gearSig}`;
      let exact = exactRoomCache.get(exactKey);
      if (!exact) {
        const bp = resolvedBosses[rIdx];
        const constraint = getConstraint(rIdx, bp.id);
        const allStages = buildStageCandidatesForRoom(bp, constraint);
        const trioDefs: [AgentDef, AgentDef, AgentDef] = [
          charMap[roomCand.cids[0]],
          charMap[roomCand.cids[1]],
          charMap[roomCand.cids[2]]
        ];
        // Pick optimal stage buff among all allowed buffs in fastMode, then run exact simulation on winner
        let winStage = roomCand.stageId;
        if (allStages.length > 1) {
          const stProbe = evalTrioOnRoom(
            rIdx,
            bp,
            trioDefs,
            allStages,
            roomCand.targetScore,
            true,
            assignedBbId,
            undefined,
            assignedBbId,
            resolvedSlots
          );
          if (stProbe) winStage = stProbe.stageId;
        }
        const resim = evalTrioOnRoom(
          rIdx,
          bp,
          trioDefs,
          [winStage],
          roomCand.targetScore,
          false,
          assignedBbId,
          undefined,
          assignedBbId,
          resolvedSlots
        );
        exact = resim || { ...roomCand, bangbooId: assignedBbId, slots: resolvedSlots };
        exactRoomCache.set(exactKey, exact);
      }
      finalizedRooms.push(exact);
    }

    const acctGold = computeAccountGoldAcrossTeams(
      finalizedRooms.map((r) => r.slots),
      charMap,
      wepMap,
      enforceSingleAnniv31
    );
    const totalScore = finalizedRooms.reduce((acc, r) => acc + r.roomScore, 0);
    const minScore = finalizedRooms.reduce((m, r) => Math.min(m, r.roomScore), Number.POSITIVE_INFINITY);
    const minTargetRatio = finalizedRooms.reduce(
      (m, r) => Math.min(m, r.targetScore > 0 ? r.roomScore / r.targetScore : 1.0),
      Number.POSITIVE_INFINITY
    );
    const roomsClearedCount = finalizedRooms.filter((r) => r.meetsTarget).length;
    const allTargetsMet = roomsClearedCount === finalizedRooms.length;

    const allShiyu = resolvedBosses.every((b) => b.mode === "shiyu");
    const allDa = resolvedBosses.every((b) => b.mode === "da");
    let summaryTag = `${roomsClearedCount}/${finalizedRooms.length} 路达标`;
    if (allShiyu && finalizedRooms.length === 3 && totalScore >= 100000 && allTargetsMet) {
      summaryTag = "式舆 S+ (≥10万分)";
    } else if (allDa && allTargetsMet) {
      summaryTag = `危局全 ${finalizedRooms.length * 3}★ 满星`;
    } else if (allTargetsMet) {
      summaryTag = "全路稳过目标线";
    }

    finalSolutions.push({
      rank: sIdx + 1,
      rooms: finalizedRooms,
      totalScore,
      minScore: Number.isFinite(minScore) ? minScore : 0,
      minTargetRatio: Number.isFinite(minTargetRatio) ? minTargetRatio : 0,
      roomsClearedCount,
      allTargetsMet,
      accountTotalGold: acctGold.totalGold,
      accountLimitedSCount: acctGold.limitedSCount,
      anniv31GlobalCid: acctGold.anniv31GlobalCid,
      anniv31GlobalName: acctGold.anniv31GlobalName,
      bangbooConflicts: conflicts,
      weaponConflicts,
      summaryTag
    });
  }

  // Re-sort after Bangboo/Weapon exact re-sim (deterministic tie-break via signature)
  const solSig = (s: MultiTeamSolution) => s.rooms.map((r) => [...r.cids].sort().join("-")).join("|");
  finalSolutions.sort((a, b) =>
    compareSolutionMetrics(
      objective,
      {
        totalScore: b.totalScore,
        minTargetRatio: b.minTargetRatio,
        roomsCleared: b.roomsClearedCount,
        minMargin: Math.min(...b.rooms.map((r) => r.roomScore - r.targetScore)),
        totalGold: b.accountTotalGold,
        signature: solSig(b)
      },
      {
        totalScore: a.totalScore,
        minTargetRatio: a.minTargetRatio,
        roomsCleared: a.roomsClearedCount,
        minMargin: Math.min(...a.rooms.map((r) => r.roomScore - r.targetScore)),
        totalGold: a.accountTotalGold,
        signature: solSig(a)
      }
    )
  );
  if (finalSolutions.length > topSolutionsCap) {
    finalSolutions.length = topSolutionsCap;
  }
  finalSolutions.forEach((sol, idx) => {
    sol.rank = idx + 1;
  });

  if (finalSolutions.length === 0 && !anyEmptyRoom) {
    warnings.push(
      "未能在当前角色池与约束条件下找到 100% 不撞人的多路组合（可尝试放宽「全亮额外能力」或减少房间锁定/禁用限制）。"
    );
  }

  req.onProgress?.({ done: 100, total: 100, stage: "排班求解完成" });

  return {
    objective,
    bosses: resolvedBosses.map((bp, i) => ({
      id: bp.id,
      name: bp.name,
      mode: bp.mode,
      targetScore: getConstraint(i, bp.id)?.targetScore ?? getDefaultTargetScore(bp),
      candidateCount: candidatesByRoom[i]?.length || 0
    })),
    solutions: finalSolutions,
    candidatesByRoom,
    totalSimulated,
    nodesExplored,
    cancelled: false,
    warnings,
    elapsedMs: Number((nowMs() - t0).toFixed(1))
  };
}

// ============================================================================
// Phase 3 (Optional): Multi-Team Non-Overlapping Drive Disc Allocation
// ============================================================================

/**
 * Coordinates mutually exclusive Drive Disc `uid` assignment across all 9-12
 * agents in a multi-team solution (priority: main carries first, then supports/stunners),
 * emitting a minimal borrow/swap diff list (`DiscBorrowDiff[]`).
 */
export async function solveMultiTeamDiscAllocation(
  params: MultiTeamDiscAllocationParams
): Promise<MultiTeamDiscAllocationResult> {
  const t0 = nowMs();
  const charMap = params.registries?.chars || CHAR_MAP;
  const wepMap = params.registries?.weps || SC_WEPS;
  const stageBuffs = params.registries?.stageBuffs || STAGE_BUFFS;

  const updatedRooms: RoomSquadCandidate[] = params.solution.rooms.map((r) => deepClone(r));
  const beforeScores = updatedRooms.map((r) => r.roomScore);
  const beforeTotalScore = beforeScores.reduce((a, b) => a + b, 0);

  const bossById = new Map<string, EndgameBossPreset>();
  for (const bp of ENDGAME_BOSS_PRESETS) bossById.set(bp.id, bp);
  for (const bp of params.bosses) bossById.set(bp.id, bp);

  // Build priority queue of (roomIdx, slotIdx): slot 0 (Carry) across all rooms first, then slots 1 & 2
  const tasks: Array<{ roomIdx: number; slotIdx: number; cid: string }> = [];
  for (let slotIdx = 0; slotIdx < 3; slotIdx++) {
    for (let roomIdx = 0; roomIdx < updatedRooms.length; roomIdx++) {
      const sl = updatedRooms[roomIdx].slots[slotIdx];
      if (sl?.cid && charMap[sl.cid]) {
        tasks.push({ roomIdx, slotIdx, cid: sl.cid });
      }
    }
  }

  const isIndependentFlags = updatedRooms.map((r) => {
    const bp = bossById.get(r.bossId);
    return Boolean(bp && bp.mode === "da" && bp.isAdversity && !params.enforceAdversityDisjoint);
  });
  const sharedForbiddenUids = new Set<string>();
  const indepForbiddenByRoom = new Map<number, Set<string>>();
  const getForbiddenForRoom = (rIdx: number): Set<string> => {
    if (!isIndependentFlags[rIdx]) return sharedForbiddenUids;
    let s = indepForbiddenByRoom.get(rIdx);
    if (!s) {
      s = new Set<string>();
      indepForbiddenByRoom.set(rIdx, s);
    }
    return s;
  };
  const assignedDiscUidsByCid: Record<string, string[]> = {};
  const borrowDiffs: DiscBorrowDiff[] = [];
  let cancelled = false;

  const probeVec: number[] = new Array<number>(10).fill(0);
  const probeOut: EvalSubState = {
    initAtk: 0,
    initHp: 0,
    initDef: 0,
    initCr: 0,
    initCd: 0,
    initAp: 0,
    initImpExtra: 0,
    penFlat: 0,
    combatAtk: 0,
    combatHp: 0,
    combatDef: 0,
    cCr: 0,
    cCd: 0,
    cAp: 0,
    rawDmg: 0
  };

  for (let tIdx = 0; tIdx < tasks.length; tIdx++) {
    if (params.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (params.yieldFn) {
      await params.yieldFn();
      if (params.shouldCancel?.()) {
        cancelled = true;
        break;
      }
    }

    const { roomIdx, slotIdx, cid } = tasks[tIdx];
    const room = updatedRooms[roomIdx];
    const bp = bossById.get(room.bossId);
    const ch = charMap[cid];
    if (!bp || !ch) continue;
    const roomForbiddenUids = getForbiddenForRoom(roomIdx);

    params.onProgress?.({
      done: Math.round((tIdx / Math.max(1, tasks.length)) * 90),
      total: 100,
      stage: `多队防撞车借盘 (${tIdx + 1}/${tasks.length})：${ch.n}`
    });

    const patch = buildEnvPatchForEndgamePreset(bp, room.stageId);
    const roomEnv: EnvConfig = {
      ...params.baseEnv,
      ...patch,
      bangbooId: room.bangbooId,
      bangbooStar: room.bangbooStar,
      stageId: room.stageId,
      stageBuffs: deepClone(stageBuffs[room.stageId] || stageBuffs.none),
      timelineCoupled: false
    };

    const baseSim = simulateTeamV2(room.slots, roomEnv, charMap, wepMap, { skipSoloBaseline: true });
    const baseSr = baseSim.slotResults.find((r: any) => r.slotIdx === slotIdx) || baseSim.slotResults[0];
    if (!baseSr) continue;

    const weights = getEffectiveSubWeightsForAgent(ch);
    const keySet = new Set<DiscSubKey>(getCandidateSubKeys(ch) as DiscSubKey[]);
    for (const [k, wv] of Object.entries(weights)) {
      if (wv > 0) keySet.add(k as DiscSubKey);
    }
    const relevantKeys = [...keySet];

    const memberIdx = Math.max(0, baseSim.slotResults.findIndex((r: any) => r.slotIdx === slotIdx));
    const baseRotWeight = Math.max(0.05, Number(baseSr.rotWeight) || 1.0);
    const baseCycleSec = Math.max(1.0, Number(baseSim.qaSwap?.cycleSec) || 20.0);
    const isSupportive = ch.wt === "Support" || ch.wt === "Stun" || ch.wt === "Defense";

    const workSlots: Array<SlotConfig | null> = room.slots.map((s) => ({ ...s }));
    const candSlot: SlotConfig = {
      ...room.slots[slotIdx],
      buildMode: "pieces",
      discAuto: false,
      subAuto: false
    };
    workSlots[slotIdx] = candSlot;

    // Check if discPool still has at least 1 non-forbidden disc for every slot 1..6
    const availSlotMask = [false, false, false, false, false, false];
    for (const d of params.discPool) {
      if (!d) continue;
      if (d.uid && roomForbiddenUids.has(String(d.uid))) continue;
      const sNum = Math.max(1, Math.min(6, Number(d.slot) || 1));
      availSlotMask[sNum - 1] = true;
    }
    if (!availSlotMask.every(Boolean)) {
      continue; // Preserve agent's existing build when physical disc pool is exhausted
    }

    // Cache compiled kernels per (fourPc|twoPc|d4|d5|d6) with zero-substat pieces so substats are never double-counted
    const kernelCache = new Map<string, ReturnType<typeof buildCompiledSlotKernel>["kernel"]>();
    const teamOffsetCache = new Map<string, number>();

    // Live support threshold utility estimator so Astra ATK / Lucia HP / Robin HP / Roxy CR / etc.
    // never fall into the self-CR/CD trap during Phase 3 multi-team disc borrowing!
    const teamScaleRef = Math.max(10000, Number(baseSim.teamActualDps) || 100000);
    const computeSupportThresholdBonus = (out: EvalSubState, fourPc: string): number => {
      let util = 0;
      if (ch.id === "1311") {
        // Astra Yao ATK cap: 3429 (M0) / 2963 (M2)
        const cap = (baseSr.m ?? 0) >= 2 ? 2963 : 3429;
        util += (Math.min(cap, out.initAtk) / cap) * 0.24 * teamScaleRef;
      } else if (ch.id === "1451") {
        // Lucia HP cap: ~24,000 HP for max Sheer Force buff
        util += (Math.min(24000, out.initHp) / 24000) * 0.28 * teamScaleRef;
      } else if (ch.id === "1661") {
        // Robin HP cap: 26,000 HP for max +1000 DEF buff
        const hpProg = Math.min(10000, Math.max(0, out.initHp - 16000)) / 10000;
        util += hpProg * 0.24 * teamScaleRef;
      } else if (ch.id === "1341") {
        // Zhao HP cap: 27,000 HP for max +40% DMG
        const hpProg = Math.min(12000, Math.max(0, out.initHp - 15000)) / 12000;
        util += hpProg * 0.20 * teamScaleRef;
      } else if (ch.id === "1131" || ch.id === "1151" || ch.id === "1411" || ch.id === "1421" || ch.id === "1491" || ch.id === "1391") {
        // ATK-scaling buffers (Soukaku 2500, Lucy 1923, Yuzuha 3000, Pan 3000, Chinatsu 3500, Ju Fufu 3400)
        const cap = ch.id === "1151" ? 1923 : ch.id === "1131" ? 2500 : ch.id === "1491" ? 3500 : ch.id === "1391" ? 3400 : 3000;
        util += (Math.min(cap, out.initAtk) / cap) * 0.16 * teamScaleRef;
      }
      if (ch.id === "1621" || fourPc === "山大王" || fourPc === "赤翼") {
        // 50% CR threshold for King of the Summit / Redwing Nocturne / Roxy 100% CR CD scaling
        const crCap = ch.id === "1621" ? 1.0 : 0.50;
        util += (Math.min(crCap, out.initCr) / crCap) * 0.12 * teamScaleRef;
      }
      return util;
    };

    const opt = optimizeDiscPoolExact({
      discPool: params.discPool,
      ch,
      relevantKeys,
      subWeights: weights,
      forbiddenUids: roomForbiddenUids,
      fallbackPieces: room.slots[slotIdx].pieces,
      topKVerifyCount: 24,
      evalCombo: (cand) => {
        const kKey = `${cand.fourPc}|${cand.twoPc}|${cand.d4}|${cand.d5}|${cand.d6}`;
        let kernel = kernelCache.get(kKey);
        if (!kernel) {
          const zeroSubCandSlot: SlotConfig = {
            ...candSlot,
            pieces: cand.pieces.map((p) => ({ ...deepClone(p), subs: {} })),
            fourPc: cand.fourPc,
            twoPc: cand.twoPc,
            d4: cand.d4,
            d5: cand.d5,
            d6: cand.d6
          };
          kernel = buildCompiledSlotKernel(
            baseSr.ch,
            baseSr.m,
            baseSr.w,
            baseSr.ref,
            cand.fourPc,
            cand.twoPc,
            cand.d4,
            cand.d5,
            cand.d6,
            baseSr.aa?.active ?? true,
            baseSr.tb,
            roomEnv,
            baseSim.ctx,
            zeroSubCandSlot,
            memberIdx,
            null
          ).kernel;
          kernelCache.set(kKey, kernel);
        }

        probeVec.fill(0);
        for (const [sk, sv] of Object.entries(cand.aggSubs)) {
          const idx = SUB_KEY_INDEX[sk];
          if (idx !== undefined && sv > 0) probeVec[idx] = Math.round(sv * 10) / 10;
        }
        const rawDmg = evalCompiledKernelVec(kernel, probeVec, probeOut);
        const selfDps = ((rawDmg || 0) * baseRotWeight * 20.0) / baseCycleSec;
        const threshBonus = isSupportive ? computeSupportThresholdBonus(probeOut, cand.fourPc) : 0;

        if (!isSupportive && !SQUAD_AURA_4PC_SETS.has(cand.fourPc) && cand.fourPc !== "自由") {
          return selfDps;
        }
        let offset = teamOffsetCache.get(kKey);
        if (offset === undefined) {
          candSlot.pieces = cand.pieces;
          candSlot.fourPc = cand.fourPc;
          candSlot.twoPc = cand.twoPc;
          candSlot.d4 = cand.d4;
          candSlot.d5 = cand.d5;
          candSlot.d6 = cand.d6;
          const sim = simulateTeamV2(workSlots, roomEnv, charMap, wepMap, { skipSoloBaseline: true });
          offset = (sim.teamActualDps || 0) - selfDps - threshBonus;
          teamOffsetCache.set(kKey, offset);
        }
        return selfDps + threshBonus + offset;
      },
      verifyTopK: (cand) => {
        candSlot.pieces = cand.pieces;
        candSlot.fourPc = cand.fourPc;
        candSlot.twoPc = cand.twoPc;
        candSlot.d4 = cand.d4;
        candSlot.d5 = cand.d5;
        candSlot.d6 = cand.d6;
        const sim = simulateTeamV2(workSlots, roomEnv, charMap, wepMap, { skipSoloBaseline: true });
        return sim.teamActualDps || 0;
      }
    });

    if (opt.bestPieces && opt.bestPieces.length === 6) {
      const targetSlot = room.slots[slotIdx];
      targetSlot.buildMode = "pieces";
      targetSlot.discAuto = false;
      targetSlot.subAuto = false;
      targetSlot.pieces = deepClone(opt.bestPieces);
      targetSlot.fourPc = opt.fourPc;
      targetSlot.twoPc = opt.twoPc;
      targetSlot.d4 = opt.d4;
      targetSlot.d5 = opt.d5;
      targetSlot.d6 = opt.d6;

      const assignedUids: string[] = [];
      for (let pIdx = 0; pIdx < opt.bestPieces.length; pIdx++) {
        const piece = opt.bestPieces[pIdx];
        if (!piece?.uid) continue;
        const uidStr = String(piece.uid);
        roomForbiddenUids.add(uidStr);
        assignedUids.push(uidStr);
        if (piece.equippedBy && piece.equippedBy !== cid) {
          borrowDiffs.push({
            discUid: uidStr,
            slot: piece.slot || pIdx + 1,
            set: piece.set,
            main: String(piece.main),
            fromCid: piece.equippedBy,
            fromName: charMap[piece.equippedBy]?.n || piece.equippedBy,
            toCid: cid,
            toName: ch.n,
            toRoomIdx: roomIdx,
            toRoomName: bp.name
          });
        }
      }
      const assignKey = assignedDiscUidsByCid[cid] ? `${cid}@R${roomIdx + 1}` : cid;
      assignedDiscUidsByCid[assignKey] = assignedUids;
    }
  }

  // Re-evaluate final room scores after multi-team disc assignment
  const roomScoreDeltas: MultiTeamDiscAllocationResult["roomScoreDeltas"] = [];
  let afterTotalScore = 0;

  for (let rIdx = 0; rIdx < updatedRooms.length; rIdx++) {
    const room = updatedRooms[rIdx];
    const bp = bossById.get(room.bossId);
    if (!bp) continue;
    const patch = buildEnvPatchForEndgamePreset(bp, room.stageId);
    const roomEnv: EnvConfig = {
      ...params.baseEnv,
      ...patch,
      bangbooId: room.bangbooId,
      bangbooStar: room.bangbooStar,
      stageId: room.stageId,
      stageBuffs: deepClone(stageBuffs[room.stageId] || stageBuffs.none),
      timelineCoupled: false
    };
    const sim = simulateTeamV2(room.slots, roomEnv, charMap, wepMap, { skipSoloBaseline: true });
    const est = estimateEndgamePerformance(
      sim.teamActualDps,
      sim.da3MinTotal ?? 0,
      roomEnv,
      buildSquadMetaFromSim(sim)
    );
    const extracted = extractRoomScore(bp, est, sim.teamActualDps);
    room.teamActualDps = Number(sim.teamActualDps) || 0;
    room.teamDpr = Number(sim.teamDpr) || 0;
    room.cycleSec = Number(sim.cycleSec) || 20;
    room.estimate = est;
    room.roomScore = extracted.score;
    room.meetsTarget = extracted.score >= room.targetScore;
    room.clearLabel = extracted.label;
    room.clearClass = extracted.cls;

    afterTotalScore += extracted.score;
    roomScoreDeltas.push({
      roomIdx: rIdx,
      bossId: bp.id,
      bossName: bp.name,
      beforeScore: beforeScores[rIdx] || 0,
      afterScore: extracted.score,
      delta: extracted.score - (beforeScores[rIdx] || 0)
    });
  }

  params.onProgress?.({ done: 100, total: 100, stage: "多队借盘方案完成" });

  // Reference evalSlotDamage import only if needed in future fallback paths
  void evalSlotDamage;

  return {
    updatedRooms,
    beforeTotalScore,
    afterTotalScore,
    totalScoreDelta: afterTotalScore - beforeTotalScore,
    roomScoreDeltas,
    borrowDiffs,
    assignedDiscUidsByCid,
    cancelled,
    elapsedMs: Number((nowMs() - t0).toFixed(1))
  };
}
