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
import { calcBuildupResMult, calcDazeResMult } from "./formulas";
import { getCompanionDecibelShare, getMovePoolForChar } from "./swapTimeline";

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
  mLevel: number;
  fourPc: string;
  resourceType: "energy" | "adrenaline" | "sharpness";
  erPerSec: number;
  dazeMult: number;
  anomMult: number;
  dpsWeight: number;
  inStunMult: number;
  decibelCap: number;
  energy: number;
  decibels: number;
  specialGauge: number; // Fallen Frost / Sword Force / Shadowflash / Wishfire / Technique / Burning Tether
  busyUntilFrame: number;
  hormoneUntilFrame: number;
  hormoneReadyAtFrame: number;
  basicFrame: ActionFrameSpec;
  exFrame: ActionFrameSpec;
  chainFrame: ActionFrameSpec;
  ultFrame: ActionFrameSpec;
  qaFrame: ActionFrameSpec;
  basicMv: number;
  exMv: number;
  chainMv: number;
  ultMv: number;
  qaMv: number;
  exDaze: number;
  basicDaze: number;
  chainDaze: number;
  ultDaze: number;
  qaDaze: number;
  exAnom: number;
  basicAnom: number;
  chainAnom: number;
  ultAnom: number;
  qaAnom: number;
  exEnergyCost: number;
  basicEnergyGen: number;
  qaEnergyGen: number;
  exDecibelGen: number;
  basicDecibelGen: number;
  chainDecibelGen: number;
  qaDecibelGen: number;
  triggersQaOnEx: boolean;
  isShortBuffer: boolean;
}

interface Discrete60FpsRunResult {
  timerFreezeSavedFrames: number;
  switchCdViolationsPrevented: number;
  effectiveActionsCount: number;
  ultsCast: number;
  chainsCast: number;
  stunWindowsCount: number;
  anomalyProcsCount: number;
  totalActionTimeFrames: number;
  activeOverlapSavedFrames: number;
  lastStunRemainingFrames: number;
  mechanicPenaltyFrames: number;
  weightedDamageIndex: number;
  shortBuffCoverage: number;
  shortBuffWeightedMult: number;
  usedBlkExact: boolean;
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

function resolveBaselineDelayForSwapMode(swapMode: string | undefined, overlap: number): number {
  if (swapMode === "sweaty") return 2;
  if (swapMode === "advanced_parry") return 5;
  if (swapMode === "standard") return 9;
  if (swapMode === "safe_tower") return 11;
  if (swapMode === "casual") return 18;
  return Math.max(2, Math.min(20, Math.round((1 - overlap) * 24 + 2)));
}

function simulateDiscrete60FpsRun(
  agents: AgentSimFrameState[],
  stageBudgetFrames: number,
  dazeThreshold: number,
  stunDurationFrames: number,
  anomThreshold: number,
  swapDelayFrames: number,
  cancelEfficiency: number,
  missedParryCount: number,
  boss: EndgameBossPreset | null,
  mechPhases: ReturnType<typeof resolveBossMechanicPhases> | null
): Discrete60FpsRunResult {
  let stageClockFrames = 0;
  let fieldBusyUntilFrame = 0;
  let assistPoints = MAX_ASSIST_POINTS;
  let daze = 0;
  let stunUntilFrame = 0;
  let stunPauseFrames = 0;
  let anomGauge = 0;
  let lastDisorderFrame = -DISORDER_ICD_FRAMES;
  let timerFreezeSavedFrames = 0;
  let switchCdViolationsPrevented = 0;
  let effectiveActionsCount = 0;
  let ultsCast = 0;
  let chainsCast = 0;
  let stunWindowsCount = 0;
  let anomalyProcsCount = 0;
  let activeOverlapSavedFrames = 0;
  let lastStunRemainingFrames = 0;

  // Short-duration buff timers tracked at 60 FPS
  let nicoleUntilFrame = -1;
  let rinaUntilFrame = -1;
  let astralUntilFrame = -1;
  let astralStacks = 0;
  let protoUntilFrame = -1;
  let swingUntilFrame = -1;
  let lastOnFieldCid: string | null = null;

  const hasNicole = agents.some((a) => a.cid === "1031");
  const hasRina = agents.some((a) => a.cid === "1211");
  const rinaDurFrames = (agents.find((a) => a.cid === "1211")?.mLevel ?? 0) >= 1 ? 660 : 330;
  const hasAstral = agents.some((a) => a.fourPc === "静听");
  const hasProto = agents.some((a) => a.fourPc === "原始");
  const hasSwing = agents.some((a) => a.fourPc === "摇摆");
  const hasJuFufu = agents.some((a) => a.cid === "1391");
  const hasStunner = agents.some((a) => a.role === "Stun");
  const isDpsRole = (role: string) =>
    role === "Attack" || role === "Anomaly" || role === "Rupture" || role === "Armorer";

  // Identify primary carry index (highest dpsWeight)
  let carryIdx = 0;
  for (let i = 1; i < agents.length; i++) {
    if (agents[i].dpsWeight > agents[carryIdx].dpsWeight) carryIdx = i;
  }

  let weightedDmgSum = 0;
  let carryMvSum = 0;
  let carryShortBuffCoveredMv = 0;
  let carryShortBuffMultWeighted = 0;

  const switchCdUntilFrame: Record<string, number> = {};
  const usedBlkExact = agents.some(
    (a) =>
      a.basicFrame.frameSource === "blk_exact" ||
      a.exFrame.frameSource === "blk_exact" ||
      a.chainFrame.frameSource === "blk_exact" ||
      a.ultFrame.frameSource === "blk_exact" ||
      a.qaFrame.frameSource === "blk_exact"
  );

  // Schedule authentic boss mechanic phase pauses across the fight timeline
  interface ScheduledMechWindow {
    triggerFrame: number;
    durFrames: number;
    fired: boolean;
  }
  const scheduledMechs: ScheduledMechWindow[] = [];
  const rawMechSec = mechPhases?.totalSec || 0;
  const missedParrySec = missedParryCount > 0 ? missedParryCount * 3.5 : 0;
  const mechanicPenaltyFrames = Math.round((rawMechSec + missedParrySec) * LOGIC_FPS);

  if (mechPhases && mechPhases.phases.length > 0) {
    const phases = mechPhases.phases;
    let nonOpeningIdx = 0;
    const nonOpeningCount = phases.filter((p) => p.kind !== "control_skill").length;
    for (let i = 0; i < phases.length; i++) {
      const ph = phases[i];
      const durF = Math.max(0, Math.round(ph.actualSec * LOGIC_FPS));
      if (durF <= 0) continue;
      if (ph.kind === "control_skill" && i === 0) {
        scheduledMechs.push({ triggerFrame: 0, durFrames: durF, fired: false });
      } else {
        nonOpeningIdx++;
        const frac = (nonOpeningIdx / (nonOpeningCount + 1)) * 0.88 + 0.06;
        scheduledMechs.push({
          triggerFrame: Math.round(stageBudgetFrames * frac),
          durFrames: durF,
          fired: false
        });
      }
    }
  }
  if (missedParrySec > 0) {
    scheduledMechs.push({
      triggerFrame: Math.round(stageBudgetFrames * 0.45),
      durFrames: Math.round(missedParrySec * LOGIC_FPS),
      fired: false
    });
  }
  scheduledMechs.sort((a, b) => a.triggerFrame - b.triggerFrame);

  const shiyuWave2Frame =
    boss?.mode === "shiyu" ? Math.round(stageBudgetFrames * (boss.wave1HpFrac ?? 0.24)) : -1;
  let wave2Transitioned = false;

  let activeIdx = 0;
  let pendingEntryTrigger: FrameSwitchCheckInput["trigger"] = "normal";
  let safetyCounter = 0;

  while (stageClockFrames < stageBudgetFrames && safetyCounter < 4000) {
    safetyCounter++;

    // Fire any scheduled boss mechanic phase downtime reached at stageClockFrames
    for (let mIdx = 0; mIdx < scheduledMechs.length; mIdx++) {
      const mw = scheduledMechs[mIdx];
      if (!mw.fired && stageClockFrames >= mw.triggerFrame) {
        mw.fired = true;
        const stallF = Math.min(mw.durFrames, Math.max(0, stageBudgetFrames - stageClockFrames));
        stageClockFrames += stallF;
        // During mechanic downtime, agents recover passive off-field energy while buffs/stun tick down
        for (let i = 0; i < agents.length; i++) {
          agents[i].energy = Math.min(120, agents[i].energy + (stallF / LOGIC_FPS) * agents[i].erPerSec * 0.65);
        }
        if (stageClockFrames >= stunUntilFrame) stunUntilFrame = 0;
        if (stageClockFrames >= stageBudgetFrames) break;
      }
    }
    if (stageClockFrames >= stageBudgetFrames) break;

    const cur = agents[activeIdx];
    const inStun = stageClockFrames < stunUntilFrame;

    // Trigger Shiyu Wave 1 -> Wave 2 daze/anomaly reset
    if (shiyuWave2Frame > 0 && !wave2Transitioned && stageClockFrames >= shiyuWave2Frame) {
      wave2Transitioned = true;
      daze = 0;
      anomGauge = 0;
      stunUntilFrame = 0;
      stunPauseFrames = 0;
      assistPoints = Math.min(MAX_ASSIST_POINTS, assistPoints + 1);
    }

    // Hormone Punk 4pc switch-in activation (10s duration / 20s CD, only upon switching in or t=0)
    const switchedIn = lastOnFieldCid === null || lastOnFieldCid !== cur.cid;
    lastOnFieldCid = cur.cid;
    if (cur.fourPc === "激素" && switchedIn && stageClockFrames >= cur.hormoneReadyAtFrame) {
      cur.hormoneUntilFrame = stageClockFrames + 600;
      cur.hormoneReadyAtFrame = stageClockFrames + 1200;
    }

    // Decide action priority: Pending Chain > Pending QA > Ult > EX (if resource ready) > Basic
    let spec: ActionFrameSpec;
    let actionKind: "chain" | "qa" | "ult" | "ex" | "basic";
    let actionMv = 0;
    let actionDaze = 0;
    let actionAnom = 0;
    let actionDecibelGen = 0;
    let triggersQa = false;
    let triggerKind: FrameSwitchCheckInput["trigger"] = "normal";

    if (pendingEntryTrigger === "chain") {
      actionKind = "chain";
      spec = cur.chainFrame;
      actionMv = cur.chainMv;
      actionDaze = cur.chainDaze;
      actionAnom = cur.chainAnom;
      actionDecibelGen = cur.chainDecibelGen;
      cur.energy = Math.min(120, cur.energy + 10);
      cur.decibels = Math.min(cur.decibelCap, cur.decibels + actionDecibelGen);
      if (inStun) stunPauseFrames = Math.max(stunPauseFrames, 60); // 1.0s non-stacking Chain pause
      chainsCast++;
      if (cur.fourPc === "摇摆") swingUntilFrame = Math.max(swingUntilFrame, stageClockFrames + 720);
      if (cur.cid === "1031") nicoleUntilFrame = Math.max(nicoleUntilFrame, stageClockFrames + 240);
      if (cur.cid === "1211") rinaUntilFrame = Math.max(rinaUntilFrame, stageClockFrames + rinaDurFrames);
      pendingEntryTrigger = "normal";
    } else if (pendingEntryTrigger === "quick_assist") {
      actionKind = "qa";
      spec = cur.qaFrame;
      actionMv = cur.qaMv;
      actionDaze = cur.qaDaze;
      actionAnom = cur.qaAnom;
      actionDecibelGen = cur.qaDecibelGen;
      cur.energy = Math.min(120, cur.energy + cur.qaEnergyGen);
      cur.decibels = Math.min(cur.decibelCap, cur.decibels + actionDecibelGen);
      if (hasAstral) {
        astralStacks = stageClockFrames <= astralUntilFrame ? Math.min(3, astralStacks + 1) : 1;
        astralUntilFrame = stageClockFrames + 900;
      }
      if (cur.cid === "1031") nicoleUntilFrame = Math.max(nicoleUntilFrame, stageClockFrames + 216);
      if (cur.cid === "1211") rinaUntilFrame = Math.max(rinaUntilFrame, stageClockFrames + rinaDurFrames);
      pendingEntryTrigger = "normal";
    } else if (
      cur.decibels >= MAX_DECIBELS &&
      (inStun || !hasStunner || agents.length === 1 || stageClockFrames > stageBudgetFrames - 720)
    ) {
      actionKind = "ult";
      spec = cur.ultFrame;
      cur.decibels = Math.max(0, cur.decibels - MAX_DECIBELS);
      if (hasJuFufu && isDpsRole(cur.role)) {
        cur.decibels = Math.min(cur.decibelCap, cur.decibels + 300);
      }
      cur.energy = Math.min(120, cur.energy + 14);
      cur.specialGauge = Math.min(6, cur.specialGauge + 2);
      actionMv = cur.ultMv;
      actionDaze = cur.ultDaze;
      actionAnom = cur.ultAnom;
      actionDecibelGen = 0; // Authentic ZZZ rule: Ultimates generate 0 decibels!
      ultsCast++;
      triggersQa = cur.role === "Support" || cur.role === "Defense" || cur.triggersQaOnEx;
      triggerKind = triggersQa ? "quick_assist" : "normal";
      if (cur.fourPc === "摇摆") swingUntilFrame = Math.max(swingUntilFrame, stageClockFrames + 720);
      if (cur.cid === "1031") nicoleUntilFrame = Math.max(nicoleUntilFrame, stageClockFrames + 288);
      if (cur.cid === "1211") rinaUntilFrame = Math.max(rinaUntilFrame, stageClockFrames + rinaDurFrames);
    } else if (cur.energy >= cur.exEnergyCost) {
      actionKind = "ex";
      spec = cur.exFrame;
      cur.energy = Math.max(0, cur.energy - cur.exEnergyCost);
      cur.decibels = Math.min(cur.decibelCap, cur.decibels + cur.exDecibelGen);
      cur.specialGauge = Math.min(6, cur.specialGauge + 1);
      actionMv = cur.exMv;
      actionDaze = cur.exDaze;
      actionAnom = cur.exAnom;
      actionDecibelGen = cur.exDecibelGen;
      triggersQa = cur.triggersQaOnEx || cur.role === "Support" || cur.role === "Defense";
      triggerKind = triggersQa ? "quick_assist" : "normal";
      if (cur.cid === "1031") nicoleUntilFrame = Math.max(nicoleUntilFrame, stageClockFrames + 252);
      if (cur.cid === "1211") rinaUntilFrame = Math.max(rinaUntilFrame, stageClockFrames + rinaDurFrames);
      if (hasProto && cur.role === "Defense") protoUntilFrame = Math.max(protoUntilFrame, stageClockFrames + 600);
    } else {
      actionKind = "basic";
      spec = cur.basicFrame;
      cur.energy = Math.min(120, cur.energy + cur.basicEnergyGen);
      cur.decibels = Math.min(cur.decibelCap, cur.decibels + cur.basicDecibelGen);
      actionMv = cur.basicMv;
      actionDaze = cur.basicDaze;
      actionAnom = cur.basicAnom;
      actionDecibelGen = cur.basicDecibelGen;
    }

    const totalActionFrames = spec.totalFrames + (spec.frameHaltTotal || 0);
    const freezeFrames = spec.timerFreezeFrames || 0;
    timerFreezeSavedFrames += freezeFrames;

    // Effective on-field commitment before swap cancel + human reaction delay
    // Parallel swap overlap compresses ~60% of cancelable linger frames; buffered QA/Chain absorbs partial input delay
    const cancelSavings = Math.round(Math.max(0, spec.totalFrames - spec.firstSwapFrame) * cancelEfficiency * 0.62);
    const effDelayFrames = Math.round(
      swapDelayFrames * (actionKind === "chain" || actionKind === "qa" ? 0.35 : 0.65)
    );
    const onFieldFrames = Math.max(16, totalActionFrames - cancelSavings + effDelayFrames);
    activeOverlapSavedFrames += cancelSavings;

    // Advance stage clock (timer-freeze frames do NOT consume the combat clock!)
    const clockAdvance = Math.max(10, onFieldFrames - Math.min(onFieldFrames - 10, Math.round(freezeFrames * 0.85)));

    // Check if action lands before buzzer (partial clip if crossing stageBudgetFrames)
    const remainingBudget = Math.max(0, stageBudgetFrames - stageClockFrames);
    const execFrac = remainingBudget >= clockAdvance ? 1.0 : Math.max(0, remainingBudget / clockAdvance);

    // Evaluate instantaneous short-buff & stun multipliers at action hit midpoint
    const midFrame = stageClockFrames + Math.round(clockAdvance * 0.5);
    if (midFrame > astralUntilFrame) astralStacks = 0;

    let shortBuffBonus = 0;
    let shortBuffActiveWeight = 0;
    let shortBuffPotentialWeight = 0;

    if (hasNicole && cur.cid !== "1031" && cur.role !== "Rupture") {
      shortBuffPotentialWeight += 1.0;
      if (midFrame < nicoleUntilFrame) {
        shortBuffBonus += 0.24;
        shortBuffActiveWeight += 1.0;
      }
    }
    if (hasRina && cur.cid !== "1211" && cur.role !== "Rupture") {
      shortBuffPotentialWeight += 0.8;
      if (midFrame < rinaUntilFrame) {
        shortBuffBonus += 0.14;
        shortBuffActiveWeight += 0.8;
      }
    }
    if (cur.fourPc === "激素" && cur.role !== "Armorer") {
      shortBuffPotentialWeight += 0.8;
      if (midFrame < cur.hormoneUntilFrame) {
        shortBuffBonus += 0.12;
        shortBuffActiveWeight += 0.8;
      }
    }
    if (hasAstral) {
      shortBuffPotentialWeight += 0.6;
      if (astralStacks > 0) {
        shortBuffBonus += astralStacks * 0.032;
        shortBuffActiveWeight += (astralStacks / 3.0) * 0.6;
      }
    }
    if (hasSwing) {
      shortBuffPotentialWeight += 0.4;
      if (midFrame < swingUntilFrame) {
        shortBuffBonus += 0.06;
        shortBuffActiveWeight += 0.4;
      }
    }
    if (hasProto) {
      shortBuffPotentialWeight += 0.4;
      if (midFrame < protoUntilFrame) {
        shortBuffBonus += 0.06;
        shortBuffActiveWeight += 0.4;
      }
    }

    const instStunM = inStun ? cur.inStunMult : 1.0;
    const effMv = actionMv * execFrac;
    weightedDmgSum += effMv * cur.dpsWeight * instStunM * (1.0 + shortBuffBonus);

    if (activeIdx === carryIdx && shortBuffPotentialWeight > 0) {
      carryMvSum += effMv;
      carryShortBuffCoveredMv += effMv * (shortBuffActiveWeight / shortBuffPotentialWeight);
      carryShortBuffMultWeighted += effMv * (1.0 + shortBuffBonus);
    }

    stageClockFrames += clockAdvance;
    fieldBusyUntilFrame = Math.max(fieldBusyUntilFrame, stageClockFrames + Math.max(0, totalActionFrames - onFieldFrames));
    cur.busyUntilFrame = stageClockFrames + Math.max(0, totalActionFrames - onFieldFrames);
    effectiveActionsCount++;

    // Passive energy & off-field decibel share (authentic 50% / 52.5% companion share; 0 on Ult!)
    const compShare = getCompanionDecibelShare(cur.cid);
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      ag.energy = Math.min(120, ag.energy + (clockAdvance / LOGIC_FPS) * ag.erPerSec);
      if (i !== activeIdx && actionDecibelGen > 0) {
        ag.decibels = Math.min(ag.decibelCap, ag.decibels + actionDecibelGen * compShare);
      }
    }

    // Anomaly buildup & 180f Disorder/Vortex ICD
    anomGauge += actionAnom * cur.anomMult * execFrac;
    if (anomGauge >= anomThreshold && stageClockFrames - lastDisorderFrame >= DISORDER_ICD_FRAMES) {
      anomGauge -= anomThreshold;
      lastDisorderFrame = stageClockFrames;
      anomalyProcsCount++;
      // Anomaly proc grants +120 decibels to actor (+companion share)
      cur.decibels = Math.min(cur.decibelCap, cur.decibels + 120);
      for (let i = 0; i < agents.length; i++) {
        if (i !== activeIdx) {
          agents[i].decibels = Math.min(agents[i].decibelCap, agents[i].decibels + 120 * compShare);
        }
      }
    }

    // Boss Daze / Stun window & Chain Attack bypass (with 60f critical stun entry pause)
    if (!inStun) {
      daze += actionDaze * cur.dazeMult * 1.35 * execFrac;
      if (daze >= dazeThreshold) {
        daze = 0;
        stunWindowsCount++;
        stunPauseFrames = 60; // 1.0s critical stun entry pause
        stunUntilFrame = stageClockFrames + stunDurationFrames + 60;
        triggerKind = "chain";
        // Boss stun grants +200 decibels
        cur.decibels = Math.min(cur.decibelCap, cur.decibels + 200);
        for (let i = 0; i < agents.length; i++) {
          if (i !== activeIdx) {
            agents[i].decibels = Math.min(agents[i].decibelCap, agents[i].decibels + 200 * compShare);
          }
        }
      }
    } else {
      if (stunPauseFrames > 0) {
        const usedPause = Math.min(clockAdvance, stunPauseFrames);
        stunPauseFrames -= usedPause;
        stunUntilFrame += usedPause;
      }
      if (stageClockFrames >= stunUntilFrame) {
        stunUntilFrame = 0;
        stunPauseFrames = 0;
      }
    }

    // Choose next agent and enforce 60f switch cooldown legality using CURRENT action's triggerKind!
    if (agents.length > 1) {
      const prevCid = cur.cid;
      switchCdUntilFrame[prevCid] = stageClockFrames + SWITCH_CD_FRAMES;

      let nextIdx = (activeIdx + 1) % agents.length;
      if (triggerKind === "chain" && activeIdx !== carryIdx) {
        nextIdx = carryIdx;
      } else if (triggerKind === "quick_assist" && activeIdx !== carryIdx) {
        nextIdx = carryIdx;
      } else if (stageClockFrames < stunUntilFrame && activeIdx !== carryIdx) {
        // Inside Stun, prefer Carry ONLY if Carry is off switch CD (otherwise rotate to ready 3rd slot!)
        const carryReady = canSwitchToAgentAtFrame({
          cid: agents[carryIdx].cid,
          frame: stageClockFrames,
          trigger: triggerKind,
          switchCdUntilFrame
        }).allowed;
        const nicIdx = agents.findIndex((a) => a.cid === "1031");
        const rinIdx = agents.findIndex((a) => a.cid === "1211");
        if (nicIdx >= 0 && nicIdx !== activeIdx && stageClockFrames >= nicoleUntilFrame - 30 && agents[nicIdx].energy >= agents[nicIdx].exEnergyCost) {
          nextIdx = nicIdx;
        } else if (rinIdx >= 0 && rinIdx !== activeIdx && stageClockFrames >= rinaUntilFrame - 30 && agents[rinIdx].energy >= agents[rinIdx].exEnergyCost) {
          nextIdx = rinIdx;
        } else if (carryReady) {
          nextIdx = carryIdx;
        }
      }

      const nextAgent = agents[nextIdx];
      const check = canSwitchToAgentAtFrame({
        cid: nextAgent.cid,
        frame: stageClockFrames,
        trigger: triggerKind,
        switchCdUntilFrame
      });
      if (!check.allowed) {
        switchCdViolationsPrevented++;
        stageClockFrames += check.waitFrames;
        for (let i = 0; i < agents.length; i++) {
          agents[i].energy = Math.min(120, agents[i].energy + (check.waitFrames / LOGIC_FPS) * agents[i].erPerSec);
        }
      }
      activeIdx = nextIdx;
      pendingEntryTrigger = triggerKind;
    } else {
      pendingEntryTrigger = "normal";
    }
  }

  if (stunUntilFrame > stageBudgetFrames) {
    lastStunRemainingFrames = stunUntilFrame - stageBudgetFrames;
  }

  const stageSec = Math.max(1, stageBudgetFrames / LOGIC_FPS);
  const shortBuffCoverage = carryMvSum > 0 ? carryShortBuffCoveredMv / carryMvSum : 1.0;
  const shortBuffWeightedMult = carryMvSum > 0 ? carryShortBuffMultWeighted / carryMvSum : 1.0;

  return {
    timerFreezeSavedFrames,
    switchCdViolationsPrevented,
    effectiveActionsCount,
    ultsCast,
    chainsCast,
    stunWindowsCount,
    anomalyProcsCount,
    totalActionTimeFrames: Math.max(1, stageClockFrames),
    activeOverlapSavedFrames,
    lastStunRemainingFrames,
    mechanicPenaltyFrames,
    weightedDamageIndex: weightedDmgSum / stageSec,
    shortBuffCoverage,
    shortBuffWeightedMult,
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
  const rawBaseDps = Number(sim?.teamActualDps);
  const baseDps = Number.isFinite(rawBaseDps) && rawBaseDps > 0 ? rawBaseDps : 0;
  const rawBaseDa3Min = Number(sim?.da3MinTotal);
  const baseDa3Min = Number.isFinite(rawBaseDa3Min) && rawBaseDa3Min > 0 ? rawBaseDa3Min : baseDps * 180;
  const da3MinRatio = baseDps > 0 ? baseDa3Min / baseDps : 180;
  const squadMeta = squadMetaOverride || buildEndgameSquadMeta(sim);
  const boss = resolveMatchedEndgamePreset(env);
  const mode: "da" | "shiyu" | "dummy" = boss?.mode || "da";
  const stageBudgetFrames = mode === "shiyu" ? SHIYU_STAGE_FRAMES : DA_STAGE_FRAMES;

  const baseEst = estimateEndgamePerformance(baseDps, baseDa3Min, env, squadMeta);

  // Resolve boss mechanic phases WITH exact Counter Assist & Defensive Assist parity from baseEst
  const resolvedDefCount =
    squadMeta?.hasDefAssist === false
      ? 0
      : typeof squadMeta?.defAssistCount === "number" && Number.isFinite(squadMeta.defAssistCount)
      ? Math.max(0, Math.round(squadMeta.defAssistCount))
      : 2;
  const resolvedMechPhases = boss
    ? resolveBossMechanicPhases(boss, {
        carryWt: squadMeta?.carryWt,
        anomCount: squadMeta?.anomCount,
        defAssistCount: resolvedDefCount,
        counterAssistTriggered: baseEst.counterAssistTriggered,
        counterAssistTimeSavedSec: baseEst.counterAssistTimeSavedSec
      })
    : null;

  const hasJuFufu = activeResults.some((r) => r?.ch?.id === "1391");

  // Build per-agent 60 FPS frame runtime specs (using `.blk` overrides & DB-backed move pool + real stats)
  const makeAgentState = (sr: any, idx: number): AgentSimFrameState => {
    const ch = sr?.ch || { id: "1011", wt: "Attack", eb: "Electric", er: 1.2, imp: 100, am: 100 };
    const mLevel = Number(sr?.m ?? sr?.cfg?.m ?? 0) || 0;
    const skillLv = Number(sr?.cfg?.skillLv ?? 12) || 12;
    const pool = getMovePoolForChar(ch, mLevel, skillLv);
    const pick = (cat: string) =>
      pool.find((x: any) => x.cat === cat) ||
      pool[0] || { totalDur: 1.5, minSwap: 0.7, mv: 1500, daze: 150, anom: 200, energyCost: 40, energyGen: 12, decibelGen: 240 };
    const mBasic = pick("basic");
    const mEx = pick("ex");
    const mChain = pick("chain");
    const mUlt = pick("ult");
    const mQa = pick("qa");

    const resourceType: "energy" | "adrenaline" | "sharpness" =
      ch.wt === "Rupture" ? "adrenaline" : ch.wt === "Armorer" ? "sharpness" : "energy";
    const erPerSec =
      resourceType === "adrenaline"
        ? 2.0
        : resourceType === "sharpness"
        ? 1.2
        : Math.max(0.8, Number(sr?.bd?.eff_er ?? sr?.st?.init_er ?? ch.er ?? 1.2));

    const elemRes =
      env?.elemResMap && env.elemResMap[ch.eb as keyof typeof env.elemResMap] !== undefined
        ? Number(env.elemResMap[ch.eb as keyof typeof env.elemResMap]) || 0
        : Number(env?.enemyRes) || 0;
    const impVal = Number(sr?.st?.init_imp ?? ch.imp ?? 100);
    const dazeBonus = Number(sr?.st?.eff?.daze_pct ?? 0) + Number(sr?.st?.f4?.daze_pct ?? 0) + (ch.wt === "Stun" ? 0.18 : 0);
    const dazeMult = Math.max(0.25, (impVal / 118.0) * (1 + dazeBonus) * calcDazeResMult(elemRes));

    const amVal = Number(sr?.bd?.combat_am ?? sr?.st?.init_am ?? ch.am ?? 100);
    const anomMult = Math.max(0.25, (amVal / 115.0) * calcBuildupResMult(elemRes, 0));

    const decibelCap =
      hasJuFufu || ch.id === "1551" || (ch.id === "1601" && mLevel >= 2) ? 4000 : MAX_DECIBELS;
    const fourPc = String(sr?.fourPc || ch.def4pc || "");

    return {
      cid: ch.id,
      role: ch.wt || "Attack",
      mLevel,
      fourPc,
      resourceType,
      erPerSec,
      dazeMult,
      anomMult,
      dpsWeight: Math.max(0.05, Number(sr?.dpsShare) || (idx === 0 ? 0.65 : 0.175)),
      inStunMult: Math.max(1.0, Number(sr?.bd?.inStunVal ?? env?.stunMultBase ?? 1.5)),
      decibelCap,
      energy: 60,
      decibels: 0,
      specialGauge: ch.id === "1091" ? 6 : 2,
      busyUntilFrame: 0,
      hormoneUntilFrame: -1,
      hormoneReadyAtFrame: 0,
      basicFrame: makeCalibratedFrameSpec(ch.id, "basic", mBasic.totalDur || 1.6, mBasic.minSwap || 0.7, getBestBlkSpecForCat(ch.id, "basic")),
      exFrame: makeCalibratedFrameSpec(ch.id, "ex", mEx.totalDur || 1.5, mEx.minSwap || 0.48, getBestBlkSpecForCat(ch.id, "ex")),
      chainFrame: makeCalibratedFrameSpec(ch.id, "chain", mChain.totalDur || 1.55, mChain.minSwap || 0.95, getBestBlkSpecForCat(ch.id, "chain")),
      ultFrame: makeCalibratedFrameSpec(ch.id, "ult", mUlt.totalDur || 2.25, mUlt.minSwap || 1.55, getBestBlkSpecForCat(ch.id, "ult")),
      qaFrame: makeCalibratedFrameSpec(ch.id, "assist_followup", mQa.totalDur || 1.05, mQa.minSwap || 0.35, getBestBlkSpecForCat(ch.id, "assist_followup")),
      basicMv: Math.max(100, Number(mBasic.mv) || 1400),
      exMv: Math.max(100, Number(mEx.mv) || 1650),
      chainMv: Math.max(100, Number(mChain.mv) || 2400),
      ultMv: Math.max(100, Number(mUlt.mv) || 3800),
      qaMv: Math.max(100, Number(mQa.mv) || 720),
      exDaze: Math.max(0, Number(mEx.daze) || 165),
      basicDaze: Math.max(0, Number(mBasic.daze) || 130),
      chainDaze: Math.max(0, Number(mChain.daze) || 120),
      ultDaze: Math.max(0, Number(mUlt.daze) || 260),
      qaDaze: Math.max(0, Number(mQa.daze) || 110),
      exAnom: Math.max(0, Number(mEx.anom) || 260),
      basicAnom: Math.max(0, Number(mBasic.anom) || 180),
      chainAnom: Math.max(0, Number(mChain.anom) || 210),
      ultAnom: Math.max(0, Number(mUlt.anom) || 320),
      qaAnom: Math.max(0, Number(mQa.anom) || 140),
      exEnergyCost: Math.max(20, Number(mEx.energyCost) || 40),
      basicEnergyGen: Math.max(0, Number(mBasic.energyGen) || 14),
      qaEnergyGen: Math.max(0, Number(mQa.energyGen) || 10),
      exDecibelGen: Math.max(0, Number(mEx.decibelGen) || 320),
      basicDecibelGen: Math.max(0, Number(mBasic.decibelGen) || 240),
      chainDecibelGen: Math.max(0, Number(mChain.decibelGen) || 340),
      qaDecibelGen: Math.max(0, Number(mQa.decibelGen) || 185),
      triggersQaOnEx: Boolean(mEx.triggersQA),
      isShortBuffer:
        ch.id === "1031" ||
        (ch.id === "1211" && mLevel < 1) ||
        (fourPc === "激素" && ch.wt !== "Armorer")
    };
  };

  const dazeThreshold = Math.max(1500, Number(env?.dazeThreshold) || 4200);
  const stunDurationFrames = Math.round(Math.max(7.0, Number(env?.stunDurationBase) || 12.0) * LOGIC_FPS);
  const anomThreshold = Math.round(2150 * Math.max(0.5, Number(env?.anomThresholdScale) || 1.0));
  const currentOverlap = Math.max(0, Math.min(1, Number(env?.swapConfig?.commitOverlap ?? 0.74)));
  const baselineDelayFrames = resolveBaselineDelayForSwapMode(env?.swapMode || env?.swapConfig?.preset, currentOverlap);

  const runTier = (delayFrames: number, cancelEff: number, missedParry: number) =>
    simulateDiscrete60FpsRun(
      activeResults.map(makeAgentState),
      stageBudgetFrames,
      dazeThreshold,
      stunDurationFrames,
      anomThreshold,
      delayFrames,
      cancelEff,
      missedParry,
      boss ?? null,
      resolvedMechPhases
    );

  // Layer 1: Theoretical Upper Bound (0f delay, 100% firstSwapFrame cancel, 0 missed parries)
  const ceilRun = activeResults.length > 0 ? runTier(0, 1.0, 0) : null;
  const baseRun = activeResults.length > 0 ? runTier(baselineDelayFrames, currentOverlap, 0) : null;
  const p90Run = activeResults.length > 0 ? runTier(6, 0.88, 0) : null;
  const p50Run = activeResults.length > 0 ? runTier(12, 0.72, 0) : null;
  const p20Run =
    activeResults.length > 0
      ? runTier(22, 0.52, boss?.requiresParry || boss?.requiresChainParry ? 1 : 0)
      : null;

  const frameSource: "blk_exact" | "calibrated_60fps" = ceilRun?.usedBlkExact ? "blk_exact" : "calibrated_60fps";
  const timerFreezeSavedSec = ceilRun ? Number((ceilRun.timerFreezeSavedFrames / LOGIC_FPS).toFixed(1)) : 0;

  // Tightly couple discrete 60 FPS throughput delta (action rate, stun windows, buff retention, timer freeze) onto baseDps
  let ceilActionGain = 0;
  if (ceilRun && baseRun && baseRun.weightedDamageIndex > 0) {
    const rawDiscreteGain = Math.max(0, ceilRun.weightedDamageIndex / baseRun.weightedDamageIndex - 1.0);
    const freezeDeltaRatio = Math.max(
      0,
      (ceilRun.timerFreezeSavedFrames - baseRun.timerFreezeSavedFrames * 0.8) / Math.max(1, stageBudgetFrames)
    );
    ceilActionGain = Math.min(0.24, rawDiscreteGain * 0.34 + Math.min(0.045, freezeDeltaRatio * 0.45));
  }
  const ceilingDps = Math.max(baseDps, Math.round(baseDps * (1 + ceilActionGain)));
  const ceilingEst = estimateEndgamePerformance(ceilingDps, ceilingDps * da3MinRatio, env, squadMeta);

  const ceilingDaScore = Math.max(baseEst.daTotalScore, ceilingEst.daTotalScore);
  const ceilingShiyuScore = Math.max(baseEst.shiyuScore, ceilingEst.shiyuScore);
  const ceilingShiyuClearSec = Math.min(baseEst.shiyuClearSec, ceilingEst.shiyuClearSec);

  const hasNicoleOrRinaM0 = activeResults.some(
    (sr) => sr?.ch?.id === "1031" || (sr?.ch?.id === "1211" && Number(sr?.m ?? sr?.cfg?.m ?? 0) < 1)
  );
  const hasCarryHormone = activeResults.some(
    (sr, idx) => idx === 0 && sr?.fourPc === "激素" && sr?.ch?.wt !== "Armorer"
  );

  const makeTier = (
    label: string,
    delayFrames: number,
    missedParry: boolean,
    run: Discrete60FpsRunResult | null,
    upperCap: { dps: number; da: number; shiyu: number; clearSec: number }
  ): ExecutionTierResult => {
    const discreteThroughputLoss =
      ceilRun && run && ceilRun.weightedDamageIndex > 0
        ? Math.max(0, 1.0 - run.weightedDamageIndex / ceilRun.weightedDamageIndex)
        : 0;
    const buffClipLoss =
      ceilRun && run && ceilRun.shortBuffWeightedMult > 0
        ? Math.max(0, (ceilRun.shortBuffWeightedMult - run.shortBuffWeightedMult) / ceilRun.shortBuffWeightedMult)
        : 0;
    const actionCountLoss =
      ceilRun && run && ceilRun.effectiveActionsCount > 0
        ? Math.max(0, 1.0 - run.effectiveActionsCount / ceilRun.effectiveActionsCount)
        : 0;
    // Combine discrete 60fps throughput + buff-clip + action-count drop with light micro-execution floor
    const microFloor =
      delayFrames * 0.0020 +
      (hasNicoleOrRinaM0 ? delayFrames * 0.0014 : 0) +
      (hasCarryHormone ? delayFrames * 0.0009 : 0) +
      (missedParry ? 0.028 : 0);
    const lossFrac = Math.min(
      0.44,
      Math.max(
        0.005,
        discreteThroughputLoss * 0.40 + actionCountLoss * 0.14 + buffClipLoss * 0.35 + microFloor
      )
    );
    const rawDps = Math.round(ceilingDps * (1 - lossFrac));
    const dps = Math.min(upperCap.dps, Math.max(0, rawDps));
    const est = estimateEndgamePerformance(dps, dps * da3MinRatio, env, squadMeta);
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
    } else if (
      ceilRun &&
      p50Run &&
      (ceilRun.stunWindowsCount > p50Run.stunWindowsCount || ceilRun.ultsCast - p50Run.ultsCast >= 2)
    ) {
      const lostStuns = Math.max(0, ceilRun.stunWindowsCount - p50Run.stunWindowsCount);
      const lostUlts = Math.max(0, ceilRun.ultsCast - p50Run.ultsCast);
      cliffWarnings.push({
        code: "buzzer_stun_or_ult",
        severity: lostStuns > 0 ? "warn" : "info",
        title: lostStuns > 0 ? `失衡轮次悬崖 (-${lostStuns}轮失衡)` : `终结技轮次折损 (-${lostUlts}大)`,
        detail: `60FPS 状态机推演显示 P50 (+12f) 相比理论极限少打出 ${lostStuns > 0 ? `${lostStuns} 轮失衡窗口` : ""}${lostStuns > 0 && lostUlts > 0 ? "与 " : ""}${lostUlts > 0 ? `${lostUlts} 次终结技` : ""}，压哨收尾对排轴节奏敏感。`,
        frameDeltaImpact: 12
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

  const measuredShortBuffDrop =
    ceilRun && p50Run ? Math.max(0, ceilRun.shortBuffCoverage - p50Run.shortBuffCoverage) : 0;
  if (hasNicoleOrRinaM0 || hasCarryHormone || measuredShortBuffDrop >= 0.04) {
    const sources: string[] = [];
    if (activeResults.some((sr) => sr?.ch?.id === "1031")) sources.push("妮可(3.5s)");
    if (activeResults.some((sr) => sr?.ch?.id === "1211" && Number(sr?.m ?? sr?.cfg?.m ?? 0) < 1)) sources.push("0影丽娜(5.5s)");
    if (hasCarryHormone) sources.push("激素朋克4(10s/20sCD)");
    const srcText = sources.length > 0 ? sources.join(" / ") : "短轴套装光环";
    cliffWarnings.push({
      code: "short_buff_clip",
      severity: measuredShortBuffDrop >= 0.08 ? "warn" : "info",
      title: "短轴拐覆盖敏感",
      detail: `队伍含 ${srcText}，切人延迟超过 12f (200ms) 会裁切主C尾段吃拐率${measuredShortBuffDrop >= 0.02 ? `（60FPS 实测覆盖下降 ${(measuredShortBuffDrop * 100).toFixed(1)}%）` : ""}。`,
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
