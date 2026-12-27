// ============================================================================
// ZZZ v3.4 60 FPS Deterministic Action State Machine (.blk-Ready)
// Layer 1: Theoretical Ceiling (0f reaction, 100% cancel & parry, timer freeze)
// Layer 2: Human Execution Perturbation (P90 +6f / P50 +12f / P20 +22f) & Cliffs
// ============================================================================
// Zero DOM dependencies, zero runtime external dependencies.
// `tsc --noEmit` & Node `--test` compatible.
// ============================================================================

import type { ActionCategory, ActionFrameSpec, EnvConfig } from "../types";
import {
  type EndgameBossPreset,
  type EndgameSquadMeta,
  SHIYU_TIME_BRACKETS,
  buildEndgameSquadMeta,
  estimateEndgamePerformance,
  resolveBossMechanicPhases,
  resolveMatchedEndgamePreset
} from "./endgameBenchmarks";
import { getMovePoolForChar } from "./swapTimeline";

export const LOGIC_FPS = 60;
export const SWITCH_CD_FRAMES = 60; // 1.0s normal switch cooldown
export const DISORDER_ICD_FRAMES = 180; // 3.0s Disorder / Vortex ICD
export const MAX_DECIBELS = 3000;
export const MAX_ASSIST_POINTS = 6;
export const DA_STAGE_FRAMES = 180 * LOGIC_FPS; // 10,800 frames
export const SHIYU_STAGE_FRAMES = 300 * LOGIC_FPS; // 18,000 frames

interface RegisteredBlkEntry {
  cid: string;
  spec: ActionFrameSpec;
}

const BLK_FRAME_REGISTRY = new Map<string, RegisteredBlkEntry>();

function inferCidFromSpec(spec: ActionFrameSpec & { cid?: string }): string {
  if (spec.cid) return String(spec.cid);
  const m = /^(\d{4})[_:-]/.exec(spec.actionId);
  return m ? m[1] : "";
}

/**
 * Registers `.blk` 60 FPS frame dumps exported via `scripts/import-blk-frames.mjs`.
 * Matches against active agents via optional `cid` field or `<cid>_` prefix on `actionId`.
 */
export function registerBlkActionFrameDump(
  specs: Array<ActionFrameSpec & { cid?: string }>
): number {
  let count = 0;
  for (const s of specs) {
    if (!s || !s.actionId) continue;
    const cid = inferCidFromSpec(s);
    const totalFrames = Math.max(1, Math.round(Number(s.totalFrames) || 60));
    const firstSwapFrame = Math.max(0, Math.min(totalFrames, Math.round(Number(s.firstSwapFrame) || totalFrames)));
    const firstDodgeCancelFrame = Math.max(0, Math.min(totalFrames, Math.round(Number(s.firstDodgeCancelFrame) || firstSwapFrame)));
    const firstComboFrame = Math.max(0, Math.min(totalFrames, Math.round(Number(s.firstComboFrame) || firstSwapFrame)));
    const normalized: ActionFrameSpec = {
      ...s,
      totalFrames,
      firstSwapFrame,
      firstDodgeCancelFrame,
      firstComboFrame,
      hitFrames: Array.isArray(s.hitFrames)
        ? s.hitFrames.map((f) => Math.max(0, Math.min(totalFrames, Math.round(f))))
        : [Math.round(firstSwapFrame * 0.45)],
      frameHaltTotal: Math.max(0, Math.round(Number(s.frameHaltTotal) || 0)),
      timerFreezeFrames: Math.max(0, Math.round(Number(s.timerFreezeFrames) || 0)),
      invulnRanges: Array.isArray(s.invulnRanges)
        ? s.invulnRanges.map(([a, b]) => [Math.max(0, Math.round(a)), Math.min(totalFrames, Math.round(b))])
        : undefined,
      frameSource: "blk_exact"
    };
    const key = `${cid}:${normalized.actionId}`;
    BLK_FRAME_REGISTRY.set(key, { cid, spec: normalized });
    count++;
  }
  return count;
}

export function clearBlkActionFrameDumps(): void {
  BLK_FRAME_REGISTRY.clear();
}

export function getRegisteredActionFrames(cid?: string): ActionFrameSpec[] {
  const out: ActionFrameSpec[] = [];
  for (const entry of BLK_FRAME_REGISTRY.values()) {
    if (!cid || entry.cid === cid) out.push(entry.spec);
  }
  return out;
}

function getBestBlkSpecForCat(cid: string, cat: ActionCategory): ActionFrameSpec | null {
  for (const entry of BLK_FRAME_REGISTRY.values()) {
    if (entry.cid === cid && entry.spec.cat === cat) return entry.spec;
  }
  return null;
}

export interface FrameSwitchCheckInput {
  cid: string;
  frame: number;
  trigger: "normal" | "quick_assist" | "chain" | "parry_assist";
  switchCdUntilFrame: Record<string, number>;
}

/**
 * Verifies 60f (1.0s) switch cooldown legality and authentic bypass rules:
 * `quick_assist`, `chain`, and `parry_assist` bypass the normal 1.0s switch CD.
 */
export function canSwitchToAgentAtFrame(input: FrameSwitchCheckInput): {
  allowed: boolean;
  waitFrames: number;
  bypassedCd: boolean;
} {
  const cdUntil = input.switchCdUntilFrame[input.cid] || 0;
  const isBypass =
    input.trigger === "quick_assist" || input.trigger === "chain" || input.trigger === "parry_assist";
  if (input.frame >= cdUntil) {
    return { allowed: true, waitFrames: 0, bypassedCd: false };
  }
  if (isBypass) {
    return { allowed: true, waitFrames: 0, bypassedCd: true };
  }
  return { allowed: false, waitFrames: cdUntil - input.frame, bypassedCd: false };
}

export interface ExecutionCliffWarning {
  code: "buzzer_stun_or_ult" | "shiyu_bracket_drop" | "short_buff_clip" | "parry_miss_risk";
  severity: "info" | "warn" | "high";
  title: string;
  detail: string;
  frameDeltaImpact?: number;
}

export interface ExecutionTierResult {
  label: string;
  delayFrames: number;
  delayMs: number;
  missedParry: boolean;
  dps: number;
  daScore: number;
  shiyuScore: number;
  shiyuClearSec: number;
  deltaPct: number;
  scoreDelta: number;
}

export interface TheoreticalCeilingMetrics {
  ceilingDps: number;
  ceilingDaScore: number;
  ceilingShiyuScore: number;
  ceilingShiyuClearSec: number;
  timerFreezeSavedSec: number;
  switchCdViolationsPrevented: number;
  effectiveActionsCount: number;
  stunWindowsCount: number;
  anomalyProcsCount: number;
  frameSource: "blk_exact" | "calibrated_60fps";
}

export interface CeilingAndSensitivityResult {
  frameSource: "blk_exact" | "calibrated_60fps";
  logicFps: number;
  stageDurationFrames: number;
  mode: "da" | "shiyu" | "dummy";
  baseDps: number;
  baseDaScore: number;
  baseShiyuScore: number;
  baseShiyuClearSec: number;
  theoreticalCeiling: TheoreticalCeilingMetrics;
  executionSensitivity: {
    p90: ExecutionTierResult;
    p50: ExecutionTierResult;
    p20: ExecutionTierResult;
    practicalSpreadPct: number;
    cliffWarnings: ExecutionCliffWarning[];
  };
}

interface AgentSimFrameState {
  cid: string;
  role: string;
  energy: number;
  decibels: number;
  specialGauge: number; // Fallen Frost / Sword Force / Shadowflash / Wishfire / Technique / Burning Tether
  busyUntilFrame: number;
  basicFrame: ActionFrameSpec;
  exFrame: ActionFrameSpec;
  chainFrame: ActionFrameSpec;
  ultFrame: ActionFrameSpec;
  qaFrame: ActionFrameSpec;
  exDaze: number;
  basicDaze: number;
  exAnom: number;
  basicAnom: number;
  exEnergyCost: number;
  basicEnergyGen: number;
  exDecibelGen: number;
  basicDecibelGen: number;
  isShortBuffer: boolean;
}

function makeCalibratedFrameSpec(
  cid: string,
  cat: ActionCategory,
  totalSec: number,
  minSwapSec: number,
  override: ActionFrameSpec | null
): ActionFrameSpec {
  if (override) return override;
  const totalFrames = Math.max(18, Math.round(totalSec * LOGIC_FPS));
  const firstSwapFrame = Math.max(12, Math.min(totalFrames, Math.round(minSwapSec * LOGIC_FPS)));
  const firstDodgeCancelFrame = Math.max(8, Math.round(firstSwapFrame * 0.72));
  const firstHitFrame = Math.max(6, Math.round(firstSwapFrame * 0.45));
  const timerFreezeFrames = cat === "ult" ? 96 : cat === "chain" ? 54 : 0;
  const frameHaltTotal = cat === "ult" ? 8 : cat === "ex" ? 4 : cat === "basic" ? 2 : 0;
  return {
    actionId: `${cid}_${cat}_cal`,
    label: `${cid} ${cat}`,
    cat,
    skillDmgIds: [],
    totalFrames,
    firstSwapFrame,
    firstDodgeCancelFrame,
    firstComboFrame: firstSwapFrame,
    hitFrames: [firstHitFrame],
    frameHaltTotal,
    timerFreezeFrames,
    invulnRanges:
      cat === "ult" || cat === "chain" || cat === "assist_followup"
        ? [[0, totalFrames]]
        : [[0, firstSwapFrame]],
    frameSource: "db_hybrid"
  };
}

function countShiyuBracketDrops(fastSec: number, slowSec: number): number {
  let drops = 0;
  for (const br of SHIYU_TIME_BRACKETS) {
    if (fastSec <= br.end && slowSec > br.end) drops++;
  }
  return drops;
}

function simulateDiscrete60FpsRun(
  agents: AgentSimFrameState[],
  stageBudgetFrames: number,
  dazeThreshold: number,
  swapDelayFrames: number,
  cancelEfficiency: number,
  missedParryCount: number,
  boss: EndgameBossPreset | null,
  squadMeta: EndgameSquadMeta
): {
  timerFreezeSavedFrames: number;
  switchCdViolationsPrevented: number;
  effectiveActionsCount: number;
  stunWindowsCount: number;
  anomalyProcsCount: number;
  totalActionTimeFrames: number;
  activeOverlapSavedFrames: number;
  lastStunRemainingFrames: number;
  mechanicPenaltyFrames: number;
  usedBlkExact: boolean;
} {
  let stageClockFrames = 0;
  let fieldBusyUntilFrame = 0;
  let assistPoints = MAX_ASSIST_POINTS;
  let daze = 0;
  let stunUntilFrame = 0;
  let anomGauge = 0;
  let lastDisorderFrame = -DISORDER_ICD_FRAMES;
  let timerFreezeSavedFrames = 0;
  let switchCdViolationsPrevented = 0;
  let effectiveActionsCount = 0;
  let stunWindowsCount = 0;
  let anomalyProcsCount = 0;
  let activeOverlapSavedFrames = 0;
  let lastStunRemainingFrames = 0;

  const switchCdUntilFrame: Record<string, number> = {};
  const usedBlkExact = agents.some(
    (a) =>
      a.basicFrame.frameSource === "blk_exact" ||
      a.exFrame.frameSource === "blk_exact" ||
      a.chainFrame.frameSource === "blk_exact" ||
      a.ultFrame.frameSource === "blk_exact" ||
      a.qaFrame.frameSource === "blk_exact"
  );

  // Shiyu wave transition overhead (if boss preset is Shiyu) & boss mechanic downtime
  const mech = boss ? resolveBossMechanicPhases(boss, squadMeta) : null;
  const mechanicPenaltyFrames = Math.round(((mech?.totalSec || 0) + (missedParryCount > 0 ? missedParryCount * 3.5 : 0)) * LOGIC_FPS);
  const effectiveBudget = Math.max(1800, stageBudgetFrames - mechanicPenaltyFrames);
  const shiyuWave2Frame = boss?.mode === "shiyu" ? Math.round(effectiveBudget * 0.24) : -1;
  let wave2Transitioned = false;

  let activeIdx = 0;
  let nextTrigger: FrameSwitchCheckInput["trigger"] = "normal";
  let safetyCounter = 0;

  while (stageClockFrames < effectiveBudget && safetyCounter < 450) {
    safetyCounter++;
    const cur = agents[activeIdx];
    const inStun = stageClockFrames < stunUntilFrame;

    // Trigger Shiyu Wave 1 -> Wave 2 daze/anomaly reset
    if (shiyuWave2Frame > 0 && !wave2Transitioned && stageClockFrames >= shiyuWave2Frame) {
      wave2Transitioned = true;
      daze = 0;
      anomGauge = 0;
      stunUntilFrame = 0;
      assistPoints = Math.min(MAX_ASSIST_POINTS, assistPoints + 1);
    }

    // Decide action priority: Ult > EX (if energy) > Basic
    let spec: ActionFrameSpec;
    let actionDaze = 0;
    let actionAnom = 0;
    let triggersQa = false;
    let triggerKind: FrameSwitchCheckInput["trigger"] = "normal";

    if (cur.decibels >= MAX_DECIBELS && (inStun || agents.length === 1 || stageClockFrames > effectiveBudget - 600)) {
      spec = cur.ultFrame;
      cur.decibels = 0;
      cur.energy = Math.min(120, cur.energy + 12);
      cur.specialGauge = Math.min(6, cur.specialGauge + 2);
      actionDaze = cur.exDaze * 1.4;
      actionAnom = cur.exAnom * 1.5;
      triggersQa = cur.role === "Support" || cur.role === "Defense";
      triggerKind = triggersQa ? "quick_assist" : "normal";
    } else if (cur.energy >= cur.exEnergyCost) {
      spec = cur.exFrame;
      cur.energy = Math.max(0, cur.energy - cur.exEnergyCost);
      cur.decibels = Math.min(MAX_DECIBELS, cur.decibels + cur.exDecibelGen);
      cur.specialGauge = Math.min(6, cur.specialGauge + 1);
      actionDaze = cur.exDaze;
      actionAnom = cur.exAnom;
      triggersQa = cur.role === "Support" || cur.role === "Defense";
      triggerKind = triggersQa ? "quick_assist" : "normal";
    } else {
      spec = cur.basicFrame;
      cur.energy = Math.min(120, cur.energy + cur.basicEnergyGen);
      cur.decibels = Math.min(MAX_DECIBELS, cur.decibels + cur.basicDecibelGen);
      actionDaze = cur.basicDaze;
      actionAnom = cur.basicAnom;
    }

    const totalActionFrames = spec.totalFrames + (spec.frameHaltTotal || 0);
    const freezeFrames = spec.timerFreezeFrames || 0;
    timerFreezeSavedFrames += freezeFrames;

    // Effective on-field commitment before swap cancel + human reaction delay
    const cancelSavings = Math.round(Math.max(0, spec.totalFrames - spec.firstSwapFrame) * cancelEfficiency);
    const onFieldFrames = Math.max(12, totalActionFrames - cancelSavings + swapDelayFrames);
    activeOverlapSavedFrames += cancelSavings;

    // Advance stage clock (timer-freeze frames do NOT consume the combat clock!)
    const clockAdvance = Math.max(8, onFieldFrames - Math.min(onFieldFrames - 8, freezeFrames));
    stageClockFrames += clockAdvance;
    fieldBusyUntilFrame = Math.max(fieldBusyUntilFrame, stageClockFrames + Math.max(0, totalActionFrames - onFieldFrames));
    cur.busyUntilFrame = stageClockFrames + Math.max(0, totalActionFrames - onFieldFrames);
    effectiveActionsCount++;

    // Passive energy & off-field decibel share (50% companion gain)
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (i !== activeIdx) {
        ag.energy = Math.min(120, ag.energy + (clockAdvance / LOGIC_FPS) * 1.65);
        ag.decibels = Math.min(MAX_DECIBELS, ag.decibels + (spec === cur.exFrame ? cur.exDecibelGen : cur.basicDecibelGen) * 0.5);
      }
    }

    // Anomaly buildup & 180f Disorder/Vortex ICD
    anomGauge += actionAnom;
    if (anomGauge >= 420 && stageClockFrames - lastDisorderFrame >= DISORDER_ICD_FRAMES) {
      anomGauge -= 420;
      lastDisorderFrame = stageClockFrames;
      anomalyProcsCount++;
    }

    // Boss Daze / Stun window & Chain Attack bypass
    if (!inStun) {
      daze += actionDaze;
      if (daze >= dazeThreshold) {
        daze = 0;
        stunWindowsCount++;
        stunUntilFrame = stageClockFrames + 720; // 12s stun
        triggerKind = "chain";
        timerFreezeSavedFrames += cur.chainFrame.timerFreezeFrames || 54;
        effectiveActionsCount++;
      }
    } else if (stageClockFrames >= stunUntilFrame) {
      stunUntilFrame = 0;
    }

    // Choose next agent and check 60f switch cooldown legality
    if (agents.length > 1) {
      const prevCid = cur.cid;
      switchCdUntilFrame[prevCid] = stageClockFrames + SWITCH_CD_FRAMES;
      const nextIdx = (activeIdx + 1) % agents.length;
      const nextAgent = agents[nextIdx];
      const check = canSwitchToAgentAtFrame({
        cid: nextAgent.cid,
        frame: stageClockFrames,
        trigger: nextTrigger,
        switchCdUntilFrame
      });
      if (!check.allowed) {
        switchCdViolationsPrevented++;
        stageClockFrames += check.waitFrames;
      }
      activeIdx = nextIdx;
      nextTrigger = triggerKind;
    }
  }

  if (stunUntilFrame > effectiveBudget) {
    lastStunRemainingFrames = stunUntilFrame - effectiveBudget;
  }

  return {
    timerFreezeSavedFrames,
    switchCdViolationsPrevented,
    effectiveActionsCount,
    stunWindowsCount,
    anomalyProcsCount,
    totalActionTimeFrames: Math.max(1, stageClockFrames),
    activeOverlapSavedFrames,
    lastStunRemainingFrames,
    mechanicPenaltyFrames,
    usedBlkExact
  };
}

/**
 * Evaluates Layer 1 (Theoretical Ceiling) and Layer 2 (Human Execution Perturbation P90/P50/P20
 * & Cliff Sensitivity Warnings) for the active simulation result using a 60 FPS deterministic
 * frame-based state machine with optional `.blk` exact frame overrides.
 */
export function evaluateTheoreticalCeilingAndSensitivity(
  sim: any,
  env: EnvConfig,
  squadMetaOverride?: EndgameSquadMeta
): CeilingAndSensitivityResult {
  const activeResults: any[] = Array.isArray(sim?.slotResults) ? sim.slotResults : [];
  const baseDps = Math.max(0, Number(sim?.teamActualDps) || 0);
  const baseDa3Min = Math.max(0, Number(sim?.da3MinTotal) || baseDps * 180);
  const squadMeta = squadMetaOverride || buildEndgameSquadMeta(sim);
  const boss = resolveMatchedEndgamePreset(env);
  const mode: "da" | "shiyu" | "dummy" = boss?.mode || "da";
  const stageBudgetFrames = mode === "shiyu" ? SHIYU_STAGE_FRAMES : DA_STAGE_FRAMES;

  const baseEst = estimateEndgamePerformance(baseDps, baseDa3Min, env, squadMeta);

  // Build per-agent 60 FPS frame runtime specs (using `.blk` overrides when registered)
  const makeAgentState = (sr: any): AgentSimFrameState => {
    const ch = sr?.ch || { id: "1011", wt: "Attack" };
    const pool = getMovePoolForChar(ch, sr?.m ?? 0, sr?.cfg?.skillLv ?? 12);
    const pick = (cat: string) =>
      pool.find((x: any) => x.cat === cat) ||
      pool[0] || { totalDur: 1.5, minSwap: 0.7, daze: 150, anom: 200, energyCost: 40, energyGen: 12, decibelGen: 240 };
    const mBasic = pick("basic");
    const mEx = pick("ex");
    const mChain = pick("chain");
    const mUlt = pick("ult");
    const mQa = pick("qa");
    return {
      cid: ch.id,
      role: ch.wt || "Attack",
      energy: 60,
      decibels: 0,
      specialGauge: ch.id === "1091" ? 6 : 2,
      busyUntilFrame: 0,
      basicFrame: makeCalibratedFrameSpec(ch.id, "basic", mBasic.totalDur || 1.6, mBasic.minSwap || 0.7, getBestBlkSpecForCat(ch.id, "basic")),
      exFrame: makeCalibratedFrameSpec(ch.id, "ex", mEx.totalDur || 1.5, mEx.minSwap || 0.48, getBestBlkSpecForCat(ch.id, "ex")),
      chainFrame: makeCalibratedFrameSpec(ch.id, "chain", mChain.totalDur || 1.55, mChain.minSwap || 0.95, getBestBlkSpecForCat(ch.id, "chain")),
      ultFrame: makeCalibratedFrameSpec(ch.id, "ult", mUlt.totalDur || 2.25, mUlt.minSwap || 1.55, getBestBlkSpecForCat(ch.id, "ult")),
      qaFrame: makeCalibratedFrameSpec(ch.id, "assist_followup", mQa.totalDur || 1.1, mQa.minSwap || 0.35, getBestBlkSpecForCat(ch.id, "assist_followup")),
      exDaze: Number(mEx.daze) || 165,
      basicDaze: Number(mBasic.daze) || 130,
      exAnom: Number(mEx.anom) || 260,
      basicAnom: Number(mBasic.anom) || 180,
      exEnergyCost: Number(mEx.energyCost) || 40,
      basicEnergyGen: Number(mBasic.energyGen) || 14,
      exDecibelGen: Number(mEx.decibelGen) || 320,
      basicDecibelGen: Number(mBasic.decibelGen) || 240,
      isShortBuffer: ch.id === "1031" || (ch.id === "1211" && (sr?.m ?? 0) < 1)
    };
  };

  const dazeThreshold = Math.max(1500, Number(env?.dazeThreshold) || 4200);
  const runTier = (delayFrames: number, cancelEff: number, missedParry: number) =>
    simulateDiscrete60FpsRun(
      activeResults.map(makeAgentState),
      stageBudgetFrames,
      dazeThreshold,
      delayFrames,
      cancelEff,
      missedParry,
      boss,
      squadMeta
    );

  // Layer 1: Theoretical Upper Bound (0f delay, 100% firstSwapFrame cancel, 0 missed parries)
  const ceilRun = activeResults.length > 0 ? runTier(0, 1.0, 0) : null;
  const p90Run = activeResults.length > 0 ? runTier(6, 0.88, 0) : null;
  const p50Run = activeResults.length > 0 ? runTier(12, 0.72, 0) : null;
  const p20Run = activeResults.length > 0 ? runTier(22, 0.52, boss?.requiresParry || boss?.requiresChainParry ? 1 : 0) : null;

  const currentOverlap = Math.max(0, Math.min(1, Number(env?.swapConfig?.commitOverlap ?? 0.74)));
  const frameSource: "blk_exact" | "calibrated_60fps" = ceilRun?.usedBlkExact ? "blk_exact" : "calibrated_60fps";
  const timerFreezeSavedSec = ceilRun ? Number((ceilRun.timerFreezeSavedFrames / LOGIC_FPS).toFixed(1)) : 0;

  // Map frame-state throughput delta onto actual team DPS (preserving simulator scaling & exact curves)
  const ceilActionGain = ceilRun
    ? Math.max(0, (1.0 - currentOverlap) * 0.14 + Math.min(0.06, timerFreezeSavedSec * 0.0022))
    : 0;
  const ceilingDps = Math.max(baseDps, Math.round(baseDps * (1 + ceilActionGain)));
  const ceilingEst = estimateEndgamePerformance(ceilingDps, ceilingDps * 180, env, squadMeta);

  const ceilingDaScore = Math.max(baseEst.daTotalScore, ceilingEst.daTotalScore);
  const ceilingShiyuScore = Math.max(baseEst.shiyuScore, ceilingEst.shiyuScore);
  const ceilingShiyuClearSec = Math.min(baseEst.shiyuClearSec, ceilingEst.shiyuClearSec);

  const makeTier = (
    label: string,
    delayFrames: number,
    missedParry: boolean,
    run: ReturnType<typeof runTier> | null,
    upperCap: { dps: number; da: number; shiyu: number; clearSec: number }
  ): ExecutionTierResult => {
    const hasShortBuffer = activeResults.some((sr) => sr?.ch?.id === "1031" || (sr?.ch?.id === "1211" && (sr?.m ?? 0) < 1));
    const baseLoss = delayFrames * 0.0068 + (missedParry ? 0.048 : 0) + (hasShortBuffer ? delayFrames * 0.0022 : 0);
    const runRatioPenalty =
      ceilRun && run && ceilRun.effectiveActionsCount > 0
        ? Math.max(0, 1 - run.effectiveActionsCount / ceilRun.effectiveActionsCount) * 0.18
        : 0;
    const lossFrac = Math.min(0.45, Math.max(0.005, baseLoss + runRatioPenalty));
    const rawDps = Math.round(ceilingDps * (1 - lossFrac));
    const dps = Math.min(upperCap.dps, Math.max(0, rawDps));
    const est = estimateEndgamePerformance(dps, dps * 180, env, squadMeta);
    const daScore = Math.min(upperCap.da, est.daTotalScore);
    const shiyuScore = Math.min(upperCap.shiyu, est.shiyuScore);
    const shiyuClearSec = Math.max(upperCap.clearSec, est.shiyuClearSec);
    const baseScoreRef = mode === "shiyu" ? ceilingShiyuScore : ceilingDaScore;
    const tierScoreRef = mode === "shiyu" ? shiyuScore : daScore;
    return {
      label,
      delayFrames,
      delayMs: Math.round((delayFrames / LOGIC_FPS) * 1000),
      missedParry,
      dps,
      daScore,
      shiyuScore,
      shiyuClearSec,
      deltaPct: ceilingDps > 0 ? Number((((dps - ceilingDps) / ceilingDps) * 100).toFixed(1)) : 0,
      scoreDelta: tierScoreRef - baseScoreRef
    };
  };

  const p90 = makeTier("P90 高手 (+6f)", 6, false, p90Run, {
    dps: ceilingDps,
    da: ceilingDaScore,
    shiyu: ceilingShiyuScore,
    clearSec: ceilingShiyuClearSec
  });
  const p50 = makeTier("P50 熟练 (+12f)", 12, false, p50Run, {
    dps: p90.dps,
    da: p90.daScore,
    shiyu: p90.shiyuScore,
    clearSec: p90.shiyuClearSec
  });
  const p20 = makeTier(
    "P20 失误 (+22f)",
    22,
    Boolean(boss?.requiresParry || boss?.requiresChainParry),
    p20Run,
    {
      dps: p50.dps,
      da: p50.daScore,
      shiyu: p50.shiyuScore,
      clearSec: p50.shiyuClearSec
    }
  );

  // Layer 2: Execution Cliff Sensitivity Warnings
  const cliffWarnings: ExecutionCliffWarning[] = [];

  if (mode === "da" || mode === "dummy") {
    const thresholds = baseEst.isAdversity ? [10000, 20000, 30000] : [6000, 14000, 20000];
    for (const th of thresholds) {
      if (ceilingDaScore >= th && p50.daScore < th) {
        cliffWarnings.push({
          code: "buzzer_stun_or_ult",
          severity: "high",
          title: `掉星悬崖：${th.toLocaleString()}分档位`,
          detail: `理论极限可达 ${ceilingDaScore.toLocaleString()}，但 P50 失误延迟 (+12f) 会跌至 ${p50.daScore.toLocaleString()}，错失 ${th.toLocaleString()} 星级档位。`,
          frameDeltaImpact: 12
        });
        break;
      }
    }
    if (ceilRun && ceilRun.lastStunRemainingFrames > 0 && ceilRun.lastStunRemainingFrames <= 180) {
      cliffWarnings.push({
        code: "buzzer_stun_or_ult",
        severity: "warn",
        title: "压哨失衡窗风险",
        detail: `末尾失衡仅剩 ${(ceilRun.lastStunRemainingFrames / LOGIC_FPS).toFixed(1)}s，延迟半拍切人将吞掉最后一段爆发/终结技。`,
        frameDeltaImpact: ceilRun.lastStunRemainingFrames
      });
    }
  }

  if (mode === "shiyu") {
    const drops = countShiyuBracketDrops(ceilingShiyuClearSec, p50.shiyuClearSec);
    if (drops > 0) {
      cliffWarnings.push({
        code: "shiyu_bracket_drop",
        severity: drops >= 2 ? "high" : "warn",
        title: `式舆跨时间档位 (-${drops}档)`,
        detail: `极限 ${Math.round(ceilingShiyuClearSec)}s → P50 实战 ${Math.round(p50.shiyuClearSec)}s，分数从 ${ceilingShiyuScore.toLocaleString()} 跌至 ${p50.shiyuScore.toLocaleString()}。`,
        frameDeltaImpact: Math.round((p50.shiyuClearSec - ceilingShiyuClearSec) * LOGIC_FPS)
      });
    }
  }

  if (activeResults.some((sr) => sr?.ch?.id === "1031" || (sr?.ch?.id === "1211" && (sr?.m ?? 0) < 1))) {
    cliffWarnings.push({
      code: "short_buff_clip",
      severity: "info",
      title: "短轴拐覆盖敏感",
      detail: "队伍含妮可(3.5s)或0影丽娜(5.5s)，切人延迟超过 12f (200ms) 会明显裁切主C尾段吃拐率。",
      frameDeltaImpact: 12
    });
  }

  if (boss?.requiresChainParry || boss?.requiresParry || boss?.controlSkillClash === "clashable") {
    cliffWarnings.push({
      code: "parry_miss_risk",
      severity: boss?.requiresChainParry ? "warn" : "info",
      title: boss?.requiresChainParry ? "连携双招架判定敏感" : "黄光/角力时机敏感",
      detail: "漏接一次黄光招架或角力将额外损失机制拖延帧与失衡积蓄，建议预留招架支援位。",
      frameDeltaImpact: 210
    });
  }

  const practicalSpreadPct =
    ceilingDps > 0 ? Number((((p90.dps - p20.dps) / ceilingDps) * 100).toFixed(1)) : 0;

  return {
    frameSource,
    logicFps: LOGIC_FPS,
    stageDurationFrames: stageBudgetFrames,
    mode,
    baseDps,
    baseDaScore: baseEst.daTotalScore,
    baseShiyuScore: baseEst.shiyuScore,
    baseShiyuClearSec: baseEst.shiyuClearSec,
    theoreticalCeiling: {
      ceilingDps,
      ceilingDaScore,
      ceilingShiyuScore,
      ceilingShiyuClearSec,
      timerFreezeSavedSec,
      switchCdViolationsPrevented: ceilRun?.switchCdViolationsPrevented || 0,
      effectiveActionsCount: ceilRun?.effectiveActionsCount || 0,
      stunWindowsCount: ceilRun?.stunWindowsCount || 0,
      anomalyProcsCount: ceilRun?.anomalyProcsCount || 0,
      frameSource
    },
    executionSensitivity: {
      p90,
      p50,
      p20,
      practicalSpreadPct,
      cliffWarnings
    }
  };
}
