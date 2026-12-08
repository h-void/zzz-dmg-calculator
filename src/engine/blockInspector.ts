// ============================================================================
// Per-Move / Per-Block Damage & Real-Time Multiplier Inspector
// ============================================================================
// Computes the instantaneous multiplier structure and expected damage share
// for any individual action block in the interactive Gantt swap timeline,
// using shared pure math primitives from `formulas.ts` (zero drift with simulator.ts).
// ============================================================================

import {
  calcCritMult,
  calcDirectDmgMult,
  calcHormoneAtkPct,
  calcMiasmaAwareDefMult,
  calcMiasmaDmgTakenMult,
  calcNicoleShredBuff,
  calcRinaPenBuff,
  calcSharpDmgMult,
  calcSheerDmgMult,
  resolveMiasmaParams
} from "./formulas";

export interface BlockBuffStatus {
  id: string;
  label: string;
  effectText: string;
  coverage: number; // 0..1
  active: boolean;
}

export interface BlockSettlementInfo {
  kind: "jinmie" | "totalize" | "polarity" | "vortex" | "luminize";
  label: string;
  bonusDmg: number;
  detailText: string;
}

export interface TimelineBlockDamageDetail {
  agentName: string;
  slotIdx: number;
  formulaType: string;
  blockDmg: number;
  pctOfAgent: number;
  pctOfTeam: number;
  effMv: number;
  rawMv: number;
  truncFactor: number;
  resourceFactor: number;
  baseLabel: string;
  baseVal: number;
  critM: number;
  dmgM: number;
  defM: number;
  resM: number;
  stunMult: number;
  miasmaMult: number;
  realStunFrac: number;
  catSpecBonus: number;
  buffs: BlockBuffStatus[];
  settlementInfo?: BlockSettlementInfo | null;
}

const CAT_LABELS_ZH: Record<string, string> = {
  basic: "普攻/蓄力",
  dash: "闪反/振刀",
  ex: "强化特殊技",
  chain: "连携技",
  ult: "终结技",
  qa: "快速支援",
  aftershock: "追击",
  maim: "毁伤/痛击",
  jinmie: "烬灭结算",
  totalize: "决算瞬结",
  vortex: "风蚀·涡流结算",
  luminize: "流明·耀化结算",
  refringe: "流明折光",
  genesis_flare: "燎源焚爆"
};

export function getMoveCatLabelZh(cat: string): string {
  return CAT_LABELS_ZH[cat] || cat;
}

function resolveSlotCoreScale(sr: any): number {
  const lv = Number(sr?.cfg?.coreLv ?? sr?.coreLv ?? 6);
  const clamped = Math.max(0, Math.min(6, Math.round(lv)));
  return 0.45 + (clamped / 6.0) * 0.55;
}

/**
 * Evaluates instantaneous multipliers and expected damage for a single timeline block
 * by adjusting the slot's average multipliers for this block's exact stun window,
 * skill category bonus, short-duration buff overlaps, truncation, and resource scaling.
 */
export function evaluateTimelineBlockDetail(
  blk: any,
  sim: any,
  env: any,
  tl: any
): TimelineBlockDamageDetail | null {
  if (!blk || !sim?.slotResults?.length) return null;
  const tele =
    (blk.id !== undefined ? tl?.blockTelemetryById?.[blk.id] : null) ??
    (blk.uid !== undefined ? tl?.blockTelemetryById?.[blk.uid] : null) ??
    tl?.annotatedBlocks?.find(
      (ab: any) => (blk.id !== undefined && ab.id === blk.id) || (blk.uid !== undefined && ab.uid === blk.uid)
    ) ??
    null;
  const b = tele ? { ...blk, ...tele } : blk;

  const sr = sim.slotResults.find((r: any) => r.ch?.id === b.cid) || sim.slotResults[0];
  if (!sr || !sr.bd) return null;

  const bd = sr.bd;
  const ledger = bd.ledger;
  const ch = sr.ch;
  const wt = ch.wt;
  const activeResults: any[] = sim.slotResults || [];

  const nicoleSlot = activeResults.find((r) => r.ch?.id === "1031") || null;
  const rinaSlot = activeResults.find((r) => r.ch?.id === "1211") || null;
  const hasNicole = Boolean(nicoleSlot);
  const hasRina = Boolean(rinaSlot);
  const hasHormone = sr.fourPc === "激素";
  const hasAstral = activeResults.some((r) => r.fourPc === "静听");
  const hasSwing = activeResults.some((r) => r.fourPc === "摇摆");
  const hasMoonlight = activeResults.some((r) => r.fourPc === "月光");
  const hasProto = activeResults.some((r) => r.fourPc === "原始");
  const hasIceOrFrost = activeResults.some((r) => r.ch?.eb === "Ice");

  const realStunFrac = Number(b._realStunFrac ?? (b.phase === "stun" ? 1 : 0));
  const covNicole = Number(b._covNicole ?? 0);
  const covRina = Number(b._covRina ?? 0);
  const covHormone = Number(b._covHormone ?? 0);
  const covFrostbite = Number(b._covFrostbite ?? 0);
  const covProto = Number(b._covProto ?? 0);
  const covSwing = Number(b._covSwing ?? 0);
  const covMoonlight = Number(b._covMoonlight ?? 0);
  const avgAstral = Number(b._avgAstral ?? 0);

  const truncFactor = Number(b._effFactor ?? 1.0);
  const resourceFactor = Number(b._resourceScale ?? 1.0);

  // Instantaneous Stun multiplier for this block
  const inStunVal = Number(bd.inStunVal ?? env?.stunMultBase ?? 1.5);
  const outStunVal = Number(bd.outStunVal ?? 1.0);
  const blockStunMult = realStunFrac * inStunVal + (1 - realStunFrac) * outStunVal;

  // Authentic Miasma Shield params (DMG Taken reduction applies to ALL specialties incl. Rupture!)
  const miasma = resolveMiasmaParams(env);
  const miasmaMult = calcMiasmaDmgTakenMult(miasma);

  // Instantaneous Skill-Category DMG% multiplier adjustment (strictly universal base + per-cat bonus, no double-count!)
  const catKey = b.cat === "qa" || b.cat === "parry" ? "dash" : b.cat;
  const catSpecBonus = Number(bd.catSpecBonus?.[catKey] || 0);
  const avgSkillWeighted = Number(ledger?.dmg?.skillCatWeighted || 0);
  const universalBaseDmg = Number(bd.universalDmgBonus ?? bd.baseDmgBonus ?? 0);
  const avgDirectDmgMult = Number(bd.directDmgMult ?? ledger?.dmg?.directDmgMult ?? 1.0);
  const windCtx = sim.ctx?.anomCtx?.windContext;
  const lumCtx = sim.ctx?.anomCtx?.luminizeContext;
  const windElemShare =
    windCtx?.active
      ? Number(
          windCtx.contaminatedShareByElem?.[ch.eb] ??
            (ch.eb === "Wind"
              ? windCtx.windUptime
              : ch.eb !== "Lumiflux" && windCtx.contaminatedElems?.includes(ch.eb)
              ? windCtx.windUptime
              : 0)
        )
      : 0;
  const windElemBonus =
    windCtx?.active
      ? Number(
          windCtx.directDmgBonusByElem?.[ch.eb] ??
            (windElemShare > 0 ? windElemShare * (windCtx.tempestCoef || 0.10) : Math.max(0, avgDirectDmgMult - 1.0))
        )
      : 0;
  // Reconcile instantaneous Wind Contamination window if timeline annotated `_covWindContam`
  const covWindContam =
    b._covWindContam !== undefined
      ? Math.max(0, Math.min(1, Number(b._covWindContam)))
      : windElemShare;
  const instDirectDmgMult =
    b._covWindContam !== undefined && windCtx?.active && ch.eb !== "Lumiflux" && windCtx.windUptime > 1e-6
      ? 1.0 + covWindContam * (windElemBonus / Math.max(1e-6, windCtx.windUptime))
      : avgDirectDmgMult;

  const sheerDmgZone = Number(bd.sheerDmgZone ?? (wt === "Rupture" ? Math.max(0, Number(ledger?.dmg?.indepMult ?? 1) - 1) : 0));
  const sharpDmgZone = Number(bd.sharpDmgZone ?? (wt === "Armorer" ? Math.max(0, Number(ledger?.dmg?.indepMult ?? 1) - 1) : 0));

  // Adjust DMG% for instantaneous short-buff overlaps vs cycle average
  let shortBuffDelta = 0;
  if (hasAstral && tl) {
    const avgStacks = Number(tl.astralStacksAvg ?? sim.qaSwap?.astralStacks ?? 0);
    shortBuffDelta += (avgAstral - avgStacks) * 0.08;
  }
  if (hasSwing && tl) {
    const avgSwing = Number(tl.swingCov ?? 1.0);
    shortBuffDelta += (covSwing - avgSwing) * 0.15;
  }
  if (hasMoonlight && tl) {
    const avgMl = Number(tl.moonlightCov ?? 1.0);
    shortBuffDelta += (covMoonlight - avgMl) * 0.18;
  }
  if (hasProto && tl) {
    const avgProto = Number(tl.protoCov ?? 0.7);
    shortBuffDelta += (covProto - avgProto) * 0.15;
  }

  const instUniversalDmg = universalBaseDmg + shortBuffDelta;
  const blockDmgM =
    wt === "Rupture"
      ? calcSheerDmgMult(instUniversalDmg, catSpecBonus, sheerDmgZone, instDirectDmgMult, miasmaMult)
      : wt === "Armorer"
      ? calcSharpDmgMult(instUniversalDmg, catSpecBonus, sharpDmgZone, instDirectDmgMult, miasmaMult)
      : calcDirectDmgMult(instUniversalDmg, catSpecBonus, instDirectDmgMult, miasmaMult);

  // Reference cycle-average Direct/Skill DMG multiplier for ratio comparison (prevents Anomaly anomDmgM mismatch! #8 H2)
  const refAvgDmgM =
    bd.directDmgM !== undefined
      ? Number(bd.directDmgM)
      : wt === "Rupture"
      ? calcSheerDmgMult(universalBaseDmg, avgSkillWeighted, sheerDmgZone, avgDirectDmgMult, miasmaMult)
      : wt === "Armorer"
      ? calcSharpDmgMult(universalBaseDmg, avgSkillWeighted, sharpDmgZone, avgDirectDmgMult, miasmaMult)
      : ch.prof?.anom_split
      ? calcDirectDmgMult(universalBaseDmg, avgSkillWeighted, avgDirectDmgMult, miasmaMult)
      : Number(bd.dmgM || 1.0);

  // Adjust Base ATK for Hormone Punk window using shared formulas.ts `calcHormoneAtkPct` (0.25 * fUptime)
  let blockBaseVal = Number(bd.baseVal || 0);
  if (hasHormone && wt !== "Armorer") {
    const avgHorm = Number(tl?.hormoneCovByCid?.[ch.id] ?? 0.55);
    const fUptime = Number(sr.cfg?.fourPcUptime ?? 1.0);
    const hormAtkPct = calcHormoneAtkPct(fUptime);
    const hormAtkDelta = (covHormone - avgHorm) * hormAtkPct * Number(sr.st?.init_atk || 0);
    if (wt === "Rupture") {
      blockBaseVal = Math.max(100, blockBaseVal + 0.3 * hormAtkDelta);
    } else {
      blockBaseVal = Math.max(100, blockBaseVal + hormAtkDelta);
    }
  }

  // Adjust CRIT multiplier for Frostbite (+10% CD) including Miyabi (1091) and `critDmgResMult` (#8 H2)
  const cdResMult = Number(bd.critDmgResMult ?? 1.0);
  const canUseCritForBlock = wt !== "Armorer" && (!ch.prof?.anom_split || ch.id === "1091");
  let blockCritM = Number(bd.critM || 1.0);
  if (hasIceOrFrost && canUseCritForBlock) {
    const avgFb = Number(tl?.frostbiteCovByCid?.[ch.id] ?? sim.ctx?.anomCtx?.frostbiteUptime ?? 0);
    const cdDelta = (covFrostbite - avgFb) * 0.10;
    blockCritM = calcCritMult(Number(bd.c_cr || 0), Math.max(0, Number(bd.c_cd || 0) + cdDelta), false, cdResMult);
  }

  // Adjust DEF multiplier via shared formulas.ts (fixes Rina M1 PEN 0.390 drift, Nicole coreScale, baseShred, & Miasma +80% DEF!)
  let blockDefM = Number(bd.defM || 1.0);
  const nicoleShredFull = nicoleSlot
    ? calcNicoleShredBuff(resolveSlotCoreScale(nicoleSlot), Number(nicoleSlot.cfg?.uptime ?? 1.0), 1.0)
    : 0.40;
  const rinaPenFull = rinaSlot
    ? calcRinaPenBuff(
        Number(rinaSlot.st?.init_pen ?? 0.70),
        resolveSlotCoreScale(rinaSlot),
        Number(rinaSlot.m ?? rinaSlot.cfg?.m ?? 0) >= 1 ? 1.3 : 1.0,
        Number(rinaSlot.cfg?.uptime ?? 1.0),
        1.0
      )
    : 0.30;

  if (wt !== "Rupture") {
    const avgShred = Number(bd.baseShred ?? bd.shred ?? 0);
    const avgPen = Number(bd.rawTotalPen ?? bd.totalPen ?? 0);
    let instShred = avgShred;
    let instPen = avgPen;
    if (hasNicole && ch.id !== "1031") {
      const avgNic = Number(tl?.nicoleCovByCid?.[ch.id] ?? sim.qaSwap?.nicoleCov ?? 0.7);
      instShred = Math.max(0, avgShred + (covNicole - avgNic) * nicoleShredFull);
    }
    if (hasRina && ch.id !== "1211") {
      const avgRin = Number(tl?.rinaCovByCid?.[ch.id] ?? sim.qaSwap?.rinaCovM0 ?? 0.7);
      instPen = Math.max(0, avgPen + (covRina - avgRin) * rinaPenFull);
    }
    const enemyDef = Math.max(0, Number(env?.enemyDef ?? 953));
    const penFlat = Number(bd.s_pen_flat || 0);
    const agentLv = Number(sr.cfg?.agentLv ?? 60);
    blockDefM = calcMiasmaAwareDefMult({
      enemyDef,
      defShred: instShred,
      penRatio: instPen,
      penFlat,
      agentLv,
      miasma
    });
  } else {
    blockDefM = 1.0;
  }

  const blockResM = Number(bd.resM || 1.0);

  // Compute relative multiplier ratio of this block vs slot's cycle-average multipliers
  const avgProd =
    Math.max(1, Number(bd.baseVal || 1)) *
    Math.max(0.1, Number(bd.critM || 1)) *
    Math.max(0.1, refAvgDmgM) *
    Math.max(0.1, Number(bd.defM || 1)) *
    Math.max(0.1, Number(bd.stunMult || 1));
  const instProd = blockBaseVal * blockCritM * blockDmgM * blockDefM * blockStunMult;
  const multRatio = avgProd > 0 ? instProd / avgProd : 1.0;

  // Estimate block damage from agent's single-rotation DPR weighted by block MV share & relative multiplier
  // Note: `_mvShareOfAgent` & `agentCycleDpr` ALREADY include `resourceFactor`, so do NOT double-multiply by `resourceFactor` (#8 H2)!
  const agentCycleDpr = Number(sr.weightedDmg || 0) * 20.0;
  const teamCycleDpr = Math.max(1, Number(sim.teamDpr || 1));
  const mvShare = Number(b._mvShareOfAgent ?? 0);
  const rawMv = Math.max(10, Number(b.mv) || 1000);
  const effMv = Number(b._effMv ?? rawMv * truncFactor * resourceFactor);

  const blockDmg = Math.max(0, agentCycleDpr * mvShare * multRatio);
  const pctOfAgent = agentCycleDpr > 0 ? blockDmg / agentCycleDpr : 0;
  const pctOfTeam = blockDmg / teamCycleDpr;

  // Build instantaneous buff status badges
  const buffs: BlockBuffStatus[] = [
    {
      id: "stun",
      label: "失衡易伤",
      effectText: `×${blockStunMult.toFixed(2)}`,
      coverage: realStunFrac,
      active: realStunFrac >= 0.25
    }
  ];

  if (hasNicole && ch.id !== "1031") {
    buffs.push({
      id: "nicole",
      label: "妮可减防",
      effectText: wt === "Rupture" ? "命破无视防御(0收益)" : `-${Math.round(nicoleShredFull * 100)}%防 · ${Math.round(covNicole * 100)}%`,
      coverage: covNicole,
      active: covNicole >= 0.25 && wt !== "Rupture"
    });
  }
  if (hasRina && ch.id !== "1211") {
    buffs.push({
      id: "rina",
      label: "丽娜穿透",
      effectText: wt === "Rupture" ? "命破无视防御(0收益)" : `+${(rinaPenFull * 100).toFixed(1)}%穿 · ${Math.round(covRina * 100)}%`,
      coverage: covRina,
      active: covRina >= 0.25 && wt !== "Rupture"
    });
  }
  if (hasHormone) {
    buffs.push({
      id: "hormone",
      label: "激素朋克4",
      effectText: `+${Math.round(calcHormoneAtkPct(sr.cfg?.fourPcUptime ?? 1.0) * 100)}%攻 · ${Math.round(covHormone * 100)}%`,
      coverage: covHormone,
      active: covHormone >= 0.25
    });
  }
  if (hasAstral) {
    buffs.push({
      id: "astral",
      label: "静听嘉音4",
      effectText: `${avgAstral.toFixed(1)}层 (+${(avgAstral * 8).toFixed(0)}%伤)`,
      coverage: Math.min(1, avgAstral / 3),
      active: avgAstral >= 0.5
    });
  }
  if (hasMoonlight) {
    buffs.push({
      id: "moonlight",
      label: "月光骑士颂4",
      effectText: `+18%伤 · ${Math.round(covMoonlight * 100)}%`,
      coverage: covMoonlight,
      active: covMoonlight >= 0.25
    });
  }
  if (hasSwing) {
    buffs.push({
      id: "swing",
      label: "摇摆爵士4",
      effectText: `+15%伤 · ${Math.round(covSwing * 100)}%`,
      coverage: covSwing,
      active: covSwing >= 0.25
    });
  }
  if (hasProto) {
    buffs.push({
      id: "proto",
      label: "原始朋克4",
      effectText: `+15%伤 · ${Math.round(covProto * 100)}%`,
      coverage: covProto,
      active: covProto >= 0.25
    });
  }
  if (hasIceOrFrost) {
    buffs.push({
      id: "frostbite",
      label: "霜寒易伤",
      effectText: `+10%暴伤 · ${Math.round(covFrostbite * 100)}%`,
      coverage: covFrostbite,
      active: covFrostbite >= 0.25
    });
  }
  if (windCtx?.active) {
    const isLum = ch.eb === "Lumiflux";
    const isAnomOnlyCat = b.cat === "vortex" || b.cat === "luminize";
    buffs.push({
      id: "wind_contam",
      label: ch.eb === "Wind" ? "风化·风系直伤区" : "风化·污染直伤区",
      effectText: isLum
        ? "流明耀化不吃污染直伤区"
        : windElemBonus > 0
        ? `×${instDirectDmgMult.toFixed(3)} (+${((instDirectDmgMult - 1) * 100).toFixed(1)}% 独立直伤 · 占比${Math.round(windElemShare * 100)}%)`
        : "未染当前元素 (0%)",
      coverage: isLum ? 0 : covWindContam,
      active: !isLum && !isAnomOnlyCat && covWindContam >= 0.15 && instDirectDmgMult > 1.001
    });
  }
  if (lumCtx?.active && ch.id !== "1581" && Boolean(ch.prof?.anom_split)) {
    buffs.push({
      id: "lumiflux_refringe",
      label: "流明·折光增幅",
      effectText: `×${Number(lumCtx.refringeMult || 1).toFixed(3)} (+${((Number(lumCtx.refringeMult || 1) - 1) * 100).toFixed(1)}% 队友异常 & 虚耀)`,
      coverage: 1.0,
      active: Number(lumCtx.refringeMult || 1) > 1.001
    });
  }
  if (ch.id === "1601") {
    buffs.push({
      id: "genesis_flare",
      label: "燎源·虚狩火条",
      effectText: "独立火异常条(1000%瞬爆) · 20sCD附加残痕积蓄",
      coverage: 1.0,
      active: true
    });
  }

  let settlementInfo: BlockSettlementInfo | null = null;
  if (
    Number(b._jinmieSettledMv) > 0 ||
    (ch.id === "1601" && (b.cat === "ult" || b.cat === "ex") && Number(bd.subParts?.jinmie || 0) > 0)
  ) {
    const jinmieShare = Number(bd.subParts?.jinmie || 0) / Math.max(1, Number(sr.rawDmg || 1));
    const estJinmieDmg = Math.max(0, agentCycleDpr * jinmieShare);
    const settledMv = Math.round(Number(b._jinmieSettledMv) || 0);
    const m6Mv = Math.round(Number(b._jinmieExtraM6Mv) || 0);
    const mateMv = Math.round(Number(b._jinmieTeammateMv) || 0);
    const extSec = Number(b._appliedStunExtSec) || 0;
    const jTele = bd.settlementTelemetry?.kind === "jinmie" ? bd.settlementTelemetry : null;
    const parts: string[] = [];
    if (settledMv > 0) {
      parts.push(`清空「烬痕」引爆 ${settledMv} 等效倍率真伤扣血`);
    } else {
      parts.push(
        `燎源火锋御 · 录伤率 核心${Math.round((jTele?.coreRecordRate || 0.6) * 100)}%/毁伤${Math.round((jTele?.maimRecordRate || 0.4) * 100)}%`
      );
    }
    if ((jTele?.jinhenMult || 1) > 1.01) parts.push(`M2全队录伤×${Number(jTele.jinhenMult).toFixed(2)}`);
    if (m6Mv > 0) parts.push(`M6 二段大后追加80%(+${m6Mv})`);
    else if ((jTele?.m6DetonationMult || 1) > 1.01) parts.push(`M6二段大追加80%`);
    if (mateMv > 0) parts.push(`含队友毁伤跨人录伤 ${mateMv}`);
    else if (jTele?.teammateJinmieSource) parts.push(`含队友【${jTele.teammateJinmieSource}】毁伤录伤`);
    if (extSec > 0) parts.push(`延长当前失衡 +${extSec.toFixed(1)}s`);
    settlementInfo = {
      kind: "jinmie",
      label: m6Mv > 0 ? "烬灭扣血结算 + M6大招追加80%" : "挽昼·燎源烬灭扣血结算",
      bonusDmg: estJinmieDmg,
      detailText: parts.join(" · ")
    };
  } else if (Number(b._totalizeRemSec) > 0) {
    const totShare = Number(bd.subParts?.totalize || 0) / Math.max(1, Number(sr.rawDmg || 1));
    const estTotDmg = Math.max(0, agentCycleDpr * totShare);
    const rem = Number(b._totalizeRemSec).toFixed(1);
    const mvPct = Math.round(Number(b._totalizeMvPct) || 0);
    const refundPct = Math.round(Number(b._totalizeDazeRefundPct) || 0);
    settlementInfo = {
      kind: "totalize",
      label: refundPct > 0 ? `雨果·决算瞬结 (+${mvPct}%)` : `雨果M2大招决算 (+${mvPct}%)`,
      bonusDmg: estTotDmg,
      detailText:
        refundPct > 0
          ? `剩余失衡 ${rem}s → 额外倍率 +${mvPct}% · 提前结束失衡并返还 ${refundPct}% 失衡值`
          : `剩余失衡 ${rem}s → 额外倍率 +${mvPct}% · M2 保留失衡窗口可衔接强化E二次决算`
    };
  } else if (b._polarityEvent) {
    const pe = b._polarityEvent;
    const disShare = Number(bd.subParts?.disorder || 0) / Math.max(1, Number(sr.rawDmg || 1));
    const estPolDmg = Math.max(0, agentCycleDpr * disShare * 0.35);
    settlementInfo = {
      kind: "polarity",
      label: `${pe.ratioLabel || "极性紊乱"} (${pe.mvPct}%)`,
      bonusDmg: estPolDmg,
      detailText: `在 ${pe.t}s 对「${pe.underlayZh}」(余 ${pe.tRem}s) 触发极性紊乱，不清除原异常且免疫 3.0s 常规紊乱CD`
    };
  } else if (
    b._luminizeEvent ||
    (ch.id === "1581" &&
      Number(bd.subParts?.luminize || 0) > 0 &&
      ["basic", "ult", "ex", "qa", "assist", "luminize"].includes(b.cat || ""))
  ) {
    const le = b._luminizeEvent;
    const lumShare = Number(bd.subParts?.luminize || 0) / Math.max(1, Number(sr.rawDmg || 1));
    const lumEventCount = Math.max(1, Number(tl?.luminizeEvents?.length || 1));
    const shareScale = le ? Math.min(1.0, 1.0 / lumEventCount) : Math.max(0.28, mvShare);
    const estLumDmg = Math.max(0, agentCycleDpr * lumShare * shareScale);
    const remM = Number(sr.m ?? sr.cfg?.m ?? 0);
    const vfCount = Number(le?.consumedCount ?? le?.voidflares ?? 3);
    const underlayBarKey = le?.underlayBar || lumCtx?.storedUnderlayBar;
    const underlaySnap = underlayBarKey ? sim.ctx?.anomCtx?.barSnapshots?.[underlayBarKey] : null;
    const underlayZh =
      le?.underlayZh ||
      bd.anomTelemetry?.luminizeUnderlayZh ||
      (underlaySnap ? `${underlaySnap.leadName}·${underlayBarKey}` : "队友折光异常");
    const refringePct = ((Number(lumCtx?.refringeMult || 1) - 1) * 100).toFixed(1);
    const apMult = Number(bd.settlementTelemetry?.luminizeApMult ?? lumCtx?.luminizeApMult ?? 1.0);
    const parts: string[] = [
      `消耗 ${vfCount} 枚虚耀 · 继承底色【${underlayZh}】折光强度 (+${refringePct}%)`,
      `蕾米精通倍率 ×${apMult.toFixed(2)}`
    ];
    if (remM >= 1) parts.push("M1 无视50%全抗");
    if (remM >= 2) parts.push("M2 无视15%防御");
    if (remM >= 4) parts.push("M4 耀化独立×1.12");
    if (le?.isDoubleM6 || remM >= 6) parts.push("M6 强化普攻双耀化");
    settlementInfo = {
      kind: "luminize",
      label: le?.isDoubleM6
        ? `流明·双耀化结算 (${vfCount}虚耀 · 折光+${refringePct}%)`
        : `流明·耀化结算 (${vfCount}虚耀 · 折光+${refringePct}%)`,
      bonusDmg: estLumDmg,
      detailText: parts.join(" · ")
    };
  } else if (
    b._vortexEvent ||
    (Number(bd.subParts?.vortex || 0) > 0 &&
      (ch.id === "1561" || bd.anomTelemetry?.reactionKind === "vortex") &&
      ["ex", "ult", "basic", "vortex"].includes(b.cat || ""))
  ) {
    const ve = b._vortexEvent;
    const vUnder = sim.ctx?.anomCtx?.perChar?.[ch.id]?.vortexUnderlay;
    const ownVortexShare = Number(bd.subParts?.vortex || 0) / Math.max(1, Number(sr.rawDmg || 1));
    const vEventCount = Math.max(1, Number(tl?.vortexEvents?.length || 1));
    const shareScale = ve ? Math.min(1.0, 1.0 / vEventCount) : Math.max(0.28, mvShare);
    // If a non-Velina teammate triggers a Vortex event on the timeline while Velina holds the squad's Vortex DPR,
    // attribute the per-event Vortex bonus from the squad's Vortex DPR pool so bonusDmg is accurate & non-zero!
    let estVortexDmg = Math.max(0, agentCycleDpr * ownVortexShare * shareScale);
    if (estVortexDmg <= 1e-3 && ve) {
      const squadVortexDpr = activeResults.reduce((sum: number, r: any) => {
        const vPart = Number(r.bd?.subParts?.vortex || 0);
        if (vPart <= 0) return sum;
        const rRaw = Math.max(1, Number(r.rawDmg || 1));
        return sum + Number(r.weightedDmg || 0) * 20.0 * (vPart / rRaw);
      }, 0);
      estVortexDmg = squadVortexDpr > 0 ? squadVortexDpr * shareScale : Math.max(0, blockDmg * 0.12);
    }
    const mvPct = Math.round(
      Number(ve?.mvPct ?? bd.anomTelemetry?.vortexMvPct ?? ((vUnder?.underlayVortexMv || 11.0) * 100))
    );
    const eventUnderlaySnap = ve?.underlayBar ? sim.ctx?.anomCtx?.barSnapshots?.[ve.underlayBar] : null;
    const underlayZh = ve?.underlayZh || bd.anomTelemetry?.vortexUnderlayZh || vUnder?.underlayBarZh || "异色异常";
    const srcName = eventUnderlaySnap?.leadName || vUnder?.underlaySourceName || "";
    const parts: string[] = [
      `终结「${underlayZh}」触发范围涡流 (${mvPct}% · 非紊乱，不吃紊乱增伤)`,
      srcName ? `继承底色【${srcName}】虚拟人面板与元素抗性` : "继承异色底色虚拟人面板"
    ];
    if (windCtx?.velinaInSquad && (windCtx.velinaMLevel || 0) >= 1) parts.push("维琳娜M1 无视20%全抗");
    if (
      (eventUnderlaySnap?.hasJaneCrit || (!eventUnderlaySnap && (vUnder?.underlayJaneCritMult || 1) > 1.02))
    ) {
      parts.push("继承简「啃咬」物理强击暴击");
    }
    settlementInfo = {
      kind: "vortex",
      label: `风蚀·涡流结算 (${mvPct}% · ${underlayZh})`,
      bonusDmg: estVortexDmg,
      detailText: parts.join(" · ")
    };
  }

  return {
    agentName: ch.n,
    slotIdx: sr.slotIdx,
    formulaType: bd.formulaType || "直伤",
    blockDmg,
    pctOfAgent,
    pctOfTeam,
    effMv,
    rawMv,
    truncFactor,
    resourceFactor,
    baseLabel: bd.baseLabel || "局内攻击",
    baseVal: blockBaseVal,
    critM: blockCritM,
    dmgM: blockDmgM,
    defM: blockDefM,
    resM: blockResM,
    stunMult: blockStunMult,
    miasmaMult,
    realStunFrac,
    catSpecBonus,
    buffs,
    settlementInfo
  };
}
