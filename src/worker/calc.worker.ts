import {
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  SC_WEPS,
  deepClone,
  hydrateWorkerRegistries
} from "../data/store";
import { analyzeTeamDilution } from "../engine/dilutionEngine";
import { computeDpsLeaderboard } from "../engine/dpsLeaderboard";
import { SQUAD_AURA_4PC_SETS } from "../engine/formulas";
import { computeGoldMatrix } from "../engine/goldMatrix";
import {
  evalSlotDamage,
  findViableTeams,
  getCandidateSubKeys,
  optimizeTeamDiscsGlobal,
  optimizeWeaponForSlot,
  simulateTeamV2
} from "../engine/simulator";
import { optimizeDiscPoolExact } from "../engine/substatOptimizer";
import { getEffectiveSubWeightsForAgent } from "../enka/mappings";
import type {
  AgentDef,
  BangbooDef,
  DiscPiece,
  DiscSetDef,
  DiscSubKey,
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

function isJobCancelled(id: number, channel?: string): boolean {
  if (cancelledJobIds.has(id)) return true;
  if (channel) {
    const latest = latestJobIdByChannel.get(channel);
    if (latest !== undefined && latest > id) return true;
  }
  return false;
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

/**
 * Exact Enka / Disc-Pool 6-piece optimizer powered by `optimizeDiscPoolExact`:
 * - True multi-objective Pareto-frontier pruning per `(slot, set, main, elemMatch)` (0 Pareto pieces deleted!)
 * - Set-template guided Meet-in-the-Middle search over ALL pool-supported 4pc+2pc, 4pc+flex, 2+2+2 & flex builds
 * - Fast single-slot `evalSlotDamage` + per-(4pc,2pc) team-buff delta baseline for Support/Stun/Aura sets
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

  onProgress?.(5, 100, "基线模拟与帕累托剪枝");
  const baselineSim = simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const baseSr =
    baselineSim.slotResults.find((r: any) => r.slotIdx === targetSlotIdx) || baselineSim.slotResults[0];
  if (!baseSr) {
    throw new Error("无法获取目标槽位基线计算结果");
  }

  // Relevant substat keys for true Pareto dominance (includes character candidate keys + non-zero weighted keys)
  const weights = getEffectiveSubWeightsForAgent(ch);
  const keySet = new Set<DiscSubKey>(getCandidateSubKeys(ch) as DiscSubKey[]);
  for (const [k, wv] of Object.entries(weights)) {
    if (wv > 0) keySet.add(k as DiscSubKey);
  }
  const relevantKeys = [...keySet];

  // Reusable workSlots for exact full-team template calibration & Top-K verification
  const workSlots: Array<SlotConfig | null> = slots.map((s) => (s ? { ...s } : null));
  const candSlotCfg: SlotConfig = {
    ...targetSlot,
    buildMode: "pieces",
    discAuto: false,
    subAuto: false
  };
  workSlots[targetSlotIdx] = candSlotCfg;

  const isSupportiveRole = ch.wt === "Support" || ch.wt === "Stun" || ch.wt === "Defense";
  const baseRotWeight = Math.max(0.05, Number(baseSr.rotWeight) || 1.0);
  const memberIdx = baselineSim.slotResults.findIndex((r: any) => r.slotIdx === targetSlotIdx);
  const safeMemberIdx = memberIdx >= 0 ? memberIdx : 0;
  const baseCycleSec = Math.max(1.0, Number(baselineSim.qaSwap?.cycleSec) || 20.0);

  // Cache team-level delta (`teamMetric - selfContribution`) per unique `(fourPc, twoPc)` template
  // so Squad-Aura 4pc sets (静听/月光/山大王/赤翼/雪兔/原始/摇摆/自由) & Support/Stun buffs are accurately valued!
  const teamOffsetBySetKey = new Map<string, number>();
  const getTeamMetric = (sim: any): number => (metricIsDpr ? sim.teamDpr : sim.teamActualDps ?? sim.teamDps);

  const evalSingleSlotSelf = (pieces: DiscPiece[], fourPc: string, twoPc: string, d4: string, d5: string, d6: string, aggSubs: Record<string, number>): number => {
    candSlotCfg.pieces = pieces;
    candSlotCfg.fourPc = fourPc;
    candSlotCfg.twoPc = twoPc;
    candSlotCfg.d4 = d4;
    candSlotCfg.d5 = d5;
    candSlotCfg.d6 = d6;
    const r = evalSlotDamage(
      baseSr.ch,
      baseSr.m,
      baseSr.w,
      baseSr.ref,
      fourPc,
      twoPc,
      d4,
      d5,
      d6,
      aggSubs,
      baseSr.aa?.active ?? true,
      baseSr.tb,
      env,
      baselineSim.ctx,
      candSlotCfg,
      safeMemberIdx,
      null
    );
    const weighted = (r.rawDmg || 0) * baseRotWeight;
    return metricIsDpr ? weighted * 20.0 : (weighted * 20.0) / baseCycleSec;
  };

  onProgress?.(20, 100, "折半帕累托全局寻优");
  const opt = optimizeDiscPoolExact({
    discPool,
    ch,
    relevantKeys,
    forbiddenUids,
    fallbackPieces: targetSlot.pieces,
    topKVerifyCount: 24,
    evalCombo: (cand) => {
      const selfMetric = evalSingleSlotSelf(
        cand.pieces,
        cand.fourPc,
        cand.twoPc,
        cand.d4,
        cand.d5,
        cand.d6,
        cand.aggSubs
      );
      const needsTemplateTeamCalib =
        isSupportiveRole || SQUAD_AURA_4PC_SETS.has(cand.fourPc) || cand.fourPc === "自由";
      if (!needsTemplateTeamCalib) {
        return selfMetric;
      }
      const setKey = isSupportiveRole
        ? `${cand.fourPc}|${cand.twoPc}|${cand.d4}|${cand.d5}|${cand.d6}`
        : `${cand.fourPc}|${cand.twoPc}`;
      let offset = teamOffsetBySetKey.get(setKey);
      if (offset === undefined) {
        candSlotCfg.pieces = cand.pieces;
        candSlotCfg.fourPc = cand.fourPc;
        candSlotCfg.twoPc = cand.twoPc;
        candSlotCfg.d4 = cand.d4;
        candSlotCfg.d5 = cand.d5;
        candSlotCfg.d6 = cand.d6;
        const sim = simulateTeamV2(workSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
        offset = getTeamMetric(sim) - selfMetric;
        teamOffsetBySetKey.set(setKey, offset);
      }
      return selfMetric + offset;
    },
    verifyTopK: (cand) => {
      candSlotCfg.pieces = cand.pieces;
      candSlotCfg.fourPc = cand.fourPc;
      candSlotCfg.twoPc = cand.twoPc;
      candSlotCfg.d4 = cand.d4;
      candSlotCfg.d5 = cand.d5;
      candSlotCfg.d6 = cand.d6;
      const sim = simulateTeamV2(workSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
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

if (typeof self !== "undefined") {
  self.onmessage = (ev: MessageEvent<ExtendedWorkerRequest>) => {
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
          result: { registryVersion: syncedRegistryVersion }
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
    } catch (err: any) {
      const resp: ExtendedWorkerMessage = {
        id: req.id,
        ok: false,
        elapsedMs: Number((performance.now() - t0).toFixed(1)),
        error: err?.message || String(err)
      };
      self.postMessage(resp);
    } finally {
      cancelledJobIds.delete(req.id);
    }
  };
}
