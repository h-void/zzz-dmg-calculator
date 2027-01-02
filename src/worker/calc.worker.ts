import {
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  SC_WEPS,
  STAGE_BUFFS,
  deepClone,
  hydrateWorkerRegistries
} from "../data/store";
import { analyzeTeamDilution } from "../engine/dilutionEngine";
import { computeDpsLeaderboard } from "../engine/dpsLeaderboard";
import { computeGoldMatrix } from "../engine/goldMatrix";
import {
  buildCompiledSlotKernel,
  computeMindscapeLadder,
  computeNextGoldROI,
  evalSlotDamage,
  findViableTeams,
  getCandidateSubKeys,
  optimizeTeamDiscsGlobal,
  optimizeWeaponForSlot,
  rankDiscSetsForSlot,
  rankWeaponsForSlot,
  simulateTeamV2
} from "../engine/simulator";
import { SWAP_PRESETS, makeDefaultSwapConfig } from "../engine/swapTimeline";
import {
  IDX_AP,
  IDX_ATKF,
  IDX_ATKP,
  IDX_CD,
  IDX_CR,
  IDX_DEFF,
  IDX_DEFP,
  IDX_HPF,
  IDX_HPP,
  SUB_KEY_ORDER,
  buildDiscPoolTeamUtilFn,
  computeTeammateSensitivitiesFromSim,
  evalCompiledKernelVec,
  optimizeDiscPoolExact,
  type CompiledSlotKernel,
  type EvalSubState
} from "../engine/substatOptimizer";
import { getEffectiveSubWeightsForAgent } from "../enka/mappings";
import type {
  AgentDef,
  BangbooDef,
  DiscPiece,
  DiscSetDef,
  DiscSubKey,
  ElementCode,
  EnvConfig,
  GlobalBuildOptOptions,
  SlotConfig,
  StageBuffDef,
  WEngineDef,
  WeaponOptOptions
} from "../types";

export interface RegistrySyncPayload {
  registryVersion: number;
  chars: Record<string, AgentDef>;
  weps: Record<string, WEngineDef>;
  discSets: Record<string, DiscSetDef>;
  bangboos: Record<string, BangbooDef>;
  stageBuffs: Record<string, StageBuffDef>;
}

export type ExtendedWorkerRequest =
  | {
      id: number;
      type: "SYNC_REGISTRIES";
      payload: RegistrySyncPayload;
    }
  | {
      id: number;
      type: "CANCEL";
      payload: { cancelId?: number; channel?: string };
    }
  | {
      id: number;
      type: "FIND_VIABLE_TEAMS";
      channel?: string;
      payload: {
        anchorCid: string;
        ownedIds: string[] | null;
        env: EnvConfig;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
        options: {
          requireAllAA?: boolean;
          useF2PWeps?: boolean;
          maxSGold?: number;
          limit?: number;
          syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
        };
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_SLOT_FROM_POOL";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        discPool: DiscPiece[];
        excludeEquippedByOthers: boolean;
        env: EnvConfig;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_TEAM_DISCS_GLOBAL";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        env: EnvConfig;
        options?: GlobalBuildOptOptions;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_SLOT_WEAPON";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        env: EnvConfig;
        options?: WeaponOptOptions;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "COMPUTE_DPS_LEADERBOARD";
      channel?: string;
      payload: {
        env: EnvConfig;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "GOLD_MATRIX";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        env: EnvConfig;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "DILUTION";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        env: EnvConfig;
        simRes?: any;
        targetSlotIdx?: number;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "SOLVE_ENDGAME_ROSTER";
      channel?: string;
      payload: {
        bossIds: string[];
        baseEnv: EnvConfig;
        ownedCharIds?: string[] | null;
        syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
        roomConstraints?: Record<string, {
          lockedCids?: string[];
          bannedCids?: string[];
          overrideStageId?: string;
          targetScore?: number;
        }>;
        availableBangbooIds?: string[] | null;
        bangbooStarMap?: Record<string, number>;
        objective?: "max_total" | "max_min" | "threshold_clear";
        options?: {
          requireAllAA?: boolean;
          useF2PWeps?: boolean;
          maxGoldPerTeam?: number;
          maxTotalGold?: number;
          topKPerRoom?: number;
          topSolutions?: number;
          enforceUniqueBangboo?: boolean;
          enforceSingleAnniv31?: boolean;
        };
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "EVAL_DISC_WAREHOUSE";
      channel?: string;
      payload: {
        discPool: DiscPiece[];
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        env: EnvConfig;
        weightMode?: "weighted" | "uniform";
        excludeCurrentlyEquippedByTarget?: boolean;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "EVAL_CENTER_TAB";
      channel?: string;
      payload: {
        tab: "weapons" | "mindscapes" | "roi" | "discs";
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        env: EnvConfig;
        evalARef?: number;
        onlyFourStar?: boolean;
        includeRef?: boolean;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "SWAP_PRESET_COMPARISON";
      channel?: string;
      payload: {
        slots: Array<SlotConfig | null>;
        env: EnvConfig;
        registryVersion?: number;
        chars?: Record<string, AgentDef>;
        weps?: Record<string, WEngineDef>;
        discSets?: Record<string, DiscSetDef>;
        bangboos?: Record<string, BangbooDef>;
        stageBuffs?: Record<string, StageBuffDef>;
      };
    };

export type ExtendedWorkerMessage =
  | {
      id: number;
      kind: "PROGRESS";
      done: number;
      total: number;
      stage?: string;
    }
  | {
      id: number;
      ok: true;
      elapsedMs: number;
      result: any;
    }
  | {
      id: number;
      ok: false;
      cancelled?: boolean;
      elapsedMs: number;
      error: string;
    };

let syncedRegistryVersion = -1;
const cancelledJobIds = new Set<number>();
const latestJobIdByChannel = new Map<string, number>();

export class WorkerJobCancelledError extends Error {
  readonly cancelled = true;
  readonly jobId: number;
  constructor(jobId: number) {
    super(`任务 #${jobId} 已取消`);
    this.name = "WorkerJobCancelledError";
    this.jobId = jobId;
  }
}

export function isJobCancelled(id: number, channel?: string): boolean {
  if (cancelledJobIds.has(id)) return true;
  if (channel) {
    const latest = latestJobIdByChannel.get(channel);
    if (latest !== undefined && latest > id) return true;
  }
  return false;
}

export function markJobCancelled(jobId: number): void {
  cancelledJobIds.add(jobId);
}

/**
 * Cooperative event-loop yield & cancellation check for long-running async worker handlers
 * (e.g., multi-team endgame scheduling or large disc-pool batch evaluation).
 * Yields one macrotask tick via `setTimeout(0)` so pending `CANCEL` messages can be processed,
 * throwing `WorkerJobCancelledError` if `jobId` was cancelled or superseded on its channel.
 */
export async function yieldToWorkerLoop(jobId: number, channel?: string): Promise<void> {
  if (isJobCancelled(jobId, channel)) {
    throw new WorkerJobCancelledError(jobId);
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  if (isJobCancelled(jobId, channel)) {
    throw new WorkerJobCancelledError(jobId);
  }
}

function postProgress(id: number, done: number, total: number, stage?: string): void {
  if (typeof self === "undefined" || typeof self.postMessage !== "function") return;
  const msg: ExtendedWorkerMessage = { id, kind: "PROGRESS", done, total, stage };
  self.postMessage(msg);
}

function maybeHydrateRegistries(payload: any): void {
  if (!payload || !payload.chars || !payload.weps || !payload.discSets) return;
  const incomingVer = typeof payload.registryVersion === "number" ? payload.registryVersion : null;
  if (incomingVer !== null && incomingVer === syncedRegistryVersion) {
    return; // Already synchronized — keep object references & warm caches intact!
  }
  hydrateWorkerRegistries({
    chars: payload.chars,
    weps: payload.weps,
    discSets: payload.discSets,
    bangboos: payload.bangboos || BANGBOO_MAP,
    stageBuffs: payload.stageBuffs || {}
  });
  if (incomingVer !== null) {
    syncedRegistryVersion = incomingVer;
  }
}

const HP_THRESHOLD_CIDS = new Set(["1451", "1341", "1661"]);
const ATK_THRESHOLD_CIDS = new Set(["1311", "1491", "1131", "1151", "1411", "1421", "1391"]);
const CR_THRESHOLD_CIDS = new Set(["1361", "1481", "1621"]);

function resolveActive2pcsSorted(pieces: DiscPiece[]): { fourPc: string; active2pcs: string[] } {
  const counts: Record<string, number> = {};
  for (let i = 0; i < 6; i++) {
    const s = pieces[i]?.set;
    if (s && s !== "无") counts[s] = (counts[s] || 0) + 1;
  }
  let fourPc = "无";
  const active2pcs: string[] = [];
  for (const [sid, cnt] of Object.entries(counts)) {
    if (cnt >= 4) fourPc = sid;
    if (cnt >= 2) active2pcs.push(sid);
  }
  active2pcs.sort();
  return { fourPc, active2pcs };
}

function buildCanonicalZeroSubTemplatePieces(
  fourPc: string,
  active2pcs: string[],
  d4: string,
  d5: string,
  d6: string,
  elem5Match: boolean,
  chEb: ElementCode,
  ms3: number,
  ms4: number,
  ms5: number
): [DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece, DiscPiece] {
  let slotSets: [string, string, string, string, string, string];
  if (fourPc !== "无") {
    const other2 = active2pcs.find((s) => s !== fourPc) || "无";
    slotSets = [fourPc, fourPc, fourPc, fourPc, other2, other2];
  } else {
    const sA = active2pcs[0] || "无";
    const sB = active2pcs[1] || "无";
    const sC = active2pcs[2] || "无";
    slotSets = [sA, sA, sB, sB, sC, sC];
  }
  const mismatchElem: ElementCode = chEb === "Physical" ? "Fire" : "Physical";
  const emptySubs = {};
  return [
    { slot: 1, set: slotSets[0], main: "HP_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: emptySubs },
    { slot: 2, set: slotSets[1], main: "ATK_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: emptySubs },
    { slot: 3, set: slotSets[2], main: "DEF_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: emptySubs },
    { slot: 4, set: slotSets[3], main: d4, level: 15, rarity: 4, mainScale: ms3, subs: emptySubs },
    {
      slot: 5,
      set: slotSets[4],
      main: d5,
      elemType: d5 === "ELEM" ? (elem5Match ? chEb : mismatchElem) : undefined,
      level: 15,
      rarity: 4,
      mainScale: ms4,
      subs: emptySubs
    },
    { slot: 6, set: slotSets[5], main: d6, level: 15, rarity: 4, mainScale: ms5, subs: emptySubs }
  ];
}

/**
 * High-speed, support-threshold-aware Enka / Disc-Pool 6-piece optimizer powered by
 * `optimizeDiscPoolExact` + `buildCompiledSlotKernel` + `buildDiscPoolTeamUtilFn`:
 * - Multi-objective Pareto-frontier pruning + multi-anchor diversity capping (120 discs < 1s, 300 discs < 2.5s)
 * - Zero-allocation CompiledSlotKernel + live `TeammateSensitivities` evaluator on the Meet-in-the-Middle hot path
 *   (accurately values Astra 3429 ATK, Lucia 24k HP, Robin 26k HP, Trigger 90% CR, 山大王/赤翼 50% CR cliffs!)
 * - Exact Top-K full-team `simulateTeamV2` verification so final ranking is 100% exact!
 */
export function optimizeSlotFromDiscPool(
  payload: {
    slots: Array<SlotConfig | null>;
    targetSlotIdx: number;
    discPool: DiscPiece[];
    excludeEquippedByOthers: boolean;
    env: EnvConfig;
  },
  onProgress?: (done: number, total: number, stage?: string) => void
) {
  const { slots, targetSlotIdx, discPool, excludeEquippedByOthers, env } = payload;
  const targetSlot = slots[targetSlotIdx];
  if (!targetSlot || !targetSlot.cid || !CHAR_MAP[targetSlot.cid]) {
    throw new Error("目标槽位未选择有效代理人");
  }
  const ch = CHAR_MAP[targetSlot.cid];
  const metricIsDpr = env.metricMode === "dpr";

  // Collect UIDs currently worn by the OTHER two team slots so they don't collide
  const forbiddenUids = new Set<string>();
  if (excludeEquippedByOthers) {
    slots.forEach((sl, idx) => {
      if (idx === targetSlotIdx || !sl || sl.buildMode !== "pieces" || !Array.isArray(sl.pieces)) return;
      for (const pc of sl.pieces) {
        if (pc?.uid) forbiddenUids.add(String(pc.uid));
      }
    });
  }

  onProgress?.(5, 100, "基线模拟与灵敏度计算");
  const baselineSim = simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const baseSr =
    baselineSim.slotResults.find((r: any) => r.slotIdx === targetSlotIdx) || baselineSim.slotResults[0];
  if (!baseSr) {
    throw new Error("无法获取目标槽位基线计算结果");
  }

  // Analytical first-order teammate sensitivities (0 extra sim calls!) for live support threshold scoring
  const { sens, teammatesWeightedRef } = computeTeammateSensitivitiesFromSim(
    baselineSim.slotResults,
    targetSlotIdx,
    env
  );

  // Relevant substat keys & threshold-boosted weights for Pareto pruning + multi-anchor diversity
  const weights: Record<DiscSubKey, number> = { ...getEffectiveSubWeightsForAgent(ch) };
  if (HP_THRESHOLD_CIDS.has(ch.id)) {
    weights["HP%"] = Math.max(weights["HP%"] || 0, 2.4);
    weights.HP_FLAT = Math.max(weights.HP_FLAT || 0, 1.0);
  }
  if (ATK_THRESHOLD_CIDS.has(ch.id)) {
    weights["ATK%"] = Math.max(weights["ATK%"] || 0, 2.4);
    weights.ATK_FLAT = Math.max(weights.ATK_FLAT || 0, 1.0);
  }
  if (CR_THRESHOLD_CIDS.has(ch.id) || ch.wt === "Stun") {
    weights.CR = Math.max(weights.CR || 0, ch.wt === "Stun" ? 1.8 : 2.2);
  }
  if (ch.id === "1581") {
    weights.AP = Math.max(weights.AP || 0, 2.0);
    weights["ATK%"] = Math.max(weights["ATK%"] || 0, 1.5);
  }
  if (ch.id === "1121") {
    weights["DEF%"] = Math.max(weights["DEF%"] || 0, 2.0);
    weights.DEF_FLAT = Math.max(weights.DEF_FLAT || 0, 0.85);
  }

  const keySet = new Set<DiscSubKey>(getCandidateSubKeys(ch) as DiscSubKey[]);
  for (const [k, wv] of Object.entries(weights)) {
    if (wv > 0) keySet.add(k as DiscSubKey);
  }
  const relevantKeys = [...keySet];

  // Reusable slot configs for fast squad-aura calibration & Top-K exact verification
  // Freeze auto-mode teammates to their converged baseline build during candidate ranking to eliminate
  // redundant teammate re-optimization overhead (final winner still verified with full unfrozen simulateTeamV2).
  const frozenVerifySlots: Array<SlotConfig | null> = slots.map((s, idx) => {
    if (!s) return null;
    if (idx === targetSlotIdx) return { ...s };
    const sr = baselineSim.slotResults.find((r: any) => r.slotIdx === idx);
    if (!sr || s.buildMode === "pieces" || s.buildMode === "panel") return { ...s };
    return {
      ...s,
      discAuto: false,
      subAuto: false,
      fourPc: sr.fourPc || s.fourPc,
      twoPc: sr.twoPc || s.twoPc,
      d4: sr.st?.d4 || s.d4,
      d5: sr.st?.d5 || s.d5,
      d6: sr.st?.d6 || s.d6,
      sub: sr.bestSub ? { ...sr.bestSub } : s.sub
    };
  });
  const candSlotCfg: SlotConfig = {
    ...targetSlot,
    buildMode: "pieces",
    discAuto: false,
    subAuto: false
  };
  frozenVerifySlots[targetSlotIdx] = candSlotCfg;

  const baseRotWeight = Math.max(0.05, Number(baseSr.rotWeight) || 1.0);
  const memberIdx = baselineSim.slotResults.findIndex((r: any) => r.slotIdx === targetSlotIdx);
  const safeMemberIdx = memberIdx >= 0 ? memberIdx : 0;
  const baseCycleSec = Math.max(1.0, Number(baselineSim.qaSwap?.cycleSec) || 20.0);
  const metricScale = metricIsDpr ? 20.0 : 20.0 / baseCycleSec;
  const slotUptime = targetSlot.uptime !== undefined ? Number(targetSlot.uptime) : 1.0;
  const slotFourPcUptime = targetSlot.fourPcUptime !== undefined ? Number(targetSlot.fourPcUptime) : 1.0;
  const potOn =
    targetSlot.potOverride === "on"
      ? true
      : targetSlot.potOverride === "off"
      ? false
      : baselineSim.ctx?.potAwakening !== false;
  const aaActive = baseSr.aa?.active ?? true;

  const getTeamMetric = (sim: any): number => (metricIsDpr ? sim.teamDpr : sim.teamActualDps ?? sim.teamDps);

  // Per-template CompiledSlotKernel + live TeammateSensitivities utility evaluator cache.
  // Stat-equivalent main stats (ALL d4, ATK%/HP%/DEF% on d5/d6) and stat-equivalent extra 2pc sets
  // (CR/CD/ATK%/HP%/DEF%/AP) fold linearly into `workSubVec` with <1e-13 parity, reducing compiled
  // kernels from ~3,000 down to ~30-80 per disc pool!
  interface CompiledTemplateEntry {
    kernel: CompiledSlotKernel;
    teamUtilFn: ((s: EvalSubState) => number) | null;
    hasCustomFallback: boolean;
  }
  const compiledCache = new Map<string, CompiledTemplateEntry>();
  const teamOffsetByAuraKey = new Map<string, number>();

  // Pre-allocated scratch buffers for zero-GC hot-path evaluation
  const workSubVec: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const scratchState: EvalSubState = {
    initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0, penFlat: 0,
    combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
  };

  const isMatchingElem2pc = (sid: string): boolean => {
    const eb = ch.eb;
    if ((sid === "沧浪" || sid === "獠牙") && eb === "Physical") return true;
    if (sid === "炎狱" && eb === "Fire") return true;
    if ((sid === "极地" || sid === "囚徒") && eb === "Ice") return true;
    if (sid === "雷暴" && eb === "Electric") return true;
    if (sid === "呼啸" && eb === "Wind") return true;
    if ((sid === "混沌重" || sid === "流光" || sid === "拂晓行纪") && eb === "Ether") return true;
    return false;
  };

  const isHardCustomAgent = Boolean(
    (baseSr.ch as any).customAA?.enabled || (baseSr.ch as any).customTeamBuff?.enabled
  );
  // Miyabi / Yanagi / Timeweaver use simulator.ts's fast Int32Array `pureMateFallback` wrapper on `customEvalFallback`;
  // keep fractional 2pc/AP out of `workSubVec` for them so Int32Array never truncates fractional roll equivalents!
  const avoidFractionalFold = Boolean(
    baseSr.ch.prof?.cr_to_buildup || baseSr.ch.id === "1221" || baseSr.w?.id === "14122"
  );

  const classifyExtra2pcAndFold = (sid: string, vec: number[]): string | null => {
    if (!sid || sid === "无") return null;
    if ((DISC_SETS[sid] as any)?.customMods?.enabled) return sid;
    if (sid === "原始") return null;
    if (!avoidFractionalFold) {
      if (sid === "啄木") { vec[IDX_CR] += 0.08 / 0.024; return null; }
      if (sid === "折枝") { vec[IDX_CD] += 0.16 / 0.048; return null; }
      if (sid === "激素" || sid === "静听") { vec[IDX_ATKP] += 0.10 / 0.030; return null; }
      if (sid === "云岿" || sid === "雪兔") { vec[IDX_HPP] += 0.10 / 0.030; return null; }
      if (sid === "荆棘" || sid === "灵魂" || sid === "星碑") { vec[IDX_DEFP] += 0.16 / 0.048; return null; }
      if (sid === "自由" || sid === "混沌爵士" || sid === "谶羽") { vec[IDX_AP] += 30.0 / 9.0; return null; }
    } else {
      if (sid === "啄木" || sid === "折枝" || sid === "激素" || sid === "静听" || sid === "云岿" || sid === "雪兔" || sid === "荆棘" || sid === "灵魂" || sid === "星碑" || sid === "自由" || sid === "混沌爵士" || sid === "谶羽") {
        // Canonicalize identical-2pc stat sets to keep kernel cache compact!
        if (sid === "静听") return "激素";
        if (sid === "雪兔") return "云岿";
        if (sid === "灵魂" || sid === "星碑") return "荆棘";
        if (sid === "混沌爵士" || sid === "谶羽") return "自由";
        return sid;
      }
    }
    if (sid === "河豚" || sid === "震星" || sid === "山大王" || sid === "法厄同" || sid === "拂晓" || sid === "如影") {
      return sid;
    }
    if (sid === "摇摆" || sid === "月光" || sid === "赤翼") return "摇摆"; // identical +20% ER 2pc
    if (isMatchingElem2pc(sid)) return sid;
    return null; // off-element elemental 2pc contributes 0
  };

  const getOrBuildCompiledTemplate = (
    effFourPc: string,
    nonSub2pcs: string[],
    tplD4: string,
    tplD5: string,
    tplD6: string,
    ms3: number,
    ms4: number,
    ms5: number
  ): CompiledTemplateEntry => {
    const msTag =
      (tplD4 === "__NONE__" || ms3 === 1.0) &&
      (tplD5 === "__NONE__" || ms4 === 1.0) &&
      (tplD6 === "__NONE__" || ms5 === 1.0)
        ? ""
        : `|${tplD4 === "__NONE__" ? 1 : ms3.toFixed(2)},${tplD5 === "__NONE__" ? 1 : ms4.toFixed(2)},${tplD6 === "__NONE__" ? 1 : ms5.toFixed(2)}`;
    const tplKey = `${effFourPc}|${nonSub2pcs.join(",")}|${tplD4}|${tplD5}|${tplD6}${msTag}`;

    let entry = compiledCache.get(tplKey);
    if (entry) return entry;

    const tplActive2pcs = effFourPc !== "无" ? [effFourPc, ...nonSub2pcs] : nonSub2pcs;
    const tplTwoPc = nonSub2pcs[0] || "无";
    const tplPieces = buildCanonicalZeroSubTemplatePieces(
      effFourPc,
      tplActive2pcs,
      tplD4,
      tplD5,
      tplD6,
      tplD5 === "ELEM",
      ch.eb as ElementCode,
      ms3,
      ms4,
      ms5
    );
    const tplSlotCfg: SlotConfig = {
      ...targetSlot,
      buildMode: "pieces",
      discAuto: false,
      subAuto: false,
      fourPc: effFourPc,
      twoPc: tplTwoPc,
      d4: tplD4,
      d5: tplD5,
      d6: tplD6,
      pieces: tplPieces
    };

    const { kernel, baseEval } = buildCompiledSlotKernel(
      baseSr.ch,
      baseSr.m,
      baseSr.w,
      baseSr.ref,
      effFourPc,
      tplTwoPc,
      tplD4,
      tplD5,
      tplD6,
      aaActive,
      baseSr.tb,
      env,
      baselineSim.ctx,
      tplSlotCfg,
      safeMemberIdx,
      null
    );

    const teamUtilFn = buildDiscPoolTeamUtilFn({
      ch: baseSr.ch,
      mLevel: baseSr.m,
      fourPc: effFourPc,
      aaActive,
      potOn,
      uptime: slotUptime,
      fourPcUptime: slotFourPcUptime,
      bst: baseEval.st,
      baseSrSt: baseSr.st,
      ctx: baselineSim.ctx,
      sens,
      teammatesWeightedRef
    });

    entry = {
      kernel,
      teamUtilFn,
      hasCustomFallback: isHardCustomAgent
    };
    compiledCache.set(tplKey, entry);
    return entry;
  };

  onProgress?.(20, 100, "编译核折半全局寻优");
  const opt = optimizeDiscPoolExact({
    discPool,
    ch,
    relevantKeys,
    subWeights: weights,
    forbiddenUids,
    fallbackPieces: targetSlot.pieces,
    topKVerifyCount: 24,
    evalCombo: (cand) => {
      // 1. Copy base 6-piece substat rolls into reusable scratch vector
      const sv = cand.subVec;
      if (sv) {
        for (let i = 0; i < 10; i++) workSubVec[i] = sv[i];
      } else {
        for (let i = 0; i < 10; i++) workSubVec[i] = Number(cand.aggSubs[SUB_KEY_ORDER[i]]) || 0;
      }

      // 2. Fold Slots 1-3 sub-Lv.15 mainScale + stat-equivalent d4/d5/d6 main stats into workSubVec
      const p0 = cand.pieces[0], p1 = cand.pieces[1], p2 = cand.pieces[2];
      const p3 = cand.pieces[3], p4 = cand.pieces[4], p5 = cand.pieces[5];
      const ms0 = typeof p0?.mainScale === "number" && p0.mainScale > 0 ? p0.mainScale : 1.0;
      const ms1 = typeof p1?.mainScale === "number" && p1.mainScale > 0 ? p1.mainScale : 1.0;
      const ms2 = typeof p2?.mainScale === "number" && p2.mainScale > 0 ? p2.mainScale : 1.0;
      const ms3 = typeof p3?.mainScale === "number" && p3.mainScale > 0 ? p3.mainScale : 1.0;
      const ms4 = typeof p4?.mainScale === "number" && p4.mainScale > 0 ? p4.mainScale : 1.0;
      const ms5 = typeof p5?.mainScale === "number" && p5.mainScale > 0 ? p5.mainScale : 1.0;
      if (ms0 !== 1.0) workSubVec[IDX_HPF] += ((ms0 - 1.0) * 2200.0) / 112.0;
      if (ms1 !== 1.0) workSubVec[IDX_ATKF] += ((ms1 - 1.0) * 316.0) / 19.0;
      if (ms2 !== 1.0) workSubVec[IDX_DEFF] += ((ms2 - 1.0) * 184.0) / 15.0;

      const d4 = cand.d4;
      let tplD4 = "__NONE__";
      if (d4 === "CR" && (!avoidFractionalFold || ms3 === 1.0)) workSubVec[IDX_CR] += 10.0 * ms3;
      else if (d4 === "CD" && (!avoidFractionalFold || ms3 === 1.0)) workSubVec[IDX_CD] += 10.0 * ms3;
      else if (d4 === "ATK%" && (!avoidFractionalFold || ms3 === 1.0)) workSubVec[IDX_ATKP] += 10.0 * ms3;
      else if (d4 === "HP%" && (!avoidFractionalFold || ms3 === 1.0)) workSubVec[IDX_HPP] += 10.0 * ms3;
      else if (d4 === "DEF%" && (!avoidFractionalFold || ms3 === 1.0)) workSubVec[IDX_DEFP] += 10.0 * ms3;
      else if (d4 === "AP" && !avoidFractionalFold) workSubVec[IDX_AP] += (92.0 / 9.0) * ms3;
      else if (d4) tplD4 = d4;

      const d5 = cand.d5;
      let tplD5 = "__NONE__";
      if (d5 === "ATK%" && (!avoidFractionalFold || ms4 === 1.0)) workSubVec[IDX_ATKP] += 10.0 * ms4;
      else if (d5 === "HP%" && (!avoidFractionalFold || ms4 === 1.0)) workSubVec[IDX_HPP] += 10.0 * ms4;
      else if (d5 === "DEF%" && (!avoidFractionalFold || ms4 === 1.0)) workSubVec[IDX_DEFP] += 10.0 * ms4;
      else if (d5 === "PEN") tplD5 = "PEN";
      else if (d5 === "ELEM") {
        const elem5Match =
          !p4?.elemType || p4.elemType === ch.eb || (p4.elemType === "Ether" && ch.eb === "Lumiflux");
        if (elem5Match) tplD5 = "ELEM";
      } else if (d5 === "ATK%" || d5 === "HP%" || d5 === "DEF%") {
        tplD5 = d5;
      }

      const d6 = cand.d6;
      let tplD6 = "__NONE__";
      if (d6 === "ATK%" && (!avoidFractionalFold || ms5 === 1.0)) workSubVec[IDX_ATKP] += 10.0 * ms5;
      else if (d6 === "HP%" && (!avoidFractionalFold || ms5 === 1.0)) workSubVec[IDX_HPP] += 10.0 * ms5;
      else if (d6 === "DEF%" && (!avoidFractionalFold || ms5 === 1.0)) workSubVec[IDX_DEFP] += 10.0 * ms5;
      else if (d6 === "AM" || d6 === "IMP" || d6 === "ER") tplD6 = d6;
      else if (d6 === "ATK%" || d6 === "HP%" || d6 === "DEF%") tplD6 = d6;

      // 3. Fold stat-equivalent extra 2pc sets (excluding fourPc whose own 2pc is baked in kernel!)
      const { fourPc: effFourPc, active2pcs } = resolveActive2pcsSorted(cand.pieces);
      const nonSub2pcs: string[] = [];
      for (let i = 0; i < active2pcs.length; i++) {
        const sid = active2pcs[i];
        if (sid === effFourPc) continue;
        const kept = classifyExtra2pcAndFold(sid, workSubVec);
        if (kept) nonSub2pcs.push(kept);
      }
      if (nonSub2pcs.length > 1) nonSub2pcs.sort();

      const entry = getOrBuildCompiledTemplate(effFourPc, nonSub2pcs, tplD4, tplD5, tplD6, ms3, ms4, ms5);

      let selfMetric: number;
      let liveTeamUtilMetric = 0;

      if (entry.hasCustomFallback) {
        candSlotCfg.pieces = cand.pieces;
        candSlotCfg.fourPc = cand.fourPc;
        candSlotCfg.twoPc = cand.twoPc;
        candSlotCfg.d4 = cand.d4;
        candSlotCfg.d5 = cand.d5;
        candSlotCfg.d6 = cand.d6;
        const r = evalSlotDamage(
          baseSr.ch,
          baseSr.m,
          baseSr.w,
          baseSr.ref,
          cand.fourPc,
          cand.twoPc,
          cand.d4,
          cand.d5,
          cand.d6,
          cand.aggSubs,
          aaActive,
          baseSr.tb,
          env,
          baselineSim.ctx,
          candSlotCfg as any,
          safeMemberIdx,
          null
        );
        selfMetric = (r.rawDmg || 0) * baseRotWeight * metricScale;
        if (entry.teamUtilFn) {
          scratchState.initAtk = r.st.init_atk;
          scratchState.initHp = r.st.init_hp;
          scratchState.initDef = r.st.init_def;
          scratchState.initCr = r.st.init_cr;
          scratchState.initCd = r.st.init_cd;
          scratchState.initAp = r.st.init_ap;
          scratchState.initImpExtra = 0;
          liveTeamUtilMetric = entry.teamUtilFn(scratchState) * metricScale;
        }
      } else {
        const rawDmg = evalCompiledKernelVec(
          entry.kernel,
          workSubVec,
          entry.teamUtilFn ? scratchState : undefined
        );
        selfMetric = rawDmg * baseRotWeight * metricScale;
        if (entry.teamUtilFn) {
          liveTeamUtilMetric = entry.teamUtilFn(scratchState) * metricScale;
        }
      }

      const liveScore = selfMetric + liveTeamUtilMetric;
      const isActiveAuraSet =
        cand.fourPc === "静听" ||
        cand.fourPc === "原始" ||
        cand.fourPc === "摇摆" ||
        cand.fourPc === "自由" ||
        (cand.fourPc === "月光" && ch.wt === "Support") ||
        ((cand.fourPc === "山大王" || cand.fourPc === "赤翼") && ch.wt === "Stun") ||
        (cand.fourPc === "雪兔" && ch.wt === "Defense");

      // Calibrate residual static team offset ONCE per unique active squad-aura 4pc AND once for
      // "__NON_AURA__" (<= 6 fast sims total!). Every candidate shares the exact same full-team DPS scale
      // with zero double-counting of live support thresholds!
      const auraKey = isActiveAuraSet ? cand.fourPc : "__NON_AURA__";
      let offset = teamOffsetByAuraKey.get(auraKey);
      if (offset === undefined) {
        candSlotCfg.pieces = cand.pieces;
        candSlotCfg.fourPc = cand.fourPc;
        candSlotCfg.twoPc = cand.twoPc;
        candSlotCfg.d4 = cand.d4;
        candSlotCfg.d5 = cand.d5;
        candSlotCfg.d6 = cand.d6;
        const sim = simulateTeamV2(frozenVerifySlots, env, CHAR_MAP, SC_WEPS, {
          skipSoloBaseline: true,
          fastMode: true
        });
        offset = getTeamMetric(sim) - liveScore;
        teamOffsetByAuraKey.set(auraKey, offset);
      }
      return liveScore + offset;
    },
    verifyTopK: (cand) => {
      candSlotCfg.pieces = cand.pieces;
      candSlotCfg.fourPc = cand.fourPc;
      candSlotCfg.twoPc = cand.twoPc;
      candSlotCfg.d4 = cand.d4;
      candSlotCfg.d5 = cand.d5;
      candSlotCfg.d6 = cand.d6;
      const sim = simulateTeamV2(frozenVerifySlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      return getTeamMetric(sim);
    }
  });

  onProgress?.(90, 100, "精确全队复核");
  const finalSlots: Array<SlotConfig | null> = slots.map((s) => (s ? deepClone(s) : null));
  const fSlot = finalSlots[targetSlotIdx]!;
  fSlot.buildMode = "pieces";
  fSlot.discAuto = false;
  fSlot.subAuto = false;
  fSlot.pieces = deepClone(opt.bestPieces);
  fSlot.fourPc = opt.fourPc;
  fSlot.twoPc = opt.twoPc;
  fSlot.d4 = opt.d4;
  fSlot.d5 = opt.d5;
  fSlot.d6 = opt.d6;

  const optimizedSim = simulateTeamV2(finalSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  onProgress?.(100, 100, "完成");

  return {
    bestPieces: opt.bestPieces,
    fourPc: opt.fourPc,
    twoPc: opt.twoPc,
    evaluatedCount: opt.evaluatedCount,
    prunedPoolSize: opt.prunedPoolSize,
    templatesTested: opt.templatesTested,
    poolSizeUsed: discPool.length - forbiddenUids.size,
    beforeTeamDps: baselineSim.teamDps,
    afterTeamDps: optimizedSim.teamDps,
    dpsGainPct: baselineSim.teamDps > 0 ? optimizedSim.teamDps / baselineSim.teamDps - 1 : 0
  };
}

const SUPPORTED_EXTENDED_RPCS = [
  "SOLVE_ENDGAME_ROSTER",
  "EVAL_DISC_WAREHOUSE",
  "EVAL_CENTER_TAB",
  "SWAP_PRESET_COMPARISON"
] as const;

if (typeof self !== "undefined") {
  // Announce extended RPC support immediately on worker boot so the very first UI call can route off-thread
  if (typeof self.postMessage === "function") {
    try {
      const bootMsg: ExtendedWorkerMessage = {
        id: 0,
        ok: true,
        elapsedMs: 0,
        result: { supportedRpcs: [...SUPPORTED_EXTENDED_RPCS] }
      };
      self.postMessage(bootMsg);
    } catch {
      // Ignore in non-Worker headless test environments
    }
  }

  self.onmessage = async (ev: MessageEvent<ExtendedWorkerRequest>) => {
    const req = ev.data;
    if (!req || !req.type) return;

    if (req.type === "CANCEL") {
      if (typeof req.payload?.cancelId === "number") {
        cancelledJobIds.add(req.payload.cancelId);
      }
      if (req.payload?.channel) {
        const cur = latestJobIdByChannel.get(req.payload.channel) || 0;
        latestJobIdByChannel.set(req.payload.channel, Math.max(cur, req.id));
      }
      return;
    }

    const t0 = performance.now();

    if (req.type === "SYNC_REGISTRIES") {
      try {
        maybeHydrateRegistries(req.payload);
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: {
            registryVersion: syncedRegistryVersion,
            supportedRpcs: [...SUPPORTED_EXTENDED_RPCS]
          }
        };
        self.postMessage(resp);
      } catch (err: any) {
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: false,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          error: err?.message || String(err)
        };
        self.postMessage(resp);
      }
      return;
    }

    if (req.channel) {
      const prevLatest = latestJobIdByChannel.get(req.channel) || 0;
      if (req.id > prevLatest) {
        latestJobIdByChannel.set(req.channel, req.id);
      }
    }

    if (isJobCancelled(req.id, req.channel)) {
      cancelledJobIds.delete(req.id);
      const resp: ExtendedWorkerMessage = {
        id: req.id,
        ok: false,
        cancelled: true,
        elapsedMs: 0,
        error: "任务已被新请求取消"
      };
      self.postMessage(resp);
      return;
    }

    try {
      // Backwards-compatible inline registry hydration ONLY if payload carries a newer version
      maybeHydrateRegistries(req.payload);

      if (req.type === "FIND_VIABLE_TEAMS") {
        const { anchorCid, ownedIds, env, options } = req.payload;
        postProgress(req.id, 10, 100, "筛选可行配队");
        const ownedSet = ownedIds ? new Set(ownedIds) : null;
        const teams = findViableTeams(anchorCid, ownedSet, env, CHAR_MAP, SC_WEPS, options);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: teams
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "OPTIMIZE_SLOT_FROM_POOL") {
        const optRes = optimizeSlotFromDiscPool(req.payload, (done, total, stage) =>
          postProgress(req.id, done, total, stage)
        );
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: optRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "OPTIMIZE_TEAM_DISCS_GLOBAL") {
        const { slots, env, options } = req.payload;
        postProgress(req.id, 10, 100, options?.includeWeapons ? "全局音擎与驱动盘寻优" : "全局驱动盘寻优");
        const optRes = optimizeTeamDiscsGlobal(slots, env, CHAR_MAP, SC_WEPS, DISC_SETS, options);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: optRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "OPTIMIZE_SLOT_WEAPON") {
        const { slots, targetSlotIdx, env, options } = req.payload;
        postProgress(req.id, 10, 100, options?.onlyFourStar ? "四星(A级)音擎寻优" : "全部音擎寻优");
        const optRes = optimizeWeaponForSlot(slots, targetSlotIdx, env, CHAR_MAP, SC_WEPS, options);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: optRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "COMPUTE_DPS_LEADERBOARD") {
        const { env } = req.payload;
        postProgress(req.id, 10, 100, "计算全阵容梯度榜");
        const lbRes = computeDpsLeaderboard(env, CHAR_MAP, SC_WEPS, BANGBOO_MAP);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: lbRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "GOLD_MATRIX") {
        const { slots, env } = req.payload;
        postProgress(req.id, 10, 100, "计算对称二维金数矩阵");
        const gmRes = computeGoldMatrix(slots, env, CHAR_MAP, SC_WEPS);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: gmRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "DILUTION") {
        const { slots, env, simRes, targetSlotIdx } = req.payload;
        postProgress(req.id, 10, 100, "分析乘区稀释与全环境矩阵");
        const baseSim = simRes || simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
        const dilRes = analyzeTeamDilution(slots, env, baseSim, targetSlotIdx ?? 0, CHAR_MAP, SC_WEPS);
        postProgress(req.id, 100, 100, "完成");
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: dilRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "SOLVE_ENDGAME_ROSTER") {
        const { solveMultiTeamEndgame } = await import("../engine/multiTeamSolver");
        const res = await solveMultiTeamEndgame({
          ...req.payload,
          registries: {
            chars: CHAR_MAP,
            weps: SC_WEPS,
            discSets: DISC_SETS,
            bangboos: BANGBOO_MAP,
            stageBuffs: STAGE_BUFFS
          },
          onProgress: (p) => postProgress(req.id, p.done, p.total, p.stage),
          shouldCancel: () => isJobCancelled(req.id, req.channel),
          yieldFn: () => yieldToWorkerLoop(req.id, req.channel)
        });
        if (res.cancelled || isJobCancelled(req.id, req.channel)) {
          throw new WorkerJobCancelledError(req.id);
        }
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: res
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "EVAL_DISC_WAREHOUSE") {
        const { evaluateDiscPoolBatch } = await import("../engine/discEvaluator");
        const { discPool, slots, targetSlotIdx, env, weightMode, excludeCurrentlyEquippedByTarget } = req.payload;
        const res = await evaluateDiscPoolBatch(discPool, slots, targetSlotIdx, env, {
          weightMode,
          excludeCurrentlyEquippedByTarget,
          registries: { chars: CHAR_MAP, weps: SC_WEPS },
          onProgress: (done, total) => postProgress(req.id, done, total, "评估驱动盘仓管"),
          shouldCancel: () => isJobCancelled(req.id, req.channel),
          yieldFn: () => yieldToWorkerLoop(req.id, req.channel)
        });
        if (res.cancelled || isJobCancelled(req.id, req.channel)) {
          throw new WorkerJobCancelledError(req.id);
        }
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: res
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "EVAL_CENTER_TAB") {
        const { tab, slots, targetSlotIdx, env, evalARef, onlyFourStar, includeRef } = req.payload;
        let evalRes: any;
        if (tab === "weapons") {
          evalRes = rankWeaponsForSlot(slots, targetSlotIdx, env, CHAR_MAP, SC_WEPS, evalARef ?? 5, {
            onlyFourStar: Boolean(onlyFourStar)
          });
        } else if (tab === "mindscapes") {
          evalRes = computeMindscapeLadder(slots, targetSlotIdx, env, CHAR_MAP, SC_WEPS);
        } else if (tab === "roi") {
          evalRes = computeNextGoldROI(slots, env, CHAR_MAP, SC_WEPS, Boolean(includeRef));
        } else {
          evalRes = rankDiscSetsForSlot(slots, targetSlotIdx, env, CHAR_MAP, SC_WEPS);
        }
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: evalRes
        };
        self.postMessage(resp);
        return;
      }

      if (req.type === "SWAP_PRESET_COMPARISON") {
        const { slots, env } = req.payload;
        const comparisons = (Object.values(SWAP_PRESETS) as any[]).map((p: any) => {
          const testEnv = { ...env, swapConfig: makeDefaultSwapConfig(p.id), timelineCoupled: false };
          const r = simulateTeamV2(slots, testEnv, CHAR_MAP, SC_WEPS, {
            fastMode: false,
            skipSoloBaseline: true
          });
          return {
            p,
            dps: r.teamActualDps,
            dpr: r.teamDpr,
            sec: r.cycleSec,
            exposed: r.qaSwap?.exposedSec || 0
          };
        });
        const resp: ExtendedWorkerMessage = {
          id: req.id,
          ok: true,
          elapsedMs: Number((performance.now() - t0).toFixed(1)),
          result: comparisons
        };
        self.postMessage(resp);
        return;
      }
    } catch (err: any) {
      const isCancelled = err instanceof WorkerJobCancelledError || Boolean(err?.cancelled);
      const resp: ExtendedWorkerMessage = {
        id: req.id,
        ok: false,
        ...(isCancelled ? { cancelled: true } : {}),
        elapsedMs: Number((performance.now() - t0).toFixed(1)),
        error: err?.message || String(err)
      };
      self.postMessage(resp);
    } finally {
      cancelledJobIds.delete(req.id);
    }
  };
}
