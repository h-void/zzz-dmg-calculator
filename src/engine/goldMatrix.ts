// ============================================================================
// ZZZ v3.4 Symmetric Gold-Cost Investment Matrix & Optimal Pareto Frontier Engine
// ============================================================================
// Evaluates Carry (Slot 0) × Teammates (Slots 1 & 2) limited-gold combinations
// with strictly Slot-1 <-> Slot-2 symmetric teammate allocation & Pareto DP path.
// ============================================================================

import { CHAR_MAP, NON_LIM_S_CHARS, NON_LIM_S_WEPS, SC_WEPS, WEP_LIST } from "../data/store";
import { analyzeTeamGoldCost } from "./goldCost";
import { deduplicateSquadUniqueWeapons, pickBestF2PWeaponForAgent, simulateTeamV2 } from "./simulator";
import type { AgentDef, EnvConfig, SlotConfig, WEngineDef } from "../types";

export interface SlotInvestmentPatch {
  idx: number;
  m: number;
  wid: string;
  ref: number;
}

export interface MatrixAxisPreset {
  id: string;
  label: string;
  shortLabel: string;
  subLabel: string;
  patches: SlotInvestmentPatch[];
}

export interface GoldMatrixCell {
  rowIdx: number;
  colIdx: number;
  totalGold: number;
  teamDps: number;
  teamActualDps: number;
  teamDpr: number;
  gainVsBase: number;
  heatRatio: number; // 0..1 normalized across matrix
  isCurrent: boolean;
  isPareto: boolean;
  patches: SlotInvestmentPatch[];
  summaryText: string;
}

export interface GoldPathNode {
  totalGold: number;
  rowLabel: string;
  colLabel: string;
  teamDps: number;
  gainVsBase: number;
  gainVsPrev: number;
  marginalPerGold: number;
  isCurrent: boolean;
  /** True when node lies on the upper concave efficiency envelope (non-dominated marginal DPS/gold) */
  isConvexHull?: boolean;
  /** Marginal % gain per gold from the previous upper-hull anchor */
  hullGainPerGold?: number;
  patches: SlotInvestmentPatch[];
}

export interface GoldMatrixResult {
  carryName: string;
  mateNames: string[];
  metricMode: "dps" | "dpr";
  rows: MatrixAxisPreset[];
  cols: MatrixAxisPreset[];
  grid: GoldMatrixCell[][];
  baseDps: number;
  minDps: number;
  maxDps: number;
  currentGold: number;
  currentDps: number;
  goldPath: GoldPathNode[];
  elapsedMs: number;
}

type MateTierMode = "f2p" | "10" | "20" | "01" | "11" | "21" | "61" | "65";

function isLimitedSChar(ch: AgentDef | undefined): boolean {
  return Boolean(ch && ch.r === "S" && !NON_LIM_S_CHARS.has(ch.id));
}

function pickBestF2PWeapon(ch: AgentDef, wepMap: Record<string, WEngineDef>): { wid: string; ref: number } {
  return pickBestF2PWeaponForAgent(ch, wepMap);
}

function pickBestSigWeapon(ch: AgentDef, wepMap: Record<string, WEngineDef>, ref = 1): { wid: string; ref: number } {
  if (wepMap[ch.sig]) {
    const w = wepMap[ch.sig];
    const effRef = w.id === "14155" ? 5 : ref;
    return { wid: w.id, ref: w.r === "S" ? effRef : 5 };
  }
  const sameS = WEP_LIST.find((w) => w.wt === ch.wt && w.r === "S");
  if (sameS) return { wid: sameS.id, ref };
  return pickBestF2PWeapon(ch, wepMap);
}

function buildCarryRows(
  slotIdx: number,
  ch: AgentDef,
  wepMap: Record<string, WEngineDef>
): MatrixAxisPreset[] {
  const f2p = pickBestF2PWeapon(ch, wepMap);
  const sig1 = pickBestSigWeapon(ch, wepMap, 1);
  const sig5 = pickBestSigWeapon(ch, wepMap, 5);
  const sigWep = wepMap[sig1.wid];
  const f2pWep = wepMap[f2p.wid];

  if (ch.r === "S") {
    const hasDistinctF2P = f2p.wid !== sig1.wid || f2p.ref !== sig1.ref;
    const tiers: Array<{ id: string; m: number; w: { wid: string; ref: number }; label: string; shortLabel: string; sub: string }> = [
      { id: "c_00", m: 0, w: f2p, label: "0+0 替武", shortLabel: "0+0", sub: `M0 · ${f2pWep?.n || "A满精"}` },
      ...(hasDistinctF2P
        ? [{ id: "c_01", m: 0, w: sig1, label: "0+1 专武", shortLabel: "0+1", sub: `M0 · ${sigWep?.n || "专武"} R1` }]
        : []),
      ...(hasDistinctF2P
        ? [{ id: "c_10", m: 1, w: f2p, label: "1+0 1影替武", shortLabel: "1+0", sub: `M1 · ${f2pWep?.n || "A满精"}` }]
        : []),
      { id: "c_11", m: 1, w: sig1, label: "1+1 专武", shortLabel: "1+1", sub: `M1 · ${sigWep?.n || "专武"} R1` },
      ...(hasDistinctF2P
        ? [{ id: "c_20", m: 2, w: f2p, label: "2+0 2影替武", shortLabel: "2+0", sub: `M2 · ${f2pWep?.n || "A满精"}` }]
        : []),
      { id: "c_21", m: 2, w: sig1, label: "2+1 核心", shortLabel: "2+1", sub: `M2 · ${sigWep?.n || "专武"} R1` },
      { id: "c_31", m: 3, w: sig1, label: "3+1 进阶", shortLabel: "3+1", sub: `M3 · ${sigWep?.n || "专武"} R1` },
      { id: "c_61", m: 6, w: sig1, label: "6+1 满影", shortLabel: "6+1", sub: `M6 · ${sigWep?.n || "专武"} R1` },
      { id: "c_65", m: 6, w: sig5, label: "6+5 顶配", shortLabel: "6+5", sub: `M6 · ${sigWep?.n || "专武"} R5` }
    ];
    return tiers.map((t) => ({
      id: t.id,
      label: `${ch.n} ${t.label}`,
      shortLabel: t.shortLabel,
      subLabel: t.sub,
      patches: [{ idx: slotIdx, m: t.m, wid: t.w.wid, ref: t.w.ref }]
    }));
  }

  // A-rank Carry
  const sameS = WEP_LIST.find((w) => w.wt === ch.wt && w.r === "S" && !NON_LIM_S_WEPS.has(w.id));
  const out: MatrixAxisPreset[] = [
    {
      id: "ca_60",
      label: `${ch.n} M6+A满精`,
      shortLabel: "M6·A5",
      subLabel: `M6 · ${f2pWep?.n || "A满精"}`,
      patches: [{ idx: slotIdx, m: 6, wid: f2p.wid, ref: f2p.ref }]
    }
  ];
  if (sameS) {
    out.push(
      {
        id: "ca_61",
        label: `${ch.n} M6+S专R1`,
        shortLabel: "M6·S1",
        subLabel: `M6 · ${sameS.n} R1`,
        patches: [{ idx: slotIdx, m: 6, wid: sameS.id, ref: 1 }]
      },
      {
        id: "ca_65",
        label: `${ch.n} M6+S专R5`,
        shortLabel: "M6·S5",
        subLabel: `M6 · ${sameS.n} R5`,
        patches: [{ idx: slotIdx, m: 6, wid: sameS.id, ref: 5 }]
      }
    );
  }
  return out;
}

function makeMatePatch(
  m: { idx: number; ch: AgentDef },
  mode: MateTierMode,
  wepMap: Record<string, WEngineDef>
): SlotInvestmentPatch {
  if (m.ch.r === "A") {
    const w = pickBestF2PWeapon(m.ch, wepMap);
    return { idx: m.idx, m: 6, wid: w.wid, ref: w.ref };
  }
  if (mode === "f2p") {
    const w = pickBestF2PWeapon(m.ch, wepMap);
    return { idx: m.idx, m: 0, wid: w.wid, ref: w.ref };
  }
  if (mode === "10" || mode === "20") {
    const w = pickBestF2PWeapon(m.ch, wepMap);
    return { idx: m.idx, m: mode === "20" ? 2 : 1, wid: w.wid, ref: w.ref };
  }
  const sigR = mode === "65" ? 5 : 1;
  const w = pickBestSigWeapon(m.ch, wepMap, sigR);
  const mLv = mode === "01" ? 0 : mode === "11" ? 1 : mode === "21" ? 2 : 6;
  return { idx: m.idx, m: mLv, wid: w.wid, ref: w.ref };
}

function fmtMateModeShort(mode: MateTierMode): string {
  if (mode === "f2p") return "0+0";
  return `${mode[0]}+${mode[1]}`;
}

/**
 * Builds teammate columns in strictly canonical CID order with symmetric upgrade pairs,
 * ensuring 100% Slot 1 <-> Slot 2 invariance across both the 2D grid and Pareto goldPath!
 */
function buildTeammateCols(
  slots: Array<SlotConfig | null>,
  carrySlotIdx: number,
  charMap: Record<string, AgentDef>,
  wepMap: Record<string, WEngineDef>
): { cols: MatrixAxisPreset[]; extraParetoPresets: MatrixAxisPreset[] } {
  const mates: Array<{ idx: number; ch: AgentDef; isLimS: boolean; isS: boolean }> = [];
  slots.forEach((s, idx) => {
    if (idx === carrySlotIdx || !s?.cid || !charMap[s.cid]) return;
    const ch = charMap[s.cid];
    mates.push({ idx, ch, isLimS: isLimitedSChar(ch), isS: ch.r === "S" });
  });

  if (mates.length === 0) {
    return {
      cols: [
        {
          id: "m_solo",
          label: "单人裸测",
          shortLabel: "单人",
          subLabel: "无队友",
          patches: []
        }
      ],
      extraParetoPresets: []
    };
  }

  // Canonicalize teammate ordering by CID so Slot 1 <-> Slot 2 produces identical columns & Pareto frontier
  const sMates = mates
    .filter((m) => m.isS)
    .sort((a, b) => a.ch.id.localeCompare(b.ch.id));

  const rawCols: MatrixAxisPreset[] = [];
  const extraParetoPresets: MatrixAxisPreset[] = [];

  if (sMates.length === 0) {
    const sortedMates = [...mates].sort((a, b) => a.ch.id.localeCompare(b.ch.id));
    rawCols.push({
      id: "m_a_all",
      label: "A级队友满影满精",
      shortLabel: "A级满配",
      subLabel: sortedMates.map((x) => `${x.ch.n}M6`).join(" + "),
      patches: sortedMates.map((m) => makeMatePatch(m, "f2p", wepMap))
    });
  } else if (sMates.length === 1) {
    const sm = sMates[0];
    const specs: Array<{ id: string; mode: MateTierMode; short: string; label: string }> = [
      { id: "m1_00", mode: "f2p", short: `${sm.ch.n}0+0`, label: `队友全0+0` },
      { id: "m1_01", mode: "01", short: `${sm.ch.n}0+1`, label: `${sm.ch.n} 0+1` },
      { id: "m1_11", mode: "11", short: `${sm.ch.n}1+1`, label: `${sm.ch.n} 1+1` },
      { id: "m1_21", mode: "21", short: `${sm.ch.n}2+1`, label: `${sm.ch.n} 2+1` },
      { id: "m1_61", mode: "61", short: `${sm.ch.n}6+1`, label: `${sm.ch.n} 6+1` },
      { id: "m1_65", mode: "65", short: `${sm.ch.n}6+5`, label: `${sm.ch.n} 6+5` }
    ];
    for (const sp of specs) {
      rawCols.push({
        id: sp.id,
        label: sp.label,
        shortLabel: sp.short,
        subLabel: mates
          .slice()
          .sort((a, b) => a.ch.id.localeCompare(b.ch.id))
          .map((x) => (x.idx === sm.idx ? sp.short : `${x.ch.n}当前`))
          .join(" · "),
        patches: [makeMatePatch(sm, sp.mode, wepMap)]
      });
    }
    if (sm.isLimS) {
      extraParetoPresets.push(
        {
          id: "m1_10_dp",
          label: `${sm.ch.n} 1+0 (优先1影)`,
          shortLabel: `${sm.ch.n}1+0`,
          subLabel: `${sm.ch.n}1+0`,
          patches: [makeMatePatch(sm, "10", wepMap)]
        },
        {
          id: "m1_20_dp",
          label: `${sm.ch.n} 2+0 (优先2影)`,
          shortLabel: `${sm.ch.n}2+0`,
          subLabel: `${sm.ch.n}2+0`,
          patches: [makeMatePatch(sm, "20", wepMap)]
        }
      );
    }
  } else {
    // 2 S-rank teammates (canonical [mA, mB] sorted by CID) -> FULL SYMMETRIC PAIRS!
    const [mA, mB] = sMates;
    const combos: Array<{
      id: string;
      short: string;
      label: string;
      pA: MateTierMode;
      pB: MateTierMode;
    }> = [
      { id: "m2_00_00", short: "双0+0", label: "队友全0+0", pA: "f2p", pB: "f2p" },
      { id: "m2_01_00", short: `${mA.ch.n}0+1`, label: `${mA.ch.n}0+1 / ${mB.ch.n}0+0`, pA: "01", pB: "f2p" },
      { id: "m2_00_01", short: `${mB.ch.n}0+1`, label: `${mA.ch.n}0+0 / ${mB.ch.n}0+1`, pA: "f2p", pB: "01" },
      { id: "m2_01_01", short: "双0+1", label: "队友双0+1", pA: "01", pB: "01" },
      { id: "m2_11_01", short: `${mA.ch.n}1+1`, label: `${mA.ch.n}1+1 / ${mB.ch.n}0+1`, pA: "11", pB: "01" },
      { id: "m2_01_11", short: `${mB.ch.n}1+1`, label: `${mA.ch.n}0+1 / ${mB.ch.n}1+1`, pA: "01", pB: "11" },
      { id: "m2_11_11", short: "双1+1", label: "队友双1+1", pA: "11", pB: "11" },
      { id: "m2_21_11", short: `${mA.ch.n}2+1`, label: `${mA.ch.n}2+1 / ${mB.ch.n}1+1`, pA: "21", pB: "11" },
      { id: "m2_11_21", short: `${mB.ch.n}2+1`, label: `${mA.ch.n}1+1 / ${mB.ch.n}2+1`, pA: "11", pB: "21" },
      { id: "m2_21_21", short: "双2+1", label: "队友双2+1", pA: "21", pB: "21" },
      { id: "m2_65_65", short: "双6+5", label: "队友顶配6+5", pA: "65", pB: "65" }
    ];
    for (const c of combos) {
      rawCols.push({
        id: c.id,
        label: c.label,
        shortLabel: c.short,
        subLabel: `${mA.ch.n}${fmtMateModeShort(c.pA)} · ${mB.ch.n}${fmtMateModeShort(c.pB)}`,
        patches: [makeMatePatch(mA, c.pA, wepMap), makeMatePatch(mB, c.pB, wepMap)]
      });
    }

    // Symmetric M1+0 and M2+0 (mindscape before sig) Pareto DP states (captures Astra M1/M2, Dialyn M1, Lighter M1, Lucia M1/M2, Remielle M1/M2!)
    const m12Combos: Array<{ id: string; short: string; label: string; pA: MateTierMode; pB: MateTierMode }> = [];
    if (mA.isLimS) {
      m12Combos.push(
        { id: "m2_10_00_dp", short: `${mA.ch.n}1+0`, label: `${mA.ch.n}1+0 / ${mB.ch.n}0+0`, pA: "10", pB: "f2p" },
        { id: "m2_10_01_dp", short: `${mA.ch.n}1+0/${mB.ch.n}0+1`, label: `${mA.ch.n}1+0 / ${mB.ch.n}0+1`, pA: "10", pB: "01" },
        { id: "m2_20_00_dp", short: `${mA.ch.n}2+0`, label: `${mA.ch.n}2+0 / ${mB.ch.n}0+0`, pA: "20", pB: "f2p" },
        { id: "m2_20_01_dp", short: `${mA.ch.n}2+0/${mB.ch.n}0+1`, label: `${mA.ch.n}2+0 / ${mB.ch.n}0+1`, pA: "20", pB: "01" }
      );
    }
    if (mB.isLimS) {
      m12Combos.push(
        { id: "m2_00_10_dp", short: `${mB.ch.n}1+0`, label: `${mA.ch.n}0+0 / ${mB.ch.n}1+0`, pA: "f2p", pB: "10" },
        { id: "m2_01_10_dp", short: `${mA.ch.n}0+1/${mB.ch.n}1+0`, label: `${mA.ch.n}0+1 / ${mB.ch.n}1+0`, pA: "01", pB: "10" },
        { id: "m2_00_20_dp", short: `${mB.ch.n}2+0`, label: `${mA.ch.n}0+0 / ${mB.ch.n}2+0`, pA: "f2p", pB: "20" },
        { id: "m2_01_20_dp", short: `${mA.ch.n}0+1/${mB.ch.n}2+0`, label: `${mA.ch.n}0+1 / ${mB.ch.n}2+0`, pA: "01", pB: "20" }
      );
    }
    if (mA.isLimS && mB.isLimS) {
      m12Combos.push({
        id: "m2_10_10_dp",
        short: "双1+0",
        label: `${mA.ch.n}1+0 / ${mB.ch.n}1+0`,
        pA: "10",
        pB: "10"
      });
    }
    for (const c of m12Combos) {
      extraParetoPresets.push({
        id: c.id,
        label: c.label,
        shortLabel: c.short,
        subLabel: `${mA.ch.n}${fmtMateModeShort(c.pA)} · ${mB.ch.n}${fmtMateModeShort(c.pB)}`,
        patches: [makeMatePatch(mA, c.pA, wepMap), makeMatePatch(mB, c.pB, wepMap)]
      });
    }
  }

  // Deduplicate by canonical CID patch signature (slot-order-invariant!)
  const dedup = (arr: MatrixAxisPreset[]) => {
    const seen = new Set<string>();
    return arr.filter((c) => {
      const key = c.patches
        .map((p) => {
          const cid = slots[p.idx]?.cid || String(p.idx);
          return `${cid}:${p.m}:${p.wid}:${p.ref}`;
        })
        .sort()
        .join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  return {
    cols: dedup(rawCols),
    extraParetoPresets: dedup(extraParetoPresets)
  };
}

function patchesMatchSlots(
  patches: SlotInvestmentPatch[],
  slots: Array<SlotConfig | null>,
  wepMap: Record<string, WEngineDef> = SC_WEPS
): boolean {
  for (const p of patches) {
    const s = slots[p.idx];
    if (!s) return false;
    if ((s.m ?? 0) !== p.m) return false;
    const isTargetS = wepMap[p.wid]?.r === "S";
    const isCurS = wepMap[s.wid]?.r === "S";
    if (isTargetS) {
      if (s.wid !== p.wid || (s.ref ?? 1) !== p.ref) return false;
    } else if (isCurS) {
      return false;
    }
  }
  return true;
}

interface SimEvalRecord {
  totalGold: number;
  teamDps: number;
  teamActualDps: number;
  teamDpr: number;
}

export function computeGoldMatrix(
  slots: Array<SlotConfig | null>,
  env: EnvConfig,
  charMap: Record<string, AgentDef> = CHAR_MAP,
  wepMap: Record<string, WEngineDef> = SC_WEPS
): GoldMatrixResult | null {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const carryIdx = slots.findIndex((s) => s?.cid && charMap[s.cid]);
  if (carryIdx < 0) return null;

  const carrySlot = slots[carryIdx]!;
  const carryCh = charMap[carrySlot.cid];
  const rows = buildCarryRows(carryIdx, carryCh, wepMap);
  const { cols, extraParetoPresets } = buildTeammateCols(slots, carryIdx, charMap, wepMap);

  // Use calibrated fastMode (paired with exact compiled substat kernel & fastMode sensitivity fix) + shallow copies
  const simOpts = { fastMode: true, skipSoloBaseline: true, keepTimeline: Boolean(env?.timelineCoupled) };
  const curSim = simulateTeamV2(slots, env, charMap, wepMap, simOpts);
  const currentGold = analyzeTeamGoldCost(slots, charMap, wepMap).totalGold;
  const currentDps = curSim.teamDps || 1;

  // Canonical investment-signature cache (eliminates redundant sims across grid + DP Pareto search)
  const simCache = new Map<string, SimEvalRecord>();
  const curSigKey = slots
    .filter((s): s is SlotConfig => Boolean(s?.cid))
    .map((s) => `${s.cid}:${s.m}:${s.wid}:${s.ref}`)
    .sort()
    .join("|");
  simCache.set(curSigKey, {
    totalGold: currentGold,
    teamDps: curSim.teamDps || 0,
    teamActualDps: curSim.teamActualDps || 0,
    teamDpr: curSim.teamDpr || 0
  });

  const evalPatches = (
    combinedPatches: SlotInvestmentPatch[]
  ): { evalRec: SimEvalRecord; summaryText: string; resolvedPatches: SlotInvestmentPatch[] } => {
    const patchByIdx = new Map<number, SlotInvestmentPatch>();
    for (const p of combinedPatches) patchByIdx.set(p.idx, p);

    // Fast shallow copy ONLY of patched slots (17x faster than deepClone!)
    const rawTestSlots = slots.map((s, idx) => {
      if (!s) return null;
      const p = patchByIdx.get(idx);
      return p ? { ...s, m: p.m, wid: p.wid, ref: p.ref } : s;
    });
    // Prevent non-stacking squad-unique team-aura W-Engine clashes across teammates (e.g. double 聚宝箱 / 阿炮)
    const testSlots = deduplicateSquadUniqueWeapons(rawTestSlots, charMap, wepMap);
    const resolvedPatches = combinedPatches.map((p) => {
      const ds = testSlots[p.idx];
      if (!ds) return p;
      return ds.wid !== p.wid || ds.ref !== p.ref ? { ...p, wid: ds.wid, ref: ds.ref } : p;
    });
    // Also capture any unpatched active slot if deduplication reassigned it
    for (let idx = 0; idx < testSlots.length; idx++) {
      const orig = rawTestSlots[idx];
      const dedup = testSlots[idx];
      if (!orig || !dedup || patchByIdx.has(idx)) continue;
      if (dedup.wid !== orig.wid || dedup.ref !== orig.ref) {
        resolvedPatches.push({ idx, m: dedup.m, wid: dedup.wid, ref: dedup.ref });
      }
    }

    const sigKey = testSlots
      .filter((s): s is SlotConfig => Boolean(s?.cid))
      .map((s) => `${s.cid}:${s.m}:${s.wid}:${s.ref}`)
      .sort()
      .join("|");

    let evalRec = simCache.get(sigKey);
    if (!evalRec) {
      const res = simulateTeamV2(testSlots, env, charMap, wepMap, simOpts);
      const totalGold = analyzeTeamGoldCost(testSlots, charMap, wepMap).totalGold;
      evalRec = {
        totalGold,
        teamDps: res.teamDps || 0,
        teamActualDps: res.teamActualDps || 0,
        teamDpr: res.teamDpr || 0
      };
      simCache.set(sigKey, evalRec);
    }

    // Slot-order-invariant summary text (Carry first, teammates sorted by CID)
    const summaryParts = [...resolvedPatches]
      .sort((a, b) => {
        const aIsCarry = a.idx === carryIdx ? 0 : 1;
        const bIsCarry = b.idx === carryIdx ? 0 : 1;
        if (aIsCarry !== bIsCarry) return aIsCarry - bIsCarry;
        const ca = testSlots[a.idx]?.cid || "";
        const cb = testSlots[b.idx]?.cid || "";
        return ca.localeCompare(cb);
      })
      .map((p) => {
        const ch = charMap[testSlots[p.idx]!.cid];
        const w = wepMap[p.wid];
        const wShort = w?.id === ch.sig && w.r === "S" ? `+${p.ref}` : w?.r === "S" ? `+S${p.ref}` : "+0";
        return `${ch.n} ${p.m}${wShort}`;
      });

    return { evalRec, summaryText: summaryParts.join(" · "), resolvedPatches };
  };

  const grid: GoldMatrixCell[][] = [];
  let minDps = Infinity;
  let maxDps = 0;

  interface ParetoCandidate {
    totalGold: number;
    rowLabel: string;
    colLabel: string;
    teamDps: number;
    isCurrent: boolean;
    patches: SlotInvestmentPatch[];
    cellRef: GoldMatrixCell | null;
    canonKey: string;
  }

  const paretoPool: ParetoCandidate[] = [];

  for (let r = 0; r < rows.length; r++) {
    const rowCells: GoldMatrixCell[] = [];
    for (let c = 0; c < cols.length; c++) {
      const combinedPatches = [...rows[r].patches, ...cols[c].patches];
      const { evalRec, summaryText, resolvedPatches } = evalPatches(combinedPatches);
      const dps = evalRec.teamDps;
      if (dps < minDps) minDps = dps;
      if (dps > maxDps) maxDps = dps;

      const isCur = patchesMatchSlots(resolvedPatches, slots, wepMap);
      const cell: GoldMatrixCell = {
        rowIdx: r,
        colIdx: c,
        totalGold: evalRec.totalGold,
        teamDps: dps,
        teamActualDps: evalRec.teamActualDps,
        teamDpr: evalRec.teamDpr,
        gainVsBase: 0,
        heatRatio: 0,
        isCurrent: isCur,
        isPareto: false,
        patches: resolvedPatches,
        summaryText
      };
      rowCells.push(cell);
      paretoPool.push({
        totalGold: evalRec.totalGold,
        rowLabel: rows[r].shortLabel,
        colLabel: cols[c].shortLabel,
        teamDps: dps,
        isCurrent: isCur,
        patches: resolvedPatches,
        cellRef: cell,
        canonKey: `${rows[r].id}|${cols[c].id}`
      });
    }
    grid.push(rowCells);
  }

  // Symmetric DP Pareto enrichment: evaluate M1+0 and M2+0 teammate states on low/mid carry tiers
  if (extraParetoPresets.length > 0) {
    const dpCoreCarryIds = new Set(["c_00", "c_01", "c_10", "c_11", "c_20", "c_21"]);
    const singleMateDpIds = new Set(["m1_10_dp", "m1_20_dp", "m2_10_00_dp", "m2_00_10_dp", "m2_20_00_dp", "m2_00_20_dp"]);
    for (let r = 0; r < rows.length; r++) {
      const rowId = rows[r].id;
      if (!dpCoreCarryIds.has(rowId) && r >= 3) continue;
      const isHigherCarry = rowId === "c_10" || rowId === "c_11" || rowId === "c_20" || rowId === "c_21";
      for (const extra of extraParetoPresets) {
        if (isHigherCarry && !singleMateDpIds.has(extra.id)) continue;
        const combinedPatches = [...rows[r].patches, ...extra.patches];
        const { evalRec, resolvedPatches } = evalPatches(combinedPatches);
        paretoPool.push({
          totalGold: evalRec.totalGold,
          rowLabel: rows[r].shortLabel,
          colLabel: extra.shortLabel,
          teamDps: evalRec.teamDps,
          isCurrent: patchesMatchSlots(resolvedPatches, slots, wepMap),
          patches: resolvedPatches,
          cellRef: null,
          canonKey: `${rows[r].id}|${extra.id}`
        });
      }
    }
  }

  const baseDps = Math.max(1, grid[0]?.[0]?.teamDps || minDps || 1);
  const span = Math.max(1, maxDps - minDps);

  for (const row of grid) {
    for (const cell of row) {
      cell.gainVsBase = cell.teamDps / baseDps - 1;
      cell.heatRatio = Math.max(0, Math.min(1, (cell.teamDps - minDps) / span));
    }
  }

  // Optimal 1->N Pareto Gold Frontier (strictly highest DPS per gold tier, deterministic tie-break by canonKey)
  const bestByGold = new Map<number, ParetoCandidate>();
  for (const cand of paretoPool) {
    const prev = bestByGold.get(cand.totalGold);
    if (
      !prev ||
      cand.teamDps > prev.teamDps + 1e-6 ||
      (Math.abs(cand.teamDps - prev.teamDps) <= 1e-6 && cand.canonKey < prev.canonKey)
    ) {
      bestByGold.set(cand.totalGold, cand);
    }
  }

  const sortedGoldKeys = [...bestByGold.keys()].sort((a, b) => a - b);
  const goldPath: GoldPathNode[] = [];
  let runningBestDps = 0;
  let prevNode: GoldPathNode | null = null;

  for (const g of sortedGoldKeys) {
    const best = bestByGold.get(g)!;
    if (best.teamDps <= runningBestDps * 1.001) continue; // Dominated by cheaper config
    runningBestDps = best.teamDps;
    if (best.cellRef) best.cellRef.isPareto = true;

    const gainVsPrev = prevNode ? best.teamDps / Math.max(1, prevNode.teamDps) - 1 : 0;
    const goldDiff = prevNode ? Math.max(1, best.totalGold - prevNode.totalGold) : 1;
    const node: GoldPathNode = {
      totalGold: best.totalGold,
      rowLabel: best.rowLabel,
      colLabel: best.colLabel,
      teamDps: best.teamDps,
      gainVsBase: best.teamDps / baseDps - 1,
      gainVsPrev,
      marginalPerGold: prevNode ? gainVsPrev / goldDiff : 0,
      isCurrent: best.isCurrent,
      isConvexHull: false,
      hullGainPerGold: 0,
      patches: best.patches
    };
    goldPath.push(node);
    prevNode = node;
  }

  // Upper concave hull (monotonic decreasing marginal DPS/gold) to highlight true gold-efficiency breakpoints
  if (goldPath.length > 0) {
    const hullIndices: number[] = [];
    for (let i = 0; i < goldPath.length; i++) {
      while (hullIndices.length >= 2) {
        const a = goldPath[hullIndices[hullIndices.length - 2]];
        const b = goldPath[hullIndices[hullIndices.length - 1]];
        const c = goldPath[i];
        const slopeAB = (b.teamDps - a.teamDps) / Math.max(1e-6, b.totalGold - a.totalGold);
        const slopeBC = (c.teamDps - b.teamDps) / Math.max(1e-6, c.totalGold - b.totalGold);
        if (slopeAB <= slopeBC + 1e-9) {
          hullIndices.pop();
        } else {
          break;
        }
      }
      hullIndices.push(i);
    }
    for (let k = 0; k < hullIndices.length; k++) {
      const idx = hullIndices[k];
      const cur = goldPath[idx];
      cur.isConvexHull = true;
      if (k > 0) {
        const anchor = goldPath[hullIndices[k - 1]];
        const dGold = Math.max(1, cur.totalGold - anchor.totalGold);
        cur.hullGainPerGold = (cur.teamDps / Math.max(1, anchor.teamDps) - 1) / dGold;
      }
    }
  }

  const mateNames = slots
    .map((s, idx) => (idx !== carryIdx && s?.cid && charMap[s.cid] ? charMap[s.cid].n : null))
    .filter((x): x is string => Boolean(x));

  const elapsedMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;

  return {
    carryName: carryCh.n,
    mateNames,
    metricMode: env.metricMode || "dps",
    rows,
    cols,
    grid,
    baseDps,
    minDps,
    maxDps,
    currentGold,
    currentDps,
    goldPath,
    elapsedMs
  };
}
