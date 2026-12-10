import {
  BANGBOO_MAP,
  CHAR_MAP,
  DISC_SETS,
  SC_WEPS,
  STAGE_BUFFS,
  getRegistryVersion
} from "../data/store";
import type { TeamDilutionAnalysis } from "../engine/dilutionEngine";
import type { LeaderboardComputeResult } from "../engine/dpsLeaderboard";
import type { GoldMatrixResult } from "../engine/goldMatrix";
import type {
  DiscPiece,
  EnvConfig,
  GlobalBuildOptOptions,
  GlobalDiscOptResult,
  SlotConfig,
  SlotWeaponOptResult,
  WeaponOptOptions
} from "../types";
import type { ExtendedWorkerMessage, ExtendedWorkerRequest } from "./calc.worker";

const DEFAULT_WORKER_TIMEOUT_MS = 30_000;

export interface WorkerProgress {
  done: number;
  total: number;
  stage?: string;
}

export interface WorkerCallOptions {
  onProgress?: (progress: WorkerProgress) => void;
  timeoutMs?: number;
  /** When true, supersedes any in-flight request on the same channel with WorkerCancelledError */
  latestWins?: boolean;
}

export class WorkerCancelledError extends Error {
  readonly cancelled = true;
  constructor(message = "后台计算任务已被新请求取消") {
    super(message);
    this.name = "WorkerCancelledError";
  }
}

let workerInstance: Worker | null = null;
let lastSyncedRegistryVersion = -1;
let consecutiveTimeouts = 0;
let seqId = 1;

interface PendingEntry {
  channel?: string;
  resolve: (val: { result: any; elapsedMs: number }) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: WorkerProgress) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<number, PendingEntry>();
const activeJobByChannel = new Map<string, number>();

function resetWorkerWithError(err: Error): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // Ignore terminate errors
    }
    workerInstance = null;
  }
  lastSyncedRegistryVersion = -1;
  consecutiveTimeouts = 0;
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(err);
  }
  pending.clear();
  activeJobByChannel.clear();
}

function getWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!workerInstance) {
    lastSyncedRegistryVersion = -1;
    workerInstance = new Worker(new URL("./calc.worker.ts", import.meta.url), { type: "module" });
    workerInstance.onmessage = (ev: MessageEvent<ExtendedWorkerMessage>) => {
      const msg = ev.data;
      if (!msg) return;
      const entry = pending.get(msg.id);
      if (!entry) return;

      // Progress event — notify caller without resolving/removing pending job
      if ("kind" in msg && msg.kind === "PROGRESS") {
        entry.onProgress?.({ done: msg.done, total: msg.total, stage: msg.stage });
        return;
      }

      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (entry.channel && activeJobByChannel.get(entry.channel) === msg.id) {
        activeJobByChannel.delete(entry.channel);
      }
      consecutiveTimeouts = 0;

      if ("ok" in msg && msg.ok) {
        if (msg.elapsedMs > 0) {
          updatePerfBadge(`Worker 后台: ${msg.elapsedMs} ms`);
        }
        entry.resolve({ result: msg.result, elapsedMs: msg.elapsedMs });
      } else {
        const errMsg = "error" in msg ? msg.error : "Worker 未知错误";
        if ("cancelled" in msg && msg.cancelled) {
          entry.reject(new WorkerCancelledError(errMsg));
        } else {
          entry.reject(new Error(errMsg));
        }
      }
    };
    workerInstance.onerror = (err) => {
      resetWorkerWithError(new Error(err.message || "Worker 执行错误"));
    };
  }
  return workerInstance;
}

/**
 * Sends a lightweight `SYNC_REGISTRIES` RPC ONLY when `getRegistryVersion()` has changed
 * since the last sync — eliminating 198KB structured-clone overhead and keeping worker-side
 * object references & caches warm across requests!
 */
function ensureRegistriesSynced(w: Worker): void {
  const curVer = getRegistryVersion();
  if (curVer === lastSyncedRegistryVersion) return;
  const syncId = seqId++;
  const syncReq: ExtendedWorkerRequest = {
    id: syncId,
    type: "SYNC_REGISTRIES",
    payload: {
      registryVersion: curVer,
      chars: CHAR_MAP,
      weps: SC_WEPS,
      discSets: DISC_SETS,
      bangboos: BANGBOO_MAP,
      stageBuffs: STAGE_BUFFS
    }
  };
  lastSyncedRegistryVersion = curVer;
  w.postMessage(syncReq);
}

/**
 * Cancels any in-flight job on `channel` (latest-wins superseding).
 */
export function cancelWorkerChannel(channel: string): void {
  const prevId = activeJobByChannel.get(channel);
  if (prevId === undefined) return;
  activeJobByChannel.delete(channel);
  const entry = pending.get(prevId);
  if (entry) {
    clearTimeout(entry.timer);
    pending.delete(prevId);
    entry.reject(new WorkerCancelledError());
  }
  if (workerInstance) {
    const cancelReq: ExtendedWorkerRequest = {
      id: seqId++,
      type: "CANCEL",
      payload: { cancelId: prevId, channel }
    };
    workerInstance.postMessage(cancelReq);
  }
}

function postWorkerRequest<T>(
  req: ExtendedWorkerRequest,
  channel?: string,
  callOpts?: WorkerCallOptions,
  defaultTimeoutMs = DEFAULT_WORKER_TIMEOUT_MS
): Promise<{ result: T; elapsedMs: number }> {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error("当前环境不支持 Web Worker"));
  }

  // Latest-wins cancellation on the same interactive channel (does NOT disturb other channels!)
  if (channel && callOpts?.latestWins) {
    cancelWorkerChannel(channel);
  }

  ensureRegistriesSynced(w);

  const timeoutMs = callOpts?.timeoutMs ?? defaultTimeoutMs;
  if (channel && "channel" in req) {
    (req as any).channel = channel;
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const stillPending = pending.get(req.id);
      if (!stillPending) return;
      // Isolated per-job timeout: ONLY reject THIS timed-out job; never kill unrelated pending jobs!
      pending.delete(req.id);
      if (channel && activeJobByChannel.get(channel) === req.id) {
        activeJobByChannel.delete(channel);
      }
      consecutiveTimeouts++;
      try {
        w.postMessage({
          id: seqId++,
          type: "CANCEL",
          payload: { cancelId: req.id, channel }
        } satisfies ExtendedWorkerRequest);
      } catch {
        // Ignore postMessage errors if worker already closed
      }
      stillPending.reject(new Error(`后台计算超时 (${Math.round(timeoutMs / 1000)}s)`));
      // Only recycle a truly wedged worker if no unrelated jobs are pending and consecutive timeouts >= 2
      if (pending.size === 0 && consecutiveTimeouts >= 2) {
        resetWorkerWithError(new Error("后台 Worker 连续无响应，已自动重启"));
      }
    }, timeoutMs);

    pending.set(req.id, {
      channel,
      resolve,
      reject,
      onProgress: callOpts?.onProgress,
      timer
    });
    if (channel) {
      activeJobByChannel.set(channel, req.id);
    }
    w.postMessage(req);
  });
}

export function updatePerfBadge(text: string): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById("workerPerfBadge");
  if (el) el.textContent = text;
}

export function runWorkerFindViableTeams(
  anchorCid: string,
  ownedIds: string[] | null,
  env: EnvConfig,
  options: {
    requireAllAA?: boolean;
    useF2PWeps?: boolean;
    maxSGold?: number;
    limit?: number;
    syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
  },
  callOpts?: WorkerCallOptions
): Promise<{ result: any[]; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "FIND_VIABLE_TEAMS",
    channel: "viable_teams",
    payload: {
      anchorCid,
      ownedIds,
      env,
      options
    }
  };
  return postWorkerRequest<any[]>(req, "viable_teams", { latestWins: true, ...callOpts });
}

export function runWorkerOptimizeSlotFromPool(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  discPool: DiscPiece[],
  excludeEquippedByOthers: boolean,
  env: EnvConfig,
  callOpts?: WorkerCallOptions
): Promise<{
  result: {
    bestPieces: DiscPiece[];
    fourPc: string;
    twoPc: string;
    evaluatedCount: number;
    prunedPoolSize?: number;
    templatesTested?: number;
    poolSizeUsed: number;
    beforeTeamDps: number;
    afterTeamDps: number;
    dpsGainPct: number;
  };
  elapsedMs: number;
}> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "OPTIMIZE_SLOT_FROM_POOL",
    channel: "disc_pool",
    payload: {
      slots,
      targetSlotIdx,
      discPool,
      excludeEquippedByOthers,
      env
    }
  };
  return postWorkerRequest(req, "disc_pool", { latestWins: true, ...callOpts });
}

export function runWorkerOptimizeTeamDiscsGlobal(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  options?: GlobalBuildOptOptions,
  callOpts?: WorkerCallOptions
): Promise<{ result: GlobalDiscOptResult; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "OPTIMIZE_TEAM_DISCS_GLOBAL",
    channel: "global_disc_opt",
    payload: {
      slots,
      env,
      options
    }
  };
  return postWorkerRequest<GlobalDiscOptResult>(req, "global_disc_opt", { latestWins: true, ...callOpts });
}

export function runWorkerOptimizeSlotWeapon(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig,
  options?: WeaponOptOptions,
  callOpts?: WorkerCallOptions
): Promise<{ result: SlotWeaponOptResult; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "OPTIMIZE_SLOT_WEAPON",
    channel: `slot_wep_opt_${targetSlotIdx}`,
    payload: {
      slots,
      targetSlotIdx,
      env,
      options
    }
  };
  return postWorkerRequest<SlotWeaponOptResult>(req, `slot_wep_opt_${targetSlotIdx}`, { latestWins: true, ...callOpts });
}

export function runWorkerComputeDpsLeaderboard(
  env: EnvConfig,
  callOpts?: WorkerCallOptions
): Promise<{ result: LeaderboardComputeResult; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "COMPUTE_DPS_LEADERBOARD",
    channel: "leaderboard",
    payload: { env }
  };
  return postWorkerRequest<LeaderboardComputeResult>(req, "leaderboard", { latestWins: true, ...callOpts }, 45_000);
}

export function runGoldMatrixInWorker(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  callOpts?: WorkerCallOptions
): Promise<{ result: GoldMatrixResult | null; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "GOLD_MATRIX",
    channel: "gold_matrix",
    payload: { slots, env }
  };
  return postWorkerRequest<GoldMatrixResult | null>(req, "gold_matrix", { latestWins: true, ...callOpts });
}

export function runDilutionInWorker(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  simRes?: any,
  targetSlotIdx = 0,
  callOpts?: WorkerCallOptions
): Promise<{ result: TeamDilutionAnalysis | null; elapsedMs: number }> {
  const id = seqId++;
  const req: ExtendedWorkerRequest = {
    id,
    type: "DILUTION",
    channel: "dilution",
    payload: { slots, env, simRes, targetSlotIdx }
  };
  return postWorkerRequest<TeamDilutionAnalysis | null>(req, "dilution", { latestWins: true, ...callOpts });
}
