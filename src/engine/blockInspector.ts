// ============================================================================
// Per-Move / Per-Block Damage & Real-Time Multiplier Inspector
// ============================================================================
// Computes the instantaneous multiplier structure and expected damage share
// for any individual action block in the interactive Gantt swap timeline,
// using shared pure math primitives from `formulas.ts` (zero drift with simulator.ts).
// ============================================================================

import { CORE_BUFF_SCALE, DEF_LEVEL_FACTOR_TABLE } from "./constants";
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

// Matches simulator.ts OFF_FIELD_ASTRAL_CIDS for non-slot-0 off-field Astral Voice weighting
const OFF_FIELD_ASTRAL_CIDS = new Set<string>([
  "1171", "1301", "1311", "1331", "1351", "1361", "1391", "1411", "1451", "1501", "1561", "1581", "1661"
]);

export function getMoveCatLabelZh(cat: string): string {
  return CAT_LABELS_ZH[cat] || cat;
}

function resolveSlotCoreScale(sr: any): number {
  const direct = Number(sr?.st?.coreBuffScale);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const rawLv = Number(sr?.cfg?.coreLv ?? sr?.coreLv ?? 6);
  const clamped = Number.isFinite(rawLv) ? Math.max(0, Math.min(6, Math.round(rawLv))) : 6;
  return CORE_BUFF_SCALE[clamped] ?? 1.0;
}

function resolveSlotUptime(sr: any): number {
  const raw = sr?.uptime ?? sr?.cfg?.uptime;
  if (raw === undefined || raw === null) return 1.0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(1.0, n)) : 1.0;
}

function resolveSlotFourPcUptime(sr: any): number {
  const raw = sr?.cfg?.fourPcUptime ?? sr?.fourPcUptime;
  if (raw === undefined || raw === null) return 1.0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(1.0, n)) : 1.0;
}

function resolveSlotAgentLv(sr: any, bd: any): number {
  const explicit = Number(sr?.cfg?.agentLv ?? sr?.st?.agentLv);
  if (Number.isFinite(explicit) && explicit >= 1 && explicit <= 60) return Math.round(explicit);
  const defLvFactor = Number(bd?.defLvFactor);
  if (Number.isFinite(defLvFactor) && defLvFactor > 0) {
    let bestLv = 60;
    let bestDiff = Infinity;
    for (let i = 0; i < DEF_LEVEL_FACTOR_TABLE.length; i++) {
      const diff = Math.abs(DEF_LEVEL_FACTOR_TABLE[i] - defLvFactor);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestLv = i + 1;
      }
    }
    return bestLv;
  }
  return 60;
}

interface AgentBlockContext {
  sr: any;
  bd: any;
  ch: any;
  wt: string;
  activeResults: any[];
  isTimelineCoupled: boolean;
  nicoleSlot: any;
  rinaSlot: any;
  astralSlot: any;
  swingSlot: any;
  moonlightSlot: any;
  protoSlot: any;
  hasNicole: boolean;
  hasRina: boolean;
  hasHormone: boolean;
  hasAstral: boolean;
  hasSwing: boolean;
  hasMoonlight: boolean;
  hasProto: boolean;
  hasDefAssist: boolean;
  hasIceOrFrost: boolean;
  astralWeight: number;
  astralUptime: number;
  swingUptime: number;
  moonlightUptime: number;
  protoUptime: number;
  inStunVal: number;
  outStunVal: number;
  miasma: ReturnType<typeof resolveMiasmaParams>;
  miasmaMult: number;
  universalBaseDmg: number;
  avgDirectDmgMult: number;
  directRoomMult: number;
  windCtx: any;
  lumCtx: any;
  windElemShare: number;
  windElemBonus: number;
  perActiveWindCoef: number;
  sheerDmgZone: number;
  sharpDmgZone: number;
  anomDmgZone: number;
  refAvgDmgM: number;
  refAvgAnomDmgM: number;
  cdResMult: number;
  cdSub: number;
  cdSubUptime: number;
  canUseCritForBlock: boolean;
  nicoleShredFull: number;
  nicoleUptime: number;
  nicoleAaEtherDmg: number;
  nicoleM6Cr: number;
  rinaPenFull: number;
  rinaM: number;
  rinaUptime: number;
  rinaAaElecDmg: number;
  rinaPotAtkFlat: number;
  rinaPotDefFlat: number;
  hormoneAvgCov: number;
  hormoneFullAtkPct: number;
  enemyDef: number;
  penFlat: number;
  agentLv: number;
  directShare: number;
  anomSettleShare: number;
  jinmieShare: number;
  stageId: string;
}

interface BlockInstantPhysics {
  realStunFrac: number;
  covNicole: number;
  covRina: number;
  covHormone: number;
  covFrostbite: number;
  covProto: number;
  covSwing: number;
  covMoonlight: number;
  avgAstral: number;
  covWindContam: number;
  truncFactor: number;
  resourceFactor: number;
  catSpecBonus: number;
  instDirectDmgMult: number;
  blockStunMult: number;
  blockDmgM: number;
  blockBaseVal: number;
  blockCritM: number;
  blockDefM: number;
  blockResM: number;
  directMultRatio: number;
  anomMultRatio: number;
  mvShare: number;
  anomRaw: number;
  jinmieRaw: number;
  rawMv: number;
  effMv: number;
}

interface AgentNormCacheEntry {
  simRef: any;
  envSig: string;
  pctByBlock: Map<any, number>;
  pctById: Map<string | number, number>;
  pctByFallbackKey: Map<string, number>;
  sumJinmieRaw: number;
  sumTotalizeRaw: number;
  polarityCount: number;
}

const _AGENT_NORM_CACHE = new WeakMap<object, Map<string, AgentNormCacheEntry>>();

function buildAgentBlockContext(sr: any, sim: any, env: any): AgentBlockContext {
  const bd = sr.bd;
  const ledger = bd.ledger;
  const ch = sr.ch;
  const wt = ch.wt;
  const activeResults: any[] = sim.slotResults || [];
  const isTimelineCoupled = sim?.qaSwap?.mode === "timeline_exact";

  const nicoleSlot = activeResults.find((r) => r.ch?.id === "1031") || null;
  const rinaSlot = activeResults.find((r) => r.ch?.id === "1211") || null;
  const astralSlot = activeResults.find((r) => r.fourPc === "静听") || null;
  const swingSlot = activeResults.find((r) => r.fourPc === "摇摆") || null;
  // Moonlight Lullaby 4pc strictly requires Support specialty (matches simulator.ts roleReq)
  const moonlightSlot = activeResults.find((r) => r.fourPc === "月光" && r.ch?.wt === "Support") || null;
  const protoSlot = activeResults.find((r) => r.fourPc === "原始") || null;

  const hasNicole = Boolean(nicoleSlot);
  const hasRina = Boolean(rinaSlot);
  const hasHormone = sr.fourPc === "激素";
  const hasAstral = Boolean(astralSlot);
  const hasSwing = Boolean(swingSlot);
  const hasMoonlight = Boolean(moonlightSlot);
  const hasProto = Boolean(protoSlot);
  const hasDefAssist = activeResults.some((r) => Boolean(r.ch?.defAssist));
  const hasIceOrFrost = activeResults.some((r) => r.ch?.eb === "Ice");

  const astralWeight = sr.slotIdx === 0 || !OFF_FIELD_ASTRAL_CIDS.has(ch.id) ? 1.0 : 0.35;
  const astralUptime = astralSlot ? resolveSlotUptime(astralSlot) * resolveSlotFourPcUptime(astralSlot) : 0;
  const swingUptime = swingSlot ? resolveSlotUptime(swingSlot) * resolveSlotFourPcUptime(swingSlot) : 0;
  const moonlightUptime = moonlightSlot
    ? resolveSlotUptime(moonlightSlot) * resolveSlotFourPcUptime(moonlightSlot)
    : 0;
  const protoUptime = protoSlot ? resolveSlotUptime(protoSlot) * resolveSlotFourPcUptime(protoSlot) : 0;

  const inStunVal = Number(bd.inStunVal ?? env?.stunMultBase ?? 1.5);
  const outStunVal = Number(bd.outStunVal ?? 1.0);
  const miasma = bd.miasma || resolveMiasmaParams(env, env?.bossRoomMods);
  const miasmaMult = Number(bd.miasmaMult ?? calcMiasmaDmgTakenMult(miasma));

  const avgSkillWeighted = Number(ledger?.dmg?.skillCatWeighted || 0);
  const universalBaseDmg = Number(bd.dmgZones?.universalDmgBonus ?? bd.universalDmgBonus ?? bd.baseDmgBonus ?? 0);
  const avgDirectDmgMult = Number(bd.directDmgMult ?? bd.dmgZones?.directDmgMult ?? ledger?.dmg?.directDmgMult ?? 1.0);
  const windCtx = sim.ctx?.anomCtx?.windContext;
  const lumCtx = sim.ctx?.anomCtx?.luminizeContext;
  const windElemShare =
    windCtx?.active && ch.eb !== "Lumiflux"
      ? Number(
          windCtx.contaminatedShareByElem?.[ch.eb] ??
            (ch.eb === "Wind"
              ? windCtx.windUptime
              : windCtx.contaminatedElems?.includes(ch.eb)
              ? windCtx.windUptime
              : 0)
        )
      : 0;
  const windElemBonus =
    windCtx?.active && ch.eb !== "Lumiflux"
      ? Number(
          windCtx.directDmgBonusByElem?.[ch.eb] ??
            (windElemShare > 0 ? windElemShare * (windCtx.tempestCoef || 0.10) : 0)
        )
      : 0;
  const perActiveWindCoef =
    windElemShare > 1e-6
      ? windElemBonus / windElemShare
      : windCtx?.active && ch.eb !== "Lumiflux" && windElemBonus > 0
      ? Number(windCtx.tempestCoef || 0.10)
      : 0;
  // Preserve any boss/stage directRoomMult folded into avgDirectDmgMult
  const directRoomMult = avgDirectDmgMult / Math.max(1e-6, 1.0 + windElemBonus);

  const sheerDmgZone = Number(
    bd.dmgZones?.sheerDmgZone ?? bd.sheerDmgZone ?? (wt === "Rupture" ? Math.max(0, Number(ledger?.dmg?.indepMult ?? 1) - 1) : 0)
  );
  const sharpDmgZone = Number(
    bd.dmgZones?.sharpDmgZone ?? bd.sharpDmgZone ?? (wt === "Armorer" ? Math.max(0, Number(ledger?.dmg?.indepMult ?? 1) - 1) : 0)
  );
  const anomDmgZone = Number(bd.dmgZones?.anomDmgZone ?? bd.anomDmgZone ?? 0);

  // Reference cycle-average Direct/Skill DMG multiplier for direct channel ratio comparison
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

  // Reference cycle-average Anomaly/Settlement DMG multiplier (excludes skill-category bonus & direct-only Wind Contamination!)
  const refAvgAnomDmgM = Math.max(0.1, (1.0 + universalBaseDmg) * (1.0 + anomDmgZone) * miasmaMult);

  const cdResMult = Number(bd.critDmgResMult ?? 1.0);
  const cdSub = Number(bd.critDmgSub ?? 0);
  const cdSubUptime = Number(bd.critDmgSubUptime ?? 0);
  // Every non-Armorer specialty (including Anomaly's direct-hit channel) uses standard CRIT for Direct DMG
  const canUseCritForBlock = wt !== "Armorer";

  const nicoleUptime = nicoleSlot ? resolveSlotUptime(nicoleSlot) : 1.0;
  const nicoleShredFull = nicoleSlot
    ? calcNicoleShredBuff(resolveSlotCoreScale(nicoleSlot), nicoleUptime, 1.0)
    : 0.40;
  const nicoleAaEtherDmg = nicoleSlot && nicoleSlot.aa?.active && ch.eb === "Ether" ? 0.25 * nicoleUptime : 0;
  const nicoleM6Cr = nicoleSlot && Number(nicoleSlot.m ?? nicoleSlot.cfg?.m ?? 0) >= 6 ? 0.15 * nicoleUptime : 0;

  const rinaM = rinaSlot ? Number(rinaSlot.m ?? rinaSlot.cfg?.m ?? 0) : 0;
  const rinaUptime = rinaSlot ? resolveSlotUptime(rinaSlot) : 1.0;
  const rinaInitPen = Number(rinaSlot?.st?.init_pen ?? 0.70);
  const rinaPenFull = rinaSlot
    ? calcRinaPenBuff(
        rinaInitPen,
        resolveSlotCoreScale(rinaSlot),
        rinaM >= 1 ? 1.3 : 1.0,
        rinaUptime,
        1.0
      )
    : 0.30;
  const rinaAaElecDmg = rinaSlot && rinaSlot.aa?.active && ch.eb === "Electric" ? 0.10 * rinaUptime : 0;
  const potOnGlobal = env?.potAwakening !== false;
  const rinaPotOn =
    rinaSlot?.cfg?.potOverride === "on"
      ? true
      : rinaSlot?.cfg?.potOverride === "off"
      ? false
      : potOnGlobal;
  const rinaPotAtkFlat = rinaSlot && rinaPotOn ? Math.min(576, rinaInitPen * 800) * rinaUptime : 0;
  const rinaPotDefFlat = rinaSlot && rinaPotOn ? Math.min(468, rinaInitPen * 650) * rinaUptime : 0;

  // Match simulator.ts exact Hormone Punk baseline coverage (coupled vs uncoupled & manual fourPcUptime)
  const rawFourPcUp = sr.cfg?.fourPcUptime;
  const fUptimeVal = resolveSlotFourPcUptime(sr);
  let hormoneAvgCov = 1.0;
  if (hasHormone) {
    if (rawFourPcUp === undefined || rawFourPcUp === 1.0) {
      const exactHCov = sim?.qaSwap?.hormoneCovByCid?.[ch.id];
      if (exactHCov !== undefined) {
        hormoneAvgCov = Number(exactHCov);
      } else {
        const baseCov = ch.id === "1291" ? 0.90 : 0.65;
        const swapMod = sim?.qaSwap?.hormoneCov !== undefined ? 0.85 + 0.15 * Number(sim.qaSwap.hormoneCov) : 1.0;
        hormoneAvgCov = Math.min(1.0, baseCov * swapMod);
      }
    } else {
      hormoneAvgCov = 1.0;
    }
  }
  const hormoneFullAtkPct = calcHormoneAtkPct(fUptimeVal);

  const enemyDef = Math.max(0, Number(env?.enemyDef ?? 953));
  const penFlat = Number(bd.s_pen_flat || 0);
  const agentLv = resolveSlotAgentLv(sr, bd);

  // Separate Direct vs Anomaly/Settlement vs Jinmie damage shares from simulator subParts
  const sp = bd.subParts || {};
  const directPart =
    Math.max(0, Number(sp.direct || 0)) +
    Math.max(0, Number(sp.sheer || 0)) +
    Math.max(0, Number(sp.sharp || 0)) +
    Math.max(0, Number(sp.maim || 0)) +
    Math.max(0, Number(sp.totalize || 0));
  const jinmiePart = Math.max(0, Number(sp.jinmie || 0));
  const anomSettlePart =
    Math.max(0, Number(sp.anom || 0)) +
    Math.max(0, Number(sp.disorder || 0)) +
    Math.max(0, Number(sp.vortex || 0)) +
    Math.max(0, Number(sp.abloom || 0)) +
    Math.max(0, Number(sp.luminize || 0)) +
    Math.max(0, Number(sp.shock_proc || 0)) +
    Math.max(0, Number(sp.corruption || 0));
  const totalPart = directPart + anomSettlePart + jinmiePart;

  let directShare = 1.0;
  let anomSettleShare = 0.0;
  let jinmieShare = 0.0;
  if (totalPart > 1e-6) {
    directShare = directPart / totalPart;
    anomSettleShare = anomSettlePart / totalPart;
    jinmieShare = jinmiePart / totalPart;
  } else if (ch.prof?.anom_split) {
    directShare = Math.max(0, Math.min(1, Number(ch.prof.anom_split.direct ?? 0.2)));
    anomSettleShare = 1.0 - directShare;
  }

  return {
    sr,
    bd,
    ch,
    wt,
    activeResults,
    isTimelineCoupled,
    nicoleSlot,
    rinaSlot,
    astralSlot,
    swingSlot,
    moonlightSlot,
    protoSlot,
    hasNicole,
    hasRina,
    hasHormone,
    hasAstral,
    hasSwing,
    hasMoonlight,
    hasProto,
    hasDefAssist,
    hasIceOrFrost,
    astralWeight,
    astralUptime,
    swingUptime,
    moonlightUptime,
    protoUptime,
    inStunVal,
    outStunVal,
    miasma,
    miasmaMult,
    universalBaseDmg,
    avgDirectDmgMult,
    directRoomMult,
    windCtx,
    lumCtx,
    windElemShare,
    windElemBonus,
    perActiveWindCoef,
    sheerDmgZone,
    sharpDmgZone,
    anomDmgZone,
    refAvgDmgM,
    refAvgAnomDmgM,
    cdResMult,
    cdSub,
    cdSubUptime,
    canUseCritForBlock,
    nicoleShredFull,
    nicoleUptime,
    nicoleAaEtherDmg,
    nicoleM6Cr,
    rinaPenFull,
    rinaM,
    rinaUptime,
    rinaAaElecDmg,
    rinaPotAtkFlat,
    rinaPotDefFlat,
    hormoneAvgCov,
    hormoneFullAtkPct,
    enemyDef,
    penFlat,
    agentLv,
    directShare,
    anomSettleShare,
    jinmieShare,
    stageId: String(env?.stageId || "none")
  };
}

function computeBlockInstantPhysics(
  b: any,
  actx: AgentBlockContext,
  sim: any,
  tl: any
): BlockInstantPhysics {
  const { sr, bd, ch, wt } = actx;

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

  const blockStunMult = realStunFrac * actx.inStunVal + (1 - realStunFrac) * actx.outStunVal;

  const catKey = b.cat === "qa" || b.cat === "parry" ? "dash" : b.cat;
  const catSpecBonus = Number(bd.catSpecBonus?.[catKey] || 0);

  // Instantaneous Wind Contamination direct DMG multiplier (exact per-active coef + preserved directRoomMult)
  const covWindContam =
    b._covWindContam !== undefined
      ? Math.max(0, Math.min(1, Number(b._covWindContam)))
      : actx.windElemShare;
  const instDirectDmgMult =
    b._covWindContam !== undefined && actx.windCtx?.active && ch.eb !== "Lumiflux" && actx.perActiveWindCoef > 0
      ? (1.0 + covWindContam * actx.perActiveWindCoef) * actx.directRoomMult
      : actx.avgDirectDmgMult;

  // Match simulator.ts exact baseline coverages (never double-count when timelineCoupled === false!)
  let shortBuffDelta = 0;
  if (actx.hasAstral && tl) {
    const avgStacks = Number(sim?.qaSwap?.astralStacks ?? tl.astralStacksAvg ?? 0);
    shortBuffDelta += (avgAstral - avgStacks) * 0.08 * actx.astralUptime * actx.astralWeight;
  }
  if (actx.hasSwing && tl) {
    const avgSwing = actx.isTimelineCoupled ? Number(sim?.qaSwap?.swingCov ?? tl.swingCov ?? 1.0) : 1.0;
    shortBuffDelta += (covSwing - avgSwing) * 0.15 * actx.swingUptime;
  }
  if (actx.hasMoonlight && tl) {
    const avgMl = actx.isTimelineCoupled ? Number(sim?.qaSwap?.moonlightCov ?? tl.moonlightCov ?? 1.0) : 1.0;
    shortBuffDelta += (covMoonlight - avgMl) * 0.18 * actx.moonlightUptime;
  }
  if (actx.hasProto && tl) {
    const protoRate = actx.hasDefAssist ? 0.15 : 0.08;
    const avgProtoEff = Math.min(1.0, 0.45 + 0.55 * Number(sim?.qaSwap?.protoCov ?? tl.protoCov ?? 0.7));
    shortBuffDelta += (covProto - avgProtoEff) * protoRate * actx.protoUptime;
  }

  // Nicole & Rina baseline coverages matching simulator.ts:1280 & 1287
  const avgNic = Number(sim?.qaSwap?.nicoleCovByCid?.[ch.id] ?? sim?.qaSwap?.nicoleCov ?? 1.0);
  const avgRin = Number(
    sim?.qaSwap?.rinaCovByCid?.[ch.id] ?? (actx.rinaM === 0 ? (sim?.qaSwap?.rinaCovM0 ?? 1.0) : 1.0)
  );
  if (actx.hasNicole && ch.id !== "1031" && actx.nicoleAaEtherDmg > 0) {
    shortBuffDelta += (covNicole - avgNic) * actx.nicoleAaEtherDmg;
  }
  if (actx.hasRina && ch.id !== "1211" && actx.rinaAaElecDmg > 0) {
    shortBuffDelta += (covRina - avgRin) * actx.rinaAaElecDmg;
  }

  const instUniversalDmg = actx.universalBaseDmg + shortBuffDelta;
  const blockDmgM =
    wt === "Rupture"
      ? calcSheerDmgMult(instUniversalDmg, catSpecBonus, actx.sheerDmgZone, instDirectDmgMult, actx.miasmaMult)
      : wt === "Armorer"
      ? calcSharpDmgMult(instUniversalDmg, catSpecBonus, actx.sharpDmgZone, instDirectDmgMult, actx.miasmaMult)
      : calcDirectDmgMult(instUniversalDmg, catSpecBonus, instDirectDmgMult, actx.miasmaMult);

  // Anomaly/Settlement DMG% multiplier: strictly excludes skill-category bonus & direct-only Wind Contamination
  const blockAnomDmgM = Math.max(0.1, (1.0 + instUniversalDmg) * (1.0 + actx.anomDmgZone) * actx.miasmaMult);

  let blockBaseVal = Number(bd.baseVal || 0);
  if (actx.hasHormone && wt !== "Armorer") {
    const hormAtkDelta = (covHormone - actx.hormoneAvgCov) * actx.hormoneFullAtkPct * Number(sr.st?.init_atk || 0);
    if (wt === "Rupture") {
      blockBaseVal = Math.max(100, blockBaseVal + 0.3 * hormAtkDelta);
    } else if (ch.id === "1661") {
      blockBaseVal = Math.max(100, blockBaseVal + 0.3 * hormAtkDelta);
    } else {
      blockBaseVal = Math.max(100, blockBaseVal + hormAtkDelta);
    }
  }
  if (actx.hasRina && ch.id !== "1211") {
    const rinaDelta = covRina - avgRin;
    if (wt === "Armorer" && actx.rinaPotDefFlat > 0) {
      blockBaseVal = Math.max(100, blockBaseVal + rinaDelta * actx.rinaPotDefFlat);
    } else if (wt === "Rupture" && actx.rinaPotAtkFlat > 0) {
      blockBaseVal = Math.max(100, blockBaseVal + 0.3 * rinaDelta * actx.rinaPotAtkFlat);
    } else if (ch.id === "1661" && actx.rinaPotAtkFlat > 0) {
      blockBaseVal = Math.max(100, blockBaseVal + 0.3 * rinaDelta * actx.rinaPotAtkFlat);
    } else if (actx.rinaPotAtkFlat > 0) {
      blockBaseVal = Math.max(100, blockBaseVal + rinaDelta * actx.rinaPotAtkFlat);
    }
  }

  let blockCritM = Number(bd.critM || 1.0);
  if (actx.canUseCritForBlock) {
    let crDelta = 0;
    let cdDelta = 0;
    if (actx.hasIceOrFrost) {
      const avgFb = Number(sim?.qaSwap?.frostbiteCovByCid?.[ch.id] ?? sim?.ctx?.anomCtx?.frostbiteUptime ?? 0);
      cdDelta += (covFrostbite - avgFb) * 0.10;
    }
    if (actx.hasNicole && ch.id !== "1031" && actx.nicoleM6Cr > 0) {
      crDelta += (covNicole - avgNic) * actx.nicoleM6Cr;
    }
    if (ch.id === "1481" && sr.aa?.active) {
      // Dialyn AA grants +50% CRIT DMG specifically on EX Special
      const exSh = Number(bd.shares?.ex || 0);
      cdDelta += (b.cat === "ex" ? 0.50 : 0) - exSh * 0.50;
    }
    if (Math.abs(crDelta) > 1e-6 || Math.abs(cdDelta) > 1e-6) {
      blockCritM = calcCritMult(
        Math.max(0, Number(bd.c_cr || 0) + crDelta),
        Math.max(0, Number(bd.c_cd || 0) + cdDelta),
        false,
        actx.cdResMult,
        actx.cdSub,
        actx.cdSubUptime
      );
    }
  }

  let blockDefM = Number(bd.defM || 1.0);
  if (wt !== "Rupture") {
    const avgShred = Number(bd.baseShred ?? bd.shred ?? 0);
    const avgPen = Number(bd.rawTotalPen ?? bd.totalPen ?? 0);
    let instShred = avgShred;
    let instPen = avgPen;
    let defChanged = false;
    if (actx.hasNicole && ch.id !== "1031") {
      instShred = Math.max(0, avgShred + (covNicole - avgNic) * actx.nicoleShredFull);
      defChanged = true;
    }
    if (actx.hasRina && ch.id !== "1211") {
      instPen = Math.max(0, avgPen + (covRina - avgRin) * actx.rinaPenFull);
      defChanged = true;
    }
    if (defChanged) {
      blockDefM = calcMiasmaAwareDefMult({
        enemyDef: actx.enemyDef,
        defShred: instShred,
        penRatio: instPen,
        penFlat: actx.penFlat,
        agentLv: actx.agentLv,
        miasma: actx.miasma
      });
    }
  } else {
    blockDefM = 1.0;
  }

  const blockResM = Number(bd.resM || 1.0);

  // Direct channel relative multiplier ratio (includes CRIT, skill category DMG%, direct Wind Contamination)
  const avgBase = Math.max(1, Number(bd.baseVal || 1));
  const avgCrit = Math.max(0.1, Number(bd.critM || 1));
  const avgDef = Math.max(0.1, Number(bd.defM || 1));
  const avgStun = Math.max(0.1, Number(bd.stunMult || 1));

  const avgDirectProd = avgBase * avgCrit * Math.max(0.1, actx.refAvgDmgM) * avgDef * avgStun;
  const instDirectProd = blockBaseVal * blockCritM * blockDmgM * blockDefM * blockStunMult;
  const directMultRatio = avgDirectProd > 0 ? instDirectProd / avgDirectProd : 1.0;

  // Anomaly / Settlement channel relative multiplier ratio (strictly NO direct critM, NO catSpecBonus, NO directDmgMult!)
  const anomBaseRatio = blockBaseVal / avgBase;
  const anomDmgRatio = blockAnomDmgM / actx.refAvgAnomDmgM;
  const anomDefRatio = blockDefM / avgDef;
  const anomStunRatio = blockStunMult / avgStun;
  const anomMultRatio = Math.max(0.05, anomBaseRatio * anomDmgRatio * anomDefRatio * anomStunRatio);

  const mvShare = Math.max(0, Number(b._mvShareOfAgent ?? 0));
  const parsedMv = Number(b.mv);
  const rawMv =
    b._rawMv !== undefined && Number.isFinite(Number(b._rawMv))
      ? Math.max(0, Number(b._rawMv))
      : b.mv !== undefined && b.mv !== null && Number.isFinite(parsedMv)
      ? Math.max(0, parsedMv)
      : 1000;
  const effMv = Number(b._effMv ?? rawMv * truncFactor * resourceFactor);
  const parsedAnom = Number(b.anom);
  const rawAnom =
    b._rawAnom !== undefined && Number.isFinite(Number(b._rawAnom))
      ? Math.max(0, Number(b._rawAnom))
      : b.anom !== undefined && b.anom !== null && Number.isFinite(parsedAnom)
      ? Math.max(0, parsedAnom)
      : 140;
  const anomRaw = rawAnom * truncFactor * resourceFactor;
  const jinmieRaw = Math.max(0, Number(b._jinmieSettledMv) || 0);

  return {
    realStunFrac,
    covNicole,
    covRina,
    covHormone,
    covFrostbite,
    covProto,
    covSwing,
    covMoonlight,
    avgAstral,
    covWindContam,
    truncFactor,
    resourceFactor,
    catSpecBonus,
    instDirectDmgMult,
    blockStunMult,
    blockDmgM,
    blockBaseVal,
    blockCritM,
    blockDefM,
    blockResM,
    directMultRatio,
    anomMultRatio,
    mvShare,
    anomRaw,
    jinmieRaw,
    rawMv,
    effMv
  };
}

function makeBlockFallbackKey(b: any): string {
  return `${Number(b.startSec ?? 0).toFixed(3)}|${Number(b.totalDur ?? 0).toFixed(3)}|${Number(b.swapDur ?? 0).toFixed(3)}|${String(b.cat || "")}|${String(b.label || "")}|${Number(b.mv ?? -1)}`;
}

function getOrComputeAgentNormTable(
  actx: AgentBlockContext,
  sim: any,
  _env: any,
  tl: any
): AgentNormCacheEntry | null {
  if (!tl || typeof tl !== "object" || !Array.isArray(tl.annotatedBlocks) || tl.annotatedBlocks.length === 0) {
    return null;
  }
  const cid = String(actx.ch.id);
  const envSig = `${actx.enemyDef}|${actx.inStunVal}|${actx.outStunVal}|${actx.miasma.uptime}|${actx.miasma.dmgRed}|${actx.miasma.defBonus}|${actx.stageId}`;
  let byCid = _AGENT_NORM_CACHE.get(tl);
  if (!byCid) {
    byCid = new Map<string, AgentNormCacheEntry>();
    _AGENT_NORM_CACHE.set(tl, byCid);
  }
  const cached = byCid.get(cid);
  if (cached && cached.simRef === sim && cached.envSig === envSig) {
    return cached;
  }

  const agentBlocks: any[] = tl.annotatedBlocks.filter((ab: any) => ab && ab.cid === actx.ch.id);
  if (agentBlocks.length === 0) return null;

  const physList = agentBlocks.map((ab) => computeBlockInstantPhysics(ab, actx, sim, tl));
  const sumAnomRaw = physList.reduce((s, p) => s + p.anomRaw, 0);
  const sumJinmieRaw = physList.reduce((s, p) => s + p.jinmieRaw, 0);
  const sumTotalizeRaw = agentBlocks.reduce((s, ab) => s + Math.max(0, Number(ab._totalizeMvPct) || 0), 0);
  const polarityCount = agentBlocks.reduce((s, ab) => s + (ab._polarityEvent ? 1 : 0), 0);

  // If Jinmie has explicit detonation blocks, route Jinmie DPR strictly to those blocks; else fold into settlement pool
  const jinmieShareEff = sumJinmieRaw > 1e-6 ? actx.jinmieShare : 0;
  const anomShareEff = actx.anomSettleShare + (sumJinmieRaw > 1e-6 ? 0 : actx.jinmieShare);

  const wDirectList = new Array<number>(agentBlocks.length);
  const wAnomList = new Array<number>(agentBlocks.length);
  const wJinmieList = new Array<number>(agentBlocks.length);
  let zDirect = 0;
  let zAnom = 0;
  let zJinmie = 0;

  for (let i = 0; i < agentBlocks.length; i++) {
    const p = physList[i];
    const anomBaseShare = sumAnomRaw > 1e-6 ? p.anomRaw / sumAnomRaw : p.mvShare;
    // Include p.resourceFactor so Energy/Decibel-starved blocks properly scale down direct damage share!
    const wd = Math.max(0, p.mvShare * p.resourceFactor * p.directMultRatio);
    const wa = Math.max(0, anomBaseShare * p.anomMultRatio);
    const wj = sumJinmieRaw > 1e-6 ? p.jinmieRaw : 0;
    wDirectList[i] = wd;
    wAnomList[i] = wa;
    wJinmieList[i] = wj;
    zDirect += wd;
    zAnom += wa;
    zJinmie += wj;
  }

  const n = agentBlocks.length;
  const pctByBlock = new Map<any, number>();
  const pctById = new Map<string | number, number>();
  const pctByFallbackKey = new Map<string, number>();

  // Strict conservation: each channel normalizes to sum === 1.0, and shares sum === 1.0
  let totalPct = 0;
  const rawPcts = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const normD = zDirect > 1e-12 ? wDirectList[i] / zDirect : 1.0 / n;
    const normA = zAnom > 1e-12 ? wAnomList[i] / zAnom : 1.0 / n;
    const normJ = zJinmie > 1e-12 ? wJinmieList[i] / zJinmie : 0;
    const pct = actx.directShare * normD + anomShareEff * normA + jinmieShareEff * normJ;
    rawPcts[i] = pct;
    totalPct += pct;
  }

  const invTotal = totalPct > 1e-12 ? 1.0 / totalPct : 0;
  for (let i = 0; i < n; i++) {
    const ab = agentBlocks[i];
    const pct = invTotal > 0 ? rawPcts[i] * invTotal : 1.0 / n;
    pctByBlock.set(ab, pct);
    if (ab.id !== undefined) pctById.set(ab.id, pct);
    if (ab.uid !== undefined) pctById.set(ab.uid, pct);
    pctByFallbackKey.set(makeBlockFallbackKey(ab), pct);
  }

  const entry: AgentNormCacheEntry = {
    simRef: sim,
    envSig,
    pctByBlock,
    pctById,
    pctByFallbackKey,
    sumJinmieRaw,
    sumTotalizeRaw,
    polarityCount
  };
  byCid.set(cid, entry);
  return entry;
}

/**
 * Evaluates instantaneous multipliers and expected damage for a single timeline block
 * by adjusting the slot's average multipliers for this block's exact stun window,
 * skill category bonus, short-duration buff overlaps, truncation, and resource scaling.
 * Strictly separates Direct vs Anomaly/Settlement channels and enforces 100.0% per-agent
 * damage conservation across all blocks of an agent in the timeline.
 */
export function evaluateTimelineBlockDetail(
  blk: any,
  sim: any,
  env: any,
  tl: any
): TimelineBlockDamageDetail | null {
  if (!blk || !sim?.slotResults?.length) return null;
  const rawTele =
    (blk.id !== undefined ? tl?.blockTelemetryById?.[blk.id] : null) ??
    (blk.uid !== undefined ? tl?.blockTelemetryById?.[blk.uid] : null) ??
    tl?.annotatedBlocks?.find(
      (ab: any) => (blk.id !== undefined && ab.id === blk.id) || (blk.uid !== undefined && ab.uid === blk.uid)
    ) ??
    null;
  const tele = rawTele && (!blk.cid || !rawTele.cid || rawTele.cid === blk.cid) ? rawTele : null;
  const b = tele ? { ...blk, ...tele } : blk;

  const sr = b.cid
    ? sim.slotResults.find((r: any) => r.ch?.id === b.cid) || null
    : sim.slotResults[0];
  if (!sr || !sr.bd) return null;

  const actx = buildAgentBlockContext(sr, sim, env);
  const {
    bd,
    ch,
    wt,
    activeResults,
    hasNicole,
    hasRina,
    hasHormone,
    hasAstral,
    hasSwing,
    hasMoonlight,
    hasProto,
    hasIceOrFrost,
    miasmaMult,
    windCtx,
    lumCtx,
    windElemShare,
    windElemBonus,
    nicoleShredFull,
    rinaPenFull
  } = actx;

  const phys = computeBlockInstantPhysics(b, actx, sim, tl);
  const {
    realStunFrac,
    covNicole,
    covRina,
    covHormone,
    covFrostbite,
    covProto,
    covSwing,
    covMoonlight,
    avgAstral,
    covWindContam,
    truncFactor,
    resourceFactor,
    catSpecBonus,
    instDirectDmgMult,
    blockStunMult,
    blockDmgM,
    blockBaseVal,
    blockCritM,
    blockDefM,
    blockResM,
    directMultRatio,
    anomMultRatio,
    mvShare,
    rawMv,
    effMv
  } = phys;

  // Estimate block damage with strict channel separation (Direct vs Anomaly/Settlement) and 100.0% conservation
  const agentCycleDpr = Number(sr.weightedDmg || 0) * 20.0;
  const teamCycleDpr = Math.max(1, Number(sim.teamDpr || 1));

  const normTable = getOrComputeAgentNormTable(actx, sim, env, tl);
  let pctOfAgent: number;
  if (normTable) {
    const matchedPct =
      normTable.pctByBlock.get(blk) ??
      (tele ? normTable.pctByBlock.get(tele) : undefined) ??
      (b.id !== undefined ? normTable.pctById.get(b.id) : undefined) ??
      (b.uid !== undefined ? normTable.pctById.get(b.uid) : undefined) ??
      normTable.pctByFallbackKey.get(makeBlockFallbackKey(b));
    if (matchedPct !== undefined) {
      pctOfAgent = matchedPct;
    } else {
      const combinedRatio =
        actx.directShare * directMultRatio * resourceFactor +
        (actx.anomSettleShare + actx.jinmieShare) * anomMultRatio;
      pctOfAgent = Math.max(0, mvShare * combinedRatio);
    }
  } else {
    const combinedRatio =
      actx.directShare * directMultRatio * resourceFactor +
      (actx.anomSettleShare + actx.jinmieShare) * anomMultRatio;
    pctOfAgent = Math.max(0, mvShare * combinedRatio);
  }

  const blockDmg = Math.max(0, agentCycleDpr * pctOfAgent);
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
      effectText:
        wt === "Rupture"
          ? "命破无视防御(0收益)"
          : `-${Math.round(nicoleShredFull * 100)}%防 · ${Math.round(covNicole * 100)}%`,
      coverage: covNicole,
      active: covNicole >= 0.25 && wt !== "Rupture"
    });
  }
  if (hasRina && ch.id !== "1211") {
    buffs.push({
      id: "rina",
      label: "丽娜穿透",
      effectText:
        wt === "Rupture"
          ? "命破无视防御(0收益)"
          : `+${(rinaPenFull * 100).toFixed(1)}%穿 · ${Math.round(covRina * 100)}%`,
      coverage: covRina,
      active: covRina >= 0.25 && wt !== "Rupture"
    });
  }
  if (hasHormone) {
    buffs.push({
      id: "hormone",
      label: "激素朋克4",
      effectText:
        wt === "Armorer"
          ? "锋御按防御结算(0收益)"
          : `+${Math.round(actx.hormoneFullAtkPct * 100)}%攻 · ${Math.round(covHormone * 100)}%`,
      coverage: covHormone,
      active: covHormone >= 0.25 && wt !== "Armorer"
    });
  }
  if (hasAstral) {
    buffs.push({
      id: "astral",
      label: "静听嘉音4",
      effectText: `${avgAstral.toFixed(1)}层 (+${(avgAstral * 8 * actx.astralUptime * actx.astralWeight).toFixed(0)}%伤)`,
      coverage: Math.min(1, avgAstral / 3),
      active: avgAstral >= 0.5
    });
  }
  if (hasMoonlight) {
    buffs.push({
      id: "moonlight",
      label: "月光骑士颂4",
      effectText: `+${Math.round(18 * actx.moonlightUptime)}%伤 · ${Math.round(covMoonlight * 100)}%`,
      coverage: covMoonlight,
      active: covMoonlight >= 0.25
    });
  }
  if (hasSwing) {
    buffs.push({
      id: "swing",
      label: "摇摆爵士4",
      effectText: `+${Math.round(15 * actx.swingUptime)}%伤 · ${Math.round(covSwing * 100)}%`,
      coverage: covSwing,
      active: covSwing >= 0.25
    });
  }
  if (hasProto) {
    buffs.push({
      id: "proto",
      label: "原始朋克4",
      effectText: `+${Math.round((actx.hasDefAssist ? 15 : 8) * actx.protoUptime)}%伤 · ${Math.round(covProto * 100)}%`,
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
    const settledMv = Math.round(Number(b._jinmieSettledMv) || 0);
    const jinmieSplit =
      settledMv > 0 && normTable && normTable.sumJinmieRaw > 1e-6
        ? Math.min(1.0, settledMv / normTable.sumJinmieRaw)
        : 1.0;
    const estJinmieDmg = Math.max(0, agentCycleDpr * jinmieShare * jinmieSplit);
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
    const mvPct = Math.round(Number(b._totalizeMvPct) || 0);
    const totSplit =
      mvPct > 0 && normTable && normTable.sumTotalizeRaw > 1e-6
        ? Math.min(1.0, mvPct / normTable.sumTotalizeRaw)
        : 1.0;
    const estTotDmg = Math.max(0, agentCycleDpr * totShare * totSplit);
    const rem = Number(b._totalizeRemSec).toFixed(1);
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
    const polCount = Math.max(1, normTable?.polarityCount || Number(tl?.polarityDisorderCount || 1));
    const estPolDmg = Math.max(0, agentCycleDpr * disShare * Math.min(0.65, 1.0 / polCount));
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
      eventUnderlaySnap?.hasJaneCrit || (!eventUnderlaySnap && (vUnder?.underlayJaneCritMult || 1) > 1.02)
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
