// --- MODULE: swap_and_timeline.js ---
// ============================================================================
// ZZZ v3.4 Authentic 8-Dimension Swap-Cancel ("合轴") Physics Engine
// & 2-Cycle Periodic Event-Driven Sweep-Line Action Timeline State Machine
// ============================================================================

import {
  ANOMALY_BAR_SPECS,
  DISORDER_ICD_SEC,
  type AnomalyBarCode,
  type AnomalyParentElem,
  calcAnomalyTaxThresholdMult,
  calcAuthenticDisorderMv,
  calcAuthenticVortexMv,
  computeBarDurationExtMap,
  resolveAgentAnomalyBar,
  resolveBarParentElem
} from "./anomalyEngine";
import { summarizeAvatarDbSkills } from "../data/dbSkillRegistry";
import { CORE_BUFF_SCALE } from "./constants";
import { calcBuildupResMult, calcDazeResMult } from "./formulas";
import {
  REF_HUGO_TOTALIZE_MV_PCT,
  REF_HUGO_TOTALIZE_REM_SEC,
  VORTEX_ICD_SEC,
  calcAlicePhysicalDisorderMvBonus,
  calcHugoTotalizeDazeRefundRatio,
  calcHugoTotalizeMvPct,
  calcPolarityDisorderFromBase
} from "./settlements";

/** Official ZZZ companion Decibel share: 52.5% for Corin/Billy/Burnice/Harumasa/ZhuYuan, 50% for all others */
const DECIBEL_COMPANION_525_CIDS = new Set(["1061", "1081", "1171", "1201", "1241"]);
export function getCompanionDecibelShare(actorCid: string): number {
  return DECIBEL_COMPANION_525_CIDS.has(actorCid) ? 0.525 : 0.50;
}

export interface SwapDazePhysicsOpts {
  /** Mean Stunner Daze Power factor (~1.0 baseline) from Pass-1/converged sheets */
  stunnerAvgDp?: number;
  /** Extra non-Stunner Daze% bonus (excl. Bangboo & Flinch) */
  nonStunDazeBonus?: number;
  /** Actual Physical Flinch uptime from anomalyEngine (0..1) */
  flinchUptime?: number;
  /** Additional team-wide Daze% buffs from weapons/skills (excl. Bangboo & Flinch) */
  extraTeamDazeBuff?: number;
}

export const SWAP_PRESETS: any = {
  casual: {
    id: "casual",
    name: "站场轮切 (顺序出招)",
    tag: "新手保底",
    commitOverlap: 0.12,
    safetyPolicy: "safe_only",
    protectChanneled: true,
    qaMult: 0.70,
    qaManual: null,
    buffWeave: 0.68,
    chainTech: "triple_std",
    parryCount: 1.0,
    cancelDensity: 0.15,
    anomPrestack: "none",
    decibelSync: "sequential",
    desc: "等当前角色动作完全收刀后再切人，不打闪A振刀与手动取消连携，零操作压力但轴长偏慢、短轴拐易断档"
  },
  safe_tower: {
    id: "safe_tower",
    name: "安全合轴 (高塔无伤)",
    tag: "高压爬塔",
    commitOverlap: 0.66,
    safetyPolicy: "safe_only",
    protectChanneled: true,
    qaMult: 0.96,
    qaManual: null,
    buffWeave: 0.88,
    chainTech: "double_carry",
    parryCount: 2.5,
    cancelDensity: 0.55,
    anomPrestack: "standard",
    decibelSync: "aligned",
    desc: "仅在强化E无敌帧、快支入场、招架支援与终结技保护帧内合轴，杜绝普攻裸露驻场挨双打，兼顾DPS与零战损"
  },
  standard: {
    id: "standard",
    name: "主流合轴 (快支乒乓)",
    tag: "实战标准",
    commitOverlap: 0.74,
    safetyPolicy: "dodge_cancel",
    protectChanneled: true,
    qaMult: 1.00,
    qaManual: null,
    buffWeave: 0.92,
    chainTech: "auto",
    parryCount: 2.5,
    cancelDensity: 0.60,
    anomPrestack: "standard",
    decibelSync: "aligned",
    desc: "熟练利用主C脱手帧切支援续杯，裸露动作垫步闪避继承0.35s无敌帧离场，失衡期打标准双连携"
  },
  advanced_parry: {
    id: "advanced_parry",
    name: "进阶合轴 (双连携+闪A振刀)",
    tag: "深度手法",
    commitOverlap: 0.88,
    safetyPolicy: "dodge_cancel",
    protectChanneled: true,
    qaMult: 1.14,
    qaManual: null,
    buffWeave: 0.97,
    chainTech: "double_carry",
    parryCount: 4.0,
    cancelDensity: 0.82,
    anomPrestack: "prestack_99",
    decibelSync: "aligned",
    desc: "黄光积极输入[闪避->普攻->支援]打出闪A振刀双反大幅提速破韧，失衡手动取消双连携，异常队控99%压条瞬爆紊乱"
  },
  sweaty: {
    id: "sweaty",
    name: "极限竞速 (零帧贪刀压条)",
    tag: "竞速上限",
    commitOverlap: 1.00,
    safetyPolicy: "aggressive",
    protectChanneled: true,
    qaMult: 1.25,
    qaManual: null,
    buffWeave: 1.00,
    chainTech: "triple_carry",
    parryCount: 5.0,
    cancelDensity: 1.00,
    anomPrestack: "prestack_99",
    decibelSync: "double_ult",
    desc: "所有可脱手动作出手瞬间零帧秒切形成同屏双打/三打，锁死短轴减防与多连携，式舆/危局竞速极限上限(高压环境有裸露受击风险)"
  }
};

export const ARCHETYPE_LABELS: any = {
  burst_commit: "长动画脱手爆发",
  off_field: "后台驻场协同",
  quick_swap: "速切短轴拐/破韧",
  onfield_cancel: "站场目押/闪A取消",
  channeled_lock: "持续引导禁早切"
};

export const SAFETY_LABELS: any = {
  safe_iframe: "无敌帧安全脱手",
  assist_protected: "快支/招架保护脱手",
  unsafe_exposed: "无保护裸露脱手(危险合轴)"
};

export function makeDefaultSwapConfig(presetId = "standard") {
  const p = SWAP_PRESETS[presetId] || SWAP_PRESETS.standard;
  return {
    preset: p.id,
    commitOverlap: p.commitOverlap,
    safetyPolicy: p.safetyPolicy,
    protectChanneled: p.protectChanneled,
    qaMult: p.qaMult,
    qaManual: p.qaManual,
    buffWeave: p.buffWeave,
    chainTech: p.chainTech,
    parryCount: p.parryCount,
    cancelDensity: p.cancelDensity,
    anomPrestack: p.anomPrestack,
    decibelSync: p.decibelSync
  };
}

export function getCharSwapProfile(ch: any) {
  if (ch && ch.swapProfile) return ch.swapProfile;
  const wt = ch ? ch.wt : "Attack";
  return {
    archetype: wt === "Support" || wt === "Stun" || wt === "Defense" ? "quick_swap" : "burst_commit",
    commitSec: 1.25,
    safety: "assist_protected",
    channelPenalty: 0.0,
    cancelGain: 0.06,
    qaOut: wt === "Support" ? 1.15 : 0.0,
    qaCoef: 0.04,
    heavySpeed: 0.80,
    note: "自定义角色通用合轴动作模组"
  };
}

/**
 * Computes realistic combat-average Astral Voice (静听嘉音4) stack count (0–3)
 * for a 15-second refreshing 3-stack buff given real Quick Assist triggers per cycle.
 * Defensive Assist / Parry NEVER stacks Astral Voice; non-Astra single/moderate QA
 * squads decay during stun/invuln/cooldown gaps instead of capping 3 stacks.
 */
export function computeAstralStacksFromQA(totalQA: number, cycleSec = 20.0): number {
  if (!Number.isFinite(totalQA) || totalQA <= 0.05) return 0;
  const effCyc = Math.max(12.0, Math.min(30.0, Number(cycleSec) || 20.0));
  const x = totalQA * (15.0 / effCyc);
  const uActive = 1.0 - Math.exp(-1.75 * x);
  const pKeep = 1.0 / (1.0 + Math.exp(-2.2 * (x - 1.45)));
  return Math.min(3.0, Math.max(0, uActive * (1.0 + pKeep + pKeep * pKeep)));
}

/**
 * Evaluates all 8 ZZZ Swap-Cancel dimensions and computes single-source cycle physics:
 * - Incorporates Stunner Daze Power, Elemental RES (`calcDazeResMult`), Bangboo Daze, Flinch,
 *   and Parry Daze ONCE (zero double-counting with `simulator.ts`).
 * - Separates Boss Stun Interval (governing `realStunShare`) from Continuous Rotation Cycle (`cycleSec`)
 *   for 0-Stunner teams.
 * - Caps Hugo (1291) `effectiveBossInStunSec <= rawBossStunDur` reconciled with `hugoTotalizeRemSec`.
 * - Computes Astral Voice stacks against the real compressed `cycleSec` (not hardcoded 20.0s).
 * - Couples cleanly with the 2-cycle periodic Event-Driven Timeline State Machine without
 *   double-counting abstract slider `slotActionMult` on top of `mvVolumeByCid`.
 */
export function evalSwapCancelEngine(
  activeMembers: any[],
  swapCfgInput: any,
  env: any = {},
  bangboo: any = null,
  timelineOverride: any = null,
  dazeOpts: SwapDazePhysicsOpts | null = null
) {
  const n = activeMembers.length;
  const sc = swapCfgInput || makeDefaultSwapConfig(env.swapMode || "standard");

  if (n === 0) {
    return {
      mode: sc.preset || "standard",
      config: sc,
      totalQA: 0, astralStacks: 0, astralDmg: 0, pingPong: false,
      nicoleCov: 1.0, rinaCovM0: 1.0, hormoneCov: 1.0, protoCov: 0, swingCov: 1.0, moonlightCov: 1.0,
      nicoleCovByCid: null, rinaCovByCid: null, hormoneCovByCid: null, frostbiteCovByCid: null,
      chainCountCarry: 0, chainShareMult: [1], ultShareMult: [1],
      parryCount: 0, assistEarned: 0, assistSpent: 0, assistNet: 0,
      seqCycleSec: 20.0, outStunSec: 10.0, inStunSec: 10.0, bossStunIntervalSec: 20.0,
      rawBossStunDur: 12.0, effectiveBossInStunSec: 12.0,
      savedOverlapSec: 0, cycleSec: 20.0,
      cycleSpeedup: 1.0, exposedSec: 0, interruptPenalty: 1.0, channelTruncLoss: [0],
      disorderBonusSec: 0, disorderIcdWarning: false, ultsPerCycle: [1],
      realStunShare: {}, slotActionMult: [1], weightMult: [1], diagnostics: []
    };
  }

  const profiles = activeMembers.map((m) => getCharSwapProfile(m.ch));
  const isDpsRole = (wt: string) => wt === "Attack" || wt === "Anomaly" || wt === "Rupture" || wt === "Armorer";
  const dpsIndices = activeMembers.map((m, i) => (isDpsRole(m.ch.wt) ? i : -1)).filter((i) => i >= 0);
  const mainIdx = dpsIndices.length >= 1 ? dpsIndices[0] : 0;

  if (n === 1) {
    const p0 = profiles[0];
    const m0 = activeMembers[0];
    const cid0 = m0.ch.id;
    const cancelBonus = (p0.cancelGain || 0.06) * ((sc.cancelDensity ?? 0.6) - 0.55);
    const soloCycle = Math.max(12.0, 20.0 * (1.0 - 0.06 * (sc.cancelDensity ?? 0.6)));
    const soloStunExt =
      (p0.stunExtSec || 0) +
      (cid0 === "1471" || (["1511", "1571", "1621"].includes(cid0) && (m0.aa ? m0.aa.active : true)) ? 1.5 : 0) +
      (cid0 === "1601" ? 1.0 : 0);
    const soloBossStun = Math.max(7.0, (Number(env.stunDurationBase) || 12.0) + soloStunExt);
    const soloHugoRem =
      cid0 === "1291" ? Number(Math.max(1.0, Math.min(15.0, soloBossStun - 2.8)).toFixed(2)) : REF_HUGO_TOTALIZE_REM_SEC;
    const soloHugoMvPct = Math.round(calcHugoTotalizeMvPct(soloHugoRem));

    if (timelineOverride && timelineOverride.active && timelineOverride.cycleSec > 4) {
      const tlCycle = timelineOverride.cycleSec;
      const mvVol0 =
        timelineOverride.mvVolumeByCid?.[cid0] !== undefined
          ? timelineOverride.mvVolumeByCid[cid0]
          : (1 - (timelineOverride.truncLoss?.[0] || 0)) * (timelineOverride.resourceScaleByCid?.[cid0] ?? 1.0);
      const tlDiags = Array.isArray(timelineOverride.tlDiagnostics) ? timelineOverride.tlDiagnostics : [];
      return {
        mode: "timeline_exact",
        config: sc,
        totalQA: timelineOverride.totalQA ?? 0,
        astralStacks: timelineOverride.astralStacksAvg ?? 0,
        astralDmg: ((timelineOverride.astralStacksAvg ?? 0) / 3.0) * 0.24,
        pingPong: false,
        nicoleCov: timelineOverride.nicoleCov ?? 1.0,
        rinaCovM0: timelineOverride.rinaCov ?? 1.0,
        hormoneCov: timelineOverride.hormoneCov ?? 0.75,
        protoCov: timelineOverride.protoCov ?? 0,
        swingCov: timelineOverride.swingCov ?? 0.85,
        moonlightCov: timelineOverride.moonlightCov ?? 1.0,
        nicoleCovByCid: timelineOverride.nicoleCovByCid || null,
        rinaCovByCid: timelineOverride.rinaCovByCid || null,
        hormoneCovByCid: timelineOverride.hormoneCovByCid || null,
        frostbiteCovByCid: timelineOverride.frostbiteCovByCid || null,
        windContamCovByCid: timelineOverride.windContamCovByCid || null,
        chainCountCarry: timelineOverride.chainCountCarry ?? 1,
        chainShareMult: [1.0],
        ultShareMult: [1.0],
        parryCount: timelineOverride.parryCount ?? 0,
        assistEarned: timelineOverride.assistEarned ?? 3,
        assistSpent: timelineOverride.assistSpent ?? 0,
        assistNet: timelineOverride.assistNet ?? 3,
        seqCycleSec: timelineOverride.seqCycleSec || soloCycle,
        outStunSec: timelineOverride.outStunSec || tlCycle * 0.65,
        inStunSec: timelineOverride.inStunSec || tlCycle * 0.35,
        bossStunIntervalSec: timelineOverride.bossStunIntervalSec || Math.max(tlCycle, 24.0),
        rawBossStunDur: soloBossStun,
        effectiveBossInStunSec: Math.min(soloBossStun, timelineOverride.inStunSec || soloBossStun),
        savedOverlapSec: timelineOverride.savedSec ?? 0,
        cycleSec: tlCycle,
        cycleSpeedup: Math.max(0.65, Math.min(1.60, soloCycle / tlCycle)),
        exposedSec: timelineOverride.exposedSec ?? 0,
        interruptPenalty: 1.0,
        channelTruncLoss: timelineOverride.truncLoss || [0],
        disorderBonusSec: 0,
        disorderIcdWarning: (timelineOverride.disorderIcdHits || 0) > 0,
        timelineDisorderCount: timelineOverride.disorderCount || 0,
        timelinePolarityDisorderCount: timelineOverride.polarityDisorderCount || 0,
        timelineDisorderAvgMv: timelineOverride.disorderAvgMv || null,
        timelineDisorderAvgRemSec: timelineOverride.disorderAvgRemSec || null,
        timelineDisorderIcdHits: timelineOverride.disorderIcdHits || 0,
        timelineVortexCount: timelineOverride.vortexCount || 0,
        timelineVortexAvgMv: timelineOverride.vortexAvgMv || null,
        timelineRefringeCount: timelineOverride.refringeCount || 0,
        timelineLuminizeCount: timelineOverride.luminizeCount || 0,
        hugoTotalizeRemSec: timelineOverride.hugoTotalizeRemSec ?? soloHugoRem,
        hugoTotalizeMvPct: timelineOverride.hugoTotalizeMvPct ?? soloHugoMvPct,
        timelineSettlementEvents: timelineOverride.settlementEvents || [],
        ultsPerCycle: timelineOverride.ultsPerCycle || [1.0],
        realStunShare: timelineOverride.stunShareByCid || { [cid0]: 0.35 },
        slotActionMult: [Math.max(0.12, mvVol0)],
        weightMult: [1.0],
        timelineSharesByCid: timelineOverride.sharesByCid || null,
        diagnostics: [
          "单人站场基准：已按实轴状态机耦合驱动能量/喧响/失衡与动作占比",
          ...tlDiags
        ]
      };
    }

    return {
      mode: sc.preset || "standard",
      config: sc,
      totalQA: 0, astralStacks: 0, astralDmg: 0, pingPong: false,
      nicoleCov: 1.0, rinaCovM0: 1.0, hormoneCov: 0.75, protoCov: sc.parryCount > 0 ? 0.5 : 0, swingCov: 0.85, moonlightCov: 1.0,
      nicoleCovByCid: null, rinaCovByCid: null, hormoneCovByCid: null, frostbiteCovByCid: null,
      chainCountCarry: 1, chainShareMult: [1.0], ultShareMult: [1.0],
      parryCount: 0, assistEarned: 3, assistSpent: 0, assistNet: 3,
      seqCycleSec: 20.0, outStunSec: soloCycle * 0.65, inStunSec: soloCycle * 0.35, bossStunIntervalSec: 32.0,
      rawBossStunDur: soloBossStun, effectiveBossInStunSec: soloBossStun,
      savedOverlapSec: 20.0 - soloCycle, cycleSec: soloCycle,
      cycleSpeedup: 20.0 / soloCycle, exposedSec: 0, interruptPenalty: 1.0, channelTruncLoss: [0],
      disorderBonusSec: 0, disorderIcdWarning: false, ultsPerCycle: [1.0],
      hugoTotalizeRemSec: soloHugoRem, hugoTotalizeMvPct: soloHugoMvPct,
      realStunShare: { [cid0]: 0.35 },
      slotActionMult: [Math.max(0.88, 1.0 + cancelBonus)],
      weightMult: [1.0],
      diagnostics: ["单人站场基准：无队友切人合轴与快速支援，仅受角色自身预输入/后摇取消影响"]
    };
  }

  const diagnostics: string[] = [];
  const hasAstra = activeMembers.some((m) => m.ch.id === "1311");
  const hasDialyn = activeMembers.some((m) => m.ch.id === "1481");
  const hasNorm = activeMembers.some((m) => m.ch.id === "1571");
  const hasJuFufu = activeMembers.some((m) => m.ch.id === "1391");
  const hugoMember = activeMembers.find((m) => m.ch.id === "1291");
  const hasStun = activeMembers.some((m) => m.ch.wt === "Stun");
  const hasDefAssist = activeMembers.some((m) => m.ch.defAssist);
  const hasPhysFlinch = activeMembers.some((m) => (m.ch.anomBar || m.ch.eb) === "Physical");
  const hasShielder =
    activeMembers.some((m) => getCharSwapProfile(m.ch).shieldProtectsSwap) || !!(bangboo && bangboo.safeHeal);

  // Helper: effective Energy Regen for Energy-using Supports (Rupture Adrenaline & Armorer Sharpness are ER-immune!)
  const getSupportErFactor = (cid: string, refEr: number): number => {
    const m = activeMembers.find((x) => x.ch.id === cid);
    if (!m || !m.sheet || m.ch.wt === "Rupture" || m.ch.wt === "Armorer") return 1.0;
    const effEr = (m.sheet.init_er + (m.sheet.eff?.c_er_flat || 0)) * (1 + (m.sheet.eff?.c_er_rate || 0));
    if (!Number.isFinite(effEr) || effEr <= 0) return 1.0;
    const ratio = effEr / refEr;
    return Math.max(0.86, Math.min(1.08, 0.90 + 0.10 * ratio));
  };

  // 1. Quick Assist Ping-Pong (Astral stacks finalized AFTER real `cycleSec` is resolved!)
  // Only genuine Quick Assist triggers count (Defensive Assist / Parry NEVER stacks Astral Voice).
  const astraErBoost = getSupportErFactor("1311", 2.45);
  const perMemberQA = activeMembers.map((m, i) => {
    const cid = m.ch.id;
    let base = profiles[i].qaOut;
    if (base === undefined) base = m.ch.wt === "Support" ? 1.15 : 0.0;
    if (cid === "1311") {
      if (m.m >= 2) base += 0.6;
      base *= astraErBoost;
    }
    if (cid === "1411" && m.m >= 4) base += 0.5;
    return Math.max(0, base);
  });
  const qaGenerators = perMemberQA.filter((v) => v >= 1.05).length;
  const pingPong = qaGenerators >= 2 && (hasAstra || sc.commitOverlap >= 0.45);
  const rawQASum = perMemberQA.reduce((a, b) => a + b, 0) + (pingPong ? 0.25 : 0);
  const totalQA =
    sc.qaManual !== null && sc.qaManual !== undefined && sc.qaManual >= 0
      ? Number(sc.qaManual)
      : Math.max(0, rawQASum * (sc.qaMult ?? 1.0));

  // 2. Commit Animation Frame Overlap, Safety Policy & Channeled Truncation
  let rawOverlapPool = 0;
  let exposedSec = 0;
  let dodgeOverheadSec = 0;
  const channelTruncLoss = new Array(n).fill(0);

  activeMembers.forEach((m, i) => {
    const p = profiles[i];
    const swapsPerCycle = i === mainIdx ? 2.6 : 2.2;
    let effOverlapRate = sc.commitOverlap;

    if ((p.channelPenalty || 0) > 0) {
      if (sc.protectChanneled !== false) {
        effOverlapRate *= 0.48;
      } else if (sc.commitOverlap > 0.55) {
        const trunc = (sc.commitOverlap - 0.55) * (p.channelPenalty * 1.45);
        channelTruncLoss[i] = Math.min(0.28, trunc);
        diagnostics.push(
          `[断招警告] ${m.ch.n} 属于持续引导型技能，当前强行早切合轴导致约 ${(channelTruncLoss[i] * 100).toFixed(1)}% 尾段倍率丢失（建议开启「保护持续引导技收尾」或延后切人帧）`
        );
      }
    }

    const baseCommit = (p.commitSec || 1.2) * swapsPerCycle;
    if (p.safety === "unsafe_exposed") {
      if (sc.safetyPolicy === "safe_only") {
        effOverlapRate *= 0.35;
      } else if (sc.safetyPolicy === "dodge_cancel") {
        effOverlapRate *= 0.78;
        dodgeOverheadSec += 0.18 * swapsPerCycle * sc.commitOverlap;
        exposedSec += baseCommit * effOverlapRate * 0.12;
      } else {
        exposedSec += baseCommit * effOverlapRate * 0.72;
      }
    } else if (p.safety === "assist_protected") {
      if (sc.safetyPolicy === "aggressive") exposedSec += baseCommit * effOverlapRate * 0.18;
    }

    rawOverlapPool += baseCommit * effOverlapRate;
  });

  // High-aggro interruption risk when doing exposed unsafe swap-cancels
  const highAggro = !!(env.highAggro || env.stageBuffs?.highAggro);
  const aggroIntensity = env.enemyAggro !== undefined ? Number(env.enemyAggro) : highAggro ? 0.85 : 0.12;
  let interruptPenalty = 1.0;
  if (exposedSec > 0.6 && aggroIntensity > 0.05) {
    const shieldMitigation = hasShielder ? 0.55 : 1.0;
    const loss = Math.min(0.18, exposedSec * 0.022 * aggroIntensity * shieldMitigation);
    if (highAggro || aggroIntensity >= 0.4) {
      interruptPenalty = 1.0 - loss;
      diagnostics.push(
        `[危险合轴风险] 当前激进裸露驻场约 ${exposedSec.toFixed(1)}s/轮，在高压高攻击欲环境下预计产生 ${(loss * 100).toFixed(1)}% 后台受击硬直/掉人折损（切换为「安全合轴」或「闪避垫步」可消除）`
      );
    }
  }

  // 3. Short-Window Buff Weaving (coupled with Support ER when equipped sheet is available)
  const weave = Math.max(0.4, Math.min(1.0, sc.buffWeave ?? 0.90));
  const nicErFactor = getSupportErFactor("1031", 2.60);
  const rinErFactor = getSupportErFactor("1211", 2.30);
  const nicoleBase = (0.62 + 0.34 * weave + (hasAstra ? 0.05 : 0) + (pingPong ? 0.03 : 0)) * nicErFactor;
  const nicoleCov = Math.min(1.0, Math.max(0.55, nicoleBase));
  const rinaCovM0 = Math.min(1.0, Math.max(0.60, (0.66 + 0.32 * weave + (totalQA >= 2.2 ? 0.04 : 0)) * rinErFactor));
  const hormoneCov = Math.min(1.0, 0.68 + 0.28 * weave);
  const protoCov =
    hasDefAssist && sc.parryCount >= 1.5
      ? Math.min(1.0, 0.55 + sc.parryCount * 0.14)
      : sc.parryCount > 0
      ? 0.45
      : 0.15;
  const swingCov = Math.min(1.0, 0.72 + 0.24 * weave);
  const moonlightCov = 1.0;

  // 4. Stun Chain Cancel Tech
  let effChainTech = sc.chainTech || "auto";
  const carryId = activeMembers[mainIdx]?.ch?.id;
  const canTripleCarry = hasAstra || hasDialyn || hasNorm || carryId === "1321" || carryId === "1551";
  if (effChainTech === "auto") {
    if (!hasStun && !hasAstra) effChainTech = "double_carry";
    else if (canTripleCarry && sc.commitOverlap >= 0.80) effChainTech = "triple_carry";
    else effChainTech = "double_carry";
  }

  let chainCountCarry = 1.0;
  let chainTimeOverhead = 3.2;
  if (effChainTech === "single_skip") {
    chainCountCarry = 1.0;
    chainTimeOverhead = 1.6;
  } else if (effChainTech === "triple_std") {
    chainCountCarry = 1.0;
    chainTimeOverhead = 3.8;
  } else if (effChainTech === "double_carry") {
    chainCountCarry = 1.85;
    const minHeavy = Math.min(...profiles.filter((_, j) => j !== mainIdx).map((p) => p.heavySpeed || 0.80));
    chainTimeOverhead = 2.5 + minHeavy;
  } else if (effChainTech === "triple_carry") {
    chainCountCarry = canTripleCarry ? 2.55 : 2.05;
    chainTimeOverhead = canTripleCarry ? 3.5 : 3.2;
    if (!canTripleCarry) {
      diagnostics.push(`[连携提示] 当前队伍无耀嘉音/伊芙琳/琉音/诺姆强转连携机制，极限手动取消最高稳定打出主C双连携+补刀`);
    }
  }

  const chainShareMult = activeMembers.map((m, i) => {
    if (i === mainIdx) return 0.72 + 0.28 * chainCountCarry * (profiles[i].chainSpec ? 1.06 : 1.0);
    return effChainTech === "triple_std" ? 1.05 : 0.78;
  });

  // 5. Dodge-Counter + Defensive Assist Simultaneous Parry ("闪A振刀")
  const effParry = hasDefAssist ? Math.max(0, Number(sc.parryCount) || 0) : 0;
  if (!hasDefAssist && (sc.parryCount || 0) >= 2) {
    diagnostics.push(`[招架提示] 当前全队均为【回避支援】角色（无招架支援振刀），黄光将触发时停回避支援而非双反弹刀削韧`);
  }

  // 7. Single-Source Cycle Timing & Daze Physics (Elemental RES + Stunner Daze Power + Flinch + Bangboo + Parry ONCE!)
  const stunMembers = activeMembers.filter((m) => m.ch.wt === "Stun");
  const stunCount = stunMembers.length;
  const dazeThreshold = Math.max(1500, Number(env.dazeThreshold) || 4200);

  // Authentic ZZZ Elemental RES scaling on Daze (`1 - elemRes`): weakness (-20% RES) = 1.20x Daze, resistance (+20% RES) = 0.80x Daze!
  const dazeActors = stunMembers.length > 0 ? stunMembers : activeMembers;
  const avgDazeResMult =
    dazeActors.reduce((sum, m) => {
      const elemRes =
        env?.elemResMap && env.elemResMap[m.ch.eb] !== undefined
          ? Number(env.elemResMap[m.ch.eb]) || 0
          : Number(env?.enemyRes) || 0;
      return sum + calcDazeResMult(elemRes);
    }, 0) / Math.max(1, dazeActors.length);

  const flinchMult =
    1.0 +
    (dazeOpts?.flinchUptime !== undefined
      ? Math.max(0, Math.min(1.0, dazeOpts.flinchUptime)) * 0.075
      : hasPhysFlinch
      ? 0.055
      : 0);
  const bbDazeMult = 1.0 + Math.max(0, bangboo?.dazeBonus || 0) + Math.max(0, dazeOpts?.extraTeamDazeBuff || 0);
  const rawDp = Math.max(0.65, Math.min(1.55, dazeOpts?.stunnerAvgDp ?? 1.0));
  // Non-daze swap/animation/buff-setup overhead means Impact/Daze compresses out-of-stun time at ~0.65 elasticity
  const stunnerDpMult =
    stunCount >= 1
      ? Math.max(0.72, Math.min(1.38, 1.0 + (rawDp - 1.0) * 0.65))
      : 1.0 + Math.max(0, dazeOpts?.nonStunDazeBonus || 0) * 0.45;

  const baseDazeRate =
    (stunCount >= 2 ? 410 : stunCount === 1 ? 320 : 195) *
    bbDazeMult *
    flinchMult *
    avgDazeResMult *
    stunnerDpMult;
  const parryDazeGain = effParry * (stunCount >= 1 ? 310 : 240) * avgDazeResMult;

  const stunExt =
    activeMembers.reduce((s, _, idx) => s + (profiles[idx].stunExtSec || 0), 0) +
    (activeMembers.some(
      (m) =>
        m.ch.id === "1471" ||
        (["1511", "1571", "1621"].includes(m.ch.id) && (m.aa ? m.aa.active : true))
    )
      ? 1.5
      : 0) +
    (activeMembers.some((m) => m.ch.id === "1601") ? 1.0 : 0);
  const rawBossStunDur = Math.max(7.0, (Number(env.stunDurationBase) || 12.0) + stunExt);

  // Hugo (1291) Totalize remaining stun seconds reconciled strictly against rawBossStunDur
  const hugoChainSetupSec = Math.min(
    Math.max(1.0, rawBossStunDur - 1.0),
    Math.min(4.8, Math.max(2.6, chainTimeOverhead * 0.92 + (hugoMember && hugoMember.m >= 2 ? 0.9 : 0)))
  );
  const hugoTotalizeRemSec = hugoMember
    ? Number(Math.max(1.0, Math.min(15.0, rawBossStunDur - hugoChainSetupSec)).toFixed(2))
    : REF_HUGO_TOTALIZE_REM_SEC;
  const hugoTotalizeMvPct = Math.round(calcHugoTotalizeMvPct(hugoTotalizeRemSec));

  // Hugo ends stun upon Totalize finisher (strictly capped <= rawBossStunDur!) and refunds up to 25% Daze
  const hugoEarlyTotalize = !!(hugoMember && stunCount >= 1);
  const hugoDazeRefundRatio = hugoEarlyTotalize ? calcHugoTotalizeDazeRefundRatio(hugoTotalizeRemSec) : 0;
  const hugoRefundFactor = hugoEarlyTotalize
    ? Math.max(0.75, 1.0 - hugoDazeRefundRatio * (hugoMember.m >= 2 ? 0.52 : 0.88))
    : 1.0;
  const rawOutSec = Math.max(
    4.0,
    (Math.max(500, dazeThreshold - parryDazeGain) * hugoRefundFactor) / Math.max(90, baseDazeRate)
  );
  // Wall-clock time spent in Stun incl. Chain Attack cutscene pauses & Totalize finisher, strictly <= rawBossStunDur
  const hugoWallInStunSec = hugoChainSetupSec + (hugoMember && hugoMember.m >= 2 ? 4.2 : 3.2);
  const effectiveBossInStunSec = hugoEarlyTotalize
    ? Math.min(rawBossStunDur, Math.max(4.5, hugoWallInStunSec))
    : rawBossStunDur;

  let seqCycleSec: number;
  let savedOverlapSec: number;
  let outStunSec: number;
  let inStunSec: number;
  let cycleSec: number;
  let bossStunIntervalSec: number;
  let stunTimeRatio: number;

  if (stunCount >= 1) {
    // Stun-driven team: rotation cycle is synchronized with stunning the Boss
    seqCycleSec = rawOutSec + effectiveBossInStunSec + chainTimeOverhead * 0.45;
    const maxCompress = seqCycleSec * 0.34;
    savedOverlapSec = Math.max(0, Math.min(maxCompress, rawOverlapPool * 0.52 - dodgeOverheadSec));
    outStunSec = Math.max(4.0, rawOutSec - savedOverlapSec * 0.72);
    inStunSec = effectiveBossInStunSec;
    cycleSec = Math.max(11.0, outStunSec + inStunSec - savedOverlapSec * 0.28);
    bossStunIntervalSec = cycleSec;
    stunTimeRatio = Math.min(0.84, inStunSec / cycleSec);
  } else {
    // 0-Stunner Continuous Rotation (Dual/Triple Anomaly, Wheelchair, Ether Veil, Dual-Attack):
    const bossOutSec = Math.max(5.2, rawOutSec - Math.min(rawOutSec * 0.26, rawOverlapPool * 0.34));
    bossStunIntervalSec = bossOutSec + effectiveBossInStunSec;
    stunTimeRatio = Math.min(0.68, Math.max(0.18, effectiveBossInStunSec / bossStunIntervalSec));

    const stunDrivenSeq = rawOutSec + effectiveBossInStunSec + chainTimeOverhead * 0.45;
    seqCycleSec = Math.min(stunDrivenSeq, 20.6 + chainTimeOverhead * 0.22);
    const maxCompress = seqCycleSec * 0.32;
    savedOverlapSec = Math.max(0, Math.min(maxCompress, rawOverlapPool * 0.52 - dodgeOverheadSec));
    cycleSec = Math.max(12.2, seqCycleSec - savedOverlapSec);
    inStunSec = Number((cycleSec * stunTimeRatio).toFixed(2));
    outStunSec = Number(Math.max(4.0, cycleSec - inStunSec).toFixed(2));
  }

  // Finalize Astral Voice 4pc stacking using the REAL resolved `cycleSec` (not hardcoded 20.0s!)
  const astralStacks = computeAstralStacksFromQA(totalQA, cycleSec);
  const astralDmg = (astralStacks / 3.0) * 0.24;

  // 6. Independent Decibel Economy (official 3000/4000 cap & 50%/52.5% companion share)
  const ultsPerCycle = activeMembers.map((m, i) => {
    const p = profiles[i];
    const compShare = getCompanionDecibelShare(m.ch.id);
    const cycleGenScale = Math.max(0.82, Math.min(1.18, 0.78 + 0.22 * (cycleSec / 18.0)));
    let decibelGen =
      ((i === mainIdx ? 2380 : 1960 * (compShare / 0.50)) * cycleGenScale) +
      effParry * 115 +
      (chainCountCarry - 1) * (i === mainIdx ? 220 : 95) +
      (p.decibelBonus || 0) +
      (hasJuFufu && isDpsRole(m.ch.wt) ? 300 : 0);
    if (sc.decibelSync === "double_ult") decibelGen *= 1.15;
    else if (sc.decibelSync === "sequential") decibelGen *= 0.90;
    let ults = Math.min(hasJuFufu || m.ch.id === "1551" ? 1.65 : 1.35, Math.max(0.55, decibelGen / 3000));
    if (i === mainIdx && hasDialyn && isDpsRole(m.ch.wt)) ults += 0.42;
    return ults;
  });

  const ultShareMult = activeMembers.map((_, i) => 0.75 + 0.25 * ultsPerCycle[i]);

  // Assist Point Loop
  const totalChains = effChainTech === "single_skip" ? 1 : effChainTech === "triple_carry" ? 3.5 : 2.5;
  const avgUltSum = ultsPerCycle.reduce((a, b) => a + b, 0);
  const assistEarned = Math.min(9.0, totalChains * 1.0 + avgUltSum * 1.35);
  const costPerParry = activeMembers.some((m) => m.ch.wt === "Defense" || m.ch.id === "1161") ? 0.85 : 1.15;
  const assistSpent = effParry * costPerParry;
  const assistNet = assistEarned - assistSpent;
  if (assistNet < -0.6) {
    diagnostics.push(
      `[支援点透支警告] 每轮振刀消耗约 ${assistSpent.toFixed(1)} 点 > 连携/大招回复 ${assistEarned.toFixed(1)} 点，长线第2轮后将出现红光无法招架，建议下调振刀次数或穿插大招回点`
    );
  }

  const stdBaselineSec =
    stunCount >= 1
      ? rawOutSec + effectiveBossInStunSec - Math.min(seqCycleSec * 0.34, n * 2.1 * 0.74 * 0.42)
      : 20.6 + chainTimeOverhead * 0.22 - n * 2.1 * 0.74 * 0.42;
  const cycleSpeedup = Math.max(0.75, Math.min(1.45, stdBaselineSec / cycleSec));

  // Real Stun Share derived from Boss Stun time ratio & agent-specific burst concentration
  const realStunShare: Record<string, number> = {};
  activeMembers.forEach((m, i) => {
    const profShare = m.ch.prof?.stun_share || 0.50;
    const burstFactor = Math.max(0, Math.min(1.0, (profShare - 0.35) / 0.45));
    const baseConc =
      m.ch.id === "1291"
        ? 1.56
        : i === mainIdx
        ? 1.12 + 0.28 * burstFactor
        : 1.02 + 0.10 * burstFactor;
    const conc = baseConc * (sc.decibelSync === "sequential" ? 0.92 : 1.04);
    const physShare = Math.min(0.94, Math.max(0.18, stunTimeRatio * conc));
    realStunShare[m.ch.id] = 0.45 * profShare + 0.55 * physShare;
  });

  // 8. Anomaly 99% Pre-Stack & 3.0s Disorder ICD Check
  const anomCount = activeMembers.filter((m) => m.ch.wt === "Anomaly").length;
  let disorderBonusSec = 0;
  let disorderIcdWarning = false;
  if (sc.anomPrestack === "prestack_99") {
    disorderBonusSec = 2.0;
    if (anomCount >= 3 && cycleSec < 14.5) {
      disorderIcdWarning = true;
      diagnostics.push(
        `[紊乱3s冷却提示] 三异常极限合轴轴长已压缩至 ${cycleSec.toFixed(1)}s，请注意绝区零存在【3.0秒紊乱内置CD】，切勿在3秒内连续引爆同目标第2次紊乱以免吞结算`
      );
    }
  } else if (sc.anomPrestack === "none") {
    disorderBonusSec = -1.5;
  }

  // When a boss has a naturally extended base stun window (>12s, e.g. Truvia 15.02s),
  // stunner-driven teams get extra in-stun filler attacks during those extra seconds instead
  // of sitting idle while cycleSec lengthens (Hugo already converts rawBossStunDur via Totalize).
  const extraBossStunSec =
    stunCount >= 1 && !hugoEarlyTotalize
      ? Math.max(0, (Number(env.stunDurationBase) || 12.0) - 12.0)
      : 0;
  const extendedStunFillerMult =
    extraBossStunSec > 0
      ? 1.0 + 0.78 * (extraBossStunSec / Math.max(11.0, cycleSec - extraBossStunSec))
      : 1.0;

  // Per-Slot Action Multiplier (used ONLY in 8-dim analytic mode; timeline mode uses exact mvVol * interruptPenalty!)
  const slotActionMult = activeMembers.map((m, i) => {
    const p = profiles[i];
    const qaIn = Math.min(1.0, Math.max(0, (totalQA - perMemberQA[i] * 0.50) / 3.2));
    const qaBonus = (p.qaCoef || 0.035) * qaIn;
    const cancelBonus = (p.cancelGain || 0.06) * ((sc.cancelDensity ?? 0.60) - 0.50) * 1.15;
    const chainSh = m.ch.prof?.shares?.chain || 0.08;
    const chainGain =
      i === mainIdx && (hasStun || hasAstra) ? (chainCountCarry - 1.55) * 0.22 * chainSh : 0;
    const overlapActionGain = (sc.commitOverlap - 0.60) * 0.085 * ((p.commitSec || 1.25) / 1.5);
    const truncMult = 1.0 - (channelTruncLoss[i] || 0);
    return Math.max(
      0.78,
      (1.0 + qaBonus + cancelBonus + chainGain + overlapActionGain) *
        truncMult *
        interruptPenalty *
        extendedStunFillerMult
    );
  });

  const weightMult = activeMembers.map((m, i) => {
    if (i === mainIdx) return 1.0;
    const p = profiles[i];
    const fit = Math.min(1.2, (p.commitSec || 1.2) / 1.45);
    return Math.max(0.78, 0.86 + 0.24 * sc.commitOverlap * fit + (pingPong && m.ch.id === "1031" ? 0.04 : 0));
  });

  // Coupled Timeline Direct State-Machine Override! (No double-counting of slider `slotActionMult`!)
  if (timelineOverride && timelineOverride.active && timelineOverride.cycleSec > 4) {
    cycleSec = timelineOverride.cycleSec;
    const tlQA = timelineOverride.totalQA ?? totalQA;
    const tlAstralStacks =
      timelineOverride.astralStacksAvg !== undefined && timelineOverride.astralStacksAvg !== null
        ? timelineOverride.astralStacksAvg
        : computeAstralStacksFromQA(tlQA, cycleSec);
    const tlAstralDmg = (tlAstralStacks / 3.0) * 0.24;

    const coupledActionMult = activeMembers.map((_, idx) => {
      const cid = activeMembers[idx]?.ch?.id;
      const mvVol =
        timelineOverride.mvVolumeByCid?.[cid] !== undefined
          ? timelineOverride.mvVolumeByCid[cid]
          : (1 - (timelineOverride.truncLoss?.[idx] || 0)) *
            (timelineOverride.resourceScaleByCid?.[cid] ?? 1.0);
      return Math.max(0.12, mvVol * interruptPenalty);
    });

    const tlDiags = Array.isArray(timelineOverride.tlDiagnostics) ? timelineOverride.tlDiagnostics : [];

    return {
      mode: "timeline_exact",
      config: sc,
      totalQA: tlQA,
      astralStacks: tlAstralStacks,
      astralDmg: tlAstralDmg,
      pingPong,
      nicoleCov: timelineOverride.nicoleCov ?? nicoleCov,
      rinaCovM0: timelineOverride.rinaCov ?? rinaCovM0,
      hormoneCov: timelineOverride.hormoneCov ?? hormoneCov,
      protoCov: timelineOverride.protoCov ?? protoCov,
      swingCov: timelineOverride.swingCov ?? swingCov,
      moonlightCov: timelineOverride.moonlightCov ?? moonlightCov,
      nicoleCovByCid: timelineOverride.nicoleCovByCid || null,
      rinaCovByCid: timelineOverride.rinaCovByCid || null,
      hormoneCovByCid: timelineOverride.hormoneCovByCid || null,
      frostbiteCovByCid: timelineOverride.frostbiteCovByCid || null,
      chainCountCarry: timelineOverride.chainCountCarry ?? chainCountCarry,
      chainShareMult,
      ultShareMult,
      parryCount: timelineOverride.parryCount ?? effParry,
      assistEarned: timelineOverride.assistEarned ?? assistEarned,
      assistSpent: timelineOverride.assistSpent ?? assistSpent,
      assistNet: timelineOverride.assistNet ?? assistNet,
      seqCycleSec: timelineOverride.seqCycleSec || seqCycleSec,
      outStunSec: timelineOverride.outStunSec || outStunSec,
      inStunSec: timelineOverride.inStunSec || inStunSec,
      bossStunIntervalSec: timelineOverride.bossStunIntervalSec || bossStunIntervalSec,
      rawBossStunDur,
      effectiveBossInStunSec: Math.min(rawBossStunDur, timelineOverride.inStunSec || effectiveBossInStunSec),
      savedOverlapSec: timelineOverride.savedSec ?? savedOverlapSec,
      cycleSec,
      cycleSpeedup: Math.max(0.65, Math.min(1.60, stdBaselineSec / cycleSec)),
      exposedSec: timelineOverride.exposedSec ?? exposedSec,
      interruptPenalty,
      channelTruncLoss: timelineOverride.truncLoss || channelTruncLoss,
      disorderBonusSec,
      disorderIcdWarning: disorderIcdWarning || (timelineOverride.disorderIcdHits || 0) > 0,
      timelineDisorderCount: timelineOverride.disorderCount || 0,
      timelinePolarityDisorderCount: timelineOverride.polarityDisorderCount || 0,
      timelineDisorderAvgMv: timelineOverride.disorderAvgMv || null,
      timelineDisorderAvgRemSec: timelineOverride.disorderAvgRemSec || null,
      timelineDisorderIcdHits: timelineOverride.disorderIcdHits || 0,
      timelineVortexCount: timelineOverride.vortexCount || 0,
      timelineVortexAvgMv: timelineOverride.vortexAvgMv || null,
      timelineRefringeCount: timelineOverride.refringeCount || 0,
      timelineLuminizeCount: timelineOverride.luminizeCount || 0,
      windContamCovByCid: timelineOverride.windContamCovByCid || null,
      hugoTotalizeRemSec:
        timelineOverride.hugoTotalizeRemSec !== null && timelineOverride.hugoTotalizeRemSec !== undefined
          ? timelineOverride.hugoTotalizeRemSec
          : hugoTotalizeRemSec,
      hugoTotalizeMvPct:
        timelineOverride.hugoTotalizeMvPct !== null && timelineOverride.hugoTotalizeMvPct !== undefined
          ? timelineOverride.hugoTotalizeMvPct
          : hugoTotalizeMvPct,
      timelineSettlementEvents: timelineOverride.settlementEvents || [],
      ultsPerCycle: timelineOverride.ultsPerCycle || ultsPerCycle,
      realStunShare: timelineOverride.stunShareByCid || realStunShare,
      slotActionMult: coupledActionMult,
      weightMult,
      timelineSharesByCid: timelineOverride.sharesByCid || null,
      diagnostics: [
        ...diagnostics,
        ...tlDiags,
        `[实轴状态机耦合] 当前由两轮周期事件驱动状态机(${timelineOverride.blockCount}个动作块，总轴长 ${cycleSec.toFixed(1)}s)实时驱动能量/闪能/喧响/失衡条/紊乱与决算/烬灭结算`
      ]
    };
  }

  return {
    mode: sc.preset || "custom",
    config: sc,
    totalQA, astralStacks, astralDmg, pingPong,
    nicoleCov, rinaCovM0, hormoneCov, protoCov, swingCov, moonlightCov,
    nicoleCovByCid: null, rinaCovByCid: null, hormoneCovByCid: null, frostbiteCovByCid: null,
    chainCountCarry, chainShareMult, ultShareMult,
    parryCount: effParry, assistEarned, assistSpent, assistNet,
    seqCycleSec, outStunSec, inStunSec, bossStunIntervalSec,
    rawBossStunDur, effectiveBossInStunSec,
    savedOverlapSec, cycleSec,
    cycleSpeedup, exposedSec, interruptPenalty, channelTruncLoss,
    disorderBonusSec, disorderIcdWarning, ultsPerCycle,
    hugoTotalizeRemSec, hugoTotalizeMvPct,
    realStunShare, slotActionMult, weightMult,
    timelineSharesByCid: null,
    diagnostics
  };
}

// ============================================================================
// Interactive Action Move Templates & Archetype-Aware Smart Timeline Generator
// ============================================================================

export const SPECIFIC_CHAR_MOVES: any = {
  "1091": [
    { key: "miy_c3", label: "三蓄·霜月拔刀斩", cat: "basic", totalDur: 2.65, minSwap: 0.50, mv: 4200, daze: 180, anom: 520, energyCost: 0, energyGen: 10, decibelGen: 320, safety: "safe_iframe" },
    { key: "miy_ex", label: "强化E·落霜二连", cat: "ex", totalDur: 1.45, minSwap: 0.85, mv: 1650, daze: 160, anom: 280, energyCost: 40, energyGen: 0, decibelGen: 340, safety: "safe_iframe" },
    { key: "miy_b5", label: "五段普攻回霜寒", cat: "basic", totalDur: 2.10, minSwap: 1.55, mv: 1200, daze: 130, anom: 240, energyCost: 0, energyGen: 18, decibelGen: 260, safety: "unsafe_exposed" },
    { key: "miy_ult", label: "终结技·残雪拔刀", cat: "ult", totalDur: 2.40, minSwap: 1.90, mv: 4800, daze: 280, anom: 460, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1221": [
    { key: "yan_ex", label: "强化E·月华流转极性紊乱", cat: "ex", totalDur: 1.55, minSwap: 0.52, mv: 2150, daze: 155, anom: 410, energyCost: 40, energyGen: 0, decibelGen: 350, triggersPolarityDisorder: true, safety: "safe_iframe", buffTag: { id: "yanagi", label: "柳·森罗万象15s", dur: 15.0 } },
    { key: "yan_b", label: "上下弦月电伤连斩", cat: "basic", totalDur: 1.85, minSwap: 0.95, mv: 1680, daze: 135, anom: 330, energyCost: 0, energyGen: 16, decibelGen: 270, safety: "assist_protected" },
    { key: "yan_ult", label: "终结技·雷影天诛极性紊乱", cat: "ult", totalDur: 2.25, minSwap: 1.50, mv: 4150, daze: 240, anom: 480, energyCost: 0, energyGen: 12, decibelGen: 0, triggersPolarityDisorder: true, safety: "safe_iframe" }
  ],
  "1171": [
    { key: "bur_ex", label: "强化E·双枪混合烈焰满挂火", cat: "ex", totalDur: 1.80, minSwap: 0.55, mv: 1920, daze: 150, anom: 460, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "burnice", label: "柏妮思后台余烬", dur: 14.0 } },
    { key: "bur_ult", label: "终结技·纵火盛宴回能", cat: "ult", totalDur: 2.15, minSwap: 0.85, mv: 3650, daze: 230, anom: 450, energyCost: 0, energyGen: 35, decibelGen: 0, triggersQA: true, safety: "safe_iframe" }
  ],
  "1331": [
    { key: "viv_ex", label: "强化E·紫羽浮空蓄满异放", cat: "ex", totalDur: 1.70, minSwap: 0.45, mv: 1850, daze: 145, anom: 430, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "vivian", label: "薇薇安飞羽异放", dur: 14.0 } },
    { key: "viv_ult", label: "终结技·暮夜绽放", cat: "ult", totalDur: 2.15, minSwap: 1.30, mv: 3750, daze: 225, anom: 460, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1501": [
    { key: "ari_ex", label: "强化E·以太共鸣蓄羽异放", cat: "ex", totalDur: 1.70, minSwap: 0.45, mv: 1880, daze: 145, anom: 430, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "aria", label: "爱芮异放共鸣", dur: 14.0 } },
    { key: "ari_ult", label: "终结技·空洞回响", cat: "ult", totalDur: 2.15, minSwap: 1.30, mv: 3800, daze: 225, anom: 460, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1411": [
    { key: "yuz_ex", label: "强化E·彩糖花火染色快支", cat: "ex", totalDur: 1.65, minSwap: 0.40, mv: 1120, daze: 140, anom: 280, energyCost: 50, energyGen: 0, decibelGen: 330, safety: "safe_iframe", triggersQA: true, buffTag: { id: "yuzuha", label: "柚叶1200攻+染色", dur: 20.0 } },
    { key: "yuz_ult", label: "终结技·狸之愿全队回能", cat: "ult", totalDur: 2.05, minSwap: 1.15, mv: 2650, daze: 230, anom: 340, energyCost: 0, energyGen: 25, teamEnergyGen: 25, decibelGen: 0, safety: "safe_iframe", triggersQA: true, buffTag: { id: "yuzuha", label: "柚叶1200攻+染色", dur: 20.0 } }
  ],
  "1311": [
    { key: "ast_ex", label: "咏叹华彩·驻场和弦", cat: "ex", totalDur: 2.10, minSwap: 0.35, mv: 580, daze: 95, anom: 140, energyCost: 50, energyGen: 0, decibelGen: 320, safety: "safe_iframe", triggersQA: true, buffTag: { id: "astral", label: "嘉音1200攻+快支", dur: 20.0 } },
    { key: "ast_ult", label: "终结技·协奏强转双连携", cat: "ult", totalDur: 2.20, minSwap: 1.60, mv: 2100, daze: 220, anom: 220, energyCost: 0, energyGen: 15, decibelGen: 0, safety: "safe_iframe", triggersQA: true, buffTag: { id: "astra_chain", label: "强转连携x2", dur: 15.0 } }
  ],
  "1031": [
    { key: "nic_ex", label: "蓄力强E·朝天炮能量场", cat: "ex", totalDur: 1.65, minSwap: 0.45, mv: 920, daze: 140, anom: 260, energyCost: 60, energyGen: 0, decibelGen: 340, safety: "safe_iframe", triggersQA: true, buffTag: { id: "nicole", label: "妮可40%减防", dur: 4.2 } },
    { key: "nic_qa", label: "快支偷球·续3.5s减防", cat: "qa", totalDur: 1.15, minSwap: 0.35, mv: 540, daze: 95, anom: 175, energyCost: 0, energyGen: 10, decibelGen: 180, safety: "assist_protected", buffTag: { id: "nicole", label: "妮可40%减防", dur: 3.6 } },
    { key: "nic_ult", label: "终结技·以太黑洞", cat: "ult", totalDur: 1.95, minSwap: 1.10, mv: 2450, daze: 240, anom: 340, energyCost: 0, energyGen: 15, teamEnergyGen: 10, decibelGen: 0, safety: "safe_iframe", triggersQA: true, buffTag: { id: "nicole", label: "妮可40%减防", dur: 4.8 } }
  ],
  "1211": [
    { key: "rin_ex", label: "强化E·砸玩偶穿透快支", cat: "ex", totalDur: 1.50, minSwap: 0.42, mv: 960, daze: 135, anom: 240, energyCost: 50, energyGen: 0, decibelGen: 320, safety: "safe_iframe", triggersQA: true, buffTag: { id: "rina", label: "丽娜穿透玩偶", dur: 5.5 } },
    { key: "rin_qa", label: "快支召玩偶·续杯穿透", cat: "qa", totalDur: 1.05, minSwap: 0.32, mv: 520, daze: 90, anom: 160, energyCost: 0, energyGen: 10, decibelGen: 170, safety: "assist_protected", buffTag: { id: "rina", label: "丽娜穿透玩偶", dur: 5.5 } },
    { key: "rin_ult", label: "终结技·女王侍从回能", cat: "ult", totalDur: 2.05, minSwap: 1.15, mv: 2550, daze: 230, anom: 310, energyCost: 0, energyGen: 20, teamEnergyGen: 15, decibelGen: 0, safety: "safe_iframe", triggersQA: true, buffTag: { id: "rina", label: "丽娜穿透玩偶", dur: 5.5 } }
  ],
  "1291": [
    { key: "hug_ex", label: "强化E·决算瞬结失衡斩", cat: "ex", totalDur: 1.85, minSwap: 0.95, mv: 3850, daze: 210, anom: 200, energyCost: 45, energyGen: 0, decibelGen: 360, totalizesStun: "ex", safety: "safe_iframe" },
    { key: "hug_ult", label: "终结技·深渊镰影决算", cat: "ult", totalDur: 2.35, minSwap: 1.65, mv: 5100, daze: 270, anom: 250, energyCost: 0, energyGen: 12, decibelGen: 0, totalizesStun: "ult", safety: "safe_iframe" }
  ],
  "1321": [
    { key: "eve_gar", label: "月夜缠绕·绞索连携", cat: "chain", totalDur: 2.15, minSwap: 0.55, mv: 3450, daze: 190, anom: 190, energyCost: 0, energyGen: 10, decibelGen: 360, safety: "safe_iframe" },
    { key: "eve_ex", label: "强化E·束缚聚拢引爆", cat: "ex", totalDur: 1.40, minSwap: 0.70, mv: 1480, daze: 150, anom: 160, energyCost: 40, energyGen: 0, decibelGen: 330, safety: "safe_iframe" },
    { key: "eve_ult", label: "终结技·夜幕解放", cat: "ult", totalDur: 2.30, minSwap: 1.70, mv: 4350, daze: 250, anom: 230, energyCost: 0, energyGen: 12, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1551": [
    { key: "pyr_ex", label: "强化E·完美格挡反击", cat: "ex", totalDur: 1.75, minSwap: 0.55, mv: 2150, daze: 210, anom: 190, energyCost: 45, energyGen: 0, decibelGen: 350, safety: "safe_iframe" },
    { key: "pyr_b", label: "以太剑舞终结连段", cat: "basic", totalDur: 2.05, minSwap: 1.10, mv: 2350, daze: 165, anom: 180, energyCost: 0, energyGen: 15, decibelGen: 290, safety: "assist_protected" },
    { key: "pyr_ult", label: "终结技·凯旋归来", cat: "ult", totalDur: 2.35, minSwap: 1.50, mv: 4650, daze: 280, anom: 250, energyCost: 0, energyGen: 12, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1371": [
    { key: "yix_ex", label: "玄墨太极·凝炁强E", cat: "ex", totalDur: 1.95, minSwap: 0.55, mv: 2950, daze: 190, anom: 210, energyCost: 40, energyGen: 0, decibelGen: 360, safety: "safe_iframe" },
    { key: "yix_ult1", label: "符法终结技·青溟破", cat: "ult", totalDur: 2.25, minSwap: 1.25, mv: 4400, daze: 260, anom: 260, energyCost: 0, energyGen: 15, decibelGen: 0, safety: "safe_iframe" },
    { key: "yix_b", label: "玄墨阵眼蓄力连击", cat: "basic", totalDur: 2.00, minSwap: 1.05, mv: 2450, daze: 150, anom: 180, energyCost: 0, energyGen: 18, decibelGen: 280, safety: "assist_protected" }
  ],
  "1431": [
    { key: "ysg_ex", label: "明心境·青冥剑意归一", cat: "ex", totalDur: 2.05, minSwap: 0.50, mv: 3100, daze: 175, anom: 220, energyCost: 45, energyGen: 0, decibelGen: 360, safety: "safe_iframe" },
    { key: "ysg_b", label: "凛刃执剑四段连斩", cat: "basic", totalDur: 1.95, minSwap: 1.10, mv: 2550, daze: 145, anom: 190, energyCost: 0, energyGen: 16, decibelGen: 280, safety: "assist_protected" },
    { key: "ysg_ult", label: "终结技·天裂裁决", cat: "ult", totalDur: 2.40, minSwap: 1.55, mv: 4900, daze: 270, anom: 280, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1481": [
    { key: "dia_ex", label: "强化E·重音震击赠免费大", cat: "ex", totalDur: 1.55, minSwap: 0.45, mv: 1750, daze: 540, anom: 190, energyCost: 45, energyGen: 0, decibelGen: 350, grantsFreeUlt: true, triggersQA: true, safety: "safe_iframe", buffTag: { id: "dialyn", label: "琉音40%增伤+免费大", dur: 16.0 } },
    { key: "dia_ult", label: "终结技·轰鸣破阵", cat: "ult", totalDur: 2.15, minSwap: 1.35, mv: 3950, daze: 680, anom: 240, energyCost: 0, energyGen: 14, decibelGen: 0, grantsFreeUlt: true, safety: "safe_iframe" }
  ],
  "1161": [
    { key: "lig_ora", label: "士气爆发·欧拉连拳破韧", cat: "basic", totalDur: 1.95, minSwap: 0.65, mv: 1950, daze: 560, anom: 190, energyCost: 0, energyGen: 14, decibelGen: 310, safety: "assist_protected", buffTag: { id: "lighter", label: "莱特冰火增伤+减抗", dur: 16.0 } },
    { key: "lig_ex", label: "强化E·升龙烈拳", cat: "ex", totalDur: 1.40, minSwap: 0.48, mv: 1650, daze: 490, anom: 180, energyCost: 40, energyGen: 0, decibelGen: 330, safety: "safe_iframe", buffTag: { id: "lighter", label: "莱特冰火增伤+减抗", dur: 16.0 } }
  ],
  "1511": [
    { key: "nan_ex", label: "强化E·以太破韧极性异放", cat: "ex", totalDur: 1.65, minSwap: 0.48, mv: 1920, daze: 500, anom: 380, energyCost: 45, energyGen: 0, decibelGen: 350, triggersPolarityDisorder: true, safety: "safe_iframe", buffTag: { id: "nangong", label: "南宫羽失衡异放", dur: 16.0 } }
  ],
  "1581": [
    { key: "rem_ex", label: "强化E·流明圣咏法阵", cat: "ex", totalDur: 1.85, minSwap: 0.40, mv: 1750, daze: 130, anom: 420, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "remiel", label: "蕾米耀化法阵", dur: 14.0 } },
    { key: "rem_b", label: "普攻终结·虹终流韵(耀化)", cat: "basic", totalDur: 2.05, minSwap: 0.85, mv: 2150, daze: 140, anom: 340, energyCost: 0, energyGen: 16, decibelGen: 280, safety: "assist_protected" },
    { key: "rem_ult", label: "终结技·虚芒耀化引爆", cat: "ult", totalDur: 2.15, minSwap: 1.35, mv: 3400, daze: 210, anom: 470, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1561": [
    { key: "vel_ex", label: "强化E·风化涡流牵引", cat: "ex", totalDur: 1.75, minSwap: 0.40, mv: 1550, daze: 140, anom: 410, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "velina", label: "风化涡流领域", dur: 12.0 } },
    { key: "vel_ult", label: "终结技·暴风异放", cat: "ult", totalDur: 2.10, minSwap: 1.30, mv: 3250, daze: 210, anom: 450, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1621": [
    { key: "rox_ex", label: "强化E·安息旋风聚气", cat: "ex", totalDur: 1.70, minSwap: 0.42, mv: 1920, daze: 510, anom: 410, energyCost: 45, energyGen: 0, decibelGen: 340, triggersQA: true, safety: "safe_iframe", buffTag: { id: "roxy", label: "洛克茜旋风暴伤/撕裂拐", dur: 20.0 } },
    { key: "rox_b", label: "聚气旋风连段", cat: "basic", totalDur: 1.80, minSwap: 0.72, mv: 1750, daze: 430, anom: 280, energyCost: 0, energyGen: 15, decibelGen: 280, safety: "assist_protected" },
    { key: "rox_ult", label: "终结技·巨型风暴", cat: "ult", totalDur: 2.20, minSwap: 1.35, mv: 3950, daze: 680, anom: 420, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1641": [
    { key: "phx_ex", label: "强化E·烬羽异常暴击环", cat: "ex", totalDur: 1.70, minSwap: 0.42, mv: 1620, daze: 135, anom: 410, energyCost: 50, energyGen: 0, decibelGen: 340, safety: "safe_iframe", buffTag: { id: "phione", label: "菲欧妮异常暴击", dur: 14.0 } },
    { key: "phx_ult", label: "终结技·炽翼异放", cat: "ult", totalDur: 2.15, minSwap: 1.35, mv: 3350, daze: 205, anom: 450, energyCost: 0, energyGen: 14, decibelGen: 0, safety: "safe_iframe" }
  ],
  "1601": [
    { key: "sun_ex", label: "强化E·焚夜·长暗终焉(链齿/60%烬痕)", cat: "ex", totalDur: 1.65, minSwap: 0.48, mv: 2350, daze: 200, anom: 200, energyCost: 30, energyGen: 0, decibelGen: 360, jinmieRecordRate: 0.60, safety: "safe_iframe", buffTag: { id: "sunbringer", label: "挽昼极昼+40%暴击/20%无视防", dur: 20.0 } },
    { key: "sun_ex_flag", label: "强化E·燃灯·永昼之炬(旗令烬灭)", cat: "ex", totalDur: 1.75, minSwap: 0.55, mv: 2480, daze: 210, anom: 210, energyCost: 30, energyGen: 0, decibelGen: 380, jinmieRecordRate: 0.60, detonatesJinmie: "ex", safety: "safe_iframe", buffTag: { id: "sunbringer", label: "挽昼极昼+40%暴击/20%无视防", dur: 20.0 } },
    { key: "sun_b", label: "聚锋·执旌聚锋(攒旗令/60%烬痕)", cat: "basic", totalDur: 1.85, minSwap: 0.85, mv: 2200, daze: 185, anom: 190, energyCost: 0, energyGen: 18, decibelGen: 310, jinmieRecordRate: 0.60, triggersMaim: true, safety: "assist_protected" },
    { key: "sun_ult1", label: "一段大·此行，共赴前路(转愿核)", cat: "ult", totalDur: 2.05, minSwap: 1.30, mv: 3450, daze: 250, anom: 230, energyCost: 0, energyGen: 12, decibelGen: 0, jinmieRecordRate: 0.60, grantsWishCore: true, safety: "safe_iframe" },
    { key: "sun_ult2", label: "二段大·此愿，重塑万象(延失衡1s+烬灭)", cat: "ult", totalDur: 2.25, minSwap: 1.45, mv: 3850, daze: 180, anom: 210, energyCost: 0, energyGen: 10, decibelGen: 0, decibelCost: 0, jinmieRecordRate: 0.60, requiresWishCore: true, extendsStunSec: 1.0, detonatesJinmie: "ult", safety: "safe_iframe" }
  ],
  "1611": [
    { key: "cla_maim", label: "重击痛击·残痕毁伤引爆", cat: "basic", totalDur: 1.80, minSwap: 0.72, mv: 2650, daze: 190, anom: 180, energyCost: 0, energyGen: 16, decibelGen: 310, triggersMaim: true, maimMvFrac: 0.75, safety: "assist_protected" },
    { key: "cla_ex", label: "强化E·绯红铭印血斧斩", cat: "ex", totalDur: 1.60, minSwap: 0.50, mv: 2150, daze: 200, anom: 190, energyCost: 35, energyGen: 0, decibelGen: 350, triggersMaim: true, maimMvFrac: 0.45, safety: "safe_iframe", buffTag: { id: "claret", label: "克拉蕾绯红铭印+25%撕裂", dur: 18.0 } },
    { key: "cla_ult", label: "终结技·猩红裁决痛击", cat: "ult", totalDur: 2.25, minSwap: 1.45, mv: 4450, daze: 270, anom: 240, energyCost: 0, energyGen: 14, decibelGen: 0, triggersMaim: true, maimMvFrac: 0.50, safety: "safe_iframe" }
  ],
  "1401": [
    { key: "ali_c3", label: "三蓄重击·星芒极性强击紊乱", cat: "basic", totalDur: 1.95, minSwap: 0.65, mv: 2450, daze: 165, anom: 460, energyCost: 0, energyGen: 14, decibelGen: 320, triggersPolarityDisorder: true, safety: "safe_iframe" },
    { key: "ali_ex", label: "强化E·极光连刺攒剑仪", cat: "ex", totalDur: 1.50, minSwap: 0.48, mv: 1920, daze: 155, anom: 390, energyCost: 45, energyGen: 0, decibelGen: 340, safety: "safe_iframe" },
    { key: "ali_ult", label: "终结技·星河剑舞极性紊乱", cat: "ult", totalDur: 2.20, minSwap: 1.40, mv: 4100, daze: 235, anom: 480, energyCost: 0, energyGen: 14, decibelGen: 0, triggersPolarityDisorder: true, safety: "safe_iframe" }
  ],
  "1651": [
    { key: "kaf_ex", label: "强化E·猎场序曲电弧三连", cat: "ex", totalDur: 1.65, minSwap: 0.48, mv: 2120, daze: 150, anom: 430, energyCost: 40, energyGen: 0, decibelGen: 350, triggersPolarityDisorder: true, safety: "safe_iframe", buffTag: { id: "kafka", label: "卡芙卡猎场序曲", dur: 15.0 } },
    { key: "kaf_b", label: "蓄力普攻·无序回响极性紊乱", cat: "basic", totalDur: 1.75, minSwap: 0.72, mv: 1950, daze: 135, anom: 360, energyCost: 0, energyGen: 16, decibelGen: 290, triggersPolarityDisorder: true, safety: "safe_iframe" },
    { key: "kaf_ult", label: "终结技·悲剧终幕极性紊乱", cat: "ult", totalDur: 2.25, minSwap: 1.40, mv: 4250, daze: 240, anom: 480, energyCost: 0, energyGen: 14, decibelGen: 0, triggersPolarityDisorder: true, safety: "safe_iframe" }
  ],
  "1661": [
    { key: "rob_ex", label: "特殊技·退场协奏挂盾+防御拐", cat: "ex", totalDur: 1.35, minSwap: 0.35, mv: 960, daze: 145, anom: 180, energyCost: 40, energyGen: 0, decibelGen: 340, safety: "safe_iframe", triggersQA: true, buffTag: { id: "robin", label: "知更鸟后台协奏+1000防/20%伤", dur: 20.0 } },
    { key: "rob_ult", label: "终结技·千音协鸣回锐意", cat: "ult", totalDur: 2.05, minSwap: 1.15, mv: 2450, daze: 220, anom: 260, energyCost: 0, energyGen: 15, decibelGen: 0, safety: "safe_iframe", triggersQA: true, buffTag: { id: "robin", label: "知更鸟强化咏叹+1000防/20%伤", dur: 20.0 } }
  ],
  "1281": [
    { key: "pip_spin", label: "强化E·引擎转圈接下砸", cat: "ex", totalDur: 2.75, minSwap: 2.15, mv: 2450, daze: 170, anom: 460, energyCost: 50, energyGen: 0, decibelGen: 350, safety: "unsafe_exposed" }
  ],
  "1061": [
    { key: "cor_saw", label: "强化E·持续电锯切割爆炸", cat: "ex", totalDur: 2.85, minSwap: 2.25, mv: 2750, daze: 185, anom: 190, energyCost: 50, energyGen: 0, decibelGen: 350, safety: "unsafe_exposed" }
  ]
};

const MOVE_POOL_CACHE = new Map<string, { list: any[]; byKey: Map<string, any> }>();

function getOrBuildMovePoolEntry(ch: any, mLevel = 0, skillLv = 12): { list: any[]; byKey: Map<string, any> } {
  const mKey = ch.id === "1211" ? (mLevel >= 1 ? 1 : 0) : 0;
  const effSkillLv = Math.min(16, Math.max(1, Math.round((Number(skillLv) || 12) + (mLevel >= 5 ? 4 : mLevel >= 3 ? 2 : 0))));
  const cacheKey = `${ch.id}|${ch.n}|${ch.wt}|${mKey}|${effSkillLv}|${ch.prof?.has_ether_veil ? 1 : 0}`;
  const hit = !ch.customSwapProfile ? MOVE_POOL_CACHE.get(cacheKey) : undefined;
  if (hit) return hit;

  const sp = getCharSwapProfile(ch);
  const rinaDur = mLevel >= 1 ? 11.0 : 5.5;
  const dbSum = summarizeAvatarDbSkills(ch.id, effSkillLv);
  const fallbackLvRatio = 1 + 0.048 * (effSkillLv - 12);
  const getCatRatio = (cat: string): number => {
    if (effSkillLv === 12) return 1;
    const bucket =
      cat === "ex" || cat === "qa"
        ? dbSum?.ex
        : cat === "basic"
        ? dbSum?.basic
        : cat === "dash"
        ? dbSum?.parry
        : cat === "chain"
        ? dbSum?.chain
        : cat === "ult"
        ? dbSum?.ult
        : null;
    return bucket && bucket.ratioToLv12 > 0 ? bucket.ratioToLv12 : fallbackLvRatio;
  };

  const rawSpecific = SPECIFIC_CHAR_MOVES[ch.id] || [];
  const specific = rawSpecific.map((mv: any) => {
    let out = mv;
    if (ch.id === "1211" && mv.buffTag?.id === "rina") {
      out = { ...out, buffTag: { ...out.buffTag, dur: rinaDur, label: mLevel >= 1 ? "丽娜1影11s穿透" : "丽娜0影5.5s穿透" } };
    }
    if (effSkillLv !== 12) {
      const ratio = getCatRatio(out.cat);
      out = {
        ...out,
        mv: Math.round((Number(out.mv) || 0) * ratio),
        daze: Math.round((Number(out.daze) || 0) * (1 + (ratio - 1) * 0.65))
      };
    }
    return out;
  });

  const commit = sp.commitSec || 1.25;
  const isChan = sp.archetype === "channeled_lock";
  const isStun = ch.wt === "Stun";
  const isAnom = ch.wt === "Anomaly";
  const hasVeil = !!ch.prof?.has_ether_veil;
  const dbBacked = Boolean(dbSum);
  const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  const generic = [
    {
      key: "gen_ex",
      label: `${ch.n}·强化特殊技`,
      cat: "ex",
      totalDur: isChan ? 2.65 : Math.max(1.30, commit + 0.45),
      minSwap: isChan ? 2.10 : 0.48,
      mv: dbSum && dbSum.ex.mv > 0 ? Math.round(clampNum(dbSum.ex.mv, 450, 3600)) : (isChan ? 2350 : 1850),
      daze:
        dbSum && dbSum.ex.daze > 0
          ? Math.round(isStun ? clampNum(dbSum.ex.daze * 0.78, 360, 680) : clampNum(dbSum.ex.daze * 0.30, 120, 260))
          : (isStun ? 480 : 165),
      anom:
        dbSum && dbSum.ex.anom > 0
          ? Math.round(clampNum(dbSum.ex.anom * (isAnom ? 0.90 : 0.65), 100, 540))
          : (isAnom ? 390 : 165),
      energyCost: isStun ? 45 : 50,
      energyGen: dbSum && dbSum.ex.energyGen > 0 ? Math.round(dbSum.ex.energyGen * 10) / 10 : 0,
      decibelGen:
        dbSum && dbSum.ex.decibelGen > 0 ? Math.round(clampNum(dbSum.ex.decibelGen * 2.35, 240, 420)) : 340,
      dbBacked,
      safety: isChan ? "unsafe_exposed" : "safe_iframe",
      triggersQA: (sp.qaOut || 0) >= 0.75,
      buffTag:
        ch.id === "1211"
          ? { id: "rina", label: mLevel >= 1 ? "丽娜1影11s穿透" : "丽娜0影5.5s穿透", dur: rinaDur }
          : hasVeil
          ? { id: "ether_veil", label: `${ch.n}·以太帷幕`, dur: 18.0 }
          : ch.wt === "Support" || ch.wt === "Defense"
          ? { id: `sup_${ch.id}`, label: `${ch.n}增益`, dur: 15.0 }
          : null
    },
    {
      key: "gen_basic",
      label: `${ch.n}·主力普攻/蓄力段`,
      cat: "basic",
      totalDur: Math.max(1.55, commit + 0.65),
      minSwap: isChan ? 1.80 : Math.max(0.55, 1.85 - commit * 0.65),
      mv: dbSum && dbSum.basic.mv > 0 ? Math.round(clampNum(dbSum.basic.mv, 600, 4200)) : 2100,
      daze:
        dbSum && dbSum.basic.daze > 0
          ? Math.round(isStun ? clampNum(dbSum.basic.daze * 0.68, 300, 560) : clampNum(dbSum.basic.daze * 0.24, 100, 220))
          : (isStun ? 410 : 140),
      anom:
        dbSum && dbSum.basic.anom > 0
          ? Math.round(clampNum(dbSum.basic.anom * (isAnom ? 0.85 : 0.62), 90, 480))
          : (isAnom ? 310 : 140),
      energyCost: 0,
      energyGen:
        dbSum && dbSum.basic.energyGen > 0
          ? Math.round(clampNum(dbSum.basic.energyGen * 1.25, 10, 22) * 10) / 10
          : 15,
      decibelGen:
        dbSum && dbSum.basic.decibelGen > 0 ? Math.round(clampNum(dbSum.basic.decibelGen * 2.35, 210, 340)) : 270,
      dbBacked,
      safety: sp.safety || "assist_protected"
    },
    {
      key: "gen_qa",
      label: `${ch.n}·快速支援入场`,
      cat: "qa",
      totalDur: 1.05,
      minSwap: 0.35,
      mv: dbSum && dbSum.parry.mv > 0 ? Math.round(clampNum(dbSum.parry.mv * 0.72, 420, 1400)) : 720,
      daze:
        dbSum && dbSum.parry.daze > 0
          ? Math.round(clampNum(dbSum.parry.daze * (isStun ? 0.30 : 0.18), 90, 280))
          : (isStun ? 210 : 110),
      anom:
        dbSum && dbSum.parry.anom > 0
          ? Math.round(clampNum(dbSum.parry.anom * 0.55, 90, 280))
          : (isAnom ? 220 : 140),
      energyCost: 0,
      energyGen: 10,
      decibelGen:
        dbSum && dbSum.parry.decibelGen > 0 ? Math.round(clampNum(dbSum.parry.decibelGen * 1.7, 150, 250)) : 185,
      dbBacked,
      safety: "assist_protected"
    },
    {
      key: "gen_parry",
      label: `${ch.n}·闪A振刀双反`,
      cat: "dash",
      totalDur: 1.35,
      minSwap: 0.42,
      mv: dbSum && dbSum.parry.mv > 0 ? Math.round(clampNum(dbSum.parry.mv, 500, 2600)) : 1380,
      daze:
        dbSum && dbSum.parry.daze > 0
          ? Math.round(clampNum(dbSum.parry.daze * (isStun ? 0.62 : 0.44), isStun ? 460 : 300, 720))
          : (isStun ? 540 : 360),
      anom: dbSum && dbSum.parry.anom > 0 ? Math.round(clampNum(dbSum.parry.anom * 0.75, 110, 400)) : 165,
      energyCost: 0,
      energyGen: dbSum && dbSum.parry.energyGen > 0 ? Math.round(clampNum(dbSum.parry.energyGen * 1.5, 8, 16) * 10) / 10 : 10,
      decibelGen:
        dbSum && dbSum.parry.decibelGen > 0 ? Math.round(clampNum(dbSum.parry.decibelGen * 2.35, 220, 360)) : 290,
      dbBacked,
      safety: "assist_protected"
    },
    {
      key: "gen_chain",
      label: `${ch.n}·失衡连携技`,
      cat: "chain",
      totalDur: 1.55,
      minSwap: 0.95,
      mv: dbSum && dbSum.chain.mv > 0 ? Math.round(clampNum(dbSum.chain.mv, 900, 3600)) : 2450,
      daze: dbSum && dbSum.chain.daze > 0 ? Math.round(clampNum(dbSum.chain.daze * 0.70, 80, 320)) : 120,
      anom: dbSum && dbSum.chain.anom > 0 ? Math.round(clampNum(dbSum.chain.anom * 0.85, 140, 480)) : (isAnom ? 280 : 210),
      energyCost: 0,
      energyGen: 10,
      decibelGen:
        dbSum && dbSum.chain.decibelGen > 0 ? Math.round(clampNum(dbSum.chain.decibelGen * 1.45, 280, 420)) : 360,
      dbBacked,
      safety: "safe_iframe",
      buffTag:
        ch.id === "1031"
          ? { id: "nicole", label: "妮可连携减防", dur: 4.0 }
          : ch.id === "1211"
          ? { id: "rina", label: "丽娜连携玩偶", dur: rinaDur }
          : null
    },
    {
      key: "gen_heavy",
      label: `${ch.n}·手动取消重击点连携`,
      cat: "ex",
      totalDur: Math.max(0.65, sp.heavySpeed || 0.78),
      minSwap: Math.max(0.45, (sp.heavySpeed || 0.78) * 0.75),
      mv: 620,
      daze: 90,
      anom: 120,
      energyCost: 0,
      energyGen: 5,
      decibelGen: 120,
      safety: "safe_iframe",
      buffTag:
        ch.id === "1031"
          ? { id: "nicole", label: "妮可偷球减防", dur: 3.8 }
          : ch.id === "1211"
          ? { id: "rina", label: "丽娜召玩偶穿透", dur: rinaDur }
          : null
    },
    {
      key: "gen_ult",
      label: `${ch.n}·终结技爆发`,
      cat: "ult",
      totalDur: 2.25,
      minSwap: 1.55,
      mv: dbSum && dbSum.ult.mv > 0 ? Math.round(clampNum(dbSum.ult.mv, 1800, 6000)) : 4250,
      daze:
        dbSum && dbSum.ult.daze > 0
          ? Math.round(isStun ? clampNum(dbSum.ult.daze * 0.48, 520, 820) : clampNum(dbSum.ult.daze * 0.65, 160, 360))
          : (isStun ? 660 : 260),
      anom:
        dbSum && dbSum.ult.anom > 0
          ? Math.round(clampNum(dbSum.ult.anom * (isAnom ? 0.65 : 0.85), 140, 620))
          : (isAnom ? 440 : 220),
      energyCost: 0,
      energyGen: 14,
      decibelGen: 0,
      dbBacked,
      safety: "safe_iframe"
    }
  ];

  const byKey = new Map<string, any>();
  for (let i = 0; i < specific.length; i++) {
    if (!byKey.has(specific[i].key)) byKey.set(specific[i].key, specific[i]);
  }
  for (let i = 0; i < generic.length; i++) {
    if (!byKey.has(generic[i].key)) byKey.set(generic[i].key, generic[i]);
  }
  const entry = { list: [...byKey.values()], byKey };
  if (!ch.customSwapProfile && MOVE_POOL_CACHE.size < 256) {
    MOVE_POOL_CACHE.set(cacheKey, entry);
  }
  return entry;
}

export function getMovePoolForChar(ch: any, mLevel = 0, skillLv = 12) {
  return getOrBuildMovePoolEntry(ch, mLevel, skillLv).list;
}

export function calcSwapSecForMove(move: any, swapCfg: any) {
  const overlap = swapCfg?.commitOverlap ?? 0.74;
  const protectChan = swapCfg?.protectChanneled !== false;
  if (move.safety === "unsafe_exposed" && swapCfg?.safetyPolicy === "safe_only") {
    return Number((move.totalDur * 0.94).toFixed(2));
  }
  const minSafe = protectChan ? move.minSwap : Math.min(move.minSwap, move.totalDur * 0.45);
  const s = move.totalDur - (move.totalDur - minSafe) * overlap;
  return Number(Math.max(0.25, Math.min(move.totalDur, s)).toFixed(2));
}

/**
 * Generates an archetype-aware ZZZ multi-track rotation timeline from the current 1~3 agents + swapCfg:
 * - 0-Stunner Dual/Triple Anomaly Disorder Weave (respecting 3.0s Disorder ICD!)
 * - Hormone Punk 4pc off-field discipline (avoids burning 10s buff in early out-of-stun)
 * - Short-buff refresh steals (Nicole 3.5s / Rina M0 5.5s) right before Main Carry Ultimate
 * - Hugo Totalize rapid Stun finisher
 */
export function generateSmartTimeline(activeMembers: any[], swapCfg: any, env: any = {}) {
  if (!activeMembers || activeMembers.length === 0) return [];
  const sc = swapCfg || makeDefaultSwapConfig("standard");
  const blocks: any[] = [];
  let cursor = 0.0;
  let uid = 1;

  const pushBlock = (mIdx: number, move: any, customPhase = "out") => {
    const m = activeMembers[mIdx];
    const swapDur = calcSwapSecForMove(move, sc);
    const blk = {
      id: `blk_${uid++}`,
      moveKey: move.key,
      slotIdx: m.slotIdx,
      memberIdx: mIdx,
      cid: m.ch.id,
      charName: m.ch.n,
      label: move.label,
      cat: move.cat,
      phase: customPhase,
      startSec: Number(cursor.toFixed(2)),
      totalDur: Number(move.totalDur.toFixed(2)),
      minSwap: Number(move.minSwap.toFixed(2)),
      swapDur,
      mv: move.mv,
      daze: move.daze,
      anom: move.anom,
      energyCost: move.energyCost ?? (move.cat === "ex" ? 50 : 0),
      energyGen: move.energyGen ?? (move.cat === "basic" ? 15 : 8),
      teamEnergyGen: move.teamEnergyGen ?? 0,
      decibelGen: move.decibelGen ?? (move.cat === "ult" ? 0 : 280),
      decibelCost: move.decibelCost,
      triggersQA: !!move.triggersQA,
      triggersPolarityDisorder: !!move.triggersPolarityDisorder,
      grantsFreeUlt: !!move.grantsFreeUlt,
      totalizesStun: move.totalizesStun || null,
      jinmieRecordRate: move.jinmieRecordRate ?? 0,
      triggersMaim: !!move.triggersMaim,
      maimMvFrac: move.maimMvFrac ?? 0,
      grantsWishCore: !!move.grantsWishCore,
      requiresWishCore: !!move.requiresWishCore,
      extendsStunSec: move.extendsStunSec ?? 0,
      detonatesJinmie: move.detonatesJinmie || null,
      safety: move.safety,
      buffTag: move.buffTag ? { ...move.buffTag } : null
    };
    blocks.push(blk);
    cursor = Number((cursor + swapDur).toFixed(2));
    return blk;
  };

  const pools = activeMembers.map((m) =>
    getMovePoolForChar(m.ch, m.m ?? m.cfg?.m ?? 0, m.cfg?.skillLv ?? 12)
  );
  const pick = (mIdx: number, catPref: string) => {
    const pool = pools[mIdx];
    return pool.find((x: any) => x.cat === catPref) || pool[0];
  };
  const pickKey = (mIdx: number, key: string, fallbackCat: string) => {
    const pool = pools[mIdx];
    return pool.find((x: any) => x.key === key) || pick(mIdx, fallbackCat);
  };

  const n = activeMembers.length;
  if (n === 1) {
    pushBlock(0, pick(0, "ex"), "out");
    pushBlock(0, pick(0, "basic"), "out");
    pushBlock(0, pick(0, "ex"), "stun");
    if (activeMembers[0].ch.id === "1601") {
      pushBlock(0, pickKey(0, "sun_ult1", "ult"), "stun");
      pushBlock(0, pickKey(0, "sun_ult2", "ult"), "stun");
    } else {
      pushBlock(0, pick(0, "ult"), "stun");
    }
    pushBlock(0, pick(0, "basic"), "stun");
    return blocks;
  }

  const stunIdx = activeMembers.findIndex((m) => m.ch.wt === "Stun");
  const anomCount = activeMembers.filter((m) => m.ch.wt === "Anomaly").length;
  const carryFourPc = activeMembers[0]?.cfg?.fourPc || activeMembers[0]?.ch?.def4pc;
  const holdCarryForHormone = carryFourPc === "激素" && stunIdx >= 0;

  const CORE_CYCLE_ULT_CIDS = new Set(["1311", "1481", "1411", "1171", "1031", "1211", "1601", "1611"]);
  const shouldCastPartnerUlt = (m: any): boolean => {
    if (!m?.ch) return false;
    if (CORE_CYCLE_ULT_CIDS.has(m.ch.id)) return true;
    return m.ch.wt === "Anomaly" || m.ch.wt === "Attack" || m.ch.wt === "Rupture" || m.ch.wt === "Armorer";
  };

  // ARCHETYPE 1: 0-Stunner Dual/Triple Anomaly Disorder Weave (2 clean Disorder waves respecting 3.0s ICD)
  if (stunIdx < 0 && anomCount >= 2) {
    const supIdx = n >= 3 ? 2 : 1;
    const subAnomIdx = 1;
    // Wave 1 (0s~5.5s): Support Aura EX -> Sub-Anomaly EX + Basic (builds Underlay Anomaly #1)
    if (n >= 3) pushBlock(supIdx, pick(supIdx, "ex"), "out");
    pushBlock(subAnomIdx, pick(subAnomIdx, "ex"), "out");
    pushBlock(subAnomIdx, pick(subAnomIdx, "basic"), "out");

    // Main Anomaly enters via QA -> EX + Basic combo (detonates Disorder #1 after >= 3.0s gap!)
    pushBlock(0, pick(0, "ex"), "out");
    if (activeMembers[0].ch.id === "1091") {
      pushBlock(0, pickKey(0, "miy_b5", "basic"), "out");
      pushBlock(0, pickKey(0, "miy_c3", "basic"), "out");
    } else {
      pushBlock(0, pick(0, "basic"), "out");
      pushBlock(0, pick(0, "basic"), "out");
    }

    // Wave 2 (5.5s~11.0s): Support Refresh/Ult + Sub-Anomaly Ult + EX + Basic (builds Underlay Anomaly #2)
    if (n >= 3) {
      pushBlock(
        supIdx,
        shouldCastPartnerUlt(activeMembers[supIdx]) ? pick(supIdx, "ult") : pick(supIdx, "ex"),
        "out"
      );
    }
    pushBlock(subAnomIdx, pick(subAnomIdx, "ult"), "out");
    pushBlock(subAnomIdx, pick(subAnomIdx, "ex"), "out");
    pushBlock(subAnomIdx, pick(subAnomIdx, "basic"), "out");

    // Wave 3 (11.0s~17.0s): Main Anomaly Burst Window (Short-buff steal + EX + Ult + Finisher -> Disorder #2!)
    pushBlock(0, pick(0, "ex"), "stun");
    const nicIdx = activeMembers.findIndex((m) => m.ch.id === "1031");
    const rinIdx = activeMembers.findIndex((m) => m.ch.id === "1211");
    if (nicIdx >= 0 && (sc.buffWeave ?? 0.9) >= 0.75) pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "qa"), "stun");
    else if (rinIdx >= 0 && (activeMembers[rinIdx].m ?? 0) === 0) pushBlock(rinIdx, pickKey(rinIdx, "rin_qa", "qa"), "stun");

    pushBlock(0, pick(0, "ult"), "stun");
    if (activeMembers[0].ch.id === "1091") {
      pushBlock(0, pickKey(0, "miy_c3", "basic"), "stun");
    } else {
      pushBlock(0, pick(0, "basic"), "stun");
    }
    return blocks;
  }

  // ARCHETYPE 2: Stun / Wheelchair / Attack / Rupture / Armorer Rotation
  const nicIdx = activeMembers.findIndex((m) => m.ch.id === "1031");
  const rinIdx = activeMembers.findIndex((m) => m.ch.id === "1211");
  const astraIdx = activeMembers.findIndex((m) => m.ch.id === "1311");

  // Phase 1: Opening Support/Defense Aura (Stunners save EX for Phase 2 Daze burst so Stun pops right into Chain #1!)
  for (let i = n - 1; i >= 1; i--) {
    if (activeMembers[i].ch.wt !== "Stun") {
      pushBlock(i, pick(i, "ex"), "out");
    }
  }
  if (!holdCarryForHormone) {
    if (activeMembers[0].ch.id !== "1291") {
      pushBlock(0, pick(0, "ex"), "out");
    }
    pushBlock(0, pick(0, "basic"), "out");
  } else if (stunIdx >= 0) {
    // Keep Hormone Punk 4pc carry off-field until Stun so 10s +25% ATK covers 100% of Stun burst!
    pushBlock(stunIdx, pick(stunIdx, "basic"), "out");
  }

  // Phase 2: Parry + Stun Daze Buildup (or Wheelchair mid-cycle Ult/Skirmish)
  const parryActor = stunIdx >= 0 ? stunIdx : n >= 2 ? 1 : 0;
  if ((sc.parryCount || 0) >= 1.5 && activeMembers[parryActor].ch.defAssist) {
    pushBlock(parryActor, pickKey(parryActor, "gen_parry", "dash"), "out");
    if ((sc.parryCount || 0) >= 3.0) {
      pushBlock(parryActor, pickKey(parryActor, "gen_parry", "dash"), "out");
    }
  }
  let phase2UltIdx = -1;
  if (stunIdx >= 0) {
    pushBlock(stunIdx, pick(stunIdx, "ex"), "out");
    pushBlock(stunIdx, pick(stunIdx, "basic"), "out");
    const secondStunIdx = activeMembers.findIndex((m, idx) => idx !== stunIdx && m.ch.wt === "Stun");
    if (secondStunIdx >= 0) {
      pushBlock(secondStunIdx, pick(secondStunIdx, "ex"), "out");
      pushBlock(secondStunIdx, pick(secondStunIdx, "basic"), "out");
    } else if ((sc.parryCount || 0) < 3.0) {
      // Single-stunner squads finish daze bar cleanly right before Phase 3 Chain #1
      pushBlock(stunIdx, pick(stunIdx, "basic"), "out");
    }
  } else if (!holdCarryForHormone) {
    pushBlock(0, pick(0, "basic"), "out");
    if (nicIdx >= 0) {
      pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "qa"), "out");
    } else if (n >= 2 && activeMembers[1].ch.id !== "1311" && shouldCastPartnerUlt(activeMembers[1])) {
      pushBlock(1, pick(1, "ult"), "out");
      phase2UltIdx = 1;
    } else if (n >= 2 && activeMembers[1].ch.id !== "1311") {
      pushBlock(1, pick(1, "ex"), "out");
    }
  }

  // Phase 3: Stun Chain Sequence (Stunner Boss-Stun 1~3x Chain vs 0-Stunner Astra Chord Chain)
  const chainMove0 =
    pools[0].find((x: any) => x.cat === "chain") ||
    pools[0].find((x: any) => x.key === "gen_chain") ||
    pick(0, "ex");
  // Prefer Nicole / Rina over immobile singing Astra for heavy-attack Chain cancel!
  const suppIdx =
    nicIdx > 0
      ? nicIdx
      : rinIdx > 0
      ? rinIdx
      : activeMembers.findIndex((m, idx) => idx !== 0 && m.ch.id !== "1311" && (m.ch.wt === "Support" || m.ch.wt === "Defense")) !== -1
      ? activeMembers.findIndex((m, idx) => idx !== 0 && m.ch.id !== "1311" && (m.ch.wt === "Support" || m.ch.wt === "Defense"))
      : 1;

  const cTech = sc.chainTech === "auto" ? "double_carry" : sc.chainTech;
  if (stunIdx < 0 && astraIdx >= 0) {
    // 0-Stunner Astra Wheelchair: Astra Ult triggers forced Carry Chain(s) without Boss Stun!
    pushBlock(astraIdx, pick(astraIdx, "ult"), "stun");
    pushBlock(0, { ...chainMove0, label: `${activeMembers[0].ch.n}·嘉音强转连携#1` }, "stun");
    if (cTech === "double_carry" || cTech === "triple_carry") {
      if (nicIdx > 0) pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "qa"), "stun");
      pushBlock(0, { ...chainMove0, label: `${activeMembers[0].ch.n}·嘉音强转连携#2` }, "stun");
    }
  } else {
    pushBlock(0, { ...chainMove0, label: `${activeMembers[0].ch.n}·连携技#1` }, "stun");
    if (cTech === "triple_std") {
      for (let i = 1; i < n; i++) {
        pushBlock(i, pickKey(i, "gen_chain", "chain"), "stun");
      }
    } else if (cTech === "double_carry" || cTech === "triple_carry") {
      pushBlock(suppIdx, pickKey(suppIdx, "gen_heavy", "ex"), "stun");
      pushBlock(0, { ...chainMove0, label: `${activeMembers[0].ch.n}·双连携#2` }, "stun");
      if (cTech === "triple_carry" && stunIdx >= 0) {
        if (astraIdx >= 0) pushBlock(astraIdx, pick(astraIdx, "ult"), "stun");
        pushBlock(0, { ...chainMove0, label: `${activeMembers[0].ch.n}·强转三连携#3` }, "stun");
      }
    }
  }

  // Phase 4: Stun Burst Window + Short-Buff Refresh Steal + Hugo Totalize / Sunbringer Dual-Ult Order
  if (activeMembers[0].ch.id === "1291") {
    // Hugo (1291): Refresh short buffs FIRST, cast Ult (M2 triggers Totalize without ending stun), then finish Stun with Totalize EX!
    if (nicIdx >= 0) pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "qa"), "stun");
    pushBlock(0, pickKey(0, "hug_ult", "ult"), "stun");
    pushBlock(0, pickKey(0, "hug_ex", "ex"), "stun");
    return blocks;
  }

  if (stunIdx >= 0 && activeMembers[stunIdx].ch.id === "1481") {
    // Dialyn Ult in Stun grants huge daze/team value + Free Ult token
    pushBlock(stunIdx, pick(stunIdx, "ult"), "stun");
  } else if (
    n >= 3 &&
    suppIdx !== phase2UltIdx &&
    !(stunIdx < 0 && astraIdx >= 0 && suppIdx === astraIdx) &&
    !(cTech === "triple_carry" && stunIdx >= 0 && activeMembers[suppIdx].ch.id === "1311")
  ) {
    if (shouldCastPartnerUlt(activeMembers[suppIdx])) {
      pushBlock(suppIdx, pick(suppIdx, "ult"), "stun");
    } else {
      pushBlock(suppIdx, pick(suppIdx, "ex"), "stun");
    }
  } else if (astraIdx > 0 && stunIdx >= 0 && cTech !== "triple_carry" && astraIdx !== phase2UltIdx) {
    pushBlock(astraIdx, pick(astraIdx, "ult"), "stun");
  } else if (n >= 3 && phase2UltIdx >= 0) {
    const altIdx = activeMembers.findIndex(
      (m, idx) => idx > 0 && idx !== phase2UltIdx && !(stunIdx < 0 && idx === astraIdx)
    );
    if (altIdx > 0) {
      pushBlock(
        altIdx,
        shouldCastPartnerUlt(activeMembers[altIdx]) ? pick(altIdx, "ult") : pick(altIdx, "ex"),
        "stun"
      );
    }
  }

  const sunIdx = activeMembers.findIndex((m) => m.ch.id === "1601");
  const claretIdx = activeMembers.findIndex((m) => m.ch.id === "1611");

  if (activeMembers[0].ch.id === "1601") {
    // Sunbringer (1601): EX (60% Jinhen) -> [dual-Armorer Claret Maim 40% Jinhen] -> 1st Ult (grants Wish Core + 60% Jinhen) -> 2nd Ult (0 Decibel, +1.0s Stun Ext, Jinmie detonation!) -> Basic
    pushBlock(0, pickKey(0, "sun_ex", "ex"), "stun");
    if (claretIdx > 0) {
      pushBlock(claretIdx, pickKey(claretIdx, "cla_maim", "basic"), "stun");
      pushBlock(claretIdx, pickKey(claretIdx, "cla_ult", "ult"), "stun");
    } else if (nicIdx >= 0 && !(n >= 3 && suppIdx === nicIdx) && (sc.buffWeave ?? 0.9) >= 0.78) {
      pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "ex"), "stun");
    } else if (rinIdx >= 0 && (activeMembers[rinIdx].m ?? 0) === 0 && (sc.buffWeave ?? 0.9) >= 0.78) {
      pushBlock(rinIdx, pickKey(rinIdx, "rin_qa", "ex"), "stun");
    }
    pushBlock(0, pickKey(0, "sun_ult1", "ult"), "stun");
    pushBlock(0, pickKey(0, "sun_ult2", "ult"), "stun");
    pushBlock(0, pickKey(0, "sun_b", "basic"), "stun");
    return blocks;
  }

  if (activeMembers[0].ch.id === "1611" && sunIdx > 0) {
    // Claret Carry + Sunbringer Sub-Armorer: Claret feeds Maim (40% into Jinhen), then Sunbringer detonates Jinmie via 1st + 2nd Ult!
    pushBlock(0, pickKey(0, "cla_ex", "ex"), "stun");
    pushBlock(0, pickKey(0, "cla_maim", "basic"), "stun");
    pushBlock(0, pickKey(0, "cla_ult", "ult"), "stun");
    pushBlock(sunIdx, pickKey(sunIdx, "sun_ult1", "ult"), "stun");
    pushBlock(sunIdx, pickKey(sunIdx, "sun_ult2", "ult"), "stun");
    pushBlock(0, pickKey(0, "cla_maim", "basic"), "stun");
    return blocks;
  }

  pushBlock(0, pick(0, "ex"), "stun");
  if (nicIdx >= 0 && !(n >= 3 && suppIdx === nicIdx) && (sc.buffWeave ?? 0.9) >= 0.78) {
    pushBlock(nicIdx, pickKey(nicIdx, "nic_qa", "ex"), "stun");
  } else if (rinIdx >= 0 && (activeMembers[rinIdx].m ?? 0) === 0 && (sc.buffWeave ?? 0.9) >= 0.78) {
    pushBlock(rinIdx, pickKey(rinIdx, "rin_qa", "ex"), "stun");
  } else if (n >= 3 && activeMembers[1].ch.wt === "Anomaly") {
    pushBlock(1, pick(1, "ult"), "stun");
  }
  pushBlock(0, pick(0, "ult"), "stun");
  pushBlock(0, pick(0, "basic"), "stun");
  pushBlock(0, pick(0, "basic"), "stun");

  return blocks;
}

// ============================================================================
// Pure 2-Cycle Periodic Event-Driven Sweep-Line Combat Physics State Machine
// ============================================================================
// Tracks simultaneously across Cycle 0 (warm-up) -> periodic wrap -> Cycle 1 (measurement):
// 1. Per-Agent Resource Pool (0~120):
//    - Attack/Anomaly/Stun/Support/Defense: Energy (ER%-scaled passive + active hit gen)
//    - Rupture: Adrenaline (2.0/s passive, 100% ER%-immune!)
//    - Armorer: Sharpness (1.2/s base + hit/Maim gen, 100% ER%-immune!)
// 2. Per-Agent Independent Decibels (0~3000/4000): active gen + 50%/52.5% companion share
//    + parry/stun/disorder + Dialyn free Ult + Sunbringer Wish Core 0-decibel 2nd Ult
// 3. Boss Daze Gauge (Elemental RES scaled via calcDazeResMult) & Real-time Stun Countdown
//    (1.0s critical entry pause + 1.0s non-stacking Chain Attack pause + Hugo Totalize M0/M2 + Sunbringer +1.0s)
// 4. Multi-Element Anomaly Gauges (Buildup RES via calcBuildupResMult + Anomaly Tax +2%/proc),
//    Frost 20s / Wind 30s Vortex / Lumiflux Refringe, Authentic t_rem Disorder, 3.0s ICD & Polarity Disorder
// 5. Sunbringer 「烬痕 → 烬灭」 Recording Pool (M6 80% Ult-only Embermark, not full pool)
// 6. Exact Analytical Buff Coverage Integration (honoring hitDelay for Nicole/Rina, Hormone Punk 10s/20s CD,
//    Astral Voice 1~3 stacks, Proto Punk 10s, Swing Jazz 12s, Moonlight 25s, Frostbite +10% CD)
// ============================================================================

const REF_MV_CACHE = new Map<string, Record<string, number>>();
const REF_MV_CACHE_MAX = 128;

function getCachedRefMvByCid(activeMembers: any[], env: any): Record<string, number> {
  const key =
    activeMembers.map((m) => `${m.ch.id}:${m.m ?? m.cfg?.m ?? 0}:${m.cfg?.skillLv ?? 12}`).join(",") +
    `|${Number(env?.dazeThreshold) || 4200}`;
  const hit = REF_MV_CACHE.get(key);
  if (hit) return hit;

  const refMembersNeutral = activeMembers.map((m) => ({
    ...m,
    cfg: { ...(m.cfg || {}), fourPc: "啄木" }
  }));
  const refStdBlocks = generateSmartTimeline(refMembersNeutral, makeDefaultSwapConfig("standard"), env);
  const refMvByCid: Record<string, number> = {};
  for (let i = 0; i < refStdBlocks.length; i++) {
    const rb = refStdBlocks[i];
    const mvNum = Number(rb.mv);
    const safeMv = rb.mv !== undefined && rb.mv !== null && Number.isFinite(mvNum) ? Math.max(0, mvNum) : 1000;
    refMvByCid[rb.cid] = (refMvByCid[rb.cid] || 0) + safeMv;
  }
  if (REF_MV_CACHE.size >= REF_MV_CACHE_MAX) {
    const firstKey = REF_MV_CACHE.keys().next().value;
    if (firstKey !== undefined) REF_MV_CACHE.delete(firstKey);
  }
  REF_MV_CACHE.set(key, refMvByCid);
  return refMvByCid;
}

function numOrFallback(val: any, fallback: number): number {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function analyzeTimeline(blocks: any[], activeMembers: any[], env: any = {}, bangboo: any = null) {
  const makeEmptyResult = () => ({
    active: false, blockCount: 0, seqCycleSec: 0, cycleSec: 0, savedSec: 0, overlapPct: 0,
    safeSwaps: 0, exposedSwaps: 0, exposedSec: 0, stunStartSec: 0, stunEndSec: 0,
    outStunSec: 0, inStunSec: 0, nicoleCov: null, rinaCov: null, hormoneCov: null,
    protoCov: null, swingCov: null, moonlightCov: null, astralStacksAvg: null,
    nicoleCovByCid: {}, rinaCovByCid: {}, hormoneCovByCid: {}, frostbiteCovByCid: {}, windContamCovByCid: {},
    totalQA: 0, parryCount: 0, chainCountCarry: 1, truncLoss: [], buffWindows: [],
    sharesByCid: {}, stunShareByCid: {}, slotWeightMult: [],
    agentTelemetry: [], dazeCurve: [], anomEvents: [], disorderEvents: [],
    disorderCount: 0, polarityDisorderCount: 0, disorderAvgMv: null, disorderAvgRemSec: null, disorderIcdHits: 0,
    vortexEvents: [], vortexCount: 0, vortexAvgMv: null,
    refringeEvents: [], refringeCount: 0, voidflareCount: 0,
    luminizeEvents: [], luminizeCount: 0,
    settlementEvents: [], hugoTotalizeRemSec: null, hugoTotalizeMvPct: null, jinmieTotalMv: 0,
    autoStunTriggered: false, dazeFillRatio: 0, resourceScaleByCid: {}, tlDiagnostics: [],
    annotatedBlocks: [], blockTelemetryById: {}
  });

  if (!blocks || blocks.length === 0 || !activeMembers || activeMembers.length === 0) {
    return makeEmptyResult();
  }

  const activeCidSet = new Set(activeMembers.map((m) => m?.ch?.id).filter(Boolean));
  const validRawBlocks = blocks.filter((raw) => raw && activeCidSet.has(raw.cid));
  if (validRawBlocks.length === 0) {
    return makeEmptyResult();
  }

  const tlDiagnostics: string[] = [];
  const hasJuFufu = activeMembers.some((m) => m.ch.id === "1391");
  const isDpsRole = (wt: string) => wt === "Attack" || wt === "Anomaly" || wt === "Rupture" || wt === "Armorer";

  // Lookup default move metadata for blocks created prior to state machine enrichment (O(1) cached!)
  const moveLookupByCid = new Map<string, Map<string, any>>();
  for (let i = 0; i < activeMembers.length; i++) {
    const m = activeMembers[i];
    moveLookupByCid.set(
      m.ch.id,
      getOrBuildMovePoolEntry(m.ch, m.m ?? m.cfg?.m ?? 0, m.cfg?.skillLv ?? 12).byKey
    );
  }

  // Pass 1: Pure clone of input blocks (NEVER mutate caller's blocks!), normalize metadata & time span
  let seqCycleSec = 0;
  let maxEndSec = 0;
  let safeSwaps = 0;
  let exposedSwaps = 0;
  let exposedSec = 0;
  let totalQA = 0;
  let parryCount = 0;
  let chainCountCarry = 0;
  let tagStunStartSec = Infinity;
  let tagStunEndSec = 0;

  const sortedBlocks = validRawBlocks
    .map((raw) => ({
      ...raw,
      ...(raw.buffTag ? { buffTag: { ...raw.buffTag } } : {})
    }))
    .sort((a, b) => Math.max(0, numOrFallback(a.startSec, 0)) - Math.max(0, numOrFallback(b.startSec, 0)));

  const lastBlockByCid = new Map<string, any>();

  sortedBlocks.forEach((b, idx) => {
    const start = Math.max(0, numOrFallback(b.startSec, 0));
    const rawTotal = numOrFallback(b.totalDur, 1.0);
    const total = Math.max(0.05, rawTotal);
    const rawSwap = numOrFallback(b.swapDur, total);
    const swapD = Math.max(0.05, Math.min(total, rawSwap));
    const minS = Math.max(0.05, numOrFallback(b.minSwap, total * 0.5));
    const end = start + total;

    // Resolve impossible same-agent animation overlap: a single agent starting a new action
    // cancels their own prior overlapping action rather than double-acting simultaneously.
    const prevSame = lastBlockByCid.get(b.cid);
    if (prevSame && start < prevSame._endSec - 1e-4) {
      const clampedEnd = Math.max(prevSame._startSec + 0.05, start);
      const prevOrigDur = Math.max(0.05, prevSame._endSec - prevSame._startSec);
      const keptFrac = Math.max(0.25, Math.min(1.0, (clampedEnd - prevSame._startSec) / prevOrigDur));
      prevSame._endSec = clampedEnd;
      prevSame._swapEndSec = Math.min(prevSame._swapEndSec, clampedEnd);
      prevSame._dur = Math.max(0.05, clampedEnd - prevSame._startSec);
      prevSame._lingerSec = Math.max(0, prevSame._endSec - prevSame._swapEndSec);
      prevSame._genDenom = Math.max(0.05, (prevSame._swapEndSec - prevSame._startSec) + 0.35 * prevSame._lingerSec);
      if (prevSame._buffStartSec >= 0) prevSame._buffStartSec = Math.min(clampedEnd, prevSame._buffStartSec);
      if (prevSame._polTriggerSec >= 0) prevSame._polTriggerSec = Math.min(clampedEnd, prevSame._polTriggerSec);
      if (clampedEnd < prevSame._startSec + prevSame._minSwap - 0.05) {
        prevSame._effFactor = Math.min(prevSame._effFactor, Math.max(0.35, keptFrac));
        prevSame._truncPct = 1.0 - prevSame._effFactor;
      }
    }
    lastBlockByCid.set(b.cid, b);

    seqCycleSec += total;
    if (end > maxEndSec) maxEndSec = end;

    if (b.phase === "stun") {
      if (start < tagStunStartSec) tagStunStartSec = start;
      if (end > tagStunEndSec) tagStunEndSec = end;
    }

    const linger = Math.max(0, total - swapD);
    if (linger > 0.08 && idx < sortedBlocks.length - 1) {
      if (b.safety === "unsafe_exposed") {
        exposedSwaps += 1;
        exposedSec += linger;
      } else {
        safeSwaps += 1;
      }
    }

    let effFactor = 1.0;
    if (swapD < minS - 0.05) {
      effFactor = Math.max(0.35, swapD / minS);
    }
    b._truncPct = 1.0 - effFactor;
    b._effFactor = effFactor;
    b._minSwap = minS;
    b._startSec = start;
    b._swapEndSec = start + swapD;
    b._endSec = end;
    b._lingerSec = linger;
    b._dur = Math.max(0.05, end - start);
    b._genDenom = Math.max(0.05, swapD + 0.35 * linger);
    b._rawMv = Math.max(0, numOrFallback(b.mv, 1000));
    b._rawDaze = Math.max(0, numOrFallback(b.daze, 120));
    b._rawAnom = Math.max(0, numOrFallback(b.anom, 140));

    const mvDef = moveLookupByCid.get(b.cid)?.get(b.moveKey);
    const isHeavyTap = b.moveKey === "gen_heavy" || String(b.label || "").includes("手动取消重击");
    const isParry = b.moveKey === "gen_parry" || b.cat === "parry" || String(b.label || "").includes("振刀");
    const isQA = b.cat === "qa" || String(b.label || "").includes("快支");
    b._energyCost =
      b.energyCost !== undefined
        ? Number(b.energyCost)
        : mvDef?.energyCost !== undefined
        ? Number(mvDef.energyCost)
        : b.cat === "ex" && !isHeavyTap
        ? 45
        : 0;
    b._energyGen =
      b.energyGen !== undefined
        ? Number(b.energyGen)
        : mvDef?.energyGen !== undefined
        ? Number(mvDef.energyGen)
        : b.cat === "basic"
        ? 15
        : isParry || isQA || b.cat === "chain"
        ? 10
        : b.cat === "ult"
        ? 14
        : 0;
    b._teamEnergyGen = Number(b.teamEnergyGen ?? mvDef?.teamEnergyGen) || 0;
    b._decibelGen =
      b.decibelGen !== undefined
        ? Number(b.decibelGen)
        : mvDef?.decibelGen !== undefined
        ? Number(mvDef.decibelGen)
        : b.cat === "ult"
        ? 0
        : b.cat === "chain"
        ? 360
        : b.cat === "ex"
        ? isHeavyTap ? 120 : 340
        : isParry
        ? 290
        : b.cat === "basic"
        ? 270
        : 175;
    b._decibelCost =
      b.decibelCost !== undefined
        ? Number(b.decibelCost)
        : mvDef?.decibelCost !== undefined
        ? Number(mvDef.decibelCost)
        : b.cat === "ult"
        ? 3000
        : 0;
    b._triggersQA = !!(
      b.triggersQA ||
      mvDef?.triggersQA ||
      isQA ||
      String(b.label || "").includes("咏叹华彩") ||
      String(b.label || "").includes("朝天炮") ||
      String(b.label || "").includes("彩糖花火") ||
      String(b.label || "").includes("以太帷幕")
    );
    b._isParry = isParry;
    b._totalizesStun =
      b.totalizesStun ||
      mvDef?.totalizesStun ||
      (b.cid === "1291" && String(b.label || "").includes("决算") ? (b.cat === "ult" ? "ult" : "ex") : null);
    b._grantsFreeUlt = !!(b.grantsFreeUlt || mvDef?.grantsFreeUlt || (b.cid === "1481" && (b.cat === "ex" || b.cat === "ult")));
    b._triggersPolarityDisorder = !!(
      b.triggersPolarityDisorder ||
      mvDef?.triggersPolarityDisorder ||
      (["1221", "1401", "1511", "1651"].includes(b.cid) && String(b.label || "").includes("极性"))
    );
    b._jinmieRecordRate =
      b.jinmieRecordRate !== undefined
        ? Number(b.jinmieRecordRate)
        : mvDef?.jinmieRecordRate !== undefined
        ? Number(mvDef.jinmieRecordRate)
        : b.cid === "1601" && (b.cat === "ex" || b.cat === "ult")
        ? 0.60
        : 0;
    b._triggersMaim = !!(
      b.triggersMaim ||
      mvDef?.triggersMaim ||
      (b.cid === "1611" && (b.cat === "basic" || b.cat === "ex" || b.cat === "ult"))
    );
    b._maimMvFrac =
      b.maimMvFrac !== undefined
        ? Number(b.maimMvFrac)
        : mvDef?.maimMvFrac !== undefined
        ? Number(mvDef.maimMvFrac)
        : b.cid === "1611"
        ? 0.50
        : b.cid === "1601" && b._triggersMaim
        ? 0.25
        : 0;
    b._grantsWishCore = !!(b.grantsWishCore || mvDef?.grantsWishCore || (b.cid === "1601" && b.moveKey === "sun_ult1"));
    b._requiresWishCore = !!(b.requiresWishCore || mvDef?.requiresWishCore || (b.cid === "1601" && b.moveKey === "sun_ult2"));
    b._extendsStunSec =
      b.extendsStunSec !== undefined
        ? Number(b.extendsStunSec)
        : mvDef?.extendsStunSec !== undefined
        ? Number(mvDef.extendsStunSec)
        : b.cid === "1601" && (b.moveKey === "sun_ult2" || b.moveKey === "sun_ult")
        ? 1.0
        : 0;
    b._detonatesJinmie =
      b.detonatesJinmie ||
      mvDef?.detonatesJinmie ||
      (b.cid === "1601" && (b.moveKey === "sun_ult2" || b.moveKey === "sun_ult") ? "ult" : null);

    // Exact hitDelay buff activation timestamp (no longer bypassed at block start!)
    if (b.buffTag) {
      const hitDelay = Math.min(0.35, swapD * 0.45);
      b._buffStartSec = Math.min(end, start + hitDelay);
    } else {
      b._buffStartSec = -1;
    }
    b._polTriggerSec = b._triggersPolarityDisorder
      ? Math.min(end, start + Math.min(b._dur * 0.60, Math.max(0.25, swapD * 0.75)))
      : -1;

    if (isQA) totalQA += 1;
    if (b._triggersQA && !isQA) totalQA += 1.0;
    if (isParry) parryCount += 1;
    if (b.cid === activeMembers[0].ch.id && b.cat === "chain") chainCountCarry += 1;
  });

  const cycleSec = Math.max(4.0, maxEndSec);
  const savedSec = Math.max(0, seqCycleSec - cycleSec);
  const overlapPct = seqCycleSec > 0 ? savedSec / seqCycleSec : 0;

  // Pass 2: Initialize Agent Resource & Physics States (Rupture Adrenaline & Armorer Sharpness ER-immune!)
  const barDurExt = computeBarDurationExtMap(activeMembers);
  const dazeThreshold = Math.max(1500, Number(env?.dazeThreshold) || 4200);
  const stunExt =
    activeMembers.reduce((s, m) => s + (getCharSwapProfile(m.ch).stunExtSec || 0), 0) +
    (activeMembers.some(
      (m) =>
        m.ch.id === "1471" ||
        (["1511", "1571", "1621"].includes(m.ch.id) && (m.aa ? m.aa.active : true))
    )
      ? 1.5
      : 0);
  const maxStunDur = Math.max(7.0, (Number(env?.stunDurationBase) || 12.0) + stunExt);
  const anomResScale = Math.max(0.5, Number(env?.anomThresholdScale) || 1.0);

  const freedomBluesElems = new Set<string>();
  activeMembers.forEach((m) => {
    const fp = m.fourPc || m.cfg?.fourPc || m.ch.def4pc || "";
    if (fp === "自由") freedomBluesElems.add(m.ch.eb);
  });

  interface AgentRuntime {
    m: any;
    cid: string;
    name: string;
    fourPc: string;
    resourceType: "energy" | "adrenaline" | "sharpness";
    bar: AnomalyBarCode;
    erPerSec: number;
    dazeMult: number;
    anomMult: number;
    estAtk: number;
    estAp: number;
    nonDiluting: boolean;
    decibelCap: number;
    energy: number;
    energyStart: number;
    energyMin: number;
    energyDeficits: number;
    decibel: number;
    decibelStart: number;
    decibelEarned: number;
    decibelPeak: number;
    decibelDeficits: number;
    ultsUsed: number;
    freeUltTokens: number;
    freeUltsUsed: number;
    hormoneUntil: number;
    hormoneReadyAt: number;
    mvTotal: number;
    mvTruncLost: number;
    mvRealStun: number;
    mvTagStun: number;
    mvWeightedScaleSum: number;
    covNicoleMv: number;
    covRinaMv: number;
    covHormoneMv: number;
    covFrostbiteMv: number;
    covWindContamMv: number;
    catMv: Record<string, number>;
  }

  const decibelSync = env?.swapConfig?.decibelSync || "aligned";
  const initDecibelBase = decibelSync === "double_ult" ? 2350 : decibelSync === "sequential" ? 1550 : 1950;
  const potOnGlobal = env?.potAwakening !== false;
  const velinaMember = activeMembers.find((m) => m.ch.id === "1561") || null;
  const velinaBuildupResShred = velinaMember
    ? (0.07 + (velinaMember.aa?.active ? 0.07 : 0))
    : 0;
  const hasSethAa = activeMembers.some((m) => m.ch.id === "1271" && m.aa?.active);
  const hasGraceM2 = activeMembers.some((m) => m.ch.id === "1181" && Number(m.m ?? m.cfg?.m ?? 0) >= 2);
  const hasAriaM1 = activeMembers.some((m) => m.ch.id === "1501" && Number(m.m ?? m.cfg?.m ?? 0) >= 1);
  const nangongMember = activeMembers.find((m) => m.ch.id === "1511") || null;
  const sethM2Member = activeMembers.find((m) => m.ch.id === "1271" && Number(m.m ?? m.cfg?.m ?? 0) >= 2) || null;
  const yuzuhaMember = activeMembers.find((m) => m.ch.id === "1411") || null;

  const resolveStageBuildup = (ch: any): number => {
    let b = 0;
    const anomCount = activeMembers.filter((x) => x.ch.wt === "Anomaly").length;
    const sb = env?.stageBuffs;
    if (sb && typeof sb === "object") {
      b += Number(sb.buildup) || 0;
      if (Array.isArray(sb.rules)) {
        const armorerCount = activeMembers.filter((x) => x.ch.wt === "Armorer").length;
        const teamHasVeil = activeMembers.some((x) =>
          ["1451", "1431", "1501", "1551", "1341", "1491"].includes(x.ch.id)
        );
        const teamHasAnomCrit = activeMembers.some(
          (x) =>
            ["1261", "1641"].includes(x.ch.id) ||
            (x.ch.id === "1501" && Number(x.m ?? x.cfg?.m ?? 0) >= 1)
        );
        for (const r of sb.rules) {
          if (!r || !r.buildup) continue;
          if (Array.isArray(r.roles) && r.roles.length > 0 && !r.roles.includes(ch.wt)) continue;
          if (Array.isArray(r.elems) && r.elems.length > 0 && !r.elems.includes(ch.eb)) continue;
          if (r.requireTeam) {
            if (r.requireTeam === "veil" && !teamHasVeil) continue;
            if (r.requireTeam === "anomCrit" && !teamHasAnomCrit) continue;
            if (r.requireTeam === "anomaly" && anomCount < 1) continue;
            if (r.requireTeam === "anom2" && anomCount < 2) continue;
            if (r.requireTeam === "anom3" && anomCount < 3) continue;
            if (r.requireTeam === "armorer" && armorerCount < 1) continue;
            if (r.requireTeam === "hasDefense" && !activeMembers.some((x) => x.ch.wt === "Defense")) continue;
            if (r.requireTeam === "hasSupport" && !activeMembers.some((x) => x.ch.wt === "Support")) continue;
          }
          b += Number(r.buildup) || 0;
        }
      }
    }
    if (env?.bossRoomMods?.buildupBonus) {
      b += Number(env.bossRoomMods.buildupBonus) || 0;
    }
    if (Array.isArray(env?.bossRoomMods?.buildupBonusByAnom) && env.bossRoomMods.buildupBonusByAnom.length >= 3) {
      const idx = Math.min(2, Math.max(0, anomCount));
      const bv = Number(env.bossRoomMods.buildupBonusByAnom[idx]);
      if (Number.isFinite(bv) && bv !== 0) b += bv;
    }
    return b;
  };

  const agentStates = new Map<string, AgentRuntime>();
  activeMembers.forEach((m, idx) => {
    const ch = m.ch;
    const st = m.sheet;
    const fp = m.fourPc || m.cfg?.fourPc || ch.def4pc || "啄木";
    const twoPc = m.twoPc || m.cfg?.twoPc || ch.def2pc || "";
    const potOn =
      m.cfg?.potOverride === "on"
        ? true
        : m.cfg?.potOverride === "off"
        ? false
        : potOnGlobal;

    // Authentic ZZZ specialty resource dispatch: Rupture Adrenaline (2.0/s) & Armorer Sharpness are ER%-immune!
    let resourceType: "energy" | "adrenaline" | "sharpness" = "energy";
    let erPerSec = 1.2;
    if (ch.wt === "Rupture") {
      resourceType = "adrenaline";
      erPerSec = 2.0;
    } else if (ch.wt === "Armorer") {
      resourceType = "sharpness";
      erPerSec = 1.2;
    } else {
      const erBonus2pc =
        fp === "月光" || fp === "摇摆" || fp === "赤翼" || twoPc === "月光" || twoPc === "摇摆" || twoPc === "赤翼"
          ? 0.20
          : 0;
      const d6Er = m.cfg?.d6 === "ER" ? 0.60 : 0;
      erPerSec = st
        ? (st.init_er + (st.eff?.c_er_flat || 0)) * (1 + (st.eff?.c_er_rate || 0))
        : (ch.er || 1.2) * (1 + erBonus2pc + d6Er);
    }

    const elemRes =
      env?.elemResMap && env.elemResMap[ch.eb] !== undefined
        ? Number(env.elemResMap[ch.eb]) || 0
        : Number(env?.enemyRes) || 0;
    const dazeResM = calcDazeResMult(elemRes);

    const impPctEst =
      (fp === "震星" || twoPc === "震星" ? 0.06 : 0) +
      (m.cfg?.d6 === "IMP" || (ch.wt === "Stun" && (!m.cfg?.d6 || m.cfg?.discAuto !== false)) ? 0.18 : 0) +
      (m.w?.sn === "Impact" ? Number(m.w.sv) || 0.18 : 0);
    const impVal = st ? st.init_imp : (ch.imp || 100) * (1 + impPctEst);
    const dazeBonus =
      (st?.eff?.daze_pct || 0) +
      (st?.f4?.daze_pct || (fp === "震星" ? 0.20 : 0) + (fp === "赤翼" ? 0.05 : 0)) +
      (bangboo?.dazeBonus || 0) +
      (ch.wt === "Stun" ? 0.18 : 0);
    const dazeMult = Math.max(0.25, (impVal / 118.0) * (1 + dazeBonus) * dazeResM);

    const rawCoreLv = Number(m.cfg?.coreLv ?? m.coreLv ?? 6);
    const coreLv = Number.isFinite(rawCoreLv) ? Math.max(0, Math.min(6, Math.round(rawCoreLv))) : 6;
    const coreScale = CORE_BUFF_SCALE[coreLv] ?? 1.0;
    const initErForAm = st?.init_er ?? erPerSec;
    const amPctEst =
      (fp === "法厄同" || twoPc === "法厄同" ? 0.08 : 0) +
      (m.cfg?.d6 === "AM" || (ch.wt === "Anomaly" && (!m.cfg?.d6 || m.cfg?.discAuto !== false)) ? 0.30 : 0);
    let amVal = st ? st.init_am + (st.eff?.c_am_flat || 0) : (ch.am || 100) * (1 + amPctEst);
    if (ch.id === "1561" && initErForAm > 1.2) {
      amVal += Math.min(84, (initErForAm - 1.2) * 50) * coreScale;
    } else if (ch.id === "1651" && m.aa?.active && initErForAm > 1.2) {
      amVal += Math.min(140, Math.floor((initErForAm - 1.2 + 1e-9) / 0.12) * 10);
    }
    if (potOn && ch.id === "1171" && initErForAm >= 1.8) {
      amVal += Math.min(25, ((initErForAm - 1.8) / 0.1) * 2.5);
    } else if (potOn && ch.id === "1331") {
      amVal += 18;
    }

    const agentBar = resolveAgentAnomalyBar(ch);
    const parentElem = resolveBarParentElem(agentBar);
    const mLv = Number(m.m ?? m.cfg?.m ?? 0);
    const ariaM1Self = ch.id === "1501" && mLv >= 1 ? 0.10 : 0;
    const graceM2Self = ch.id === "1181" && mLv >= 2 ? 0.085 : 0;
    const effBuildupClean = Math.max(0, (st?.eff?.buildup || 0) - ariaM1Self - graceM2Self);
    const aaBuildup = m.aa?.active
      ? ch.id === "1171"
        ? 0.45
        : ch.id === "1221"
        ? 0.35
        : ch.id === "1261" || ch.id === "1541"
        ? 0.30
        : ch.id === "1511" || ch.id === "1561"
        ? 0.15
        : ch.id === "1621"
        ? 0.30
        : 0
      : 0;
    const vivPotBuildup = potOn && ch.id === "1331" ? 0.28 : 0;
    const cCrEst =
      (st?.init_cr ?? ch.cr ?? 0.05) +
      (ch.prof?.self_cr || 0) * coreScale +
      (st?.f4?.c_cr || 0) +
      (st?.eff?.c_cr || 0);
    const miyabiCrBuildup = ch.prof?.cr_to_buildup ? Math.min(0.80, Math.max(0, cCrEst)) : 0;
    const bbBuildup = bangboo?.elemBuildup?.[parentElem] || 0;
    const stageBuildup = resolveStageBuildup(ch);
    let teamBuildup = 0;
    if (nangongMember && ch.id !== "1511") {
      const nUp = Number(nangongMember.uptime ?? nangongMember.cfg?.uptime ?? 1.0);
      teamBuildup += (0.135 + (nangongMember.aa?.active ? 0.15 : 0)) * nUp;
    } else if (ch.id === "1511") {
      teamBuildup += 0.135 * Number(m.uptime ?? m.cfg?.uptime ?? 1.0);
    }
    if (sethM2Member && ch.id !== "1271") {
      teamBuildup += 0.15 * Number(sethM2Member.uptime ?? sethM2Member.cfg?.uptime ?? 1.0);
    }
    if (yuzuhaMember) {
      const yAm = Number(yuzuhaMember.sheet?.init_am ?? yuzuhaMember.ch?.am ?? 100);
      if (yAm > 100) {
        teamBuildup += Math.min(0.20, (yAm - 100) * 0.002) * Number(yuzuhaMember.uptime ?? yuzuhaMember.cfg?.uptime ?? 1.0);
      }
    }
    const buildupBonus =
      effBuildupClean + aaBuildup + vivPotBuildup + miyabiCrBuildup + bbBuildup + stageBuildup + teamBuildup;

    const buildupResShred =
      (freedomBluesElems.has(parentElem) ? 0.20 : 0) +
      (parentElem !== "Lumiflux" ? velinaBuildupResShred : 0) +
      (hasSethAa && parentElem !== "Lumiflux" ? 0.20 : 0) +
      (hasGraceM2 && parentElem === "Electric" ? 0.085 : 0) +
      (hasAriaM1 && parentElem === "Ether" ? 0.10 : 0) +
      (st?.eff?.buildup_res_shred || 0);
    const buildupResM = calcBuildupResMult(elemRes, buildupResShred);
    const anomMult = Math.max(0.25, (amVal / 115.0) * (1 + buildupBonus) * buildupResM);

    const initEnergy = resourceType === "adrenaline" ? 72 : Math.min(120, 68 + (erPerSec > 1.8 ? 14 : 0));
    const decibelCap = hasJuFufu || ch.id === "1551" || (ch.id === "1601" && (m.m ?? m.cfg?.m ?? 0) >= 2) ? 4000 : 3000;
    const startDec = idx === 0 ? initDecibelBase : Math.round(initDecibelBase * 0.98);

    agentStates.set(ch.id, {
      m,
      cid: ch.id,
      name: ch.n,
      fourPc: fp,
      resourceType,
      bar: resolveAgentAnomalyBar(ch),
      erPerSec,
      dazeMult,
      anomMult,
      estAtk: st?.init_atk || ch.atk * 2.1 || 2800,
      estAp: (st?.init_ap || ch.ap || 150) + (st?.eff?.c_ap || 0),
      nonDiluting: ch.id === "1411",
      decibelCap,
      energy: initEnergy,
      energyStart: initEnergy,
      energyMin: initEnergy,
      energyDeficits: 0,
      decibel: startDec,
      decibelStart: startDec,
      decibelEarned: 0,
      decibelPeak: startDec,
      decibelDeficits: 0,
      ultsUsed: 0,
      freeUltTokens: 0,
      freeUltsUsed: 0,
      hormoneUntil: -1,
      hormoneReadyAt: 0,
      mvTotal: 0,
      mvTruncLost: 0,
      mvRealStun: 0,
      mvTagStun: 0,
      mvWeightedScaleSum: 0,
      covNicoleMv: 0,
      covRinaMv: 0,
      covHormoneMv: 0,
      covFrostbiteMv: 0,
      covWindContamMv: 0,
      catMv: { basic: 0, dash: 0, ex: 0, chain: 0, ult: 0, aftershock: 0 }
    });
  });

  // Global Squad Buff & Physics State (persisted across Cycle 0 -> Cycle 1 periodic wrap!)
  let nicoleUntil = -1;
  let rinaUntil = -1;
  let protoUntil = -1;
  let swingUntil = -1;
  let moonlightUntil = -1;
  let frostbiteUntil = -1;
  let flinchUntil = -1;
  let icefireUntil = -1;
  let windsweptUntil = -1;
  let contaminatedBar: AnomalyBarCode | null = null;
  let contaminatedElem: AnomalyParentElem | null = null;
  let prismUntil = -1;
  let astralStacks = 0;
  let astralUntil = -1;
  let lastOnFieldCid: string | null = null;

  let dazeGauge = 0;
  let peakDaze = 0;
  let inStun = false;
  let stunRemSec = 0;
  let stunPauseRem = 0; // 1.0s critical stun entry pause & 1.0s non-stacking Chain Attack pause
  let autoStunTriggered = false;
  let autoStunStartSec: number | null = null;
  let autoStunEndSec: number | null = null;
  let realStunSecCycle = 0;
  let carriedStunAtWrap = 0;
  let cycleNewStunStartSec: number | null = null;
  let totalizeTriggered = false;

  const anomGauges: Record<string, number> = {};
  const anomContribs: Record<string, Record<string, number>> = {};
  const barProcCounts: Record<string, number> = {};
  const activeAnomalies: Record<string, { start: number; until: number; ownerCid: string; ownerAtk: number }> = {};
  let lastDisorderSec = -99;
  let lastVortexSec = -99;
  let vortexIcdHits = 0;

  const hasSunbringer = activeMembers.some((m) => m.ch.id === "1601");
  const sunMember = activeMembers.find((m) => m.ch.id === "1601") || null;
  const sunMLevel = sunMember ? (sunMember.m ?? sunMember.cfg?.m ?? 0) : 0;
  let sunbringerWishCore = false;
  let jinhenPoolMv = 0;
  let sunUltJinhenMv = 0; // Tracks Ult-only Embermark for accurate M6 (+80% of Ult Embermark, NOT full pool!)
  let jinhenTeammateMv = 0;
  let jinmieTotalMv = 0;

  const hasRemielle = activeMembers.some((m) => m.ch.id === "1581");
  const remMember = activeMembers.find((m) => m.ch.id === "1581") || null;
  const remMLevel = remMember ? (remMember.m ?? remMember.cfg?.m ?? 0) : 0;
  let refringeNodes = 0;
  let voidflareQueue: Array<{ bar: AnomalyBarCode; barZh: string; sourceCid: string; tStored: number }> = [];
  let voidflareCount = 0;

  // Cycle-1 Measurement Outputs
  const buffWindows: any[] = [];
  const dazeCurve: Array<{ t: number; dazePct: number; inStun: boolean; stunRemSec: number }> = [];
  const anomEvents: Array<{ t: number; bar: AnomalyBarCode; barZh: string; cid: string; purity: number }> = [];
  const disorderEvents: Array<{
    t: number;
    triggerBar: AnomalyBarCode;
    underlayBar: AnomalyBarCode;
    underlayZh: string;
    tRem: number;
    mvPct: number;
    icdBlocked: boolean;
    isPolarity?: boolean;
    actorCid?: string;
    ratioLabel?: string;
  }> = [];
  const vortexEvents: Array<{
    t: number;
    triggerBar: AnomalyBarCode;
    underlayBar: AnomalyBarCode;
    underlayZh: string;
    underlayElem: AnomalyParentElem;
    actorCid: string;
    tRem: number;
    mvPct: number;
    triggeredByWind: boolean;
  }> = [];
  const refringeEvents: Array<{
    t: number;
    bar: AnomalyBarCode;
    barZh: string;
    sourceCid: string;
    nodeIdx: number;
    voidflareAfter: number;
  }> = [];
  const luminizeEvents: Array<{
    t: number;
    cid: string;
    blockId: string;
    blockLabel: string;
    consumedCount: number;
    underlayBar: AnomalyBarCode;
    underlayZh: string;
    isDoubleM6: boolean;
  }> = [];
  const hugoRemSamples: number[] = [];
  const settlementEvents: Array<{
    t: number;
    kind: "jinmie" | "totalize" | "vortex" | "luminize";
    cid: string;
    label: string;
    mvValue: number;
    detail: string;
  }> = [];

  let astralStackWeightedSum = 0;
  let protoWeightedSum = 0;
  let swingWeightedSum = 0;
  let moonlightWeightedSum = 0;
  let squadActiveMvSum = 0;

  const grantDecibels = (actorCid: string, amount: number, record: boolean) => {
    if (amount <= 0) return;
    const mateShare = getCompanionDecibelShare(actorCid);
    agentStates.forEach((st, cid) => {
      const gain = cid === actorCid ? amount : amount * mateShare;
      st.decibel = Math.min(st.decibelCap, st.decibel + gain);
      if (record) {
        st.decibelEarned += gain;
        if (st.decibel > st.decibelPeak) st.decibelPeak = st.decibel;
      }
    });
  };

  // Pre-build sorted discrete timeline checkpoints in [0, cycleSec]
  type EvKind = "end" | "buff" | "pol" | "start" | "swap_end";
  interface TimelineEv {
    t: number;
    order: number;
    kind: EvKind;
    idx: number;
  }
  const evList: TimelineEv[] = [];
  const timeSet = new Set<number>([0, cycleSec]);
  sortedBlocks.forEach((b, idx) => {
    const tS = Math.max(0, Math.min(cycleSec, b._startSec));
    const tSw = Math.max(0, Math.min(cycleSec, b._swapEndSec));
    const tE = Math.max(0, Math.min(cycleSec, b._endSec));
    evList.push({ t: tS, order: 3, kind: "start", idx });
    evList.push({ t: tSw, order: 1, kind: "swap_end", idx });
    evList.push({ t: tE, order: 0, kind: "end", idx });
    timeSet.add(tS);
    timeSet.add(tSw);
    timeSet.add(tE);
    if (b._buffStartSec >= 0) {
      const tB = Math.max(0, Math.min(cycleSec, b._buffStartSec));
      evList.push({ t: tB, order: 2, kind: "buff", idx });
      timeSet.add(tB);
    }
    if (b._polTriggerSec >= 0) {
      const tP = Math.max(0, Math.min(cycleSec, b._polTriggerSec));
      evList.push({ t: tP, order: 2, kind: "pol", idx });
      timeSet.add(tP);
    }
  });
  evList.sort((a, b) => a.t - b.t || a.order - b.order);
  const checkpoints = [...timeSet].sort((a, b) => a - b);

  const runSingleCycle = (record: boolean) => {
    // Reset per-block accumulators for this pass
    sortedBlocks.forEach((b) => {
      b._energyOk = true;
      b._decibelOk = true;
      b._resourceScale = 1.0;
      b._realStunTime = 0;
      b._totalTime = 0;
      b._energyAtCast = 0;
      b._decibelAtCast = 0;
      b._nicoleTime = 0;
      b._rinaTime = 0;
      b._hormoneTime = 0;
      b._frostbiteTime = 0;
      b._windContamTime = 0;
      b._protoTime = 0;
      b._swingTime = 0;
      b._moonlightTime = 0;
      b._astralTimeSum = 0;
      b._forceFullStun = false;
      b._appliedStunExtSec = 0;
      b._totalizeRemSec = 0;
      b._totalizeMvPct = 0;
      b._totalizeDazeRefundPct = 0;
      b._jinmieSettledMv = 0;
      b._jinmieExtraM6Mv = 0;
      b._jinmieTeammateMv = 0;
      b._polarityEvent = null;
      b._vortexEvent = null;
      b._luminizeEvent = null;
    });

    if (record) {
      agentStates.forEach((st) => {
        st.energyStart = st.energy;
        st.energyMin = st.energy;
        st.energyDeficits = 0;
        st.decibelStart = st.decibel;
        st.decibelEarned = 0;
        st.decibelPeak = st.decibel;
        st.decibelDeficits = 0;
        st.ultsUsed = 0;
        st.freeUltsUsed = 0;
        st.mvTotal = 0;
        st.mvTruncLost = 0;
        st.mvRealStun = 0;
        st.mvTagStun = 0;
        st.mvWeightedScaleSum = 0;
        st.covNicoleMv = 0;
        st.covRinaMv = 0;
        st.covHormoneMv = 0;
        st.covFrostbiteMv = 0;
        st.covWindContamMv = 0;
        st.catMv = { basic: 0, dash: 0, ex: 0, chain: 0, ult: 0, aftershock: 0 };
      });
      peakDaze = inStun ? dazeThreshold : dazeGauge;
      autoStunTriggered = inStun;
      autoStunStartSec = inStun ? 0 : null;
      autoStunEndSec = null;
      realStunSecCycle = 0;
      cycleNewStunStartSec = null;
      vortexIcdHits = 0;
      totalizeTriggered = false;
      jinmieTotalMv = 0;
      voidflareCount = 0;
      astralStackWeightedSum = 0;
      protoWeightedSum = 0;
      swingWeightedSum = 0;
      moonlightWeightedSum = 0;
      squadActiveMvSum = 0;
    }

    const pushDebuffWin = (id: string, label: string, start: number, end: number) => {
      for (let i = buffWindows.length - 1; i >= 0; i--) {
        const prev = buffWindows[i];
        if (prev.id === id && prev.label === label && prev.end >= start - 0.05) {
          prev.end = Math.max(prev.end, end);
          return;
        }
      }
      buffWindows.push({ id, label, kind: "debuff", start, end });
    };

    if (record) {
      // Record carried-over Windswept/Contamination window from Cycle 0 (30s~50s aura spans multiple cycles!)
      if (windsweptUntil > 0.1) {
        const contamLabel = contaminatedBar
          ? `风化·污染(${ANOMALY_BAR_SPECS[contaminatedBar].zhName})`
          : barDurExt.Wind > 0
          ? "风化·污染50s"
          : "风化·污染30s";
        pushDebuffWin("windswept", contamLabel, 0, windsweptUntil);
      }
    }

    const activeIdxSet = new Set<number>();
    let evCursor = 0;
    let nextCurveT = 0;
    const EPS = 1e-6;

    const emitCurveSample = (tSample: number) => {
      if (!record) return;
      dazeCurve.push({
        t: Number(tSample.toFixed(2)),
        dazePct: inStun ? 1.0 : Math.min(1.0, dazeGauge / dazeThreshold),
        inStun,
        stunRemSec: Number(stunRemSec.toFixed(2))
      });
    };

    const fireEventsAt = (tEv: number) => {
      while (evCursor < evList.length && evList[evCursor].t <= tEv + EPS) {
        const ev = evList[evCursor++];
        const b = sortedBlocks[ev.idx];
        const st = agentStates.get(b.cid);
        if (!st) continue;

        if (ev.kind === "end") {
          // Sunbringer Jinmie detonation on 2nd Ult / Banner EX end (exact M6 Ult-only 80%!)
          if (hasSunbringer && b._detonatesJinmie && jinhenPoolMv > 5) {
            const settled = jinhenPoolMv;
            const matePart = jinhenTeammateMv;
            const m6Extra = b._detonatesJinmie === "ult" && sunMLevel >= 6 ? sunUltJinhenMv * 0.80 : 0;
            const totalBurst = settled + m6Extra;
            if (record) {
              jinmieTotalMv += totalBurst;
              b._jinmieSettledMv = Math.round(settled);
              b._jinmieExtraM6Mv = Math.round(m6Extra);
              b._jinmieTeammateMv = Math.round(matePart);
              const mateNote = matePart > 10 ? `（含队友毁伤跨人录伤 ${Math.round(matePart)} 等效倍率）` : "";
              const m6Note = m6Extra > 10 ? ` + M6 大招烬痕追加80%(${Math.round(m6Extra)})` : "";
              settlementEvents.push({
                t: tEv,
                kind: "jinmie",
                cid: b.cid,
                label: m6Extra > 0 ? "烬灭+M6追加80%" : "烬灭扣血结算",
                mvValue: Math.round(totalBurst),
                detail: `清空「烬痕」池，引爆 ${Math.round(settled)} 等效真伤倍率${m6Note}${mateNote}`
              });
              tlDiagnostics.push(
                `[挽昼烬灭结算] 在 ${tEv.toFixed(1)}s 释放「${b.label}」引爆【烬灭】真伤扣血（等效录伤倍率 ${Math.round(totalBurst)}${mateNote}）`
              );
            }
            jinhenPoolMv = 0;
            sunUltJinhenMv = 0;
            jinhenTeammateMv = 0;
          }

          // Remielle (1581, Lumiflux) Luminize settlement: Basic/EX/Ult finisher consumes stored Voidflares!
          if (
            hasRemielle &&
            b.cid === "1581" &&
            (b.cat === "basic" || b.cat === "ex" || b.cat === "ult") &&
            voidflareQueue.length > 0
          ) {
            const isDoubleM6 = b.cat === "basic" && remMLevel >= 6;
            const maxConsume =
              b.cat === "ult"
                ? Math.min(3, voidflareQueue.length)
                : isDoubleM6
                ? Math.min(2, voidflareQueue.length)
                : 1;
            const consumed = voidflareQueue.splice(0, maxConsume);
            const vf = consumed[consumed.length - 1];
            const prismDur = remMLevel >= 2 ? 20.0 : 12.0;
            prismUntil = Math.max(prismUntil, tEv + prismDur);
            if (record && vf) {
              const lumEv = {
                t: tEv,
                cid: "1581",
                blockId: b.id || "",
                blockLabel: b.label || "",
                consumedCount: consumed.length,
                underlayBar: vf.bar,
                underlayZh: vf.barZh,
                isDoubleM6
              };
              luminizeEvents.push(lumEv);
              b._luminizeEvent = {
                t: Number(tEv.toFixed(2)),
                consumedCount: consumed.length,
                underlayBar: vf.bar,
                underlayZh: vf.barZh,
                isDoubleM6
              };
              settlementEvents.push({
                t: tEv,
                kind: "luminize",
                cid: "1581",
                label: isDoubleM6 ? `耀化×2(${vf.barZh})` : `耀化(${vf.barZh}×${consumed.length})`,
                mvValue: consumed.length * 100,
                detail: `蕾米埃尔「${b.label}」消耗 ${consumed.length} 枚虚耀引爆【耀化】结算（存储底色：${vf.barZh}），刷新折光棱镜 ${prismDur}s`
              });
              pushDebuffWin(
                "refringe_prism",
                remMLevel >= 2 ? "折光棱镜20s(-15%防)" : "折光棱镜12s",
                tEv,
                tEv + prismDur
              );
            }
          }
          activeIdxSet.delete(ev.idx);
        } else if (ev.kind === "buff" && b.buffTag) {
          // Authentic hitDelay-delayed buff activation!
          const rinaDur = (st.m.m ?? st.m.cfg?.m ?? 0) >= 1 ? 11.0 : 5.5;
          const wDur = b.buffTag.id === "rina" ? rinaDur : b.buffTag.dur || 4.0;
          const wEnd = tEv + wDur;
          if (record) {
            buffWindows.push({
              id: b.buffTag.id,
              label: b.buffTag.label,
              kind: "char",
              start: tEv,
              end: wEnd
            });
          }
          if (b.buffTag.id === "nicole") nicoleUntil = Math.max(nicoleUntil, wEnd);
          if (b.buffTag.id === "rina") rinaUntil = Math.max(rinaUntil, wEnd);
        } else if (ev.kind === "pol" && b._triggersPolarityDisorder) {
          // Polarity Disorder: non-clearing, ICD-free, authentic Yanagi AP-scaled / Alice 100% / Kafka
          let bestBar: AnomalyBarCode | null = null;
          let bestBaseMv = 0;
          let bestTRem = 0;
          let bestOwnerAtk = st.estAtk;
          for (const [aBarStr, activeInfo] of Object.entries(activeAnomalies)) {
            if (activeInfo.until <= tEv + EPS) continue;
            const aBar = aBarStr as AnomalyBarCode;
            const aSpec = ANOMALY_BAR_SPECS[aBar];
            if (!aSpec || aSpec.canTriggerDisorder === false) continue;
            const rem = activeInfo.until - tEv;
            const aExt = barDurExt[aBar] || 0;
            const aliceExtraMv = calcAlicePhysicalDisorderMvBonus(activeMembers, aBar, rem);
            const baseMv = calcAuthenticDisorderMv(aBar, rem, aExt, aliceExtraMv);
            if (baseMv > bestBaseMv) {
              bestBaseMv = baseMv;
              bestBar = aBar;
              bestTRem = rem;
              bestOwnerAtk = activeInfo.ownerAtk || st.estAtk;
            }
          }
          if (bestBar) {
            const pol = calcPolarityDisorderFromBase(
              st.cid,
              bestBaseMv,
              st.m.m ?? st.m.cfg?.m ?? 0,
              st.estAp,
              bestOwnerAtk
            );
            grantDecibels(st.cid, 150, record);
            if (record) {
              const underlayZh = ANOMALY_BAR_SPECS[bestBar].zhName;
              disorderEvents.push({
                t: tEv,
                triggerBar: st.bar,
                underlayBar: bestBar,
                underlayZh,
                tRem: bestTRem,
                mvPct: pol.mvPct,
                icdBlocked: false,
                isPolarity: true,
                actorCid: st.cid,
                ratioLabel: pol.ratioLabel
              });
              b._polarityEvent = {
                t: Number(tEv.toFixed(2)),
                underlayBar: bestBar,
                underlayZh,
                tRem: Number(bestTRem.toFixed(1)),
                mvPct: pol.mvPct,
                ratioLabel: pol.ratioLabel
              };
            }
          }
        } else if (ev.kind === "start") {
          activeIdxSet.add(ev.idx);
          b._energyAtCast = st.energy;
          b._decibelAtCast = st.decibel;

          // Hormone Punk 4pc: +25% ATK for 10s upon entering field / switching in (20s CD)
          const switchedIn = lastOnFieldCid === null || lastOnFieldCid !== st.cid;
          lastOnFieldCid = st.cid;
          if (st.fourPc === "激素" && switchedIn && tEv + EPS >= st.hormoneReadyAt) {
            st.hormoneUntil = tEv + 10.0;
            st.hormoneReadyAt = tEv + 20.0;
            if (record) {
              buffWindows.push({
                id: `hormone_${st.cid}`,
                label: `${st.name}·激素朋克10s`,
                kind: "set",
                start: tEv,
                end: tEv + 10.0
              });
            }
          }

          // Resource expenditure on EX Special (Energy / Adrenaline / Sharpness)
          if (b._energyCost > 0) {
            if (st.energy + 1e-4 >= b._energyCost) {
              st.energy -= b._energyCost;
              b._energyOk = true;
            } else {
              const avail = Math.max(0, st.energy);
              const deficit = b._energyCost - avail;
              st.energy = 0;
              b._energyOk = false;
              b._resourceScale *= Math.max(0.48, 0.45 + 0.55 * (avail / b._energyCost));
              if (record) {
                st.energyDeficits += 1;
                if (st.energyDeficits <= 2) {
                  const resLabel =
                    st.resourceType === "adrenaline" ? "闪能" : st.resourceType === "sharpness" ? "锋芒" : "能量";
                  tlDiagnostics.push(
                    `[${resLabel}断档] ${st.name} 在 ${tEv.toFixed(1)}s 释放「${b.label}」时${resLabel}仅 ${avail.toFixed(0)}/${b._energyCost} (缺口 ${deficit.toFixed(0)} 点)，动作已按普攻垫刀折算`
                  );
                }
              }
            }
            if (record && st.energy < st.energyMin) st.energyMin = st.energy;
          }

          // Dialyn grants 1 Free Upgraded Ultimate token to Slot 0 DPS carry
          if (b._grantsFreeUlt) {
            const carrySt = agentStates.get(activeMembers[0].ch.id);
            if (carrySt && isDpsRole(carrySt.m.ch.wt) && carrySt.cid !== st.cid) {
              carrySt.freeUltTokens = Math.min(1, carrySt.freeUltTokens + 1);
            }
          }

          // Decibel expenditure on Ultimate (3000 cost, 0 if Sunbringer Wish Core 2nd Ult, or Dialyn Free Ult token)
          if (b.cat === "ult") {
            if (b._decibelCost === 0 && b._requiresWishCore) {
              if (sunbringerWishCore) {
                sunbringerWishCore = false;
                b._decibelOk = true;
              } else {
                b._decibelOk = false;
                b._resourceScale *= 0.65;
                if (record) {
                  tlDiagnostics.push(
                    `[愿核未就绪] ${st.name} 在 ${tEv.toFixed(1)}s 释放「${b.label}」前未先通过一段大将「旗令」转化为「愿核」`
                  );
                }
              }
            } else {
              const ultCost = b._decibelCost > 0 ? b._decibelCost : 3000;
              if (st.freeUltTokens > 0) {
                st.freeUltTokens -= 1;
                if (record) {
                  st.freeUltsUsed += 1;
                  st.ultsUsed += 1;
                }
                b._decibelOk = true;
              } else if (st.decibel + 1e-3 >= ultCost) {
                st.decibel -= ultCost;
                if (record) st.ultsUsed += 1;
                b._decibelOk = true;
              } else {
                const avail = Math.max(0, st.decibel);
                const deficit = ultCost - avail;
                st.decibel = 0;
                b._decibelOk = false;
                b._resourceScale *= Math.max(0.35, avail / ultCost);
                if (record) {
                  st.decibelDeficits += 1;
                  st.ultsUsed += avail / ultCost;
                  if (st.decibelDeficits <= 2) {
                    tlDiagnostics.push(
                      `[喧响不足] ${st.name} 在 ${tEv.toFixed(1)}s 释放终结技时喧响值仅 ${Math.round(avail)}/${ultCost} (稳态缺口 ${Math.round(deficit)} 点)`
                    );
                  }
                }
              }
              if (hasJuFufu && isDpsRole(st.m.ch.wt)) {
                st.decibel = Math.min(st.decibelCap, st.decibel + 300);
                if (record) st.decibelEarned += 300;
              }
            }
          }

          if (b._grantsWishCore) sunbringerWishCore = true;

          // Chain Attack grants 1.0s non-stacking Stun recovery pause in ZZZ (#5 M7)
          if (b.cat === "chain" && inStun) {
            stunPauseRem = Math.max(stunPauseRem, 1.0);
          }

          // Dynamic Stun Extension (e.g. Sunbringer 2nd Ult +1.0s)
          if (b._extendsStunSec > 0 && inStun) {
            stunRemSec += b._extendsStunSec;
            if (record && autoStunEndSec !== null) autoStunEndSec += b._extendsStunSec;
            b._appliedStunExtSec = b._extendsStunSec;
            if (record) {
              tlDiagnostics.push(
                `[延失衡结算] ${st.name} 在 ${tEv.toFixed(1)}s 释放「${b.label}」，延长当前 Boss 失衡持续时间 +${b._extendsStunSec.toFixed(1)}s`
              );
            }
          }

          // Team-wide instant energy restore (ONLY for Energy-using teammates — Rupture/Armorer are ER-immune!)
          if (b._teamEnergyGen > 0) {
            agentStates.forEach((mate) => {
              if (mate.resourceType === "energy") {
                mate.energy = Math.min(120, mate.energy + b._teamEnergyGen);
              }
            });
          }

          // Quick Assist & Astral Voice 4pc (+1 stack up to 3, 15s)
          if (b._triggersQA || b.cat === "qa") {
            astralStacks = tEv <= astralUntil + EPS ? Math.min(3, astralStacks + 1) : 1;
            astralUntil = tEv + 15.0;
          }

          // Proto Punk 4pc: +15% DMG for 10s on Parry / Assist
          if (b._isParry) protoUntil = Math.max(protoUntil, tEv + 10.0);

          // Swing Jazz 4pc: +15% DMG for 12s on Chain or Ultimate
          if (st.fourPc === "摇摆" && (b.cat === "chain" || b.cat === "ult")) {
            swingUntil = Math.max(swingUntil, tEv + 12.0);
            if (record) {
              buffWindows.push({ id: "swing", label: "摇摆爵士4(+15%伤)", kind: "set", start: tEv, end: tEv + 12.0 });
            }
          }

          // Moonlight Lullaby 4pc: +18% DMG for 25s when Support casts EX or Ult
          if (st.fourPc === "月光" && st.m.ch.wt === "Support" && (b.cat === "ex" || b.cat === "ult")) {
            moonlightUntil = Math.max(moonlightUntil, tEv + 25.0);
          }

          // Hugo (1291) Totalize ("决算")
          if (b._totalizesStun && inStun && stunRemSec > 0.3) {
            const hugoM = st.m.m ?? st.m.cfg?.m ?? 0;
            const endsStun = b._totalizesStun === "ex" || hugoM < 2;
            const settledRem = stunRemSec;
            const mvBonusPct = Math.round(calcHugoTotalizeMvPct(settledRem));
            const refundRatio = endsStun ? calcHugoTotalizeDazeRefundRatio(settledRem) : 0;
            const dazeRefund = refundRatio * dazeThreshold;

            b._forceFullStun = true;
            b._totalizeRemSec = Number(settledRem.toFixed(2));
            b._totalizeMvPct = mvBonusPct;
            b._totalizeDazeRefundPct = Math.round(refundRatio * 100);
            if (record) {
              hugoRemSamples.push(settledRem);
              totalizeTriggered = true;
              settlementEvents.push({
                t: tEv,
                kind: "totalize",
                cid: st.cid,
                label: endsStun ? `决算 +${mvBonusPct}%` : `M2大招决算 +${mvBonusPct}%`,
                mvValue: mvBonusPct,
                detail: endsStun
                  ? `剩余失衡 ${settledRem.toFixed(1)}s，触发【决算】引爆 +${mvBonusPct}% 额外倍率并返还 ${Math.round(refundRatio * 100)}% 失衡值`
                  : `M2 终结技在剩余 ${settledRem.toFixed(1)}s 时触发【决算】(+${mvBonusPct}% 倍率) 且保留失衡状态，可衔接强化E二次决算`
              });
            }

            if (endsStun) {
              inStun = false;
              stunRemSec = 0;
              stunPauseRem = 0;
              if (record) autoStunEndSec = tEv + Math.min(1.0, b.totalDur * 0.6);
              dazeGauge = dazeRefund;
              if (record) {
                tlDiagnostics.push(
                  `[雨果决算结算] 雨果在失衡剩余 ${settledRem.toFixed(1)}s 时触发【决算】(+${mvBonusPct}% 倍率)，结束失衡并返还 ${Math.round(refundRatio * 100)}% 失衡值`
                );
              }
            } else if (record) {
              tlDiagnostics.push(
                `[雨果M2双决算] 雨果终结技在剩余 ${settledRem.toFixed(1)}s 时触发不结束失衡的【决算】(+${mvBonusPct}% 倍率)`
              );
            }
          }
        }
      }
    };

    // Fire t=0 events and record t=0 dazeCurve sample
    fireEventsAt(0);
    emitCurveSample(0);
    nextCurveT = 0.25;

    // Sweep across checkpoint intervals [tA, tB]
    for (let cp = 0; cp < checkpoints.length - 1; cp++) {
      let tCur = checkpoints[cp];
      const tEnd = checkpoints[cp + 1];
      let subGuard = 0;

      while (tCur < tEnd - EPS && subGuard++ < 64) {
        if (tCur > astralUntil + EPS) astralStacks = 0;
        const nicoleActive = tCur < nicoleUntil - EPS;
        const rinaActive = tCur < rinaUntil - EPS;
        const frostbiteActive = tCur < frostbiteUntil - EPS;
        const flinchActive = tCur < flinchUntil - EPS;
        const icefireActive = tCur < icefireUntil - EPS;
        const windsweptActive = tCur < windsweptUntil - EPS;
        const prismActive = tCur < prismUntil - EPS;
        const protoActive = tCur < protoUntil - EPS;
        const swingActive = tCur < swingUntil - EPS;
        const moonlightActive = tCur < moonlightUntil - EPS;

        // Compute aggregate instantaneous Daze rate & per-bar Anomaly rates across currently active blocks
        let totalDazeRate = 0;
        let leadDazeCid = activeMembers[0].ch.id;
        let maxBlockDazeRate = -1;
        const barRates: Record<string, number> = {};
        const barLeadCid: Record<string, string> = {};
        const barLeadBlockIdx: Record<string, number> = {};
        const barLeadRate: Record<string, number> = {};

        const flinchMult = flinchActive ? 1.075 : 1.0;
        const icefireMult = icefireActive ? 1.20 : 1.0;

        activeIdxSet.forEach((bIdx) => {
          const b = sortedBlocks[bIdx];
          const st = agentStates.get(b.cid);
          if (!st) return;
          const effScale = b._effFactor * b._resourceScale;
          const invDur = 1.0 / b._dur;

          if (!inStun) {
            const dRate = b._rawDaze * effScale * st.dazeMult * flinchMult * invDur * 1.42;
            totalDazeRate += dRate;
            if (dRate > maxBlockDazeRate) {
              maxBlockDazeRate = dRate;
              leadDazeCid = st.cid;
            }
          }

          const aRate = b._rawAnom * effScale * st.anomMult * icefireMult * invDur;
          if (aRate > 0) {
            barRates[st.bar] = (barRates[st.bar] || 0) + aRate;
            if (aRate > (barLeadRate[st.bar] || -1)) {
              barLeadRate[st.bar] = aRate;
              barLeadCid[st.bar] = st.cid;
              barLeadBlockIdx[st.bar] = bIdx;
            }
          }
        });

        // Determine exact earliest internal breakpoint tNext <= tEnd
        let tNext = tEnd;
        const considerBreak = (tCand: number) => {
          if (tCand > tCur + EPS && tCand < tNext) tNext = tCand;
        };

        if (nicoleActive) considerBreak(nicoleUntil);
        if (rinaActive) considerBreak(rinaUntil);
        if (frostbiteActive) considerBreak(frostbiteUntil);
        if (flinchActive) considerBreak(flinchUntil);
        if (icefireActive) considerBreak(icefireUntil);
        if (windsweptActive) considerBreak(windsweptUntil);
        if (prismActive) considerBreak(prismUntil);
        if (protoActive) considerBreak(protoUntil);
        if (swingActive) considerBreak(swingUntil);
        if (moonlightActive) considerBreak(moonlightUntil);
        if (astralStacks > 0) considerBreak(astralUntil);
        agentStates.forEach((st) => {
          if (tCur < st.hormoneUntil - EPS) considerBreak(st.hormoneUntil);
        });

        // Stun pause / Stun end breakpoints
        if (inStun) {
          if (stunPauseRem > EPS) considerBreak(tCur + stunPauseRem);
          else if (stunRemSec > EPS) considerBreak(tCur + stunRemSec);
        } else if (totalDazeRate > 1e-9 && dazeGauge < dazeThreshold) {
          considerBreak(tCur + (dazeThreshold - dazeGauge) / totalDazeRate);
        }

        // Anomaly gauge threshold breakpoints (calibrated to Boss anomaly bar ~2050 / Physical ~2460 + Anomaly Tax!)
        const BOSS_ANOM_GAUGE_SCALE = 2.05;
        for (const barStr in barRates) {
          const bar = barStr as AnomalyBarCode;
          const spec = ANOMALY_BAR_SPECS[bar];
          if (!spec || spec.isRefringePool) continue;
          const rate = barRates[bar];
          if (rate <= 1e-9) continue;
          const thresh = spec.baseGauge * BOSS_ANOM_GAUGE_SCALE * anomResScale * calcAnomalyTaxThresholdMult(barProcCounts[bar] || 0);
          const rem = thresh - (anomGauges[bar] || 0);
          considerBreak(rem <= EPS ? tCur + 2 * EPS : tCur + rem / rate);
        }

        const segDt = Math.max(0, tNext - tCur);
        if (segDt <= 1e-9) {
          tCur = tNext;
          continue;
        }

        // Emit 0.25s dazeCurve samples cleanly interpolated along [tCur, tNext]
        if (record) {
          while (nextCurveT <= tNext + EPS && nextCurveT <= cycleSec + EPS) {
            const frac = (nextCurveT - tCur) / segDt;
            const sampleDaze = inStun ? dazeThreshold : dazeGauge + totalDazeRate * (nextCurveT - tCur);
            const decayDt = inStun ? Math.max(0, (nextCurveT - tCur) - stunPauseRem) : 0;
            const sampleRem = inStun ? Math.max(0, stunRemSec - decayDt) : 0;
            if (frac >= -EPS && frac <= 1 + EPS) {
              dazeCurve.push({
                t: Number(nextCurveT.toFixed(2)),
                dazePct: inStun ? 1.0 : Math.min(1.0, sampleDaze / dazeThreshold),
                inStun,
                stunRemSec: Number(sampleRem.toFixed(2))
              });
            }
            nextCurveT = Number((nextCurveT + 0.25).toFixed(4));
          }
        }

        // 1. Passive resource regen over segDt
        agentStates.forEach((st) => {
          st.energy = Math.min(120, st.energy + st.erPerSec * segDt);
          if (record && st.energy < st.energyMin) st.energyMin = st.energy;
        });

        // 2. Continuous active-block integration over segDt
        activeIdxSet.forEach((bIdx) => {
          const b = sortedBlocks[bIdx];
          const st = agentStates.get(b.cid);
          if (!st) return;

          const fracDt = segDt / b._dur;
          const effScale = b._effFactor * b._resourceScale;
          const inOnField = tCur < b._swapEndSec - EPS;
          const genWeight = (inOnField ? segDt : 0.35 * segDt) / b._genDenom;

          if (b._energyGen > 0) {
            st.energy = Math.min(120, st.energy + b._energyGen * genWeight);
          }
          if (b._decibelGen > 0) {
            grantDecibels(st.cid, b._decibelGen * genWeight * effScale, record);
          }

          // Anomaly buildup attribution
          const deltaAnom = b._rawAnom * effScale * st.anomMult * icefireMult * fracDt;
          if (deltaAnom > 0 && !ANOMALY_BAR_SPECS[st.bar]?.isRefringePool) {
            anomGauges[st.bar] = (anomGauges[st.bar] || 0) + deltaAnom;
            if (!st.nonDiluting) {
              if (!anomContribs[st.bar]) anomContribs[st.bar] = {};
              anomContribs[st.bar][st.cid] = (anomContribs[st.bar][st.cid] || 0) + deltaAnom;
            }
          }

          const rawMvSlice = b._rawMv * b._effFactor * fracDt;
          const isBlockInRealStun = inStun || !!b._forceFullStun;

          // Sunbringer Jinhen snapshot recording (tracked in both cycles for clean carry-over)
          if (hasSunbringer) {
            const instStunMult = isBlockInRealStun ? Number(env?.stunMultBase) || 1.50 : 1.0;
            const jinhenBoost = sunMLevel >= 2 ? 1.35 : 1.0;
            const scaledMvSlice = rawMvSlice * b._resourceScale;
            if (b.cid === "1601") {
              const recRate = b._jinmieRecordRate > 0 ? b._jinmieRecordRate : sunMLevel >= 2 ? 0.30 : 0;
              const maimFrac = b._triggersMaim ? Math.min(0.6, b._maimMvFrac || 0.25) : 0;
              const directRec = scaledMvSlice * (1 - maimFrac) * recRate * instStunMult * jinhenBoost;
              const maimRec = scaledMvSlice * maimFrac * 0.40 * instStunMult * jinhenBoost;
              const added = directRec + maimRec;
              jinhenPoolMv += added;
              if (b.cat === "ult") sunUltJinhenMv += added;
            } else if (b._triggersMaim) {
              const mateRec = scaledMvSlice * Math.min(0.85, b._maimMvFrac || 0.50) * 0.40 * instStunMult * jinhenBoost;
              jinhenPoolMv += mateRec;
              jinhenTeammateMv += mateRec;
            }
          }

          if (record) {
            st.mvTotal += rawMvSlice;
            st.mvWeightedScaleSum += rawMvSlice * b._resourceScale;
            st.mvTruncLost += b._rawMv * (1 - b._effFactor) * fracDt;

            b._totalTime += segDt;
            if (isBlockInRealStun) {
              b._realStunTime += segDt;
              st.mvRealStun += rawMvSlice;
            }
            if (b.phase === "stun") st.mvTagStun += rawMvSlice;

            if (nicoleActive) {
              st.covNicoleMv += rawMvSlice;
              b._nicoleTime += segDt;
            }
            if (rinaActive) {
              st.covRinaMv += rawMvSlice;
              b._rinaTime += segDt;
            }
            if (tCur < st.hormoneUntil - EPS) {
              st.covHormoneMv += rawMvSlice;
              b._hormoneTime += segDt;
            }
            if (frostbiteActive) {
              st.covFrostbiteMv += rawMvSlice;
              b._frostbiteTime += segDt;
            }
            if (windsweptActive && (st.bar === "Wind" || (contaminatedElem && resolveBarParentElem(st.bar) === contaminatedElem))) {
              st.covWindContamMv += rawMvSlice;
              b._windContamTime += segDt;
            }

            const catKey = b.cat === "qa" || b.cat === "parry" ? "dash" : st.catMv[b.cat] !== undefined ? b.cat : "basic";
            st.catMv[catKey] += rawMvSlice;

            squadActiveMvSum += rawMvSlice;
            astralStackWeightedSum += rawMvSlice * astralStacks;
            b._astralTimeSum += segDt * astralStacks;
            if (protoActive) {
              protoWeightedSum += rawMvSlice;
              b._protoTime += segDt;
            }
            if (swingActive) {
              swingWeightedSum += rawMvSlice;
              b._swingTime += segDt;
            }
            if (moonlightActive) {
              moonlightWeightedSum += rawMvSlice;
              b._moonlightTime += segDt;
            }
          }
        });

        // 3. Advance Daze / Stun Countdown over segDt (with 1.0s critical & chain pauses!)
        if (!inStun) {
          dazeGauge += totalDazeRate * segDt;
          if (record && dazeGauge > peakDaze) peakDaze = dazeGauge;
          if (dazeGauge >= dazeThreshold - 1e-4) {
            inStun = true;
            stunRemSec = maxStunDur;
            stunPauseRem = 1.0; // Official ZZZ 1.0s critical stun entry pause!
            dazeGauge = 0;
            if (record) {
              peakDaze = dazeThreshold;
              if (cycleNewStunStartSec === null) {
                cycleNewStunStartSec = tNext;
              }
              if (!autoStunTriggered || autoStunStartSec === 0) {
                autoStunTriggered = true;
                autoStunStartSec = tNext;
                autoStunEndSec = Math.min(cycleSec + 4.0, tNext + maxStunDur + 1.0);
              }
            }
            grantDecibels(leadDazeCid, 200, record);
          }
        } else {
          if (record) realStunSecCycle += segDt;
          if (stunPauseRem > EPS) {
            const consumedPause = Math.min(segDt, stunPauseRem);
            stunPauseRem = Math.max(0, stunPauseRem - consumedPause);
            const remDt = segDt - consumedPause;
            if (remDt > EPS) stunRemSec -= remDt;
          } else {
            stunRemSec -= segDt;
          }
          if (stunRemSec <= 1e-4) {
            inStun = false;
            stunRemSec = 0;
            stunPauseRem = 0;
            if (record) autoStunEndSec = tNext;
          }
        }

        // 4. Resolve Anomaly Bar Procs & Authentic Disorder / Wind Vortex / Lumiflux Refringe at tNext
        // Sort deterministically with Wind first so simultaneous Wind+Elemental procs always route via Vortex (never dual Disorder+Vortex).
        const orderedBars = Object.keys(barRates).sort((a, b) =>
          a === "Wind" ? -1 : b === "Wind" ? 1 : a.localeCompare(b)
        );
        for (const barStr of orderedBars) {
          const bar = barStr as AnomalyBarCode;
          const barSpec = ANOMALY_BAR_SPECS[bar];
          if (!barSpec || barSpec.isRefringePool) continue;
          const priorCount = barProcCounts[bar] || 0;
          const barThresh = barSpec.baseGauge * BOSS_ANOM_GAUGE_SCALE * anomResScale * calcAnomalyTaxThresholdMult(priorCount);
          if ((anomGauges[bar] || 0) >= barThresh - 1e-4) {
            anomGauges[bar] = Math.max(0, (anomGauges[bar] || 0) - barThresh);
            barProcCounts[bar] = priorCount + 1;

            const actorCid = barLeadCid[bar] || activeMembers[0].ch.id;
            const actorBlockIdx = barLeadBlockIdx[bar];
            const actorBlock = actorBlockIdx !== undefined ? sortedBlocks[actorBlockIdx] : null;
            const actorSt = agentStates.get(actorCid);
            const contribMap = anomContribs[bar] || {};
            const totContrib = Object.values(contribMap).reduce((a, v) => a + v, 0);
            const purity = totContrib > 0 ? (contribMap[actorCid] || 0) / totContrib : 1.0;
            anomContribs[bar] = {};

            if (record) {
              anomEvents.push({ t: tNext, bar, barZh: barSpec.zhName, cid: actorCid, purity });
            }
            grantDecibels(actorCid, 120, record);

            // Secondary debuffs using authentic barSpec.baseDurSec (Frost = 20s, Wind = 30s, others = 10s!)
            const ext = barDurExt[bar] || 0;
            const durSec = barSpec.baseDurSec + ext;
            if (bar === "Ice" || bar === "Frost") {
              frostbiteUntil = Math.max(frostbiteUntil, tNext + durSec);
              if (record) {
                buffWindows.push({
                  id: "frostbite",
                  label: bar === "Frost" ? "霜寒20s(+10%暴伤)" : "霜寒(+10%暴伤)",
                  kind: "debuff",
                  start: tNext,
                  end: tNext + durSec
                });
              }
            }
            if (bar === "Physical" || bar === "HonedEdge") {
              flinchUntil = Math.max(flinchUntil, tNext + durSec);
            }
            if (bar === "Frost") {
              icefireUntil = Math.max(icefireUntil, tNext + durSec);
            }

            // Wind (风化/污染/涡流): Windswept sets 30s (+20s Roxy AA) Contamination & triggers Vortex on active non-Wind anomaly (with 3.0s ICD)!
            if (bar === "Wind") {
              windsweptUntil = Math.max(windsweptUntil, tNext + durSec);
              let bestVortexBar: AnomalyBarCode | null = null;
              let bestVortexMv = -1;
              let bestVortexRem = 0;
              for (const [otherBarStr, activeInfo] of Object.entries(activeAnomalies)) {
                const otherBar = otherBarStr as AnomalyBarCode;
                if (otherBar === "Wind" || otherBar === "Lumiflux" || activeInfo.until <= tNext + EPS) continue;
                const otherSpec = ANOMALY_BAR_SPECS[otherBar];
                if (!otherSpec || otherSpec.isRefringePool || otherSpec.triggersVortex) continue;
                const tRem = activeInfo.until - tNext;
                const otherExt = barDurExt[otherBar] || 0;
                const mv = calcAuthenticVortexMv(otherBar, tRem, otherExt);
                if (mv > bestVortexMv) {
                  bestVortexMv = mv;
                  bestVortexBar = otherBar;
                  bestVortexRem = tRem;
                }
              }
              if (bestVortexBar) {
                const uSpec = ANOMALY_BAR_SPECS[bestVortexBar];
                const uElem = resolveBarParentElem(bestVortexBar);
                contaminatedBar = bestVortexBar;
                contaminatedElem = uElem;
                if (tNext - lastVortexSec < VORTEX_ICD_SEC - EPS) {
                  if (record) {
                    vortexIcdHits += 1;
                    pushDebuffWin("windswept", `风化·污染(${uSpec.zhName})`, tNext, tNext + durSec);
                  }
                } else {
                  lastVortexSec = tNext;
                  delete activeAnomalies[bestVortexBar];
                  grantDecibels(actorCid, 220, record);
                  const mvPct = Math.round(bestVortexMv * 100);
                  if (record) {
                    vortexEvents.push({
                      t: tNext,
                      triggerBar: "Wind",
                      underlayBar: bestVortexBar,
                      underlayZh: uSpec.zhName,
                      underlayElem: uElem,
                      actorCid,
                      tRem: bestVortexRem,
                      mvPct,
                      triggeredByWind: true
                    });
                    if (actorBlock) {
                      actorBlock._vortexEvent = {
                        t: Number(tNext.toFixed(2)),
                        underlayBar: bestVortexBar,
                        underlayZh: uSpec.zhName,
                        tRem: Number(bestVortexRem.toFixed(1)),
                        mvPct,
                        triggeredByWind: true
                      };
                    }
                    settlementEvents.push({
                      t: tNext,
                      kind: "vortex",
                      cid: actorCid,
                      label: `涡流·${uSpec.zhName} ${mvPct}%`,
                      mvValue: mvPct,
                      detail: `风化引爆底色【${uSpec.zhName}】(余${bestVortexRem.toFixed(1)}s) 触发【风化涡流】AoE结算 (${mvPct}%)，目标进入${uSpec.zhName}污染状态`
                    });
                    pushDebuffWin("windswept", `风化·污染(${uSpec.zhName})`, tNext, tNext + durSec);
                  }
                }
              } else if (record) {
                pushDebuffWin("windswept", ext > 0 ? "风化·污染50s" : "风化·污染30s", tNext, tNext + durSec);
              }
            } else if (barSpec.canTriggerDisorder !== false) {
              // While Windswept is active, non-Wind non-Lumiflux Anomaly procs are intercepted into Wind Vortex
              // (REPLACING Regular Disorder — never double-settling Disorder + Vortex on the same proc!) with 3.0s Vortex ICD.
              const windIsActiveNow =
                tNext < windsweptUntil - EPS ||
                Boolean(activeAnomalies.Wind && activeAnomalies.Wind.until > tNext + EPS);
              if (windIsActiveNow) {
                const uElem = resolveBarParentElem(bar);
                const prevContam = contaminatedBar;
                contaminatedBar = bar;
                contaminatedElem = uElem;
                // Overwrite any prior non-Wind non-Lumiflux active anomaly slot cleanly
                for (const otherBarStr of Object.keys(activeAnomalies)) {
                  if (otherBarStr !== "Wind" && otherBarStr !== "Lumiflux" && otherBarStr !== bar) {
                    delete activeAnomalies[otherBarStr];
                  }
                }
                if (tNext - lastVortexSec < VORTEX_ICD_SEC - EPS) {
                  if (record) {
                    vortexIcdHits += 1;
                    if (prevContam !== bar) {
                      pushDebuffWin("windswept", `风化·污染(${barSpec.zhName})`, tNext, Math.max(tNext + durSec, windsweptUntil));
                    }
                  }
                } else {
                  lastVortexSec = tNext;
                  const vMv = calcAuthenticVortexMv(bar, durSec, ext);
                  const mvPct = Math.round(vMv * 100);
                  grantDecibels(actorCid, 220, record);
                  if (record) {
                    vortexEvents.push({
                      t: tNext,
                      triggerBar: bar,
                      underlayBar: bar,
                      underlayZh: barSpec.zhName,
                      underlayElem: uElem,
                      actorCid,
                      tRem: durSec,
                      mvPct,
                      triggeredByWind: false
                    });
                    if (actorBlock) {
                      actorBlock._vortexEvent = {
                        t: Number(tNext.toFixed(2)),
                        underlayBar: bar,
                        underlayZh: barSpec.zhName,
                        tRem: Number(durSec.toFixed(1)),
                        mvPct,
                        triggeredByWind: false
                      };
                    }
                    settlementEvents.push({
                      t: tNext,
                      kind: "vortex",
                      cid: actorCid,
                      label: `涡流·${barSpec.zhName} ${mvPct}%`,
                      mvValue: mvPct,
                      detail: `风化状态下触发【${barSpec.zhName}】引起【风化涡流】AoE结算 (${mvPct}%)，刷新单一污染属性为${barSpec.zhName}`
                    });
                    if (prevContam !== bar) {
                      pushDebuffWin("windswept", `风化·污染(${barSpec.zhName})`, tNext, Math.max(tNext + durSec, windsweptUntil));
                    }
                  }
                }
              } else {
                // Regular Disorder check (ONLY when Windswept is NOT active; includes Alice Physical Disorder bonus!)
                let bestUnderlay: AnomalyBarCode | null = null;
                let bestUnderlayMv = -1;
                let bestUnderlayRem = 0;
                for (const [otherBarStr, activeInfo] of Object.entries(activeAnomalies)) {
                  const otherBar = otherBarStr as AnomalyBarCode;
                  if (otherBar === bar || activeInfo.until <= tNext + EPS) continue;
                  const otherSpec = ANOMALY_BAR_SPECS[otherBar];
                  if (!otherSpec || otherSpec.canTriggerDisorder === false) continue;
                  const tRem = activeInfo.until - tNext;
                  const otherExt = barDurExt[otherBar] || 0;
                  const aliceExtraMv = calcAlicePhysicalDisorderMvBonus(activeMembers, otherBar, tRem);
                  const mv = calcAuthenticDisorderMv(otherBar, tRem, otherExt, aliceExtraMv);
                  if (mv > bestUnderlayMv) {
                    bestUnderlayMv = mv;
                    bestUnderlay = otherBar;
                    bestUnderlayRem = tRem;
                  }
                }
                if (bestUnderlay) {
                  if (tNext - lastDisorderSec < DISORDER_ICD_SEC - EPS) {
                    if (record) {
                      disorderEvents.push({
                        t: tNext,
                        triggerBar: bar,
                        underlayBar: bestUnderlay,
                        underlayZh: ANOMALY_BAR_SPECS[bestUnderlay].zhName,
                        tRem: bestUnderlayRem,
                        mvPct: 0,
                        icdBlocked: true
                      });
                    }
                  } else {
                    lastDisorderSec = tNext;
                    delete activeAnomalies[bestUnderlay];
                    grantDecibels(actorCid, 220, record);
                    if (record) {
                      disorderEvents.push({
                        t: tNext,
                        triggerBar: bar,
                        underlayBar: bestUnderlay,
                        underlayZh: ANOMALY_BAR_SPECS[bestUnderlay].zhName,
                        tRem: bestUnderlayRem,
                        mvPct: Math.round(bestUnderlayMv * 100),
                        icdBlocked: false
                      });
                    }
                  }
                }
              }
            }

            // Lumiflux (Remielle 1581): ANY non-Lumiflux Anomaly proc triggers Refringe + stores a Voidflare!
            if (hasRemielle && bar !== "Lumiflux") {
              refringeNodes = (refringeNodes % 4) + 1;
              if (voidflareQueue.length >= 6) voidflareQueue.shift();
              voidflareQueue.push({
                bar,
                barZh: barSpec.zhName,
                sourceCid: actorCid,
                tStored: tNext
              });
              if (record) {
                voidflareCount += 1;
                refringeEvents.push({
                  t: tNext,
                  bar,
                  barZh: barSpec.zhName,
                  sourceCid: actorCid,
                  nodeIdx: refringeNodes,
                  voidflareAfter: voidflareQueue.length
                });
              }
            }

            activeAnomalies[bar] = {
              start: tNext,
              until: tNext + durSec,
              ownerCid: actorCid,
              ownerAtk: actorSt?.estAtk || 2800
            };
          }
        }

        tCur = tNext;
      }

      // Trigger discrete events at tEnd
      fireEventsAt(tEnd);
    }

    if (record && (dazeCurve.length === 0 || dazeCurve[dazeCurve.length - 1].t < cycleSec - 0.05)) {
      emitCurveSample(cycleSec);
    }
  };

  // === CYCLE 0 (Warm-Up Pass) -> Periodic Wrap -> CYCLE 1 (Steady-State Measurement Pass) ===
  runSingleCycle(false);

  // Periodic boundary wrap: shift active timers by -cycleSec so Cycle 1 begins in steady state!
  nicoleUntil = nicoleUntil > cycleSec ? nicoleUntil - cycleSec : -1;
  rinaUntil = rinaUntil > cycleSec ? rinaUntil - cycleSec : -1;
  protoUntil = protoUntil > cycleSec ? protoUntil - cycleSec : -1;
  swingUntil = swingUntil > cycleSec ? swingUntil - cycleSec : -1;
  moonlightUntil = moonlightUntil > cycleSec ? moonlightUntil - cycleSec : -1;
  frostbiteUntil = frostbiteUntil > cycleSec ? frostbiteUntil - cycleSec : -1;
  flinchUntil = flinchUntil > cycleSec ? flinchUntil - cycleSec : -1;
  icefireUntil = icefireUntil > cycleSec ? icefireUntil - cycleSec : -1;
  windsweptUntil = windsweptUntil > cycleSec ? windsweptUntil - cycleSec : -1;
  if (windsweptUntil <= 0) {
    contaminatedBar = null;
    contaminatedElem = null;
  }
  prismUntil = prismUntil > cycleSec ? prismUntil - cycleSec : -1;
  if (voidflareQueue.length > 0) {
    voidflareQueue = voidflareQueue.slice(-3).map((vf) => ({ ...vf, tStored: vf.tStored - cycleSec }));
  }
  if (astralUntil > cycleSec) {
    astralUntil -= cycleSec;
  } else {
    astralUntil = -1;
    astralStacks = 0;
  }
  lastDisorderSec -= cycleSec;
  lastVortexSec -= cycleSec;

  agentStates.forEach((st) => {
    st.hormoneUntil = st.hormoneUntil > cycleSec ? st.hormoneUntil - cycleSec : -1;
    st.hormoneReadyAt = Math.max(0, st.hormoneReadyAt - cycleSec);
    // Keep steady-state carried Energy & Decibels (never reset to fake 68E/1950D!)
    st.energy = Math.max(0, Math.min(120, st.energy));
    st.decibel = Math.max(0, Math.min(st.decibelCap, st.decibel));
  });

  for (const barStr of Object.keys(activeAnomalies)) {
    const info = activeAnomalies[barStr];
    if (info.until > cycleSec) {
      info.start -= cycleSec;
      info.until -= cycleSec;
    } else {
      delete activeAnomalies[barStr];
    }
  }

  // Carry over Stun / Daze cleanly across Cycle 0 -> Cycle 1 periodic boundary:
  // In a structured out-of-stun -> stun-burst rotation (tagStunStartSec >= 1.5s), the next rotation
  // begins AFTER boss stun recovery rather than letting leftover post-burst stun eat Phase 1/2 Daze!
  const hasStructuredOutToStun =
    Number.isFinite(tagStunStartSec) &&
    tagStunStartSec >= 1.5 &&
    sortedBlocks.some((b) => b.phase === "out" && b._startSec < tagStunStartSec);
  if (inStun) {
    if (stunRemSec <= 1e-6 || hasStructuredOutToStun) {
      inStun = false;
      stunRemSec = 0;
      stunPauseRem = 0;
      carriedStunAtWrap = 0;
    } else {
      stunPauseRem = Math.max(0, stunPauseRem);
      carriedStunAtWrap = stunRemSec;
    }
    dazeGauge = 0;
  } else {
    carriedStunAtWrap = 0;
    if (dazeGauge > dazeThreshold * 0.65) {
      dazeGauge = dazeThreshold * 0.65;
    }
  }

  runSingleCycle(true);

  // Finalize per-block telemetry & stun-desync diagnostics (on cloned workBlocks ONLY!)
  let stunDesyncBlocks = 0;
  const blockTelemetryById: Record<string, any> = {};
  sortedBlocks.forEach((b) => {
    const totT = b._totalTime || 0;
    const invT = totT > 1e-6 ? 1.0 / totT : 0;
    b._realStunFrac = totT > 1e-6 ? b._realStunTime * invT : b.phase === "stun" ? 1 : 0;
    b._covNicole = totT > 1e-6 ? b._nicoleTime * invT : 0;
    b._covRina = totT > 1e-6 ? b._rinaTime * invT : 0;
    b._covHormone = totT > 1e-6 ? b._hormoneTime * invT : 0;
    b._covFrostbite = totT > 1e-6 ? b._frostbiteTime * invT : 0;
    b._covWindContam = totT > 1e-6 ? b._windContamTime * invT : 0;
    b._covProto = totT > 1e-6 ? b._protoTime * invT : 0;
    b._covSwing = totT > 1e-6 ? b._swingTime * invT : 0;
    b._covMoonlight = totT > 1e-6 ? b._moonlightTime * invT : 0;
    b._avgAstral = totT > 1e-6 ? b._astralTimeSum * invT : 0;

    const st = agentStates.get(b.cid);
    const effMv = b._rawMv * (b._effFactor ?? 1.0);
    b._effMv = effMv * (b._resourceScale ?? 1.0);
    b._mvShareOfAgent = st && st.mvTotal > 0 ? effMv / st.mvTotal : 0;

    if (autoStunTriggered && b.phase === "stun" && b._realStunFrac < 0.25) {
      stunDesyncBlocks += 1;
    }
    if (b.id) blockTelemetryById[b.id] = b;
  });

  const hasStunMember = activeMembers.some((m) => m.ch.wt === "Stun");
  if (stunDesyncBlocks > 0 && hasStunMember && autoStunStartSec !== null) {
    tlDiagnostics.push(
      `[失衡对轴偏移] 排轴中有 ${stunDesyncBlocks} 个标记为「失衡期」的爆发块在 Boss 实际打满失衡(${autoStunStartSec.toFixed(1)}s)前就已出手，未吃到失衡易伤倍率`
    );
  }

  // Resolve Effective Stun Window timestamps
  let stunStartSec = tagStunStartSec;
  let stunEndSec = tagStunEndSec;
  if (autoStunTriggered && autoStunStartSec !== null) {
    stunStartSec = autoStunStartSec;
    stunEndSec = autoStunEndSec ?? Math.min(cycleSec, autoStunStartSec + maxStunDur);
  } else if (!Number.isFinite(stunStartSec)) {
    stunStartSec = cycleSec * 0.52;
    stunEndSec = cycleSec;
  }

  const dazeFillRatio = autoStunTriggered ? 1.0 : Math.max(0.15, Math.min(0.99, peakDaze / dazeThreshold));
  const bossStunIntervalSec = autoStunTriggered
    ? cycleSec
    : Number(Math.max(cycleSec, cycleSec / Math.max(0.38, dazeFillRatio)).toFixed(2));

  // Cached scale-invariant Reference 1-Rotation MV Budget per Cid (no repeated generateSmartTimeline!)
  const refMvByCid = getCachedRefMvByCid(activeMembers, env);

  const carryCid = activeMembers[0].ch.id;
  const hasNicole = activeMembers.some((m) => m.ch.id === "1031");
  const hasRina = activeMembers.some((m) => m.ch.id === "1211");

  const nicoleCovByCid: Record<string, number> = {};
  const rinaCovByCid: Record<string, number> = {};
  const hormoneCovByCid: Record<string, number> = {};
  const frostbiteCovByCid: Record<string, number> = {};
  const windContamCovByCid: Record<string, number> = {};
  const resourceScaleByCid: Record<string, number> = {};
  const mvVolumeByCid: Record<string, number> = {};
  const sharesByCid: Record<string, any> = {};
  const stunShareByCid: Record<string, number> = {};
  const truncLoss: number[] = [];
  const slotWeightMult: number[] = [];
  const ultsPerCycle: number[] = [];
  const agentTelemetry: any[] = [];

  const mainMv = Math.max(1, agentStates.get(carryCid)?.mvTotal || 1);

  activeMembers.forEach((m, i) => {
    const cid = m.ch.id;
    const st = agentStates.get(cid)!;
    const tot = st.mvTotal;
    const tr = st.mvTruncLost;
    truncLoss.push(tot + tr > 0 ? tr / (tot + tr) : 0);

    const resScale = tot > 0 ? Math.max(0.45, Math.min(1.05, st.mvWeightedScaleSum / tot)) : 1.0;
    resourceScaleByCid[cid] = resScale;

    const refMv = Math.max(1200, refMvByCid[cid] || 2400);
    const mvVol = Math.max(0.12, Math.min(2.60, st.mvWeightedScaleSum / refMv));
    mvVolumeByCid[cid] = mvVol;

    const nCov = hasNicole && tot > 0 ? Math.min(1.0, Math.max(0.20, st.covNicoleMv / tot)) : 1.0;
    const rCov = hasRina && tot > 0 ? Math.min(1.0, Math.max(0.25, st.covRinaMv / tot)) : 1.0;
    const hCov = st.fourPc === "激素" && tot > 0 ? Math.min(1.0, Math.max(0.15, st.covHormoneMv / tot)) : 1.0;
    const fCov = tot > 0 ? Math.min(1.0, st.covFrostbiteMv / tot) : 0;
    const wCov = tot > 0 ? Math.min(1.0, st.covWindContamMv / tot) : 0;

    nicoleCovByCid[cid] = nCov;
    rinaCovByCid[cid] = rCov;
    hormoneCovByCid[cid] = hCov;
    frostbiteCovByCid[cid] = fCov;
    windContamCovByCid[cid] = wCov;

    if (st.fourPc === "激素" && hCov < 0.62 && i === 0) {
      tlDiagnostics.push(
        `[激素朋克断档] ${st.name} 携带【激素朋克4】(进场10s加成/20s冷却)，因前期过早切入站场导致主力爆发覆盖率仅 ${(hCov * 100).toFixed(0)}%`
      );
    }

    if (tot > 0) {
      const asShare = Math.min(0.75, Math.max(0, m.ch.prof?.shares?.aftershock || 0));
      const maimShare = Math.min(0.65, Math.max(0, m.ch.prof?.shares?.maim || 0));
      const nonSpecScale = Math.max(0.10, 1.0 - asShare - maimShare);
      sharesByCid[cid] = {
        basic: (st.catMv.basic / tot) * nonSpecScale,
        dash: (st.catMv.dash / tot) * nonSpecScale,
        ex: (st.catMv.ex / tot) * nonSpecScale,
        chain: (st.catMv.chain / tot) * nonSpecScale,
        ult: (st.catMv.ult / tot) * nonSpecScale,
        aftershock: asShare,
        ...(maimShare > 0 ? { maim: maimShare } : {})
      };

      if (autoStunTriggered) {
        stunShareByCid[cid] = Math.min(0.96, Math.max(0.12, st.mvRealStun / tot));
      } else {
        const steadyRatio = Math.min(0.65, maxStunDur / Math.max(16.0, bossStunIntervalSec));
        const tagShare = st.mvTagStun / tot;
        stunShareByCid[cid] = Math.min(0.75, Math.max(0.22, steadyRatio * (0.85 + 0.65 * tagShare)));
      }
    }

    slotWeightMult.push(i === 0 ? 1.0 : Math.min(1.35, Math.max(0.45, tot / mainMv / 0.42)));
    const steadyUlts = Math.max(
      0.50,
      Math.min(1.65, st.ultsUsed > 0 ? Math.min(st.ultsUsed, st.decibelEarned / 3000 + st.freeUltsUsed + 0.15) : st.decibelEarned / 3000)
    );
    ultsPerCycle.push(steadyUlts);

    agentTelemetry.push({
      cid,
      name: st.name,
      slotIdx: m.slotIdx,
      fourPc: st.fourPc,
      resourceType: st.resourceType,
      erPerSec: Number(st.erPerSec.toFixed(2)),
      energyStart: Math.round(st.energyStart),
      energyMin: Math.round(st.energyMin),
      energyEnd: Math.round(st.energy),
      energyNet: Math.round(st.energy - st.energyStart),
      energyDeficits: st.energyDeficits,
      decibelCap: st.decibelCap,
      decibelStart: Math.round(st.decibelStart),
      decibelEarned: Math.round(st.decibelEarned),
      decibelPeak: Math.round(st.decibelPeak),
      decibelEnd: Math.round(st.decibel),
      decibelNet: Math.round(st.decibel - st.decibelStart),
      decibelDeficits: st.decibelDeficits,
      ultsUsed: Number(st.ultsUsed.toFixed(2)),
      steadyUltsPerCycle: Number(steadyUlts.toFixed(2)),
      freeUltsUsed: st.freeUltsUsed,
      nicoleCov: hasNicole ? nCov : null,
      rinaCov: hasRina ? rCov : null,
      hormoneCov: st.fourPc === "激素" ? hCov : null,
      frostbiteCov: fCov,
      windContamCov: wCov,
      resourceScale: Number(resScale.toFixed(3)),
      mvVolume: Number(mvVol.toFixed(3))
    });
  });

  // Aggregate Disorder, Polarity Disorder, Wind Vortex & Lumiflux Refringe/Luminize telemetry
  const validDisorders = disorderEvents.filter((d) => !d.icdBlocked);
  const regularDisorders = validDisorders.filter((d) => !d.isPolarity);
  const polarityDisorderCount = validDisorders.filter((d) => d.isPolarity).length;
  const disorderIcdHits = disorderEvents.filter((d) => d.icdBlocked).length;
  const disorderCount = validDisorders.length;
  const disorderAvgMv =
    regularDisorders.length > 0
      ? regularDisorders.reduce((s, d) => s + d.mvPct / 100.0, 0) / regularDisorders.length
      : disorderCount > 0
      ? validDisorders.reduce((s, d) => s + d.mvPct / 100.0, 0) / disorderCount
      : null;
  const disorderAvgRemSec =
    regularDisorders.length > 0
      ? regularDisorders.reduce((s, d) => s + d.tRem, 0) / regularDisorders.length
      : disorderCount > 0
      ? validDisorders.reduce((s, d) => s + d.tRem, 0) / disorderCount
      : null;

  const vortexCount = vortexEvents.length;
  const vortexAvgMv =
    vortexCount > 0
      ? vortexEvents.reduce((s, v) => s + v.mvPct / 100.0, 0) / vortexCount
      : null;
  const refringeCount = refringeEvents.length;
  const luminizeCount = luminizeEvents.length;

  const hugoTotalizeRemSec =
    hugoRemSamples.length > 0
      ? Number((hugoRemSamples.reduce((a, v) => a + v, 0) / hugoRemSamples.length).toFixed(2))
      : null;
  const hugoTotalizeMvPct =
    hugoTotalizeRemSec !== null ? Math.round(calcHugoTotalizeMvPct(hugoTotalizeRemSec)) : null;

  // Squad-level set coverages
  const astralStacksAvg =
    squadActiveMvSum > 0 ? Math.min(3.0, Math.max(0, astralStackWeightedSum / squadActiveMvSum)) : 0;
  const protoCov = squadActiveMvSum > 0 ? Math.min(1.0, protoWeightedSum / squadActiveMvSum) : 0;
  const swingCov =
    activeMembers.some((m) => (m.fourPc || m.cfg?.fourPc || m.ch.def4pc) === "摇摆") && squadActiveMvSum > 0
      ? Math.min(1.0, Math.max(0.25, swingWeightedSum / squadActiveMvSum))
      : null;
  const moonlightCov =
    activeMembers.some((m) => m.ch.wt === "Support" && (m.fourPc || m.cfg?.fourPc || m.ch.def4pc) === "月光") && squadActiveMvSum > 0
      ? Math.min(1.0, Math.max(0.50, moonlightWeightedSum / squadActiveMvSum))
      : null;

  // Assist Point Economy in Timeline
  const totalChains = sortedBlocks.filter((b) => b.cat === "chain").length;
  const totalUlts = agentTelemetry.reduce((s, a) => s + a.ultsUsed, 0);
  const assistEarned = Math.min(9.0, totalChains * 1.0 + totalUlts * 1.35);
  const costPerParry = activeMembers.some((m) => m.ch.wt === "Defense" || m.ch.id === "1161") ? 0.85 : 1.15;
  const assistSpent = parryCount * costPerParry;
  const assistNet = assistEarned - assistSpent;

  return {
    active: true,
    blockCount: sortedBlocks.length,
    seqCycleSec,
    cycleSec,
    savedSec,
    overlapPct,
    safeSwaps,
    exposedSwaps,
    exposedSec,
    stunStartSec,
    stunEndSec,
    outStunSec:
      carriedStunAtWrap > 1e-6 && realStunSecCycle > 0
        ? Math.max(2.0, cycleSec - realStunSecCycle)
        : Math.max(2.0, stunStartSec),
    inStunSec:
      carriedStunAtWrap > 1e-6 && realStunSecCycle > 0
        ? Math.max(2.5, realStunSecCycle)
        : Math.max(2.5, stunEndSec - stunStartSec),
    bossStunIntervalSec,
    nicoleCov: hasNicole ? nicoleCovByCid[carryCid] : null,
    rinaCov: hasRina ? rinaCovByCid[carryCid] : null,
    hormoneCov: agentTelemetry[0]?.hormoneCov ?? null,
    protoCov,
    swingCov,
    moonlightCov,
    astralStacksAvg,
    nicoleCovByCid,
    rinaCovByCid,
    hormoneCovByCid,
    frostbiteCovByCid,
    windContamCovByCid,
    totalQA: Math.max(0, totalQA),
    parryCount,
    assistEarned,
    assistSpent,
    assistNet,
    chainCountCarry: Math.max(1, chainCountCarry),
    truncLoss,
    buffWindows,
    sharesByCid,
    stunShareByCid,
    slotWeightMult,
    ultsPerCycle,
    resourceScaleByCid,
    mvVolumeByCid,
    agentTelemetry,
    dazeCurve,
    autoStunTriggered,
    autoStunStartSec,
    autoStunEndSec,
    carriedStunAtWrap: Number(carriedStunAtWrap.toFixed(2)),
    dazeFillRatio,
    totalizeTriggered,
    stunDesyncBlocks,
    anomEvents,
    disorderEvents,
    disorderCount,
    polarityDisorderCount,
    disorderAvgMv,
    disorderAvgRemSec,
    disorderIcdHits,
    vortexEvents,
    vortexCount,
    vortexAvgMv,
    vortexIcdHits,
    refringeEvents,
    refringeCount,
    voidflareCount,
    luminizeEvents,
    luminizeCount,
    settlementEvents,
    hugoTotalizeRemSec,
    hugoTotalizeMvPct,
    jinmieTotalMv: Math.round(jinmieTotalMv),
    tlDiagnostics,
    annotatedBlocks: sortedBlocks,
    blockTelemetryById
  };
}
