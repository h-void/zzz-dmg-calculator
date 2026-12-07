import { BANGBOO_MAP, CHAR_MAP, DISC_SETS, SC_WEPS, STAGE_BUFFS } from "../data/store";
import type { DiscPiece, EnvConfig, SlotConfig, WorkerRequest, WorkerResponse } from "../types";

const DEFAULT_WORKER_TIMEOUT_MS = 30_000;

let workerInstance: Worker | null = null;
let seqId = 1;
const pending = new Map<
  number,
  {
    resolve: (val: { result: any; elapsedMs: number }) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function resetWorkerWithError(err: Error): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // Ignore terminate errors
    }
    workerInstance = null;
  }
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(err);
  }
  pending.clear();
}

function getWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!workerInstance) {
    workerInstance = new Worker(new URL("./calc.worker.ts", import.meta.url), { type: "module" });
    workerInstance.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      updatePerfBadge(`Worker 后台: ${msg.elapsedMs} ms`);
      if (msg.ok) {
        entry.resolve({ result: msg.result, elapsedMs: msg.elapsedMs });
      } else {
        entry.reject(new Error((msg as { error: string }).error));
      }
    };
    workerInstance.onerror = (err) => {
      resetWorkerWithError(new Error(err.message || "Worker 执行错误"));
    };
  }
  return workerInstance;
}

function postWorkerRequest<T>(req: WorkerRequest, timeoutMs = DEFAULT_WORKER_TIMEOUT_MS): Promise<{ result: T; elapsedMs: number }> {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error("当前环境不支持 Web Worker"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pending.has(req.id)) {
        pending.delete(req.id);
        resetWorkerWithError(new Error(`后台计算超时 (${Math.round(timeoutMs / 1000)}s)，已自动中止`));
        reject(new Error(`后台计算超时 (${Math.round(timeoutMs / 1000)}s)`));
      }
    }, timeoutMs);
    pending.set(req.id, { resolve, reject, timer });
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
  }
): Promise<{ result: any[]; elapsedMs: number }> {
  const id = seqId++;
  const req: WorkerRequest = {
    id,
    type: "FIND_VIABLE_TEAMS",
    payload: {
      anchorCid,
      ownedIds,
      env,
      chars: CHAR_MAP,
      weps: SC_WEPS,
      discSets: DISC_SETS,
      bangboos: BANGBOO_MAP,
      stageBuffs: STAGE_BUFFS,
      options
    }
  };
  return postWorkerRequest<any[]>(req);
}

export function runWorkerOptimizeSlotFromPool(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  discPool: DiscPiece[],
  excludeEquippedByOthers: boolean,
  env: EnvConfig
): Promise<{
  result: {
    bestPieces: DiscPiece[];
    fourPc: string;
    twoPc: string;
    evaluatedCount: number;
    poolSizeUsed: number;
    beforeTeamDps: number;
    afterTeamDps: number;
    dpsGainPct: number;
  };
  elapsedMs: number;
}> {
  const id = seqId++;
  const req: WorkerRequest = {
    id,
    type: "OPTIMIZE_SLOT_FROM_POOL",
    payload: {
      slots,
      targetSlotIdx,
      discPool,
      excludeEquippedByOthers,
      env,
      chars: CHAR_MAP,
      weps: SC_WEPS,
      discSets: DISC_SETS,
      bangboos: BANGBOO_MAP,
      stageBuffs: STAGE_BUFFS
    }
  };
  return postWorkerRequest(req);
}

export function runWorkerOptimizeTeamDiscsGlobal(
  slots: Array<SlotConfig | null>,
  env: EnvConfig
): Promise<{ result: import("../types").GlobalDiscOptResult; elapsedMs: number }> {
  const id = seqId++;
  const req: WorkerRequest = {
    id,
    type: "OPTIMIZE_TEAM_DISCS_GLOBAL",
    payload: {
      slots,
      env,
      chars: CHAR_MAP,
      weps: SC_WEPS,
      discSets: DISC_SETS,
      bangboos: BANGBOO_MAP,
      stageBuffs: STAGE_BUFFS
    }
  };
  return postWorkerRequest<import("../types").GlobalDiscOptResult>(req);
}

export function runWorkerComputeDpsLeaderboard(
  env: EnvConfig
): Promise<{ result: import("../engine/dpsLeaderboard").LeaderboardComputeResult; elapsedMs: number }> {
  const id = seqId++;
  const req: WorkerRequest = {
    id,
    type: "COMPUTE_DPS_LEADERBOARD",
    payload: {
      env,
      chars: CHAR_MAP,
      weps: SC_WEPS,
      discSets: DISC_SETS,
      bangboos: BANGBOO_MAP,
      stageBuffs: STAGE_BUFFS
    }
  };
  return postWorkerRequest<import("../engine/dpsLeaderboard").LeaderboardComputeResult>(req, 45_000);
}
