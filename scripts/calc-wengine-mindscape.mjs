#!/usr/bin/env node
/**
 * Reproducible ZZZ v3.4.1 W-Engine (0+1 / 4★ / Aura Clash) × S-Rank Mindscape (M0-M6)
 * × 32 Bangboos (1★->5★) × Expected-Pulls (93.5 vs 66.7) ROI Research Pipeline
 *
 * Usage:
 *   node scripts/calc-wengine-mindscape.mjs
 *   node scripts/calc-wengine-mindscape.mjs --dry-run
 *   node scripts/calc-wengine-mindscape.mjs --out-md docs/custom.md --out-json docs/reports/custom.json
 *
 * Default outputs:
 *   - docs/wengine-mindscape-bangboo-v3.4.1.md
 *   - docs/reports/zzz-v3.4.1-investment-data.json
 */

import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, importRepoModule } from "./_loader.mjs";

// Authentic ZZZ gacha expected pull averages (90 pity 50/50 vs 80 pity 75/25)
const EXPECTED_PULLS_LIMITED_CHAR = 93.5;
const EXPECTED_PULLS_LIMITED_WEP = 66.7;

function parseCliArgs(argv) {
  const opts = {
    outMd: path.join(REPO_ROOT, "docs", "wengine-mindscape-bangboo-v3.4.1.md"),
    outJson: path.join(REPO_ROOT, "docs", "reports", "zzz-v3.4.1-investment-data.json"),
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--out-md" && argv[i + 1]) opts.outMd = path.resolve(REPO_ROOT, argv[++i]);
    else if (arg === "--out-json" && argv[i + 1]) opts.outJson = path.resolve(REPO_ROOT, argv[++i]);
    else if (arg === "--help" || arg === "-h") {
      console.log(`Usage: node scripts/calc-wengine-mindscape.mjs [options]
  --out-md <path>    Output Markdown path (default: docs/wengine-mindscape-bangboo-v3.4.1.md)
  --out-json <path>  Output JSON path (default: docs/reports/zzz-v3.4.1-investment-data.json)
  --dry-run          Compute and print summary without writing files`);
      process.exit(0);
    }
  }
  return opts;
}

const CLI = parseCliArgs(process.argv.slice(2));

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const formMod = await importRepoModule("src/engine/formulas.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const appMod = await importRepoModule("src/ui/appState.ts");
const constMod = await importRepoModule("src/engine/constants.ts");

const {
  CHAR_MAP,
  SC_CHARS,
  SC_WEPS,
  BANGBOOS,
  PRESET_TEAMS,
  STAGE_BUFFS,
  NON_LIM_S_CHARS,
  NON_LIM_S_WEPS,
  deepClone
} = store;
const {
  simulateTeamV2,
  findViableTeams,
  rankWeaponsForSlot,
  computeMindscapeLadder,
  pickBestF2PWeaponForAgent,
  deduplicateSquadUniqueWeapons
} = simMod;
const { deduplicateSquadAuraSets } = formMod;
const { makeDefaultSlot, makeDefaultElemResMap } = appMod;
const { ALL_ELEMENTS, ALL_SPECIALTIES, SN_ZH } = constMod;

const ELEM_ZH = Object.fromEntries(ALL_ELEMENTS.map((x) => [x.eb, x.zh]));
const WT_ZH = Object.fromEntries(ALL_SPECIALTIES.map((x) => [x.wt, x.zh]));

function round(v, d = 4) {
  const p = Math.pow(10, d);
  return Math.round((Number(v) || 0) * p) / p;
}

function fmtPct(v, dec = 1) {
  return `${((Number(v) || 0) * 100).toFixed(dec)}%`;
}

function fmtSignedPct(v, dec = 1) {
  const pct = (Number(v) || 0) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(dec)}%`;
}

function fmtInt(v) {
  return Math.round(Number(v) || 0).toLocaleString("en-US");
}

function makeEnv(overrides = {}) {
  const stageId = overrides.stageId || "none";
  const sb = deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none);
  return {
    metricMode: "dps",
    bangbooId: overrides.bangbooId ?? "b_snap",
    bangbooStar: overrides.bangbooStar ?? null,
    includeBangbooDmg: true,
    swapMode: "standard",
    swapConfig: swapMod.makeDefaultSwapConfig("standard"),
    timelineCoupled: false,
    timelineAnalysis: null,
    timelineCids: [],
    stageId,
    stageBuffs: sb,
    enemyDef: 953,
    enemyRes: 0,
    elemResMap: makeDefaultElemResMap(),
    stunMultBase: 1.5,
    stunPhysicsMode: "physics",
    stunShare: null,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    disorderSec: 7.0,
    miasmaFactor: 1.0,
    miasmaUptime: 0,
    miasmaDefBonus: 0,
    miasmaDmgRed: 0,
    bossRoomMods: null,
    highAggro: false,
    rollBudget: 28,
    subRollCap: 18,
    potAwakening: true,
    er2pcCountsInit: true
  };
}

function buildPresetSlots(preset) {
  const slots = [0, 1, 2].map((i) => {
    const sp = preset.slots?.[i];
    if (!sp || !CHAR_MAP[sp[0]]) return null;
    return makeDefaultSlot(sp[0], sp[1], sp[2], sp[3], sp[4]);
  });
  if (
    slots[1]?.cid === "1311" &&
    slots[2]?.cid &&
    CHAR_MAP[slots[2].cid]?.wt === "Support" &&
    !preset.slots[2]?.[4]
  ) {
    slots[1].fourPc = "静听";
    slots[2].fourPc = "月光";
  }
  deduplicateSquadAuraSets(slots, CHAR_MAP);
  return deduplicateSquadUniqueWeapons(slots, CHAR_MAP, SC_WEPS);
}

// ============================================================================
// Step 1: Build Canonical Representative Team for Every Agent (All 65 Agents)
// ============================================================================
console.log(`[1/4] Resolving canonical representative squads for ${PRESET_TEAMS.length} Presets & ${SC_CHARS.length} Agents...`);
const stdEnv = makeEnv();
const presetCache = PRESET_TEAMS.map((p) => {
  const env = makeEnv({ bangbooId: p.bangboo || "b_snap" });
  const optSlots = buildPresetSlots(p);
  const sim = simulateTeamV2(optSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  return { preset: p, env, optSlots, sim };
});

const repByCid = new Map();
for (const ch of SC_CHARS) {
  const cid = ch.id;
  const pSlot0 = presetCache.find((x) => x.optSlots[0]?.cid === cid);
  const pAny = presetCache.find((x) => x.optSlots.some((s) => s?.cid === cid));

  let slots = null;
  let env = deepClone(stdEnv);
  let teamLabel = "";

  if (pSlot0) {
    slots = deepClone(pSlot0.optSlots);
    env = deepClone(pSlot0.env);
    teamLabel = pSlot0.preset.name;
  } else if (pAny && ["Stun", "Support", "Defense"].includes(ch.wt)) {
    slots = deepClone(pAny.optSlots);
    env = deepClone(pAny.env);
    teamLabel = pAny.preset.name;
  } else {
    let viable = findViableTeams(cid, null, stdEnv, CHAR_MAP, SC_WEPS, { requireAllAA: true, limit: 3 });
    if (!viable.length) viable = findViableTeams(cid, null, stdEnv, CHAR_MAP, SC_WEPS, { requireAllAA: false, limit: 3 });
    if (viable.length) {
      const rawSlots = viable[0].slots.map((s) => makeDefaultSlot(s.cid, s.m, s.wid, s.ref, s.fourPc));
      env = makeEnv({ bangbooId: "b_snap" });
      deduplicateSquadAuraSets(rawSlots, CHAR_MAP);
      slots = deduplicateSquadUniqueWeapons(rawSlots, CHAR_MAP, SC_WEPS);
      teamLabel = slots.map((s) => CHAR_MAP[s.cid].n).join(" + ");
    } else if (pAny) {
      slots = deepClone(pAny.optSlots);
      env = deepClone(pAny.env);
      teamLabel = pAny.preset.name;
    }
  }

  const targetIdx = slots.findIndex((s) => s?.cid === cid);
  repByCid.set(cid, { ch, slots, env, targetIdx, teamLabel });
}

// ============================================================================
// Step 2: All 65 Agents W-Engine Ladder (0+1 vs 4★/F2P + Support Buffing Detail)
// ============================================================================
console.log(`[2/4] Scanning W-Engine ladders across all ${SC_CHARS.length} Agents (with 4★ / Aura Clash dedup)...`);
const wepOverviewRows = [];
const supportWepDetailRows = [];
const allWepCatalogRows = Object.values(SC_WEPS).map((w) => ({
  id: w.id,
  name: w.n,
  rarity: w.r,
  wt: w.wt,
  wtZh: WT_ZH[w.wt] || w.wt,
  baseAtk: w.batk || 0,
  baseDef: w.bdef || 0,
  subName: SN_ZH[w.sn] || w.sn,
  subVal: w.sv,
  isFreeS: Boolean(w.isFreeS)
}));

for (const ch of SC_CHARS) {
  const rep = repByCid.get(ch.id);
  const { slots, env, targetIdx, teamLabel } = rep;
  // Reset target slot to standard M0 (S) / M6 (A) + signature baseline
  const normSlots = deepClone(slots);
  normSlots[targetIdx].m = ch.r === "A" ? 6 : 0;
  const sigW = SC_WEPS[ch.sig];
  const sigRef = sigW?.r === "S" ? (sigW.id === "14155" ? 5 : 1) : 5;
  normSlots[targetIdx].wid = sigW.id;
  normSlots[targetIdx].ref = sigRef;

  const ranked = rankWeaponsForSlot(normSlots, targetIdx, env, CHAR_MAP, SC_WEPS, 5);
  const sigEntry = ranked.find((x) => x.isSig) || ranked[0];
  const bestOverall = ranked[0];
  const freeAlts = ranked.filter((x) => x.isFree && !x.isSig);
  const aRankAlts = ranked.filter((x) => x.w.r === "A" && !x.isSig);
  const bestF2P = freeAlts[0] || aRankAlts[0] || ranked[ranked.length - 1];
  const bestARank = aRankAlts[0] || bestF2P;

  const isLimitedSig = sigW.r === "S" && !NON_LIM_S_WEPS.has(sigW.id);
  const sigVsF2PTeamGain = bestF2P && bestF2P.teamDps > 0 ? sigEntry.teamDps / bestF2P.teamDps - 1 : 0;
  const sigVsF2PSelfGain = bestF2P && bestF2P.selfDmg > 0 ? sigEntry.selfDmg / bestF2P.selfDmg - 1 : 0;
  const sigVsARankTeamGain = bestARank && bestARank.teamDps > 0 ? sigEntry.teamDps / bestARank.teamDps - 1 : 0;
  const sigRoiPer100Pulls = isLimitedSig ? (sigVsF2PTeamGain / EXPECTED_PULLS_LIMITED_WEP) * 100 : null;

  wepOverviewRows.push({
    cid: ch.id,
    name: ch.n,
    rarity: ch.r,
    wt: ch.wt,
    wtZh: WT_ZH[ch.wt] || ch.wt,
    elemZh: ELEM_ZH[ch.eb] || ch.eb,
    pot: Boolean(ch.pot),
    teamLabel,
    sigId: sigW.id,
    sigName: sigW.n,
    sigRarity: sigW.r,
    isLimitedSig,
    sigTeamDps: Math.round(sigEntry.teamDps),
    sigSelfDmg: Math.round(sigEntry.selfDmg),
    bestOverallName: bestOverall.w.n,
    bestOverallPct: round(bestOverall.teamPct, 4),
    bestF2PName: bestF2P ? `${bestF2P.w.n}(${bestF2P.w.r}R${bestF2P.ref})` : "-",
    bestF2PTeamPct: bestF2P ? round(bestF2P.teamPct, 4) : 1.0,
    bestARankName: bestARank ? `${bestARank.w.n}(AR${bestARank.ref})` : "-",
    bestARankTeamPct: bestARank ? round(bestARank.teamPct, 4) : 1.0,
    sigVsF2PTeamGain: round(sigVsF2PTeamGain, 4),
    sigVsF2PSelfGain: round(sigVsF2PSelfGain, 4),
    sigVsARankTeamGain: round(sigVsARankTeamGain, 4),
    sigRoiPer100Pulls: sigRoiPer100Pulls !== null ? round(sigRoiPer100Pulls, 4) : null,
    auraClashCount: ranked.filter((x) => x.dupAuraSuppressed).length,
    top5: ranked.slice(0, 5).map((x) => ({
      wid: x.wid,
      name: x.w.n,
      r: x.w.r,
      ref: x.ref,
      isSig: x.isSig,
      teamPct: round(x.teamPct, 4),
      selfPct: round(x.selfPct, 4),
      dupAuraSuppressed: x.dupAuraSuppressed
    }))
  });

  // Record Top-8 W-Engines for Support / Stun / Defense buffing comparison sheet
  if (["Support", "Stun", "Defense"].includes(ch.wt)) {
    const sigSim = simulateTeamV2(normSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const sigDaze = Math.max(1e-6, sigSim.qaSwap?.teamDazePerSec || 1);
    for (const item of ranked.slice(0, 8)) {
      const testSlots = deepClone(normSlots);
      testSlots[targetIdx].wid = item.wid;
      testSlots[targetIdx].ref = item.ref;
      const tSim = simulateTeamV2(testSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
      const tSr = tSim.slotResults.find((x) => x.slotIdx === targetIdx);
      supportWepDetailRows.push({
        cid: ch.id,
        name: ch.n,
        rarity: ch.r,
        wtZh: WT_ZH[ch.wt] || ch.wt,
        elemZh: ELEM_ZH[ch.eb] || ch.eb,
        teamLabel,
        wepName: item.w.n,
        wepSpec: `${item.w.r}精${item.ref}`,
        isSig: item.isSig,
        dupAuraSuppressed: item.dupAuraSuppressed,
        teamDps: Math.round(item.teamDps),
        relTeamPct: round(item.teamPct, 4),
        diffVsSig: round(item.teamPct - 1, 4),
        dazeEffPct: round((tSim.qaSwap?.teamDazePerSec || sigDaze) / sigDaze, 4),
        effEr: round(tSr?.bd?.eff_er || 0, 2)
      });
    }
  }
}

// ============================================================================
// Step 3: All 52 S-Rank Agents — M0-M6 Mindscapes & 100-Pull Expected ROI
// ============================================================================
const sChars = SC_CHARS.filter((c) => c.r === "S");
console.log(`[3/4] Evaluating M0-M6 Mindscape ladders & 93.5 vs 66.7 expected-pull ROI for all ${sChars.length} S-Rank Agents...`);

const wepOverviewByCid = new Map(wepOverviewRows.map((r) => [r.cid, r]));
const mindscapeSummaryRows = [];
const mindscapeStepRows = [];

for (const ch of sChars) {
  const rep = repByCid.get(ch.id);
  const { slots, env, targetIdx, teamLabel } = rep;
  const sigW = SC_WEPS[ch.sig];
  const sigRef = sigW.id === "14155" ? 5 : 1;

  // M0..M6 on 0+1 signature baseline
  const sigSlots = deepClone(slots);
  sigSlots[targetIdx].m = 0;
  sigSlots[targetIdx].wid = sigW.id;
  sigSlots[targetIdx].ref = sigRef;
  const ladder = computeMindscapeLadder(sigSlots, targetIdx, env, CHAR_MAP, SC_WEPS);

  // Also compute 0+0 (best F2P weapon, deduplicated) vs 1+0 vs 0+1 vs 2+0 vs 2+1 for true pull economics!
  const f2pSlots00 = deepClone(slots);
  f2pSlots00[targetIdx].m = 0;
  const f2pPick = pickBestF2PWeaponForAgent(ch, SC_WEPS);
  f2pSlots00[targetIdx].wid = f2pPick.wid;
  f2pSlots00[targetIdx].ref = f2pPick.ref;
  const clean00 = deduplicateSquadUniqueWeapons(f2pSlots00, CHAR_MAP, SC_WEPS);
  const sim00 = simulateTeamV2(clean00, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const base00Dps = Math.max(1, sim00.teamDps);

  const slots10 = deepClone(clean00);
  slots10[targetIdx].m = 1;
  const sim10 = simulateTeamV2(slots10, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  const slots20 = deepClone(clean00);
  slots20[targetIdx].m = 2;
  const sim20 = simulateTeamV2(slots20, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  const dps01 = ladder[0]?.teamDps || base00Dps;
  const dps11 = ladder[1]?.teamDps || dps01;
  const dps21 = ladder[2]?.teamDps || dps11;
  const dps61 = ladder[6]?.teamDps || dps21;

  const gain01Vs00 = dps01 / base00Dps - 1;
  const gain10Vs00 = sim10.teamDps / base00Dps - 1;
  const gain20Vs00 = sim20.teamDps / base00Dps - 1;
  const gain11Vs00 = dps11 / base00Dps - 1;
  const gain21Vs00 = dps21 / base00Dps - 1;

  const isLimitedChar = !NON_LIM_S_CHARS.has(ch.id);
  const isLimitedWep = !NON_LIM_S_WEPS.has(sigW.id);

  // Per 100 expected pulls efficiency from 0+0 base
  const roi01Per100 = isLimitedWep ? (gain01Vs00 / EXPECTED_PULLS_LIMITED_WEP) * 100 : null;
  const roi10Per100 = isLimitedChar ? (gain10Vs00 / EXPECTED_PULLS_LIMITED_CHAR) * 100 : null;
  const roi20Per100 = isLimitedChar ? (gain20Vs00 / (2 * EXPECTED_PULLS_LIMITED_CHAR)) * 100 : null;
  const roi11Per100 =
    isLimitedChar && isLimitedWep
      ? (gain11Vs00 / (EXPECTED_PULLS_LIMITED_CHAR + EXPECTED_PULLS_LIMITED_WEP)) * 100
      : null;
  const roi21Per100 =
    isLimitedChar && isLimitedWep
      ? (gain21Vs00 / (2 * EXPECTED_PULLS_LIMITED_CHAR + EXPECTED_PULLS_LIMITED_WEP)) * 100
      : null;

  let firstUpgradeVerdict = "常驻/免费不追限定金";
  if (isLimitedChar && isLimitedWep) {
    const cands = [
      { tag: "先补专武 0+1", roi: roi01Per100 || 0 },
      { tag: "先补1影 1+0", roi: roi10Per100 || 0 },
      { tag: "直奔2影 2+0", roi: roi20Per100 || 0 }
    ].sort((a, b) => b.roi - a.roi);
    firstUpgradeVerdict = `${cands[0].tag} (${fmtSignedPct(cands[0].roi)}/百抽)`;
  } else if (isLimitedChar && !isLimitedWep) {
    firstUpgradeVerdict = `专武免费，优先影画 (${fmtSignedPct(roi10Per100 || 0)}/百抽)`;
  } else if (!isLimitedChar && isLimitedWep) {
    firstUpgradeVerdict = `本体免金，专武 ${fmtSignedPct(roi01Per100 || 0)}/百抽`;
  }

  mindscapeSummaryRows.push({
    cid: ch.id,
    name: ch.n,
    wt: ch.wt,
    wtZh: WT_ZH[ch.wt] || ch.wt,
    elemZh: ELEM_ZH[ch.eb] || ch.eb,
    pot: Boolean(ch.pot),
    isLimitedChar,
    isLimitedWep,
    teamLabel,
    f2pWepLabel: `${SC_WEPS[f2pPick.wid]?.n || f2pPick.wid}(R${f2pPick.ref})`,
    dps00: Math.round(base00Dps),
    dps01: Math.round(dps01),
    dps10: Math.round(sim10.teamDps),
    dps20: Math.round(sim20.teamDps),
    dps11: Math.round(dps11),
    dps21: Math.round(dps21),
    dps61: Math.round(dps61),
    m1TeamGainVs01: round(ladder[1]?.teamGain || 0, 4),
    m2TeamGainVs01: round(ladder[2]?.teamGain || 0, 4),
    m6TeamGainVs01: round(ladder[6]?.teamGain || 0, 4),
    m1SelfGainVs01: round(ladder[1]?.selfGain || 0, 4),
    m2SelfGainVs01: round(ladder[2]?.selfGain || 0, 4),
    m6SelfGainVs01: round(ladder[6]?.selfGain || 0, 4),
    gain01Vs00: round(gain01Vs00, 4),
    gain10Vs00: round(gain10Vs00, 4),
    gain20Vs00: round(gain20Vs00, 4),
    roi01Per100: roi01Per100 !== null ? round(roi01Per100, 4) : null,
    roi10Per100: roi10Per100 !== null ? round(roi10Per100, 4) : null,
    roi20Per100: roi20Per100 !== null ? round(roi20Per100, 4) : null,
    roi11Per100: roi11Per100 !== null ? round(roi11Per100, 4) : null,
    roi21Per100: roi21Per100 !== null ? round(roi21Per100, 4) : null,
    firstUpgradeVerdict,
    mRec: ch.m_rec || "",
    sigName: wepOverviewByCid.get(ch.id)?.sigName || sigW.n
  });

  for (const st of ladder) {
    mindscapeStepRows.push({
      cid: ch.id,
      name: ch.n,
      wtZh: WT_ZH[ch.wt] || ch.wt,
      m: st.m,
      teamDps: Math.round(st.teamDps),
      teamGainVs01: round(st.teamGain, 4),
      selfGainVs01: round(st.selfGain, 4),
      stepGain: round(st.stepGain, 4),
      stepRoiPer100Pulls: st.m > 0 && isLimitedChar ? round((st.stepGain / EXPECTED_PULLS_LIMITED_CHAR) * 100, 4) : null,
      isKeySpike: st.isKeySpike,
      desc: st.desc
    });
  }
}

// ============================================================================
// Step 4: All Bangboos (1★ -> 5★) Marginal Gain & Pull Priority Leaderboard
// ============================================================================
const realBangboos = BANGBOOS.filter((b) => b.id !== "none");
console.log(`[4/4] Evaluating all ${realBangboos.length} Bangboos (1★ -> 3★ -> 5★) on best-fit squads...`);

function pickBestPresetForBangboo(bb) {
  const direct = presetCache.find((p) => p.preset.bangboo === bb.id);
  if (direct) return direct;
  // Match by camp
  const byCamp = presetCache.find((p) =>
    p.optSlots.some((s) => s && CHAR_MAP[s.cid]?.camp === bb.camp)
  );
  if (byCamp) return byCamp;
  // Match Rupture for Excaliboo
  if (bb.teamSheer > 0) {
    const rup = presetCache.find((p) => p.optSlots[0] && CHAR_MAP[p.optSlots[0].cid]?.wt === "Rupture");
    if (rup) return rup;
  }
  // Match by element buildup or bangboo element
  const buildupElems = Object.keys(bb.elemBuildup || {});
  const byElem = presetCache.find((p) =>
    p.optSlots.some((s) => s && (buildupElems.includes(CHAR_MAP[s.cid]?.eb) || CHAR_MAP[s.cid]?.eb === bb.elem))
  );
  return byElem || presetCache[0];
}

const bangbooRows = [];
for (const bb of realBangboos) {
  const bestPreset = pickBestPresetForBangboo(bb);
  const slots = deepClone(bestPreset.optSlots);
  const envNone = makeEnv({ bangbooId: "none" });
  const simNone = simulateTeamV2(slots, envNone, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const baseDps = Math.max(1, simNone.teamActualDps);

  const sim1 = simulateTeamV2(slots, makeEnv({ bangbooId: bb.id, bangbooStar: 1 }), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const sim3 = simulateTeamV2(slots, makeEnv({ bangbooId: bb.id, bangbooStar: 3 }), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const sim5 = simulateTeamV2(slots, makeEnv({ bangbooId: bb.id, bangbooStar: 5 }), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  const gain1VsNone = sim1.teamActualDps / baseDps - 1;
  const gain3VsNone = sim3.teamActualDps / baseDps - 1;
  const gain5VsNone = sim5.teamActualDps / baseDps - 1;
  const gain5Vs1 = sim5.teamActualDps / Math.max(1, sim1.teamActualDps) - 1;

  bangbooRows.push({
    id: bb.id,
    name: bb.n,
    rarity: bb.r,
    elemZh: ELEM_ZH[bb.elem] || bb.elem,
    camp: bb.camp,
    testTeam: bestPreset.preset.name,
    dpsNone: Math.round(baseDps),
    dps1: Math.round(sim1.teamActualDps),
    dps3: Math.round(sim3.teamActualDps),
    dps5: Math.round(sim5.teamActualDps),
    gain1VsNone: round(gain1VsNone, 4),
    gain3VsNone: round(gain3VsNone, 4),
    gain5VsNone: round(gain5VsNone, 4),
    gain5Vs1: round(gain5Vs1, 4),
    bbDmgShare5: round((sim5.bangbooDmg || 0) / Math.max(1, sim5.teamActualDps), 4),
    dazeBonus: bb.dazeBonus,
    desc: bb.desc
  });
}
bangbooRows.sort((a, b) => b.gain5VsNone - a.gain5VsNone);

const payload = {
  version: "3.4.1",
  generatedAt: new Date().toISOString(),
  pullAssumptions: {
    limitedCharExpectedPulls: EXPECTED_PULLS_LIMITED_CHAR,
    limitedWepExpectedPulls: EXPECTED_PULLS_LIMITED_WEP
  },
  counts: {
    agents: SC_CHARS.length,
    sRankAgents: sChars.length,
    weapons: allWepCatalogRows.length,
    supportWepComparisons: supportWepDetailRows.length,
    bangboos: bangbooRows.length
  },
  wepOverviewRows,
  supportWepDetailRows,
  allWepCatalogRows,
  mindscapeSummaryRows,
  mindscapeStepRows,
  bangbooRows
};

if (CLI.dryRun) {
  console.log(`[DRY-RUN] Computed ${wepOverviewRows.length} agent weapon ladders, ${supportWepDetailRows.length} support W-Engine rows, ${mindscapeSummaryRows.length} S-rank M0-M6 ladders, ${bangbooRows.length} Bangboos. Skipping writes.`);
  process.exit(0);
}

// ============================================================================
// Write JSON + Publication-Grade Chinese Markdown Report
// ============================================================================
fs.mkdirSync(path.dirname(CLI.outJson), { recursive: true });
fs.mkdirSync(path.dirname(CLI.outMd), { recursive: true });
fs.writeFileSync(CLI.outJson, JSON.stringify(payload, null, 2));

const limitedS = mindscapeSummaryRows.filter((r) => r.isLimitedChar && r.isLimitedWep);
const sigBeatM1 = limitedS.filter((r) => (r.roi01Per100 || 0) > (r.roi10Per100 || 0));
const topBySigRoi = [...limitedS].sort((a, b) => (b.roi01Per100 || 0) - (a.roi01Per100 || 0));
const topByM2 = [...mindscapeSummaryRows].sort((a, b) => b.m2TeamGainVs01 - a.m2TeamGainVs01);
const topWepDep = [...wepOverviewRows].filter((r) => r.isLimitedSig).sort((a, b) => b.sigVsF2PTeamGain - a.sigVsF2PTeamGain);

const md = [];
md.push(`# 绝区零 v3.4.1 全 ${SC_CHARS.length} 角色 0+1 音擎 · 全 ${sChars.length} S 级影画 · 全 ${bangbooRows.length} 邦布（1★→5★）期望抽数 ROI 精算报告`);
md.push("");
md.push(`> 📐 **统一抽卡经济学口径**：绝区零限定角色池 50/50（90 抽硬保底，综合期望 **${EXPECTED_PULLS_LIMITED_CHAR} 抽/金**），限定音擎池 75/25（80 抽硬保底，综合期望 **${EXPECTED_PULLS_LIMITED_WEP} 抽/金**，成本仅为角色金的 71.3%）。全部模拟基于 v3.4.1 最新引擎（含 4★/全音擎寻优、团队唯一光环音擎防撞车、同相位秽盾、潜能 Lv.6、28 有效副词条自动配平）自动生成。`);
md.push(`> 📊 **核心统计**：全部 ${limitedS.length} 名限定 S 级角色中，按「每百抽期望全队 DPS 增幅」衡量，有 **${sigBeatM1.length}/${limitedS.length} 名** 角色优先补 0+1 专武的每百抽性价比反超 1+0 影画。`);
md.push("");

md.push("## 一、限定 S 级首金决策总榜：专武 (66.7抽) vs 1影 (93.5抽) vs 2影 (187抽) 每百抽 ROI");
md.push("");
md.push("| 角色 | 定位 | 属性 | 代表配队 | 0+0 平民武器 | 0+1 增幅(相对0+0) | 1+0 增幅 | 2+0 增幅 | 0+1/百抽 | 1+0/百抽 | 2+0/百抽 | 首金最优路径判定 |");
md.push("| :--- | :---: | :---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |");
for (const r of topBySigRoi) {
  md.push(
    `| **${r.name}** | ${r.wtZh} | ${r.elemZh} | ${r.teamLabel} | ${r.f2pWepLabel} | ${fmtSignedPct(r.gain01Vs00)} | ${fmtSignedPct(r.gain10Vs00)} | ${fmtSignedPct(r.gain20Vs00)} | **${fmtSignedPct(r.roi01Per100)}** | ${fmtSignedPct(r.roi10Per100)} | ${fmtSignedPct(r.roi20Per100)} | ${r.firstUpgradeVerdict} |`
  );
}
md.push("");

md.push(`## 二、全 ${topWepDep.length} 把限定 S 级专武依赖度排行（0+1 vs 最佳免费/A级满精）`);
md.push("");
md.push("| 排名 | 角色 | 定位 | 专武 | 最佳免费/平替 | 平替全队% | 专武相对平替全队增幅 | 专武相对平替个人增幅 | 最佳A级R5 | 专武/百抽ROI | 撞车光环数 |");
md.push("| :---: | :--- | :---: | :--- | :--- | ---: | ---: | ---: | :--- | ---: | :---: |");
topWepDep.forEach((r, idx) => {
  md.push(
    `| ${idx + 1} | **${r.name}** | ${r.wtZh} | ${r.sigName} | ${r.bestF2PName} | ${fmtPct(r.bestF2PTeamPct)} | **${fmtSignedPct(r.sigVsF2PTeamGain)}** | ${fmtSignedPct(r.sigVsF2PSelfGain)} | ${r.bestARankName} (${fmtPct(r.bestARankTeamPct)}) | ${fmtSignedPct(r.sigRoiPer100Pulls)} | ${r.auraClashCount} |`
  );
});
md.push("");

md.push(`## 三、全 ${sChars.length} 名 S 级角色影画（M0–M6，基准 0+1 = 100%）总览`);
md.push("");
md.push("| 角色 | 定位 | 属性 | 潜能 | 代表配队 | M1全队增幅 | M2全队增幅 | M6全队增幅 | M1个人增幅 | M2个人增幅 | M6个人增幅 | 抽取建议 |");
md.push("| :--- | :---: | :---: | :---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |");
for (const r of topByM2) {
  md.push(
    `| **${r.name}** | ${r.wtZh} | ${r.elemZh} | ${r.pot ? "Lv.6" : "-"} | ${r.teamLabel} | ${fmtSignedPct(r.m1TeamGainVs01)} | **${fmtSignedPct(r.m2TeamGainVs01)}** | ${fmtSignedPct(r.m6TeamGainVs01)} | ${fmtSignedPct(r.m1SelfGainVs01)} | ${fmtSignedPct(r.m2SelfGainVs01)} | ${fmtSignedPct(r.m6SelfGainVs01)} | ${r.mRec} |`
  );
}
md.push("");

md.push(`## 四、全 ${bangbooRows.length} 只邦布 1★ → 3★ → 5★ 实战总伤与边际升星收益榜`);
md.push("");
md.push("> 说明：每只邦布均在其最佳契合代表队上测算，基准为「不携带邦布（纯 3 人）= 100%」。`1★→5★ 边际增幅` 反映多抽 4 只邦布的真实收益（供邦布券分配决策）。");
md.push("");
md.push("| 排名 | 邦布 | 稀有度 | 属性 | 阵营 | 测试代表队 | 1★增幅(vs无) | 3★增幅(vs无) | 5★增幅(vs无) | 1★→5★边际增幅 | 5★直伤占比 | 机制摘要 |");
md.push("| :---: | :--- | :---: | :---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |");
bangbooRows.forEach((b, idx) => {
  md.push(
    `| ${idx + 1} | **${b.name}** | ${b.rarity} | ${b.elemZh} | ${b.camp} | ${b.testTeam} | ${fmtSignedPct(b.gain1VsNone)} | ${fmtSignedPct(b.gain3VsNone)} | **${fmtSignedPct(b.gain5VsNone)}** | ${fmtSignedPct(b.gain5Vs1)} | ${fmtPct(b.bbDmgShare5)} | ${b.desc} |`
  );
});
md.push("");

md.push("## 五、支援 / 击破 / 防护音擎全队拐力精选对比（按角色 Top-4）");
md.push("");
md.push("| 角色 | 定位 | 代表配队 | 音擎 | 规格 | 专武 | 相对专武全队% | 全队差值 | 失衡效率% | 有效回能/s | 光环撞车 |");
md.push("| :--- | :---: | :--- | :--- | :---: | :---: | ---: | ---: | ---: | ---: | :---: |");
const shownByCid = new Map();
for (const row of supportWepDetailRows) {
  const cnt = shownByCid.get(row.cid) || 0;
  if (cnt >= 4) continue;
  shownByCid.set(row.cid, cnt + 1);
  md.push(
    `| **${row.name}** | ${row.wtZh} | ${row.teamLabel} | ${row.wepName} | ${row.wepSpec} | ${row.isSig ? "★" : ""} | ${fmtPct(row.relTeamPct)} | ${fmtSignedPct(row.diffVsSig)} | ${fmtPct(row.dazeEffPct)} | ${row.effEr.toFixed(2)} | ${row.dupAuraSuppressed ? "撞车失效" : "-"} |`
  );
}
md.push("");

fs.writeFileSync(CLI.outMd, md.join("\n"));
console.log(`Done! Generated:\n  - ${path.relative(REPO_ROOT, CLI.outMd)}\n  - ${path.relative(REPO_ROOT, CLI.outJson)}`);
