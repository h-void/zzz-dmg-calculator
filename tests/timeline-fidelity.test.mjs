import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const blockMod = await importRepoModule("src/engine/blockInspector.ts");
const asmMod = await importRepoModule("src/engine/actionStateMachine.ts");
const egMod = await importRepoModule("src/engine/endgameBenchmarks.ts");
const lbMod = await importRepoModule("src/engine/dpsLeaderboard.ts");
const f1Mod = await importRepoModule("src/engine/multiTeamSolver.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_CHARS, SC_WEPS, BANGBOO_MAP, STAGE_BUFFS, PRESET_TEAMS, deepClone } = store;
const { makeDefaultSlot, makeDefaultElemResMap } = appMod;

function makeBaseEnv(overrides = {}) {
  const stageId = overrides.stageId || "none";
  const sb = deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none);
  return {
    metricMode: "dps",
    bangbooId: overrides.bangbooId ?? "b_snap",
    includeBangbooDmg: true,
    swapMode: "standard",
    swapConfig: swapMod.makeDefaultSwapConfig("standard"),
    timelineCoupled: false,
    timelineAnalysis: null,
    timelineCids: [],
    stageId,
    stageBuffs: sb,
    enemyDef: overrides.enemyDef ?? 953,
    enemyRes: overrides.enemyRes ?? 0,
    elemResMap: makeDefaultElemResMap(),
    stunMultBase: 1.5,
    stunPhysicsMode: "physics",
    stunShare: null,
    dazeThreshold: 4200,
    stunDurationBase: 12.0,
    anomThresholdScale: 1.0,
    disorderSec: 7.0,
    miasmaFactor: 1.0,
    highAggro: false,
    rollBudget: 28,
    subRollCap: 18,
    potAwakening: true,
    er2pcCountsInit: true,
    daOpsScore: 5000,
    ...overrides
  };
}

test("ActionStateMachine 60FPS: monotonicity, no 450-cap truncation, tight team/boss differentiation & .blk coupling", () => {
  const daBoss = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t1");
  const shiyuBoss = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "shiyu_v34_p2_r2");
  assert.ok(daBoss && shiyuBoss);

  const ceilGains = new Set();
  for (const p of PRESET_TEAMS.slice(0, 12)) {
    const slots = p.slots.slice(0, 3).map((s) => makeDefaultSlot(s[0], 0, s[2], s[3], s[4]));
    for (const bp of [daBoss, shiyuBoss]) {
      const env = makeBaseEnv({
        ...egMod.buildEnvPatchForEndgamePreset(bp),
        stageBuffs: deepClone(STAGE_BUFFS[bp.stageId] || STAGE_BUFFS.none)
      });
      const sim = simMod.simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { fastMode: true, skipSoloBaseline: true });
      const res = asmMod.evaluateTheoreticalCeilingAndSensitivity(sim, env);
      const tc = res.theoreticalCeiling;
      const { p90, p50, p20 } = res.executionSensitivity;

      assert.ok(tc.ceilingDps >= res.baseDps, `${p.name} on ${bp.id}: ceilingDps < baseDps`);
      assert.ok(tc.ceilingDps >= p90.dps && p90.dps >= p50.dps && p50.dps >= p20.dps, `Non-monotonic DPS on ${p.name}`);
      assert.ok(tc.ceilingDaScore >= p90.daScore && p90.daScore >= p50.daScore && p50.daScore >= p20.daScore);
      assert.ok(tc.ceilingShiyuScore >= p90.shiyuScore && p90.shiyuScore >= p50.shiyuScore && p50.shiyuScore >= p20.shiyuScore);
      assert.ok(tc.ceilingShiyuClearSec <= p90.shiyuClearSec && p90.shiyuClearSec <= p50.shiyuClearSec && p50.shiyuClearSec <= p20.shiyuClearSec);
      assert.ok(tc.effectiveActionsCount > 0 && tc.effectiveActionsCount < 4000);
      if (bp.mode === "da") {
        ceilGains.add(Number(((tc.ceilingDps / Math.max(1, res.baseDps) - 1) * 100).toFixed(1)));
      }
    }
  }
  assert.ok(ceilGains.size >= 4, `Expected genuine team-dependent ceiling gains (not flat heuristic), got ${[...ceilGains].join(",")}`);

  // Hormone Punk 4pc carry triggers short_buff_clip warning even without Nicole/Rina
  const hormCarry = makeDefaultSlot("1241");
  hormCarry.fourPc = "激素";
  const hormEnv = makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(daBoss), stageBuffs: deepClone(STAGE_BUFFS[daBoss.stageId]) });
  const hormSim = simMod.simulateTeamV2([hormCarry, makeDefaultSlot("1251"), makeDefaultSlot("1311")], hormEnv, CHAR_MAP, SC_WEPS, { fastMode: true, skipSoloBaseline: true });
  const hormAsm = asmMod.evaluateTheoreticalCeilingAndSensitivity(hormSim, hormEnv);
  assert.ok(
    hormAsm.executionSensitivity.cliffWarnings.some((w) => w.code === "short_buff_clip"),
    "Hormone Punk 4pc carry should trigger short_buff_clip warning"
  );

  // .blk exact frame override actually propagates into discrete 60fps metrics
  asmMod.clearBlkActionFrameDumps();
  const baseBlkAsm = asmMod.evaluateTheoreticalCeilingAndSensitivity(hormSim, hormEnv);
  asmMod.registerBlkActionFrameDump([
    {
      cid: "1241",
      actionId: "1241_ult_blk",
      label: "ZhuYuan Ult",
      cat: "ult",
      skillDmgIds: [1241023],
      totalFrames: 110,
      firstSwapFrame: 48,
      firstDodgeCancelFrame: 36,
      firstComboFrame: 48,
      hitFrames: [20, 42],
      frameHaltTotal: 4,
      timerFreezeFrames: 140,
      frameSource: "blk_exact"
    }
  ]);
  const withBlkAsm = asmMod.evaluateTheoreticalCeilingAndSensitivity(hormSim, hormEnv);
  asmMod.clearBlkActionFrameDumps();
  assert.equal(baseBlkAsm.frameSource, "calibrated_60fps");
  assert.equal(withBlkAsm.frameSource, "blk_exact");
  assert.notEqual(withBlkAsm.theoreticalCeiling.timerFreezeSavedSec, baseBlkAsm.theoreticalCeiling.timerFreezeSavedSec);

  // Empty / zero-DPS graceful guard (no NaN/Inf)
  const emptyRes = asmMod.evaluateTheoreticalCeilingAndSensitivity({ slotResults: [], teamActualDps: 0, da3MinTotal: 0 }, hormEnv);
  assert.equal(emptyRes.theoreticalCeiling.ceilingDps, 0);
  assert.ok(Number.isFinite(emptyRes.executionSensitivity.p50.dps));
});

test("BlockInspector differential parity: Nicole uptime/coreLv, Wind Contamination per-active coef, resource scaling & conservation", () => {
  // 1) Nicole uptime=0.5, coreLv=3 parity (sr.uptime & sr.st.coreBuffScale, NOT missing sr.cfg!)
  const s0 = makeDefaultSlot("1241");
  const s1 = makeDefaultSlot("1251");
  const s2 = makeDefaultSlot("1031");
  s2.uptime = 0.5;
  s2.coreLv = 3;
  const slots = [s0, s1, s2];
  const env = makeBaseEnv();
  const activeMembers = slots.map((s, i) => ({ slotIdx: i, ch: CHAR_MAP[s.cid], m: s.m, w: SC_WEPS[s.wid], ref: s.ref, slot: s, cfg: s }));
  const blocks = swapMod.generateSmartTimeline(activeMembers, env.swapConfig, env);
  const tl = swapMod.analyzeTimeline(blocks, activeMembers, env, BANGBOO_MAP[env.bangbooId]);
  const sim = simMod.simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  const ultBlk = blocks.find((b) => b.cid === "1241" && b.cat === "ult");
  const det = blockMod.evaluateTimelineBlockDetail(ultBlk, sim, env, tl);
  assert.ok(det);
  const nicBadge = det.buffs.find((b) => b.id === "nicole");
  assert.ok(nicBadge?.effectText.includes("-15%防"), `Expected Nicole coreLv=3 up=0.5 shred -15%, got ${nicBadge?.effectText}`);
  assert.ok(
    Math.abs(det.defM - sim.slotResults[0].bd.defM) < 0.01,
    `Uncoupled 100%-covered Nicole block defM (${det.defM}) must align closely with simulator defM (${sim.slotResults[0].bd.defM})`
  );

  // 2) Sunbringer + Roxy + Robin Wind Contamination instantaneous direct multiplier (+18.0%, NOT +8.7%!)
  const sunSlots = [makeDefaultSlot("1601"), makeDefaultSlot("1621"), makeDefaultSlot("1661")];
  const sunEnv = makeBaseEnv({ bangbooId: "b_sleepwalker" });
  const sunActive = sunSlots.map((s, i) => ({ slotIdx: i, ch: CHAR_MAP[s.cid], m: s.m, w: SC_WEPS[s.wid], ref: s.ref, slot: s, cfg: s }));
  const sunBlocks = swapMod.generateSmartTimeline(sunActive, sunEnv.swapConfig, sunEnv);
  const sunTl = swapMod.analyzeTimeline(sunBlocks, sunActive, sunEnv, BANGBOO_MAP[sunEnv.bangbooId]);
  sunEnv.timelineCoupled = true;
  sunEnv.timelineAnalysis = sunTl;
  sunEnv.timelineBlocks = sunBlocks;
  sunEnv.timelineCids = sunActive.map((x) => x.ch.id);
  const sunSim = simMod.simulateTeamV2(sunSlots, sunEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const sunUsedTl = sunSim.timelineAnalysis || sunTl;
  const fullWindBlk = sunUsedTl.annotatedBlocks.find((b) => b.cid === "1601" && (b._covWindContam || 0) >= 0.99);
  assert.ok(fullWindBlk, "Expected at least one Sunbringer block with full Wind Contamination overlap");
  const sunDet = blockMod.evaluateTimelineBlockDetail(fullWindBlk, sunSim, sunEnv, sunUsedTl);
  const windBadge = sunDet.buffs.find((b) => b.id === "wind_contam");
  assert.ok(windBadge?.effectText.includes("1.180"), `Expected ×1.180 (+18.0%) Wind+Roxy AA bonus, got ${windBadge?.effectText}`);

  // 3) Resource-starved block scales down direct damage share vs full-resource identical block while conserving 100%
  const starvBlocks = [
    {
      id: "full_ex", moveKey: "gen_basic", slotIdx: 0, memberIdx: 0, cid: "1241", charName: "朱鸢",
      label: "满资源", cat: "basic", phase: "out", startSec: 0, totalDur: 1.5, minSwap: 0.6, swapDur: 1.5,
      mv: 2000, daze: 150, anom: 0, energyCost: 0, energyGen: 0, decibelGen: 300
    },
    {
      id: "starv_ex", moveKey: "gen_ex", slotIdx: 0, memberIdx: 0, cid: "1241", charName: "朱鸢",
      label: "缺能E", cat: "ex", phase: "out", startSec: 2.0, totalDur: 1.5, minSwap: 0.6, swapDur: 1.5,
      mv: 2000, daze: 150, anom: 0, energyCost: 115, energyGen: 0, decibelGen: 300
    }
  ];
  const starvTl = swapMod.analyzeTimeline(starvBlocks, activeMembers, env, BANGBOO_MAP[env.bangbooId]);
  const dFull = blockMod.evaluateTimelineBlockDetail(starvBlocks[0], sim, env, starvTl);
  const dStarv = blockMod.evaluateTimelineBlockDetail(starvBlocks[1], sim, env, starvTl);
  assert.equal(dFull.resourceFactor, 1.0);
  assert.ok(dStarv.resourceFactor < 0.7, `Expected starved resourceFactor < 0.7, got ${dStarv.resourceFactor}`);
  assert.ok(dFull.pctOfAgent > dStarv.pctOfAgent + 0.05, `Full-resource block (${dFull.pctOfAgent}) must strictly outweigh starved block (${dStarv.pctOfAgent})`);
  assert.ok(Math.abs(dFull.pctOfAgent + dStarv.pctOfAgent - 1.0) < 1e-6, "Conservation must hold exactly");

  // 4) Mismatched cid returns null instead of silently attributing slot 0
  const staleDet = blockMod.evaluateTimelineBlockDetail({ ...starvBlocks[0], cid: "1601" }, sim, env, starvTl);
  assert.equal(staleDet, null);
});

test("SwapTimeline: solo coupling, Wind-first simultaneous proc safety, Hormone switch-in, zero-mv/overlap & DB calibration", () => {
  const env = makeBaseEnv();

  // 1) 1-agent solo mode honors timelineOverride
  const soloSlot = makeDefaultSlot("1091");
  const soloActive = [{ slotIdx: 0, ch: CHAR_MAP["1091"], m: 0, w: SC_WEPS[soloSlot.wid], ref: 1, slot: soloSlot, cfg: soloSlot }];
  const soloBlocks = swapMod.generateSmartTimeline(soloActive, env.swapConfig, env);
  const soloTl = swapMod.analyzeTimeline(soloBlocks, soloActive, env, BANGBOO_MAP[env.bangbooId]);
  const soloQa = swapMod.evalSwapCancelEngine(soloActive, env.swapConfig, env, BANGBOO_MAP[env.bangbooId], soloTl);
  assert.equal(soloQa.mode, "timeline_exact", "1-agent solo mode must honor timelineOverride");
  assert.equal(soloQa.cycleSec, soloTl.cycleSec);

  // 2) Hormone Punk 4pc does NOT re-trigger past 20s if single agent never switched out
  const hormSolo = makeDefaultSlot("1241");
  hormSolo.fourPc = "激素";
  const hormActive = [{ slotIdx: 0, ch: CHAR_MAP["1241"], m: 0, w: SC_WEPS[hormSolo.wid], ref: 1, slot: hormSolo, cfg: hormSolo, fourPc: "激素" }];
  const longSoloBlocks = [
    { id: "h1", cid: "1241", label: "A1", cat: "basic", phase: "out", startSec: 0, totalDur: 2.0, swapDur: 2.0, minSwap: 1.0, mv: 1000, daze: 0, anom: 0 },
    { id: "h2", cid: "1241", label: "A2", cat: "basic", phase: "out", startSec: 11.0, totalDur: 2.0, swapDur: 2.0, minSwap: 1.0, mv: 1000, daze: 0, anom: 0 },
    { id: "h3", cid: "1241", label: "A3", cat: "basic", phase: "out", startSec: 21.0, totalDur: 2.0, swapDur: 2.0, minSwap: 1.0, mv: 1000, daze: 0, anom: 0 }
  ];
  const hormTl = swapMod.analyzeTimeline(longSoloBlocks, hormActive, env);
  assert.equal(hormTl.blockTelemetryById.h3._covHormone, 0, "Continuous on-field block at t=21s without switching must not re-trigger Hormone Punk");

  // 3) Zero-MV / zero-daze / zero-anom / zero-dur / orphaned-cid / overlapping same-agent blocks resolve cleanly
  const edgeBlocks = [
    { id: "zero_util", cid: "1241", label: "纯Buff", cat: "ex", phase: "out", startSec: 0, totalDur: 0, swapDur: 0, minSwap: 0, mv: 0, daze: 0, anom: 0 },
    { id: "ov1", cid: "1241", label: "重叠1", cat: "basic", phase: "out", startSec: 1.0, totalDur: 3.0, swapDur: 3.0, minSwap: 2.0, mv: 1500, daze: 100, anom: 0 },
    { id: "ov2", cid: "1241", label: "重叠2", cat: "basic", phase: "out", startSec: 2.0, totalDur: 2.0, swapDur: 2.0, minSwap: 1.0, mv: 1500, daze: 100, anom: 0 },
    { id: "orphan", cid: "9999", label: "幽灵块", cat: "ult", phase: "stun", startSec: 50.0, totalDur: 5.0, swapDur: 5.0, minSwap: 2.0, mv: 5000, daze: 500, anom: 500 }
  ];
  const edgeTl = swapMod.analyzeTimeline(edgeBlocks, hormActive, env);
  assert.equal(edgeTl.blockCount, 3, "Orphaned block must be excluded from blockCount");
  assert.ok(edgeTl.cycleSec < 10, `Orphaned block at 50s must not inflate cycleSec, got ${edgeTl.cycleSec}`);
  assert.equal(edgeTl.blockTelemetryById.zero_util._effMv, 0, "Explicit mv: 0 must not be coerced to 1000");
  assert.ok(edgeTl.blockTelemetryById.ov1._endSec <= 2.001, "Overlapping same-agent block must be clamped at start of next block");

  // 4) All 65 agents have gen_qa and bounded DB-calibrated generic move stats
  for (const ch of SC_CHARS) {
    const pool = swapMod.getMovePoolForChar(ch, 0, 12);
    assert.ok(pool.some((m) => m.cat === "qa"), `${ch.id} ${ch.n} missing cat=qa move`);
    const genBasic = pool.find((m) => m.key === "gen_basic");
    assert.ok(genBasic && genBasic.mv <= 4200, `${ch.id} ${ch.n} gen_basic.mv out of range: ${genBasic?.mv}`);
    if (ch.wt !== "Stun") {
      assert.ok(genBasic.daze <= 220, `${ch.id} ${ch.n} non-Stun gen_basic.daze too high: ${genBasic.daze}`);
    }
  }

  // 5) Flagship stunner teams achieve 0 stunDesyncBlocks after periodic wrap & Phase 2 pacing fixes
  for (const cids of [["1601", "1621", "1661"], ["1371", "1391", "1451"], ["1431", "1481", "1491"]]) {
    const sls = cids.map((id) => makeDefaultSlot(id));
    const simPre = simMod.simulateTeamV2(deepClone(sls), deepClone(env), CHAR_MAP, SC_WEPS, { fastMode: true, skipSoloBaseline: true });
    const act = sls.map((s, i) => ({
      slotIdx: i, ch: CHAR_MAP[s.cid], m: s.m, w: SC_WEPS[s.wid], ref: s.ref, slot: s, cfg: s,
      sheet: simPre.slotResults[i]?.st, aa: simPre.slotResults[i]?.aa, fourPc: simPre.slotResults[i]?.fourPc
    }));
    const blks = swapMod.generateSmartTimeline(act, env.swapConfig, env);
    const tlRes = swapMod.analyzeTimeline(blks, act, env, BANGBOO_MAP[env.bangbooId]);
    assert.equal(tlRes.stunDesyncBlocks, 0, `${cids.join("+")} expected 0 stunDesyncBlocks, got ${tlRes.stunDesyncBlocks}`);
  }

  // 6) Simultaneous Wind + Electric threshold crossing never emits both Disorder and Vortex at the same timestamp
  for (const order of [["1651", "1561", "1331"], ["1561", "1651", "1331"]]) {
    const sls = order.map((id) => makeDefaultSlot(id));
    const act = sls.map((s, i) => ({ slotIdx: i, ch: CHAR_MAP[s.cid], m: s.m, w: SC_WEPS[s.wid], ref: s.ref, slot: s, cfg: s }));
    const syncBlks = [
      { id: "sim_e", cid: "1651", label: "E", cat: "ex", phase: "out", startSec: 0, totalDur: 2.0, swapDur: 0.5, minSwap: 0.5, mv: 1200, daze: 100, anom: 3000 },
      { id: "sim_w", cid: "1561", label: "W", cat: "ex", phase: "out", startSec: 0, totalDur: 2.0, swapDur: 0.5, minSwap: 0.5, mv: 1200, daze: 100, anom: 3000 },
      { id: "sim_v", cid: "1331", label: "V", cat: "ex", phase: "out", startSec: 2.0, totalDur: 2.0, swapDur: 1.0, minSwap: 0.5, mv: 1200, daze: 100, anom: 3000 }
    ];
    const tlSync = swapMod.analyzeTimeline(syncBlks, act, env);
    const regDis = (tlSync.disorderEvents || []).filter((e) => !e.icdBlocked && !e.isPolarity);
    const vor = (tlSync.vortexEvents || []).filter((e) => !e.icdBlocked);
    for (const d of regDis) {
      for (const v of vor) {
        assert.ok(Math.abs(d.t - v.t) > 0.01, `Dual Disorder+Vortex at t=${d.t} for order ${order.join(",")}`);
      }
    }
  }
});

test("EndgameBenchmarks boundaries: Shiyu low-DPS timeout clamp, ultra-fast 50k conservation, Infinity guard & roomMods immutability", () => {
  const shiyuPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "shiyu_v34_p2_r2");
  const daBarrierPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_1");
  assert.ok(shiyuPreset && daBarrierPreset);

  // 1) Low-DPS team on 51.6M HP Shiyu boss must NOT receive inflated score from premature 999s clamp
  const sEnv = makeBaseEnv(egMod.buildEnvPatchForEndgamePreset(shiyuPreset));
  const estLow = egMod.estimateEndgamePerformance(25, 25 * 180, sEnv, { carryWt: "Attack", carryElem: "Fire", defAssistCount: 2 });
  assert.equal(estLow.shiyuClearSec, 999);
  assert.ok(estLow.shiyuScore < 50, `Expected tiny Shiyu score (<50) at 25 simDPS, got ${estLow.shiyuScore}`);

  // 2) Ultra-fast Shiyu clear (<60s) strictly conserves full 50,000 points
  const fastRes = egMod.computeShiyu5Score(5, 0.25, 10, 8);
  assert.equal(fastRes.score, 50000);
  assert.equal(fastRes.timedOut, false);

  // 3) Non-finite inputs (Infinity / NaN / negative) produce finite bounded outputs
  const estInf = egMod.estimateEndgamePerformance(Infinity, NaN, sEnv);
  assert.ok(Number.isFinite(estInf.daTotalScore) && Number.isFinite(estInf.shiyuScore) && Number.isFinite(estInf.combatUptimeFactor));
  assert.equal(estInf.daDmgScore, 0);
  assert.equal(estInf.shiyuScore, 0);

  // 4) buildEnvPatchForEndgamePreset deep-clones nested roomMods.corruptiveBarrier
  const origShieldPct = daBarrierPreset.roomMods.corruptiveBarrier.shieldHpPct;
  const origAnom0 = daBarrierPreset.roomMods.anomDmgTakenMultByAnom[0];
  const patch = egMod.buildEnvPatchForEndgamePreset(daBarrierPreset);
  patch.bossRoomMods.corruptiveBarrier.shieldHpPct = 0.99;
  patch.bossRoomMods.anomDmgTakenMultByAnom[0] = 9.99;
  assert.equal(daBarrierPreset.roomMods.corruptiveBarrier.shieldHpPct, origShieldPct);
  assert.equal(daBarrierPreset.roomMods.anomDmgTakenMultByAnom[0], origAnom0);
});

test("DpsLeaderboard edge cases: null/NaN gold bounds, deterministic tie-breaking, fractional/high gold buckets & small DPS #1", () => {
  assert.deepEqual(lbMod.normalizeGoldRange(null, null), { min: 0, max: 36 });
  assert.deepEqual(lbMod.normalizeGoldRange(NaN, 12), { min: 0, max: 12 });
  assert.equal(lbMod.matchesGoldRange(NaN, 0, 36), false);
  assert.equal(lbMod.matchesGoldRange(-1, 0, 36), false);
  assert.equal(lbMod.matchesGoldBucket(120, "13+", "exact"), true);

  const makeEntry = (id, carryCid, totalGold, dps) => ({
    id, templateId: id, teamName: id, profileTag: `${totalGold}g`, cat: "test",
    bangbooId: "b_snap", bangbooName: "Snap", carryCid, carryName: carryCid,
    carryEb: "Ice", carryWt: "Attack", carryWtZh: "强攻", slots: [], slotBriefs: [],
    goldBreakdown: null, totalGold, hasLimitedS: totalGold > 0, limitedSAgentCount: totalGold > 0 ? 1 : 0,
    teamActualDps: dps, teamDpr: dps * 20, cycleSec: 20, aaLitCount: 3, activeCount: 3,
    goldEfficiency: totalGold > 0 ? dps / totalGold : dps, searchHaystack: id.toLowerCase()
  });

  const baseFilter = {
    limitedS: "all", viewMode: "perCarry", roleFilter: "ALL", elemFilter: "ALL", search: "", sortBy: "dps",
    goldMin: NaN, goldBucket: "all", goldMode: "exact"
  };

  // Deterministic tie-breaking under reversed input order in both perCarry and allTeams
  const tiedA = [makeEntry("b_team", "c2", 4, 200000), makeEntry("a_team", "c1", 4, 200000), makeEntry("c_team", "c3", 2, 200000)];
  const tiedB = [...tiedA].reverse();
  const r1 = lbMod.filterAndRankLeaderboard(tiedA, baseFilter).map((r) => r.entry.id);
  const r2 = lbMod.filterAndRankLeaderboard(tiedB, baseFilter).map((r) => r.entry.id);
  assert.deepEqual(r1, ["c_team", "a_team", "b_team"]);
  assert.deepEqual(r1, r2);

  // Tiny positive DPS (< 1) still ranks #1 at 100% T0
  const tinyRank = lbMod.filterAndRankLeaderboard([makeEntry("tiny", "c1", 0, 0.5)], { ...baseFilter, viewMode: "allTeams" });
  assert.equal(tinyRank[0].tier, "T0");
  assert.equal(tinyRank[0].pctOfTop, 100);

  // Fractional & >99 gold bucket counts never lose entries
  const mixedEntries = [makeEntry("f1", "c1", 1.5, 100), makeEntry("h1", "c2", 120, 200)];
  const counts = lbMod.computeGoldBucketCounts(mixedEntries, { ...baseFilter, viewMode: "allTeams" });
  assert.equal(counts.all, 2);
  assert.equal(counts["2"], 1);
  assert.equal(counts["13+"], 1);
});

test("MultiTeamSolver: preset 4pc preservation, small/zero-carry box, duplicate locks, Adversity gold dedup & Phase-3 Astra threshold", async () => {
  const baseEnv = makeBaseEnv();

  // 1) Phase 2 exact verification preserves curated preset 4pc (Roxy 赤翼 on Sunbringer+Roxy+Robin)
  const presetRes = await f1Mod.solveMultiTeamEndgame({
    bossIds: ["da_v34_next_t1"],
    baseEnv,
    ownedCharIds: ["1601", "1621", "1661"],
    options: { topKPerRoom: 8, topSolutions: 1 }
  });
  assert.equal(presetRes.solutions.length, 1);
  const roxySlot = presetRes.solutions[0].rooms[0].slots.find((s) => s.cid === "1621");
  assert.equal(roxySlot?.fourPc, "赤翼", `Expected Roxy preset 4pc 赤翼 to survive Phase 2 exact re-sim, got ${roxySlot?.fourPc}`);

  // 2) Zero-carry 3-support box finds a legal solution instead of 0 candidates
  const supBoxRes = await f1Mod.solveMultiTeamEndgame({
    bossIds: ["da_v34_next_t1"],
    baseEnv,
    ownedCharIds: ["1031", "1151", "1211"],
    options: { topKPerRoom: 8, topSolutions: 1 }
  });
  assert.equal(supBoxRes.solutions.length, 1);

  // 3) Duplicate lockedCids & unowned lockedCid warning
  const lockRes = await f1Mod.solveMultiTeamEndgame({
    bossIds: ["da_v34_next_t1"],
    baseEnv,
    ownedCharIds: ["1601", "1621", "1661", "1031"],
    roomConstraints: { da_v34_next_t1: { lockedCids: ["1601", "1601", "1091"] } },
    options: { topKPerRoom: 8, topSolutions: 1 }
  });
  assert.equal(lockRes.solutions.length, 1);
  assert.ok(lockRes.solutions[0].rooms[0].cids.includes("1601"));
  assert.ok(lockRes.warnings.some((w) => w.includes("雅")), "Expected warning for unowned lockedCid 1091");

  // 4) computeAccountGoldAcrossTeams deduplicates reused agents even when enforceSingleAnniv31=false
  const tA = [makeDefaultSlot("1601", 0, "14160", 1), makeDefaultSlot("1621", 0, "14162", 1), makeDefaultSlot("1661", 0, "14166", 1)];
  const gSingle = f1Mod.computeAccountGoldAcrossTeams([tA], CHAR_MAP, SC_WEPS, false);
  const gDup = f1Mod.computeAccountGoldAcrossTeams([tA, deepClone(tA)], CHAR_MAP, SC_WEPS, false);
  assert.equal(gDup.totalGold, gSingle.totalGold, "Reused Adversity team must not double-charge gold when enforceSingleAnniv31=false");

  // 5) Phase 3 disc allocation prioritizes Astra ATK% team-buff discs over CR/CD trap discs
  const boss1 = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t1");
  const astraSolution = {
    rank: 1,
    rooms: [
      {
        roomIdx: 0,
        bossId: boss1.id,
        bossName: boss1.name,
        mode: boss1.mode,
        stageId: boss1.stageId,
        cids: ["1091", "1311", "1031"],
        names: ["雅", "耀嘉音", "妮可"],
        bangbooId: "b_snap",
        rankedBangbooIds: ["b_snap"],
        slots: [makeDefaultSlot("1091"), makeDefaultSlot("1311", 0, "13115", 5), makeDefaultSlot("1031")],
        teamActualDps: 150000,
        da3MinTotal: 27000000,
        roomScore: 30000,
        targetScore: 20000,
        meetsTarget: true,
        gradeLabel: "3★",
        gradeClass: "ok",
        shiyuClearSec: 120,
        goldCost: 2,
        aaLitCount: 3
      }
    ],
    totalScore: 30000,
    minScore: 30000,
    minTargetRatio: 1.5,
    roomsClearedCount: 1,
    allTargetsMet: true,
    accountTotalGold: 2,
    accountLimitedSCount: 2,
    anniv31GlobalCid: null,
    anniv31GlobalName: null,
    bangbooConflicts: 0,
    weaponConflicts: 0,
    summaryTag: "ok"
  };
  const astraPool = [
    ...[1, 2, 3].flatMap((slot) => {
      const main = slot === 1 ? "HP_FLAT" : slot === 2 ? "ATK_FLAT" : "DEF_FLAT";
      return [
        { uid: `p3_trap_${slot}`, slot, set: "静听", main, level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 5, CD: 4, PEN: 1 } },
        { uid: `p3_buff_${slot}`, slot, set: "静听", main, level: 15, rarity: 4, mainScale: 1.0, subs: { "ATK%": 5, ATK_FLAT: 4, HP_FLAT: 1 } }
      ];
    }),
    { uid: "p3_s4", slot: 4, set: "静听", main: "ATK%", level: 15, rarity: 4, mainScale: 1.0, subs: { ATK_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "p3_s5", slot: 5, set: "摇摆", main: "ATK%", level: 15, rarity: 4, mainScale: 1.0, subs: { ATK_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "p3_s6", slot: 6, set: "摇摆", main: "ER", level: 15, rarity: 4, mainScale: 1.0, subs: { "ATK%": 1, CR: 1, CD: 1 } },
    // Extra 6 discs for carry so Astra still gets full 6-disc pool after carry picks
    { uid: "p3_m1", slot: 1, set: "折枝", main: "HP_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, CD: 4, "ATK%": 2 } },
    { uid: "p3_m2", slot: 2, set: "折枝", main: "ATK_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, CD: 4, "ATK%": 2 } },
    { uid: "p3_m3", slot: 3, set: "折枝", main: "DEF_FLAT", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, CD: 4, "ATK%": 2 } },
    { uid: "p3_m4", slot: 4, set: "折枝", main: "CD", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, "ATK%": 3 } },
    { uid: "p3_m5", slot: 5, set: "啄木", main: "ELEM", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, CD: 3 } },
    { uid: "p3_m6", slot: 6, set: "啄木", main: "ATK%", level: 15, rarity: 4, mainScale: 1.0, subs: { CR: 4, CD: 3 } }
  ];
  const alloc = await f1Mod.solveMultiTeamDiscAllocation({
    solution: astraSolution,
    bosses: [boss1],
    baseEnv,
    discPool: astraPool
  });
  const astraUids = alloc.assignedDiscUidsByCid["1311"] || [];
  const buffCount = astraUids.filter((u) => u.startsWith("p3_buff_")).length;
  assert.equal(buffCount, 3, `Phase-3 disc allocation must pick all 3 ATK% discs for Astra over CR/CD traps, got ${astraUids.join(", ")}`);
});
