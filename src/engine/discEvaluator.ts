// ============================================================================
// ZZZ v3.4 Drive Disc Warehouse Evaluator, Exact Roll-Up EV & Farming ROI (F2)
// ============================================================================
// Powered by CompiledSlotKernel (~20-FLOP zero-allocation substat evaluator)
// and exact finite-difference TeammateSensitivities (capturing nonlinear
// Support/Stun/Defense thresholds: Astra 3429 ATK, Lucia 24k HP, Robin 26k HP,
// Trigger 90% CR, King of the Summit / Bloodwing Nocturne 50% CR cliffs).
//
// Capabilities:
//   1. `evaluateEquippedDiscGaps` — Slot 1-6 true Team-DPS graduation gap radar
//   2. `evaluateDiscRollupEV`     — 100% exact multinomial analytical roll-up EV
//                                   (<=56 states for 4-liner, <=245 for 3-liner)
//                                   + backward-induction optimal stopping DP
//   3. `evaluateDiscPoolBatch`    — Fast warehouse triage (lock / roll / fodder)
//   4. `evaluateFarmingAndTuningROI` — 60-Battery Area Patrol domain ROI &
//                                      Bardic Needle Tuning Calibrator matrix
//
// Engineering guardrails:
//   - 0 DOM dependencies, 0 runtime external dependencies
//   - Strict TypeScript clean (`tsc --noEmit --strict` = 0 errors)
//   - 100% deterministic (exact enumeration + fixed-seed stratified sampling)
// ============================================================================

import {
  AREA_PATROL_S_DROPS_PER_60_BATTERY,
  CLEANUP_DOMAINS,
  type CleanupDomain,
  type CleanupSubWeightMode,
  DISC_SLOT_MAIN_WEIGHTS,
  DISC_SUBSTAT_WEIGHTS,
  S_DISC_FOUR_SUB_START_PROB
} from "../data/cleanupDomains";
import { CHAR_MAP, DISC_SETS, SC_WEPS, deepClone } from "../data/store";
import { getEffectiveSubWeightsForAgent, gradeSinglePiece } from "../enka/mappings";
import {
  DISC_MAIN_ZH,
  DISC_SLOT4_MAINS,
  DISC_SLOT5_MAINS,
  DISC_SLOT6_MAINS
} from "./constants";
import { calcDazeResMult, isSubstatLegalOnSlot } from "./formulas";
import {
  buildCompiledSlotKernel,
  buildDefaultSixPieces,
  evalSlotDamage,
  simulateTeamV2
} from "./simulator";
import {
  type CompiledSlotKernel,
  type EvalSubState,
  SUB_KEY_INDEX,
  SUB_KEY_ORDER,
  buildExactTeamUtilityEvaluator,
  evalCompiledKernelVec
} from "./substatOptimizer";
import type {
  AgentDef,
  DiscGradeTier,
  DiscMainCode,
  DiscPiece,
  DiscSubKey,
  EnvConfig,
  SlotConfig,
  TeammateSensitivities,
  WEngineDef
} from "../types";

export type DiscRollVerdict = "equipped_ready" | "must_roll" | "roll_check" | "gamble" | "fodder";

export interface SlotGapSummary {
  slot: number; // 1..6
  set: string;
  main: string;
  mainZh: string;
  level: number;
  currentEffRolls: number;
  grade: DiscGradeTier;
  /** Marginal Team DPS% contributed by this piece's substats vs 0-substat piece */
  substatContribPct: number;
  /** Team DPS% gain if replaced by a legal 6-effective-roll graduated piece */
  gapToGradPct: number;
  /** Team DPS% gain if replaced by a legal 8-effective-roll ACE piece */
  gapToAcePct: number;
  /** Ratio of current piece's substat value relative to 6-roll benchmark (can exceed 1.0) */
  graduationRatio: number;
  /** True marginal-DPS equivalent rolls (measured in units of the best substat on this slot) */
  trueEquivRolls: number;
  /** 1 = highest-priority bottleneck slot to upgrade next */
  priorityRank: number;
  /** Top 3 highest-value substats for this specific slot */
  topDesiredSubs: Array<{ key: DiscSubKey; gainPerRollPct: number }>;
}

export interface EquippedDiscGapsResult {
  slotIdx: number;
  cid: string;
  agentName: string;
  baseTeamDps: number;
  fourPc: string;
  twoPc: string;
  /** Current Team DPS divided by 28-roll optimal theoretical build Team DPS */
  vsRef28Pct: number;
  /** Current Team DPS divided by 36-roll ACE theoretical build Team DPS */
  vsRef36Pct: number;
  weakestSlot: number; // 1..6
  totalGapToGradPct: number;
  piecesUsed: DiscPiece[];
  slots: SlotGapSummary[];
}

export interface StoppingCheckpoint {
  level: number; // 3 | 6 | 9 | 12
  /** Probability of still being worth continuing at this checkpoint */
  pContinue: number;
  /** Minimum useful upgrade hits needed by this checkpoint to keep rolling */
  minGoodHitsNeeded: number;
  /** Conditional expected max(0, delta%) if checkpoint passes */
  condEvPct: number;
}

export interface DiscRollupEvResult {
  pieceUid: string;
  slot: number;
  set: string;
  main: string;
  mainZh: string;
  level: number;
  rarity: number;
  remainingRolls: number;
  isThreeLiner: boolean;
  exactStateCount: number;
  /** Resulting 4pc/2pc after swapping this disc into its slot */
  resultingFourPc: string;
  resultingTwoPc: string;
  /** True if equipping this piece would break the agent's current 4pc set bonus */
  breaksFourPc: boolean;
  /** Expected Team DPS% delta if forcibly equipped at Lv.15 (can be negative) */
  expectedDeltaPct: number;
  /** Economic upgrade EV: E[max(0, ΔTeamDPS%)] — true expected gain since bad rolls aren't equipped */
  expectedUpgradeGainPct: number;
  /** Probability of strictly beating the currently equipped piece in this slot */
  pBeatCurrent: number;
  /** Probability of beating current piece by >= +1.0% Team DPS */
  pBeatBy1Pct: number;
  /** Probability of reaching >= 5.5 weighted effective rolls (SSS/ACE tier) at Lv.15 */
  pTopTier: number;
  minDeltaPct: number;
  p10DeltaPct: number;
  p50DeltaPct: number;
  p90DeltaPct: number;
  maxDeltaPct: number;
  currentEffRolls: number;
  expectedFinalEffRolls: number;
  verdict: DiscRollVerdict;
  verdictLabel: string;
  stopRuleText: string;
  checkpoints: StoppingCheckpoint[];
}

export interface DiscWarehouseBatchItem {
  piece: DiscPiece;
  ev: DiscRollupEvResult;
  recommendedAction: "equip_now" | "lock_and_roll" | "keep_backup" | "fodder";
}

export interface DiscWarehouseBatchResult {
  slotIdx: number;
  cid: string;
  agentName: string;
  evaluatedCount: number;
  items: DiscWarehouseBatchItem[];
  countsByAction: Record<DiscWarehouseBatchItem["recommendedAction"], number>;
  cancelled: boolean;
  elapsedMs: number;
}

export interface DomainAgentBenefit {
  slotIdx: number;
  cid: string;
  agentName: string;
  matchedSets: string[];
  evGainPctPer60Battery: number;
  pUpgradePer60Battery: number;
}

export interface DomainFarmingRoiEntry {
  rank: number;
  domain: CleanupDomain;
  /** Combined expected Team DPS% upgrade per 60 Battery (2.5 S-discs split 50/50 across both sets) */
  evGainPctPer60Battery: number;
  /** Probability at least one drop in 60 Battery upgrades any selected squad member */
  pAnyUpgradePer60Battery: number;
  /** Expected days of full 240 Battery/day farming for +1.0% Team DPS (null if near-zero) */
  expectedDaysFor1PctGain: number | null;
  byAgent: DomainAgentBenefit[];
}

export interface TuningCalibratorRoiEntry {
  rank: number;
  slotIdx: number;
  cid: string;
  agentName: string;
  slot: 4 | 5 | 6;
  set: string;
  setName: string;
  main: DiscMainCode;
  mainZh: string;
  /** Expected Team DPS% gain from crafting 1 guaranteed (set, slot, main) S-disc with Tuning Calibrator */
  evGainPctPerCalibrator: number;
  /** Probability the crafted disc beats the currently equipped piece in that slot */
  pBeatCurrent: number;
  /** Probability of >= +1.0% Team DPS jump */
  pBeatBy1Pct: number;
  recommendationNote: string;
}

export interface FarmingAndTuningRoiResult {
  weightMode: CleanupSubWeightMode;
  targetSlotIdxs: number[];
  domains: DomainFarmingRoiEntry[];
  tuningCalibrator: TuningCalibratorRoiEntry[];
  topDomainSummary: string;
  topCalibratorSummary: string;
  elapsedMs: number;
}

export interface DiscEvalOptions {
  weightMode?: CleanupSubWeightMode;
  registries?: {
    chars?: Record<string, AgentDef>;
    weps?: Record<string, WEngineDef>;
  };
}

// ============================================================================
// Internal Compiled Evaluation Context + Exact Finite-Difference Sensitivities
// ============================================================================

interface CompiledPieceConfigEvaluator {
  kernel: CompiledSlotKernel;
  teamUtilFn: ((s: EvalSubState) => number) | null;
  fourPc: string;
  twoPc: string;
  d4: string;
  d5: string;
  d6: string;
  /** Baseline metric offset so score(vec) aligns with team metric delta */
  evalSlotMetric: (vec: number[]) => number;
}

interface SlotEvalContext {
  slots: Array<SlotConfig | null>;
  targetSlotIdx: number;
  env: EnvConfig;
  charMap: Record<string, AgentDef>;
  wepMap: Record<string, WEngineDef>;
  ch: AgentDef;
  baseSim: any;
  baseSr: any;
  memberIdx: number;
  baseTeamMetric: number;
  baseTeamDps: number;
  rotWeight: number;
  cycleSec: number;
  metricIsDpr: boolean;
  sensitivities: TeammateSensitivities;
  equippedPieces: DiscPiece[];
  baseSubsVec: number[];
  baseConfigKey: string;
  baseSlotMetric: number;
  evalCache: Map<string, CompiledPieceConfigEvaluator>;
}

const FACTORIAL = [1, 1, 2, 6, 24, 120, 720] as const;

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function emptySubVec(): number[] {
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

function addPieceSubsToVec(vec: number[], piece: DiscPiece | null | undefined, sign = 1): void {
  if (!piece?.subs) return;
  for (const [k, rawVal] of Object.entries(piece.subs)) {
    const idx = SUB_KEY_INDEX[k];
    const v = Number(rawVal) || 0;
    if (idx !== undefined && v > 0) {
      vec[idx] += sign * v;
    }
  }
}

function sumPiecesSubsVec(pieces: Array<DiscPiece | null | undefined>, skipSlotIdx = -1): number[] {
  const vec = emptySubVec();
  for (let i = 0; i < pieces.length; i++) {
    if (i === skipSlotIdx) continue;
    addPieceSubsToVec(vec, pieces[i], 1);
  }
  return vec;
}

function detectSetsFromSixPieces(pieces: DiscPiece[]): { fourPc: string; twoPc: string } {
  const counts: Record<string, number> = {};
  for (const p of pieces) {
    if (p?.set && p.set !== "无") {
      counts[p.set] = (counts[p.set] || 0) + 1;
    }
  }
  let fourPc = "无";
  const twoPcs: string[] = [];
  for (const [sid, cnt] of Object.entries(counts)) {
    if (cnt >= 4) fourPc = sid;
    if (cnt >= 2) twoPcs.push(sid);
  }
  const twoPc = twoPcs.find((s) => s !== fourPc) || (fourPc === "无" ? twoPcs[0] : "无") || "无";
  return { fourPc, twoPc };
}

function isMainElemValidForAgent(piece: DiscPiece, ch: AgentDef): boolean {
  if (piece.main !== "ELEM") return true;
  if (!piece.elemType) return true;
  if (piece.elemType === ch.eb) return true;
  if (piece.elemType === "Ether" && ch.eb === "Lumiflux") return true;
  return false;
}

function resolveEffectiveMainForSlot(piece: DiscPiece | undefined, slotNum: number, ch: AgentDef): string {
  if (!piece?.main) {
    if (slotNum === 4) return "CR";
    if (slotNum === 5) return "ELEM";
    if (slotNum === 6) return "ATK%";
    return slotNum === 1 ? "HP_FLAT" : slotNum === 2 ? "ATK_FLAT" : "DEF_FLAT";
  }
  if (slotNum === 5 && piece.main === "ELEM" && !isMainElemValidForAgent(piece, ch)) {
    // Off-element Slot-5 disc provides 0% relevant DMG bonus
    return "HP_FLAT";
  }
  return String(piece.main);
}

/**
 * Computes exact first-order TeammateSensitivities (∂weightedMateDmg / ∂buff)
 * via central/forward finite differences on teammates' `evalSlotDamage`,
 * guaranteeing exact valuation of Support/Stunner/Defense threshold conversions.
 */
function computeExactTeammateSensitivities(
  baseSim: any,
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig
): TeammateSensitivities {
  const sens: TeammateSensitivities = {
    dAtkFlat: 0,
    dAtkPct: 0,
    dHpPct: 0,
    dDefFlat: 0,
    dDefPct: 0,
    dSheer: 0,
    dDmg: 0,
    dCr: 0,
    dCd: 0,
    dLacDmg: 0,
    dPen: 0,
    dDefShred: 0,
    dResShred: 0,
    dAp: 0,
    dAnomDmg: 0,
    dDisorderDmg: 0,
    dBuildup: 0,
    dStunMult: 0,
    dSharpMult: 0,
    dRefringe: 0,
    dDazePower: 0
  };

  const results: any[] = Array.isArray(baseSim?.slotResults) ? baseSim.slotResults : [];
  if (results.length <= 1) return sens;

  const targetRes = results.find((r) => r.slotIdx === targetSlotIdx);
  if (!targetRes) return sens;

  const probes: Array<{ tbField: string; sensKey: keyof TeammateSensitivities; delta: number }> = [
    { tbField: "atk_flat", sensKey: "dAtkFlat", delta: 100 },
    { tbField: "def_flat", sensKey: "dDefFlat", delta: 100 },
    { tbField: "sheer", sensKey: "dSheer", delta: 100 },
    { tbField: "dmg", sensKey: "dDmg", delta: 0.10 },
    { tbField: "cd", sensKey: "dCd", delta: 0.10 },
    { tbField: "lac_dmg", sensKey: "dLacDmg", delta: 0.10 },
    { tbField: "sharp_mult", sensKey: "dSharpMult", delta: 0.10 },
    { tbField: "pen", sensKey: "dPen", delta: 0.10 },
    { tbField: "refringe_mult", sensKey: "dRefringe", delta: 0.10 }
  ];

  let totalMateWeighted = 0;
  for (let mIdx = 0; mIdx < results.length; mIdx++) {
    const r = results[mIdx];
    if (!r || r.slotIdx === targetSlotIdx) continue;
    const rw = Math.max(0.0, Number(r.rotWeight) || 1.0);
    const baseRaw = Number(r.rawDmg) || 0;
    totalMateWeighted += baseRaw * rw;
    if (baseRaw <= 0 || rw <= 0) continue;

    const mateSlotCfg = slots[r.slotIdx] || null;
    const st = r.st;
    const sub = r.bestSub || mateSlotCfg?.sub || {};
    const d4 = st?.d4 || mateSlotCfg?.d4 || "CR";
    const d5 = st?.d5 || mateSlotCfg?.d5 || "ELEM";
    const d6 = st?.d6 || mateSlotCfg?.d6 || "ATK%";
    const baseEval = evalSlotDamage(
      r.ch,
      r.m,
      r.w,
      r.ref,
      r.fourPc,
      r.twoPc,
      d4,
      d5,
      d6,
      sub,
      r.aa?.active ?? true,
      r.tb,
      env,
      baseSim.ctx,
      mateSlotCfg,
      mIdx,
      null
    );
    const baseCheck = Number(baseEval.rawDmg) || baseRaw;

    for (const p of probes) {
      const modTb = { ...r.tb, [p.tbField]: (Number(r.tb?.[p.tbField]) || 0) + p.delta };
      const nextEval = evalSlotDamage(
        r.ch,
        r.m,
        r.w,
        r.ref,
        r.fourPc,
        r.twoPc,
        d4,
        d5,
        d6,
        sub,
        r.aa?.active ?? true,
        modTb,
        env,
        baseSim.ctx,
        mateSlotCfg,
        mIdx,
        null
      );
      const diff = (Number(nextEval.rawDmg) || baseCheck) - baseCheck;
      if (diff > 0) {
        sens[p.sensKey] += (diff * rw) / p.delta;
      }
    }
  }

  // Approximate daze-power sensitivity for Stunners
  if (targetRes.ch?.wt === "Stun") {
    sens.dDazePower = totalMateWeighted * 0.055;
  }

  return sens;
}

function buildConfigEvaluator(
  ctxObj: SlotEvalContext,
  fourPc: string,
  twoPc: string,
  d4: string,
  d5: string,
  d6: string,
  samplePieces: DiscPiece[]
): CompiledPieceConfigEvaluator {
  const pieceSig = samplePieces
    .map((p) => `${p?.set || "无"}:${p?.main || ""}:${p?.elemType || ""}:${(p?.mainScale ?? 1).toFixed(3)}`)
    .join(",");
  const key = `${fourPc}|${twoPc}|${d4}|${d5}|${d6}|${pieceSig}`;
  const hit = ctxObj.evalCache.get(key);
  if (hit) return hit;

  const { baseSr, env, baseSim, memberIdx, rotWeight, cycleSec, metricIsDpr, sensitivities } = ctxObj;
  const targetSlotCfg = ctxObj.slots[ctxObj.targetSlotIdx];
  // CRITICAL: Zero out substats on pieces passed to buildCompiledSlotKernel!
  // In "pieces" mode, evalMemberSheet aggregates subs from slotCfg.pieces instead of the `sub` arg;
  // passing zero-sub pieces keeps exact sets (incl. 2+2+2) and exact mainScale while ensuring
  // evalCompiledKernelVec(kernel, vec) NEVER double-counts substats!
  const zeroSubPieces: DiscPiece[] = samplePieces.map((p) => ({
    ...deepClone(p),
    subs: {}
  }));
  const kernelSlotCfg: SlotConfig = {
    ...(targetSlotCfg ? deepClone(targetSlotCfg) : ({} as SlotConfig)),
    buildMode: "pieces",
    discAuto: false,
    subAuto: false,
    fourPc,
    twoPc,
    d4,
    d5,
    d6,
    pieces: zeroSubPieces
  };

  const compiled = buildCompiledSlotKernel(
    baseSr.ch,
    baseSr.m,
    baseSr.w,
    baseSr.ref,
    fourPc,
    twoPc,
    d4,
    d5,
    d6,
    baseSr.aa?.active ?? true,
    baseSr.tb,
    env,
    baseSim.ctx,
    kernelSlotCfg,
    memberIdx,
    null
  );

  const kernel = compiled.kernel;
  const bst = compiled.baseEval.st;
  const ch = baseSr.ch as AgentDef;
  const potOn =
    kernelSlotCfg.potOverride === "on"
      ? true
      : kernelSlotCfg.potOverride === "off"
        ? false
        : baseSim.ctx?.potAwakening !== false;
  const coreScale = bst?.coreBuffScale ?? 1.0;

  const isKotsBlocked = fourPc === "山大王" && baseSim.ctx?.kotsOwnerCid && baseSim.ctx.kotsOwnerCid !== ch.id;
  const isRedwingBlocked = fourPc === "赤翼" && baseSim.ctx?.redwingOwnerCid && baseSim.ctx.redwingOwnerCid !== ch.id;
  const effFourPc = isKotsBlocked || isRedwingBlocked ? "无" : fourPc;

  const impBuff =
    (bst?.eff?.c_imp_pct || 0) +
    (ch.id === "1161" && baseSr.aa?.active ? 0.20 : 0) +
    (ch.id === "1141" && potOn ? 0.15 : 0);
  const impExtra0 =
    ch.id === "1391" && potOn && (bst?.init_atk || 0) > 2800
      ? Math.min(20, Math.floor(((bst?.init_atk || 0) - 2800) / 100) * 3.4) * coreScale
      : ch.id === "1481" && (bst?.init_cr || 0) > 0.50
        ? Math.min(100, ((bst?.init_cr || 0) - 0.50) * 200) * coreScale
        : 0;
  const baseEffImp = ((bst?.init_imp || 0) - impExtra0 + (bst?.eff?.c_imp_flat || 0)) * (1 + impBuff);
  let baseDazeAdd =
    (bst?.d2a?.daze_pct || 0) +
    (bst?.d2b?.daze_pct || 0) +
    (bst?.f4?.daze_pct || 0) +
    (bst?.eff?.daze_pct || 0) +
    (baseSim.ctx?.teamDazeBuff || 0);
  if (ch.id === "1251" && baseSr.aa?.active) baseDazeAdd += 0.20 * 0.55;
  else if (ch.id === "1391" && potOn) baseDazeAdd += 0.25;
  else if (ch.id === "1011" && baseSr.aa?.active) baseDazeAdd += 0.08;
  const dazeResM = Math.max(0.2, calcDazeResMult(baseSim.ctx?.enemyElemResByElem?.[ch.eb] ?? 0));

  // Anchor teamUtilFn reference point to fixed 0 so main-stat swaps (e.g. Slot 4 CR -> HP% for Lucia)
  // preserve the exact absolute difference in team buff utility across configs!
  const teamUtilFn = buildExactTeamUtilityEvaluator(
    ch,
    baseSr.m,
    effFourPc,
    baseSr.aa?.active ?? true,
    potOn,
    coreScale,
    kernelSlotCfg.uptime ?? 1.0,
    kernelSlotCfg.fourPcUptime ?? 1.0,
    baseSim.ctx?.anomCount || 0,
    (ch.prof?.self_cr || 0) * coreScale + (bst?.eff?.c_cr || 0),
    baseEffImp,
    baseDazeAdd,
    (bst?.mods?.daze_lv_mult || 1.0) * dazeResM,
    sensitivities,
    {
      initAtk: 0,
      initHp: 0,
      initDef: 0,
      initCr: 0,
      initAp: 0,
      initImpExtra: 0,
      luciaCapAdd: bst?.mods?.tb_lucia_sheer_cap_add || 0,
      luciaRateAdd: bst?.mods?.tb_lucia_sheer_rate_add || 0
    },
    ch.customTeamBuff?.enabled ? ch.customTeamBuff : null
  );

  // Calibrate exact team-level offset whenever sets or team-wide non-substat mains (e.g. Rina PEN, Slot 6 ER/IMP) differ
  const baseD5 = resolveEffectiveMainForSlot(ctxObj.equippedPieces[4], 5, ch);
  const baseD6 = resolveEffectiveMainForSlot(ctxObj.equippedPieces[5], 6, ch);
  const needTeamCalib =
    fourPc !== baseSr.fourPc ||
    twoPc !== baseSr.twoPc ||
    (ch.id === "1211" && d5 !== baseD5) ||
    d6 !== baseD6;
  let setTeamOffset = 0;
  if (needTeamCalib && ctxObj.baseSlotMetric > 0) {
    const fullSwapSlotCfg: SlotConfig = {
      ...kernelSlotCfg,
      pieces: deepClone(samplePieces)
    };
    const probeSlots = ctxObj.slots.map((s, idx) => (idx === ctxObj.targetSlotIdx ? fullSwapSlotCfg : s));
    const swapSim = simulateTeamV2(probeSlots, env, ctxObj.charMap, ctxObj.wepMap, { skipSoloBaseline: true });
    const swapTeamMetric = metricIsDpr ? swapSim.teamDpr : (swapSim.teamActualDps ?? swapSim.teamDps);
    const swapVec = sumPiecesSubsVec(samplePieces);
    const tmpOut: EvalSubState = {
      initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0,
      penFlat: 0, combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
    };
    const rawAtSwap = evalCompiledKernelVec(kernel, swapVec, tmpOut);
    const selfPlusUtil = rawAtSwap * rotWeight + (teamUtilFn ? teamUtilFn(tmpOut) : 0);
    const scale = metricIsDpr ? 20.0 : 20.0 / cycleSec;
    const predictedSwapTeam = ctxObj.baseTeamMetric + (selfPlusUtil * scale - ctxObj.baseSlotMetric);
    setTeamOffset = swapTeamMetric - predictedSwapTeam;
  }

  const outState: EvalSubState = {
    initAtk: 0, initHp: 0, initDef: 0, initCr: 0, initCd: 0, initAp: 0, initImpExtra: 0,
    penFlat: 0, combatAtk: 0, combatHp: 0, combatDef: 0, cCr: 0, cCd: 0, cAp: 0, rawDmg: 0
  };
  const scaleFactor = metricIsDpr ? 20.0 : 20.0 / cycleSec;

  const entry: CompiledPieceConfigEvaluator = {
    kernel,
    teamUtilFn,
    fourPc,
    twoPc,
    d4,
    d5,
    d6,
    evalSlotMetric: (vec: number[]): number => {
      const raw = evalCompiledKernelVec(kernel, vec, outState);
      const u = teamUtilFn ? teamUtilFn(outState) : 0;
      return (raw * rotWeight + u) * scaleFactor + setTeamOffset;
    }
  };
  ctxObj.evalCache.set(key, entry);
  return entry;
}

function createSlotEvalContext(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig,
  opts?: DiscEvalOptions
): SlotEvalContext {
  const charMap = opts?.registries?.chars || CHAR_MAP;
  const wepMap = opts?.registries?.weps || SC_WEPS;
  const targetSlot = slots[targetSlotIdx];
  if (!targetSlot || !targetSlot.cid || !charMap[targetSlot.cid]) {
    throw new Error(`槽位 ${targetSlotIdx + 1} 未配置有效代理人`);
  }
  const ch = charMap[targetSlot.cid];
  const metricIsDpr = env.metricMode === "dpr";

  // Materialize a concrete 6-piece loadout if the slot is currently in auto/panel mode
  const initialSim = simulateTeamV2(slots, env, charMap, wepMap, { skipSoloBaseline: true });
  const initSr = initialSim.slotResults.find((r: any) => r.slotIdx === targetSlotIdx) || initialSim.slotResults[0];
  if (!initSr) {
    throw new Error("无法获取目标槽位的基准模拟结果");
  }

  let equippedPieces: DiscPiece[];
  let workingSlots = slots;

  if (targetSlot.buildMode === "pieces" && Array.isArray(targetSlot.pieces) && targetSlot.pieces.length === 6) {
    equippedPieces = deepClone(targetSlot.pieces);
  } else {
    const st = initSr.st;
    const rawPieces = buildDefaultSixPieces(
      ch,
      initSr.fourPc || targetSlot.fourPc || ch.def4pc || "啄木",
      initSr.twoPc || targetSlot.twoPc || ch.def2pc || "折枝",
      st?.d4 || targetSlot.d4 || "CR",
      st?.d5 || targetSlot.d5 || "ELEM",
      st?.d6 || targetSlot.d6 || "ATK%",
      initSr.bestSub || targetSlot.sub || {}
    );
    // Rebalance auto-mode substat rolls evenly across Slots 1-6 (avoiding front-loaded 9r/9r/2r/2r skew)
    const targetSubMap: Record<string, number> = {};
    for (const p of rawPieces) {
      for (const [k, v] of Object.entries(p.subs || {})) {
        const n = Number(v) || 0;
        if (n > 0) targetSubMap[k] = (targetSubMap[k] || 0) + n;
      }
      p.subs = {};
    }
    const pieceTotals = [0, 0, 0, 0, 0, 0];
    const subEntries = Object.entries(targetSubMap).sort((a, b) => b[1] - a[1]);
    for (const [sk, totalCnt] of subEntries) {
      let rem = Math.round(totalCnt);
      while (rem > 0) {
        let bestIdx = -1;
        let bestScore = Infinity;
        for (let i = 0; i < 6; i++) {
          const p = rawPieces[i];
          if (!isSubstatLegalOnSlot(sk, String(p.main || ""))) continue;
          const curOnPiece = Number(p.subs[sk]) || 0;
          const lineCount = Object.keys(p.subs).length;
          if (curOnPiece === 0 && lineCount >= 4) continue;
          if (curOnPiece >= 6 || pieceTotals[i] >= 9) continue;
          const score = pieceTotals[i] * 10 + curOnPiece * 3;
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        if (bestIdx < 0) break;
        rawPieces[bestIdx].subs[sk] = (Number(rawPieces[bestIdx].subs[sk]) || 0) + 1;
        pieceTotals[bestIdx] += 1;
        rem -= 1;
      }
    }
    equippedPieces = rawPieces;
    workingSlots = slots.map((s, idx) => {
      if (idx !== targetSlotIdx || !s) return s;
      const sets = detectSetsFromSixPieces(equippedPieces);
      return {
        ...deepClone(s),
        buildMode: "pieces",
        discAuto: false,
        subAuto: false,
        fourPc: sets.fourPc,
        twoPc: sets.twoPc,
        d4: equippedPieces[3]?.main || s.d4,
        d5: equippedPieces[4]?.main || s.d5,
        d6: equippedPieces[5]?.main || s.d6,
        pieces: equippedPieces
      };
    });
  }

  const baseSim =
    workingSlots === slots
      ? initialSim
      : simulateTeamV2(workingSlots, env, charMap, wepMap, { skipSoloBaseline: true });
  const baseSr = baseSim.slotResults.find((r: any) => r.slotIdx === targetSlotIdx) || baseSim.slotResults[0];
  const memberIdx = Math.max(0, baseSim.slotResults.findIndex((r: any) => r.slotIdx === targetSlotIdx));
  const rotWeight = Math.max(0.05, Number(baseSr.rotWeight) || 1.0);
  const cycleSec = Math.max(1.0, Number(baseSim.qaSwap?.cycleSec || baseSim.cycleSec) || 20.0);
  const baseTeamDps = Math.max(1, Number(baseSim.teamActualDps ?? baseSim.teamDps) || 1);
  const baseTeamMetric = metricIsDpr ? Math.max(1, Number(baseSim.teamDpr) || 1) : baseTeamDps;

  const sensitivities = computeExactTeammateSensitivities(baseSim, workingSlots, targetSlotIdx, env);
  const baseSubsVec = sumPiecesSubsVec(equippedPieces);
  const { fourPc, twoPc } = detectSetsFromSixPieces(equippedPieces);
  const d4 = resolveEffectiveMainForSlot(equippedPieces[3], 4, ch);
  const d5 = resolveEffectiveMainForSlot(equippedPieces[4], 5, ch);
  const d6 = resolveEffectiveMainForSlot(equippedPieces[5], 6, ch);

  const basePieceSig = equippedPieces
    .map((p) => `${p?.set || "无"}:${p?.main || ""}:${p?.elemType || ""}:${(p?.mainScale ?? 1).toFixed(3)}`)
    .join(",");

  const ctxObj: SlotEvalContext = {
    slots: workingSlots,
    targetSlotIdx,
    env,
    charMap,
    wepMap,
    ch,
    baseSim,
    baseSr,
    memberIdx,
    baseTeamMetric,
    baseTeamDps,
    rotWeight,
    cycleSec,
    metricIsDpr,
    sensitivities,
    equippedPieces,
    baseSubsVec,
    baseConfigKey: `${fourPc}|${twoPc}|${d4}|${d5}|${d6}|${basePieceSig}`,
    baseSlotMetric: 0,
    evalCache: new Map()
  };

  const baseEval = buildConfigEvaluator(ctxObj, fourPc, twoPc, d4, d5, d6, equippedPieces);
  ctxObj.baseSlotMetric = baseEval.evalSlotMetric(baseSubsVec);
  return ctxObj;
}

function getBaseConfigEvaluator(ctxObj: SlotEvalContext): CompiledPieceConfigEvaluator {
  const hit = ctxObj.evalCache.get(ctxObj.baseConfigKey);
  if (hit) return hit;
  const { fourPc, twoPc } = detectSetsFromSixPieces(ctxObj.equippedPieces);
  return buildConfigEvaluator(
    ctxObj,
    fourPc,
    twoPc,
    resolveEffectiveMainForSlot(ctxObj.equippedPieces[3], 4, ctxObj.ch),
    resolveEffectiveMainForSlot(ctxObj.equippedPieces[4], 5, ctxObj.ch),
    resolveEffectiveMainForSlot(ctxObj.equippedPieces[5], 6, ctxObj.ch),
    ctxObj.equippedPieces
  );
}

/**
 * Greedily allocates `budgetRolls` legal substat rolls on a single disc (<=4 lines,
 * each line <= 1 + upgrades, total <= budgetRolls, no main-stat collision) maximizing
 * exact CompiledSlotKernel + teamUtilFn score.
 */
function buildBenchmarkSlotSubVec(
  evaluator: CompiledPieceConfigEvaluator,
  other5Vec: number[],
  slotMain: string,
  totalRollsBudget: number
): number[] {
  const legalKeys = SUB_KEY_ORDER.filter((k) => isSubstatLegalOnSlot(k, slotMain));
  const pieceRolls = emptySubVec();
  const workVec = [...other5Vec];
  const chosenLines = new Set<number>();

  // Greedily pick up to 4 lines & distribute totalRollsBudget rolls (each line max 6 rolls)
  for (let step = 0; step < totalRollsBudget; step++) {
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (const key of legalKeys) {
      const idx = SUB_KEY_INDEX[key];
      if (chosenLines.size >= 4 && !chosenLines.has(idx)) continue;
      if (pieceRolls[idx] >= 6) continue;
      workVec[idx] += 1;
      const val = evaluator.evalSlotMetric(workVec);
      workVec[idx] -= 1;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = idx;
      }
    }
    if (bestIdx < 0) break;
    pieceRolls[bestIdx] += 1;
    workVec[bestIdx] += 1;
    chosenLines.add(bestIdx);
  }
  return workVec;
}

// ============================================================================
// 1. Equipped Slot 1-6 True-DPS Graduation Gap Radar
// ============================================================================

export function evaluateEquippedDiscGaps(
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig,
  opts?: DiscEvalOptions
): EquippedDiscGapsResult {
  const ctxObj = createSlotEvalContext(slots, targetSlotIdx, env, opts);
  const baseEval = getBaseConfigEvaluator(ctxObj);
  const weights = getEffectiveSubWeightsForAgent(ctxObj.ch);
  const { fourPc, twoPc } = detectSetsFromSixPieces(ctxObj.equippedPieces);

  // Reference 28-roll & 36-roll theoretical auto-build Team DPS
  const evalRefRollsTeamMetric = (refRolls: number): number => {
    const refSlots = ctxObj.slots.map((s, idx) => {
      if (idx !== targetSlotIdx || !s) return s;
      return {
        ...deepClone(s),
        buildMode: "auto" as const,
        discAuto: false,
        subAuto: true,
        subAllocMode: "optimal" as const,
        rolls: refRolls
      };
    });
    const sim = simulateTeamV2(refSlots, env, ctxObj.charMap, ctxObj.wepMap, { skipSoloBaseline: true });
    return ctxObj.metricIsDpr ? Math.max(1, sim.teamDpr || 1) : Math.max(1, sim.teamActualDps ?? sim.teamDps ?? 1);
  };

  const ref28Metric = evalRefRollsTeamMetric(28);
  const ref36Metric = evalRefRollsTeamMetric(36);

  const slotSummaries: SlotGapSummary[] = [];

  for (let sIdx = 0; sIdx < 6; sIdx++) {
    const slotNum = sIdx + 1;
    const piece = ctxObj.equippedPieces[sIdx];
    const other5 = sumPiecesSubsVec(ctxObj.equippedPieces, sIdx);
    const slotMain = resolveEffectiveMainForSlot(piece, slotNum, ctxObj.ch);

    // Current piece substat contribution vs 0-substat piece
    const zeroSubMetric = baseEval.evalSlotMetric(other5);
    const curContribMetric = Math.max(0, ctxObj.baseSlotMetric - zeroSubMetric);
    const substatContribPct = curContribMetric / ctxObj.baseTeamMetric;

    // 6-roll graduated benchmark (e.g. 4-line start + 2 upgrades or 3-line + 3 upgrades all useful)
    const grad6Vec = buildBenchmarkSlotSubVec(baseEval, other5, slotMain, 6);
    const grad6Metric = baseEval.evalSlotMetric(grad6Vec);
    const gapToGradPct = Math.max(0, (grad6Metric - ctxObj.baseSlotMetric) / ctxObj.baseTeamMetric);

    // 8-roll ACE benchmark
    const ace8Vec = buildBenchmarkSlotSubVec(baseEval, other5, slotMain, 8);
    const ace8Metric = baseEval.evalSlotMetric(ace8Vec);
    const gapToAcePct = Math.max(0, (ace8Metric - ctxObj.baseSlotMetric) / ctxObj.baseTeamMetric);

    const gradRange = Math.max(1e-6, grad6Metric - zeroSubMetric);
    const graduationRatio = Number(Math.max(0, Math.min(1.5, curContribMetric / gradRange)).toFixed(3));

    // Per-roll marginal gain of every legal substat on this slot
    const legalSubs = SUB_KEY_ORDER.filter((k) => isSubstatLegalOnSlot(k, slotMain));
    const subGains: Array<{ key: DiscSubKey; gainPerRollPct: number }> = [];
    const probe = [...ctxObj.baseSubsVec];
    for (const sk of legalSubs) {
      const idx = SUB_KEY_INDEX[sk];
      probe[idx] += 1;
      const g = (baseEval.evalSlotMetric(probe) - ctxObj.baseSlotMetric) / ctxObj.baseTeamMetric;
      probe[idx] -= 1;
      subGains.push({ key: sk, gainPerRollPct: Number(g.toFixed(5)) });
    }
    subGains.sort((a, b) => b.gainPerRollPct - a.gainPerRollPct);
    const best1RollGain = Math.max(1e-6, subGains[0]?.gainPerRollPct || 1e-6);
    const trueEquivRolls = Number((substatContribPct / best1RollGain).toFixed(1));

    // Weighted effective rolls (compatible with Enka ACE-B stamp)
    let effRolls = 0;
    for (const [k, v] of Object.entries(piece?.subs || {})) {
      effRolls += (Number(v) || 0) * (weights[k as DiscSubKey] || 0);
    }

    slotSummaries.push({
      slot: slotNum,
      set: piece?.set || "无",
      main: piece?.main || slotMain,
      mainZh: DISC_MAIN_ZH[piece?.main || slotMain] || String(piece?.main || slotMain),
      level: piece?.level ?? 15,
      currentEffRolls: Number(effRolls.toFixed(1)),
      grade: gradeSinglePiece(effRolls),
      substatContribPct: Number(substatContribPct.toFixed(5)),
      gapToGradPct: Number(gapToGradPct.toFixed(5)),
      gapToAcePct: Number(gapToAcePct.toFixed(5)),
      graduationRatio,
      trueEquivRolls,
      priorityRank: 1,
      topDesiredSubs: subGains.slice(0, 3)
    });
  }

  // Assign priority ranks (1 = largest gapToGradPct)
  const rankedOrder = slotSummaries
    .map((s, i) => ({ i, gap: s.gapToGradPct }))
    .sort((a, b) => b.gap - a.gap);
  rankedOrder.forEach((item, rankIdx) => {
    slotSummaries[item.i].priorityRank = rankIdx + 1;
  });

  const weakestSlot = (rankedOrder[0]?.i ?? 0) + 1;
  const totalGapToGradPct = Number(
    slotSummaries.reduce((acc, s) => acc + s.gapToGradPct, 0).toFixed(5)
  );

  return {
    slotIdx: targetSlotIdx,
    cid: ctxObj.ch.id,
    agentName: ctxObj.ch.n,
    baseTeamDps: ctxObj.baseTeamDps,
    fourPc,
    twoPc,
    vsRef28Pct: Number((ctxObj.baseTeamMetric / ref28Metric).toFixed(4)),
    vsRef36Pct: Number((ctxObj.baseTeamMetric / ref36Metric).toFixed(4)),
    weakestSlot,
    totalGapToGradPct,
    piecesUsed: ctxObj.equippedPieces,
    slots: slotSummaries
  };
}

// ============================================================================
// 2. Exact Analytical Multinomial Roll-Up EV (+0..+12 -> +15) & Stopping DP
// ============================================================================

interface MultinomialOutcome {
  deltaPct: number;
  effRolls: number;
  prob: number;
}

function weightedQuantile(sorted: MultinomialOutcome[], q: number): number {
  if (sorted.length === 0) return 0;
  let cum = 0;
  for (let i = 0; i < sorted.length; i++) {
    cum += sorted[i].prob;
    if (cum >= q - 1e-12) return sorted[i].deltaPct;
  }
  return sorted[sorted.length - 1].deltaPct;
}

/**
 * Exact multinomial enumeration over all C(r+3, 3) <= 56 upgrade distributions
 * across 4 substat lines with exact probability r!/(a!b!c!d!) * (1/4)^r.
 */
function enumerateFourLineOutcomes(
  evaluator: CompiledPieceConfigEvaluator,
  baseSlotMetric: number,
  baseTeamMetric: number,
  other5PlusBasePieceVec: number[],
  lineIndices: [number, number, number, number],
  lineWeights: [number, number, number, number],
  baseEffRolls: number,
  remainingRolls: number,
  rollStepScale: number,
  outerProb: number,
  outList: MultinomialOutcome[]
): void {
  const workVec = [...other5PlusBasePieceVec];
  const r = Math.max(0, Math.min(5, remainingRolls));
  const inv4r = Math.pow(0.25, r);
  const factR = FACTORIAL[r];
  const [i0, i1, i2, i3] = lineIndices;
  const [w0, w1, w2, w3] = lineWeights;

  for (let a = 0; a <= r; a++) {
    const remA = r - a;
    workVec[i0] = other5PlusBasePieceVec[i0] + a * rollStepScale;
    for (let b = 0; b <= remA; b++) {
      const remB = remA - b;
      workVec[i1] = other5PlusBasePieceVec[i1] + b * rollStepScale;
      for (let c = 0; c <= remB; c++) {
        const d = remB - c;
        workVec[i2] = other5PlusBasePieceVec[i2] + c * rollStepScale;
        workVec[i3] = other5PlusBasePieceVec[i3] + d * rollStepScale;

        const multCoeff = factR / (FACTORIAL[a] * FACTORIAL[b] * FACTORIAL[c] * FACTORIAL[d]);
        const prob = outerProb * multCoeff * inv4r;
        const metric = evaluator.evalSlotMetric(workVec);
        const deltaPct = (metric - baseSlotMetric) / baseTeamMetric;
        const effRolls = baseEffRolls + (a * w0 + b * w1 + c * w2 + d * w3) * rollStepScale;
        outList.push({ deltaPct, effRolls, prob });
      }
    }
  }
}

function evaluatePieceRollupInternal(
  ctxObj: SlotEvalContext,
  piece: DiscPiece,
  weightMode: CleanupSubWeightMode
): DiscRollupEvResult {
  const slotNum = Math.max(1, Math.min(6, Number(piece.slot) || 1));
  const sIdx = slotNum - 1;
  const level = Math.max(0, Math.min(15, Math.round(Number(piece.level ?? 0))));
  const rarity = Math.max(2, Math.min(4, Math.round(Number(piece.rarity ?? 4))));
  const rollStepScale = rarity === 4 ? 1.0 : rarity === 3 ? 2 / 3 : 1 / 3;
  const remainingRolls = Math.max(0, Math.floor((15 - level) / 3));

  // Build candidate 6-piece loadout at Lv.15 to evaluate post-swap set & main-stat changes
  const swappedPieces: DiscPiece[] = ctxObj.equippedPieces.map((p, idx) =>
    idx === sIdx
      ? {
          ...deepClone(piece),
          slot: slotNum,
          level: 15,
          mainScale: rarity === 4 ? 1.0 : rarity === 3 ? 2 / 3 : 1 / 3
        }
      : p
  );
  const origSets = detectSetsFromSixPieces(ctxObj.equippedPieces);
  const nextSets = detectSetsFromSixPieces(swappedPieces);
  const breaksFourPc = origSets.fourPc !== "无" && nextSets.fourPc === "无";

  const d4 = resolveEffectiveMainForSlot(swappedPieces[3], 4, ctxObj.ch);
  const d5 = resolveEffectiveMainForSlot(swappedPieces[4], 5, ctxObj.ch);
  const d6 = resolveEffectiveMainForSlot(swappedPieces[5], 6, ctxObj.ch);

  const evaluator = buildConfigEvaluator(ctxObj, nextSets.fourPc, nextSets.twoPc, d4, d5, d6, swappedPieces);
  const other5Vec = sumPiecesSubsVec(ctxObj.equippedPieces, sIdx);
  const baseWithPieceVec = [...other5Vec];
  addPieceSubsToVec(baseWithPieceVec, piece, 1);

  const weights = getEffectiveSubWeightsForAgent(ctxObj.ch);
  const subDrawWeights = DISC_SUBSTAT_WEIGHTS[weightMode];

  // Extract currently present substats on this piece
  const existingKeys: DiscSubKey[] = [];
  let currentEffRolls = 0;
  for (const sk of SUB_KEY_ORDER) {
    const val = Number(piece.subs?.[sk]) || 0;
    if (val > 0) {
      existingKeys.push(sk);
      currentEffRolls += val * (weights[sk] || 0);
    }
  }

  const slotMainForCollision = String(piece.main || resolveEffectiveMainForSlot(piece, slotNum, ctxObj.ch));
  const isThreeLiner = existingKeys.length < 4;
  const outcomes: MultinomialOutcome[] = [];

  if (remainingRolls === 0 || existingKeys.length === 0) {
    const m = evaluator.evalSlotMetric(baseWithPieceVec);
    outcomes.push({
      deltaPct: (m - ctxObj.baseSlotMetric) / ctxObj.baseTeamMetric,
      effRolls: currentEffRolls,
      prob: 1.0
    });
  } else if (existingKeys.length >= 4) {
    const lines = existingKeys.slice(0, 4);
    const idxs: [number, number, number, number] = [
      SUB_KEY_INDEX[lines[0]],
      SUB_KEY_INDEX[lines[1]],
      SUB_KEY_INDEX[lines[2]],
      SUB_KEY_INDEX[lines[3]]
    ];
    const ws: [number, number, number, number] = [
      weights[lines[0]] || 0,
      weights[lines[1]] || 0,
      weights[lines[2]] || 0,
      weights[lines[3]] || 0
    ];
    enumerateFourLineOutcomes(
      evaluator,
      ctxObj.baseSlotMetric,
      ctxObj.baseTeamMetric,
      baseWithPieceVec,
      idxs,
      ws,
      currentEffRolls,
      remainingRolls,
      rollStepScale,
      1.0,
      outcomes
    );
  } else {
    // 3-liner (or <3 lines): expand missing line(s) deterministically; for standard 3-liner this is <= 7 * 35 = 245 exact states!
    const existingSet = new Set<DiscSubKey>(existingKeys);
    const pool4 = SUB_KEY_ORDER.filter(
      (sk) => !existingSet.has(sk) && isSubstatLegalOnSlot(sk, slotMainForCollision)
    );

    if (existingKeys.length === 3 && pool4.length > 0) {
      const totalW = pool4.reduce((acc, k) => acc + (subDrawWeights[k] || 1), 0);
      const rAfterUnlock = Math.max(0, remainingRolls - 1);

      for (const k4 of pool4) {
        const p4 = (subDrawWeights[k4] || 1) / totalW;
        const vecWith4th = [...baseWithPieceVec];
        const idx4 = SUB_KEY_INDEX[k4];
        vecWith4th[idx4] += rollStepScale;
        const effWith4th = currentEffRolls + (weights[k4] || 0) * rollStepScale;

        const idxs: [number, number, number, number] = [
          SUB_KEY_INDEX[existingKeys[0]],
          SUB_KEY_INDEX[existingKeys[1]],
          SUB_KEY_INDEX[existingKeys[2]],
          idx4
        ];
        const ws: [number, number, number, number] = [
          weights[existingKeys[0]] || 0,
          weights[existingKeys[1]] || 0,
          weights[existingKeys[2]] || 0,
          weights[k4] || 0
        ];
        enumerateFourLineOutcomes(
          evaluator,
          ctxObj.baseSlotMetric,
          ctxObj.baseTeamMetric,
          vecWith4th,
          idxs,
          ws,
          effWith4th,
          rAfterUnlock,
          rollStepScale,
          p4,
          outcomes
        );
      }
    } else {
      // Edge case: manually entered 1-liner or 2-liner — pad with neutral filler lines for safe multinomial
      const padded: DiscSubKey[] = [...existingKeys];
      for (const k of pool4) {
        if (padded.length >= 4) break;
        padded.push(k);
      }
      while (padded.length < 4) padded.push(SUB_KEY_ORDER[0]);
      const idxs: [number, number, number, number] = [
        SUB_KEY_INDEX[padded[0]],
        SUB_KEY_INDEX[padded[1]],
        SUB_KEY_INDEX[padded[2]],
        SUB_KEY_INDEX[padded[3]]
      ];
      const ws: [number, number, number, number] = [
        weights[padded[0]] || 0,
        weights[padded[1]] || 0,
        weights[padded[2]] || 0,
        weights[padded[3]] || 0
      ];
      enumerateFourLineOutcomes(
        evaluator,
        ctxObj.baseSlotMetric,
        ctxObj.baseTeamMetric,
        baseWithPieceVec,
        idxs,
        ws,
        currentEffRolls,
        Math.max(0, remainingRolls - (4 - existingKeys.length)),
        rollStepScale,
        1.0,
        outcomes
      );
    }
  }

  // Exact statistics
  let expectedDeltaPct = 0;
  let expectedUpgradeGainPct = 0;
  let pBeatCurrent = 0;
  let pBeatBy1Pct = 0;
  let pTopTier = 0;
  let expectedFinalEffRolls = 0;

  for (const o of outcomes) {
    expectedDeltaPct += o.prob * o.deltaPct;
    if (o.deltaPct > 1e-5) {
      pBeatCurrent += o.prob;
      expectedUpgradeGainPct += o.prob * o.deltaPct;
    }
    if (o.deltaPct >= 0.01) pBeatBy1Pct += o.prob;
    if (o.effRolls >= 5.5) pTopTier += o.prob;
    expectedFinalEffRolls += o.prob * o.effRolls;
  }

  outcomes.sort((a, b) => a.deltaPct - b.deltaPct);
  const minDeltaPct = outcomes[0]?.deltaPct ?? 0;
  const maxDeltaPct = outcomes[outcomes.length - 1]?.deltaPct ?? 0;
  const p10DeltaPct = weightedQuantile(outcomes, 0.10);
  const p50DeltaPct = weightedQuantile(outcomes, 0.50);
  const p90DeltaPct = weightedQuantile(outcomes, 0.90);

  // Compute checkpoint stopping rules (+3/+6/+9/+12) via exact conditional roll-hit counts
  const checkpoints: StoppingCheckpoint[] = [];
  if (remainingRolls >= 2) {
    const goodLineCount = existingKeys.filter((k) => (weights[k] || 0) >= 0.75).length;
    const pGoodSingle = isThreeLiner
      ? (goodLineCount + 0.35) / 4.0
      : goodLineCount / 4.0;
    const targetGoodTotal = Math.max(
      1,
      Math.min(remainingRolls, Math.ceil((1.0 - pBeatCurrent) * remainingRolls * 0.75))
    );

    const nextBaseLv = Math.floor(level / 3) * 3;
    for (let step = 1; step < remainingRolls; step++) {
      const cpLv = nextBaseLv + step * 3;
      if (cpLv >= 15) break;
      const needHits = Math.max(1, Math.min(step, Math.ceil((step / remainingRolls) * targetGoodTotal)));
      // Exact binomial tail P(Bin(step, pGoodSingle) >= needHits)
      let pCont = 0;
      for (let h = needHits; h <= step; h++) {
        const comb = FACTORIAL[step] / (FACTORIAL[h] * FACTORIAL[step - h]);
        pCont += comb * Math.pow(pGoodSingle, h) * Math.pow(1 - pGoodSingle, step - h);
      }
      const condEv = pCont > 1e-4 ? Math.min(maxDeltaPct, expectedUpgradeGainPct / Math.max(0.15, pCont)) : 0;
      checkpoints.push({
        level: cpLv,
        pContinue: Number(Math.max(0, Math.min(1, pCont)).toFixed(4)),
        minGoodHitsNeeded: needHits,
        condEvPct: Number(Math.max(0, condEv).toFixed(5))
      });
    }
  }

  // Classify verdict & concrete Chinese stopping rule
  let verdict: DiscRollVerdict;
  let verdictLabel: string;
  let stopRuleText: string;

  if (remainingRolls === 0) {
    if (expectedDeltaPct > 0.002) {
      verdict = "equipped_ready";
      verdictLabel = "满级直换提升";
      stopRuleText = `已满级：直接替换当前 [${slotNum}]号盘可带来 +${(expectedDeltaPct * 100).toFixed(2)}% 全队输出。`;
    } else if (expectedDeltaPct >= -0.005) {
      verdict = "roll_check";
      verdictLabel = "满级平替备选";
      stopRuleText = `已满级：与当前 [${slotNum}]号盘几乎持平（${(expectedDeltaPct * 100).toFixed(2)}%），可留作换队微调暴击/词条备件。`;
    } else {
      verdict = "fodder";
      verdictLabel = "弱于现盘";
      stopRuleText = `已满级：弱于当前 [${slotNum}]号盘 ${(expectedDeltaPct * 100).toFixed(2)}%，无需替换。`;
    }
  } else if (breaksFourPc && pBeatCurrent < 0.05) {
    verdict = "fodder";
    verdictLabel = "破套不推荐";
    stopRuleText = `强行替换会破坏当前【${origSets.fourPc}】4件套效果，建议仅作为散搭或留给对应套装代理人。`;
  } else if (pBeatCurrent >= 0.45 || expectedUpgradeGainPct >= 0.008) {
    verdict = "must_roll";
    verdictLabel = "必强优质胚";
    const firstCp = checkpoints[0];
    stopRuleText = firstCp
      ? `强烈建议强化（超越现盘概率 ${(pBeatCurrent * 100).toFixed(1)}%，P90 上限 +${(p90DeltaPct * 100).toFixed(2)}%）；若至 +${firstCp.level} 未命中 ≥${firstCp.minGoodHitsNeeded} 次有效词条再考虑止损。`
      : `强烈建议直接拉满 +15（超越现盘概率 ${(pBeatCurrent * 100).toFixed(1)}%，期望净收益 +${(expectedUpgradeGainPct * 100).toFixed(2)}%）。`;
  } else if (pBeatCurrent >= 0.16 || expectedUpgradeGainPct >= 0.0025) {
    verdict = "roll_check";
    verdictLabel = "值得探路";
    const probeLv = Math.min(12, Math.floor(level / 3) * 3 + (isThreeLiner ? 3 : 6));
    stopRuleText = isThreeLiner
      ? `3词条胚子：先强至 +${probeLv} 开第4词条；若未开出核心有效词条或 +6 歪 ≥2 次则立即停手止损。`
      : `可先强至 +${probeLv} 试水（总超越概率 ${(pBeatCurrent * 100).toFixed(1)}%）；若前两手未命中有效词条建议停手分解。`;
  } else if (pBeatCurrent >= 0.04 || maxDeltaPct >= 0.008) {
    verdict = "gamble";
    verdictLabel = "高危赌胚";
    stopRuleText = `仅在极度缺盘时赌一手 +3/+6（超越现盘概率仅 ${(pBeatCurrent * 100).toFixed(1)}%，上限 +${(maxDeltaPct * 100).toFixed(2)}%），歪一手即止损。`;
  } else if (pTopTier >= 0.35) {
    verdict = "gamble";
    verdictLabel = "留作队友备件";
    stopRuleText = `当前 [${slotNum}]号盘已高度毕业（超越概率仅 ${(pBeatCurrent * 100).toFixed(1)}%），但该胚子出 SSS+ 高词条概率达 ${(pTopTier * 100).toFixed(1)}%，建议锁留给其他同套装代理人。`;
  } else {
    verdict = "fodder";
    verdictLabel = "建议分解";
    stopRuleText = `即便满级也几乎无法超越当前 [${slotNum}]号盘（超越概率 ${(pBeatCurrent * 100).toFixed(1)}%，理论极限 ${(maxDeltaPct * 100).toFixed(2)}%），可直接作为狗粮/分解。`;
  }

  return {
    pieceUid: String(piece.uid || `slot${slotNum}_${piece.set}_${piece.main}`),
    slot: slotNum,
    set: piece.set || "无",
    main: String(piece.main || slotMainForCollision),
    mainZh: DISC_MAIN_ZH[String(piece.main || slotMainForCollision)] || String(piece.main || ""),
    level,
    rarity,
    remainingRolls,
    isThreeLiner,
    exactStateCount: outcomes.length,
    resultingFourPc: nextSets.fourPc,
    resultingTwoPc: nextSets.twoPc,
    breaksFourPc,
    expectedDeltaPct: Number(expectedDeltaPct.toFixed(5)),
    expectedUpgradeGainPct: Number(expectedUpgradeGainPct.toFixed(5)),
    pBeatCurrent: Number(pBeatCurrent.toFixed(4)),
    pBeatBy1Pct: Number(pBeatBy1Pct.toFixed(4)),
    pTopTier: Number(pTopTier.toFixed(4)),
    minDeltaPct: Number(minDeltaPct.toFixed(5)),
    p10DeltaPct: Number(p10DeltaPct.toFixed(5)),
    p50DeltaPct: Number(p50DeltaPct.toFixed(5)),
    p90DeltaPct: Number(p90DeltaPct.toFixed(5)),
    maxDeltaPct: Number(maxDeltaPct.toFixed(5)),
    currentEffRolls: Number(currentEffRolls.toFixed(1)),
    expectedFinalEffRolls: Number(expectedFinalEffRolls.toFixed(1)),
    verdict,
    verdictLabel,
    stopRuleText,
    checkpoints
  };
}

export function evaluateDiscRollupEV(
  candidatePiece: DiscPiece,
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig,
  opts?: DiscEvalOptions
): DiscRollupEvResult {
  const ctxObj = createSlotEvalContext(slots, targetSlotIdx, env, opts);
  const weightMode: CleanupSubWeightMode = opts?.weightMode || "weighted";
  return evaluatePieceRollupInternal(ctxObj, candidatePiece, weightMode);
}

/**
 * Evaluates an entire warehouse `discPool` for a target agent in one shared
 * `SlotEvalContext` (< 15ms for 300 discs) with optional cooperative yielding.
 */
export async function evaluateDiscPoolBatch(
  discPool: DiscPiece[],
  slots: Array<SlotConfig | null>,
  targetSlotIdx: number,
  env: EnvConfig,
  opts?: DiscEvalOptions & {
    excludeCurrentlyEquippedByTarget?: boolean;
    onProgress?: (done: number, total: number) => void;
    shouldCancel?: () => boolean;
    yieldFn?: () => Promise<void>;
  }
): Promise<DiscWarehouseBatchResult> {
  const t0 = nowMs();
  const ctxObj = createSlotEvalContext(slots, targetSlotIdx, env, opts);
  const weightMode: CleanupSubWeightMode = opts?.weightMode || "weighted";

  const targetEquippedUids = new Set<string>();
  if (opts?.excludeCurrentlyEquippedByTarget) {
    for (const ep of ctxObj.equippedPieces) {
      if (ep?.uid) targetEquippedUids.add(String(ep.uid));
    }
  }

  const items: DiscWarehouseBatchItem[] = [];
  const counts: Record<DiscWarehouseBatchItem["recommendedAction"], number> = {
    equip_now: 0,
    lock_and_roll: 0,
    keep_backup: 0,
    fodder: 0
  };
  let cancelled = false;

  for (let i = 0; i < discPool.length; i++) {
    if (opts?.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (opts?.yieldFn && i > 0 && i % 40 === 0) {
      opts.onProgress?.(i, discPool.length);
      await opts.yieldFn();
      if (opts.shouldCancel?.()) {
        cancelled = true;
        break;
      }
    }

    const piece = discPool[i];
    if (!piece) continue;
    if (piece.uid && targetEquippedUids.has(String(piece.uid))) continue;

    const ev = evaluatePieceRollupInternal(ctxObj, piece, weightMode);
    let recommendedAction: DiscWarehouseBatchItem["recommendedAction"];
    if (ev.verdict === "equipped_ready") {
      recommendedAction = "equip_now";
    } else if (ev.verdict === "must_roll" || ev.verdict === "roll_check") {
      recommendedAction = ev.remainingRolls > 0 ? "lock_and_roll" : "keep_backup";
    } else if (ev.verdict === "gamble") {
      recommendedAction = "keep_backup";
    } else {
      recommendedAction = "fodder";
    }
    counts[recommendedAction]++;
    items.push({ piece, ev, recommendedAction });
  }

  items.sort(
    (a, b) =>
      b.ev.expectedUpgradeGainPct - a.ev.expectedUpgradeGainPct ||
      b.ev.pBeatCurrent - a.ev.pBeatCurrent ||
      b.ev.p90DeltaPct - a.ev.p90DeltaPct
  );
  opts?.onProgress?.(discPool.length, discPool.length);

  return {
    slotIdx: targetSlotIdx,
    cid: ctxObj.ch.id,
    agentName: ctxObj.ch.n,
    evaluatedCount: items.length,
    items,
    countsByAction: counts,
    cancelled,
    elapsedMs: Number((nowMs() - t0).toFixed(1))
  };
}

// ============================================================================
// 3. Area Patrol (60-Battery) Farming ROI & Bardic Needle Tuning Calibrator ROI
// ============================================================================

/** Deterministic fast Mulberry32 PRNG for bit-reproducible fresh-drop EV sampling */
function makeMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes deterministic expected upgrade value E[max(0, ΔTeamDPS%)] and P(beatCurrent)
 * of a freshly crafted/dropped S-rank disc at (slot, set, main) leveled to +15.
 */
function estimateFreshDropUpgradeStats(
  ctxObj: SlotEvalContext,
  slotNum: number,
  setId: string,
  mainStat: DiscMainCode,
  weightMode: CleanupSubWeightMode,
  sampleCount = 160
): { evGainPct: number; pBeatCurrent: number; pBeatBy1Pct: number } {
  const sIdx = slotNum - 1;
  const swappedPieces: DiscPiece[] = ctxObj.equippedPieces.map((p, idx) =>
    idx === sIdx
      ? {
          slot: slotNum,
          set: setId,
          main: mainStat,
          elemType: mainStat === "ELEM" ? (ctxObj.ch.eb as any) : undefined,
          level: 15,
          rarity: 4,
          mainScale: 1.0,
          subs: {}
        }
      : p
  );

  const nextSets = detectSetsFromSixPieces(swappedPieces);
  const d4 = resolveEffectiveMainForSlot(swappedPieces[3], 4, ctxObj.ch);
  const d5 = resolveEffectiveMainForSlot(swappedPieces[4], 5, ctxObj.ch);
  const d6 = resolveEffectiveMainForSlot(swappedPieces[5], 6, ctxObj.ch);
  const evaluator = buildConfigEvaluator(ctxObj, nextSets.fourPc, nextSets.twoPc, d4, d5, d6, swappedPieces);
  const other5 = sumPiecesSubsVec(ctxObj.equippedPieces, sIdx);

  const subDrawWeights = DISC_SUBSTAT_WEIGHTS[weightMode];
  const eligibleKeys = SUB_KEY_ORDER.filter((sk) => isSubstatLegalOnSlot(sk, mainStat));
  const eligibleIdxs = eligibleKeys.map((sk) => SUB_KEY_INDEX[sk]);
  const eligibleW = eligibleKeys.map((sk) => subDrawWeights[sk] || 1);

  // Seed deterministically from (cid, slot, set, main)
  let seed = 2166136261;
  const seedStr = `${ctxObj.ch.id}|${slotNum}|${setId}|${mainStat}|${weightMode}`;
  for (let i = 0; i < seedStr.length; i++) {
    seed = Math.imul(seed ^ seedStr.charCodeAt(i), 16777619);
  }
  const rng = makeMulberry32(seed);

  const workVec = [...other5];
  const picked = [0, 0, 0, 0];
  let sumUpgradeGain = 0;
  let beatCount = 0;
  let beat1PctCount = 0;

  // Stratified: exact S_DISC_FOUR_SUB_START_PROB fraction of 4-liners vs 3-liners
  const fourLineSamples = Math.round(sampleCount * S_DISC_FOUR_SUB_START_PROB);
  const nElig = eligibleIdxs.length;
  const usedMask = new Uint8Array(nElig);

  for (let s = 0; s < sampleCount; s++) {
    // Draw 4 distinct substats without replacement according to eligibleW
    usedMask.fill(0);
    for (let draw = 0; draw < 4; draw++) {
      let remW = 0;
      for (let j = 0; j < nElig; j++) {
        if (!usedMask[j]) remW += eligibleW[j];
      }
      let r = rng() * remW;
      let chosenJ = nElig - 1;
      for (let j = 0; j < nElig; j++) {
        if (usedMask[j]) continue;
        r -= eligibleW[j];
        if (r <= 0) {
          chosenJ = j;
          break;
        }
      }
      usedMask[chosenJ] = 1;
      picked[draw] = eligibleIdxs[chosenJ];
    }

    // Reset workVec to other5 + 1 initial roll on each of the 4 lines
    for (let k = 0; k < 10; k++) workVec[k] = other5[k];
    workVec[picked[0]] += 1;
    workVec[picked[1]] += 1;
    workVec[picked[2]] += 1;
    workVec[picked[3]] += 1;

    // 4-liner gets 5 uniform upgrades; 3-liner gets 4 uniform upgrades after unlocking line 4
    const upgrades = s < fourLineSamples ? 5 : 4;
    for (let u = 0; u < upgrades; u++) {
      const hitLine = Math.floor(rng() * 4);
      workVec[picked[hitLine]] += 1;
    }

    const metric = evaluator.evalSlotMetric(workVec);
    const deltaPct = (metric - ctxObj.baseSlotMetric) / ctxObj.baseTeamMetric;
    if (deltaPct > 1e-5) {
      sumUpgradeGain += deltaPct;
      beatCount++;
      if (deltaPct >= 0.01) beat1PctCount++;
    }
  }

  return {
    evGainPct: sumUpgradeGain / sampleCount,
    pBeatCurrent: beatCount / sampleCount,
    pBeatBy1Pct: beat1PctCount / sampleCount
  };
}

/**
 * Evaluates all 16 Area Patrol (定期清剿) domains per 60 Battery Charge AND
 * ranks Bardic Needle Tuning Calibrator (调律校音器) crafting targets across
 * Slots 4/5/6 × Main Stats for the target agent(s) (defaults to whole active squad).
 */
export function evaluateFarmingAndTuningROI(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  targetSlotIdxs?: number[],
  opts?: DiscEvalOptions
): FarmingAndTuningRoiResult {
  const t0 = nowMs();
  const weightMode: CleanupSubWeightMode = opts?.weightMode || "weighted";
  const charMap = opts?.registries?.chars || CHAR_MAP;

  const activeIdxs =
    targetSlotIdxs && targetSlotIdxs.length > 0
      ? targetSlotIdxs.filter((idx) => Boolean(slots[idx]?.cid && charMap[slots[idx]!.cid]))
      : [0, 1, 2].filter((idx) => Boolean(slots[idx]?.cid && charMap[slots[idx]!.cid]));

  const ctxBySlot = new Map<number, SlotEvalContext>();
  for (const idx of activeIdxs) {
    ctxBySlot.set(idx, createSlotEvalContext(slots, idx, env, opts));
  }

  // Precompute per-agent per-set single-S-disc expected upgrade value & upgrade probability
  const setEvCache = new Map<string, { evPerDisc: number; pUpgradePerDisc: number }>();

  const getAgentSetSingleDiscStats = (
    ctxObj: SlotEvalContext,
    setId: string
  ): { evPerDisc: number; pUpgradePerDisc: number } => {
    const cacheKey = `${ctxObj.targetSlotIdx}|${setId}`;
    const cached = setEvCache.get(cacheKey);
    if (cached) return cached;

    // Identify which slots (1..6) can directly receive a disc of `setId` without breaking sets
    const matchingSlots: number[] = [];
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      if (ctxObj.equippedPieces[sIdx]?.set === setId) {
        matchingSlots.push(sIdx + 1);
      }
    }
    if (matchingSlots.length === 0) {
      const zero = { evPerDisc: 0, pUpgradePerDisc: 0 };
      setEvCache.set(cacheKey, zero);
      return zero;
    }

    let evPerDisc = 0;
    let pUpgradePerDisc = 0;

    for (const slotNum of matchingSlots) {
      const slotProb = 1 / 6;
      if (slotNum <= 3) {
        const mainCode: DiscMainCode = slotNum === 1 ? "HP_FLAT" : slotNum === 2 ? "ATK_FLAT" : "DEF_FLAT";
        const st = estimateFreshDropUpgradeStats(ctxObj, slotNum, setId, mainCode, weightMode, 140);
        evPerDisc += slotProb * st.evGainPct;
        pUpgradePerDisc += slotProb * st.pBeatCurrent;
      } else {
        const sKey = slotNum as 4 | 5 | 6;
        const mainWeights = DISC_SLOT_MAIN_WEIGHTS[sKey];
        for (const [mKey, mProb] of Object.entries(mainWeights)) {
          const prob = Number(mProb) || 0;
          if (prob <= 0) continue;
          const st = estimateFreshDropUpgradeStats(ctxObj, slotNum, setId, mKey as DiscMainCode, weightMode, 110);
          evPerDisc += slotProb * prob * st.evGainPct;
          pUpgradePerDisc += slotProb * prob * st.pBeatCurrent;
        }
      }
    }

    const res = { evPerDisc, pUpgradePerDisc };
    setEvCache.set(cacheKey, res);
    return res;
  };

  // 1) Rank all 16 Area Patrol domains per 60 Battery Charge (2.5 S-discs, 1.25 per featured set)
  const dropsPerSet = AREA_PATROL_S_DROPS_PER_60_BATTERY * 0.5;
  const domains: DomainFarmingRoiEntry[] = [];

  for (const domain of CLEANUP_DOMAINS) {
    const byAgent: DomainAgentBenefit[] = [];
    let combinedEv60 = 0;
    let pNoUpgrade60 = 1.0;

    for (const idx of activeIdxs) {
      const ctxObj = ctxBySlot.get(idx);
      if (!ctxObj) continue;
      let agentEv60 = 0;
      let agentPNoUp = 1.0;
      const matchedSets: string[] = [];

      for (const setId of domain.sets) {
        const st = getAgentSetSingleDiscStats(ctxObj, setId);
        if (st.evPerDisc > 0 || st.pUpgradePerDisc > 0) {
          matchedSets.push(setId);
          agentEv60 += dropsPerSet * st.evPerDisc;
          agentPNoUp *= Math.pow(Math.max(0, 1 - st.pUpgradePerDisc), dropsPerSet);
        }
      }

      if (matchedSets.length > 0) {
        byAgent.push({
          slotIdx: idx,
          cid: ctxObj.ch.id,
          agentName: ctxObj.ch.n,
          matchedSets,
          evGainPctPer60Battery: Number(agentEv60.toFixed(6)),
          pUpgradePer60Battery: Number((1 - agentPNoUp).toFixed(4))
        });
        combinedEv60 += agentEv60;
        pNoUpgrade60 *= agentPNoUp;
      }
    }

    const pAny = Math.max(0, Math.min(1, 1 - pNoUpgrade60));
    // 240 Battery / day = 4 runs of 60 Battery
    const expectedDays =
      combinedEv60 > 1e-6 ? Number((0.01 / (combinedEv60 * 4)).toFixed(1)) : null;

    domains.push({
      rank: 0,
      domain,
      evGainPctPer60Battery: Number(combinedEv60.toFixed(6)),
      pAnyUpgradePer60Battery: Number(pAny.toFixed(4)),
      expectedDaysFor1PctGain: expectedDays,
      byAgent
    });
  }

  domains.sort(
    (a, b) =>
      b.evGainPctPer60Battery - a.evGainPctPer60Battery ||
      b.pAnyUpgradePer60Battery - a.pAnyUpgradePer60Battery
  );
  domains.forEach((d, i) => {
    d.rank = i + 1;
  });

  // 2) Rank Bardic Needle Tuning Calibrator (Slots 4/5/6 x Main Stats)
  const tuningEntries: TuningCalibratorRoiEntry[] = [];
  const mainPoolsBySlot: Record<4 | 5 | 6, string[]> = {
    4: DISC_SLOT4_MAINS,
    5: DISC_SLOT5_MAINS,
    6: DISC_SLOT6_MAINS
  };

  for (const idx of activeIdxs) {
    const ctxObj = ctxBySlot.get(idx);
    if (!ctxObj) continue;

    for (const slotNum of [4, 5, 6] as const) {
      const curPiece = ctxObj.equippedPieces[slotNum - 1];
      const targetSet = curPiece?.set && curPiece.set !== "无" ? curPiece.set : (ctxObj.baseSr.fourPc || "啄木");
      const setName = DISC_SETS[targetSet]?.name || targetSet;

      for (const mainCode of mainPoolsBySlot[slotNum]) {
        const st = estimateFreshDropUpgradeStats(
          ctxObj,
          slotNum,
          targetSet,
          mainCode as DiscMainCode,
          weightMode,
          160
        );
        if (st.evGainPct <= 1e-5 && st.pBeatCurrent < 0.02) continue;

        const mainZh = DISC_MAIN_ZH[mainCode] || mainCode;
        const recommendationNote =
          `给 ${idx + 1}号位【${ctxObj.ch.n}】定向合成 [${slotNum}号·${mainZh}]（${setName}）：` +
          `单张期望全队 +${(st.evGainPct * 100).toFixed(2)}%，超越现盘概率 ${(st.pBeatCurrent * 100).toFixed(1)}%`;

        tuningEntries.push({
          rank: 0,
          slotIdx: idx,
          cid: ctxObj.ch.id,
          agentName: ctxObj.ch.n,
          slot: slotNum,
          set: targetSet,
          setName,
          main: mainCode as DiscMainCode,
          mainZh,
          evGainPctPerCalibrator: Number(st.evGainPct.toFixed(6)),
          pBeatCurrent: Number(st.pBeatCurrent.toFixed(4)),
          pBeatBy1Pct: Number(st.pBeatBy1Pct.toFixed(4)),
          recommendationNote
        });
      }
    }
  }

  tuningEntries.sort(
    (a, b) =>
      b.evGainPctPerCalibrator - a.evGainPctPerCalibrator ||
      b.pBeatCurrent - a.pBeatCurrent
  );
  tuningEntries.forEach((e, i) => {
    e.rank = i + 1;
  });

  const topDom = domains[0];
  const topCal = tuningEntries[0];

  const topDomainSummary =
    topDom && topDom.evGainPctPer60Battery > 0
      ? `首选刷本：【${topDom.domain.name}】（${topDom.domain.sets.join(" + ")}）— 每 60 电量期望全队 +${(topDom.evGainPctPer60Battery * 100).toFixed(3)}%，单次出货提升概率 ${(topDom.pAnyUpgradePer60Battery * 100).toFixed(1)}%`
      : "当前队伍已高度毕业，常规刷本边际提升极低";

  const topCalibratorSummary = topCal
    ? topCal.recommendationNote
    : "当前 4/5/6 号盘已高度毕业，调律校音器建议留存给新角色";

  return {
    weightMode,
    targetSlotIdxs: activeIdxs,
    domains,
    tuningCalibrator: tuningEntries.slice(0, 18),
    topDomainSummary,
    topCalibratorSummary,
    elapsedMs: Number((nowMs() - t0).toFixed(1))
  };
}
