import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const egMod = await importRepoModule("src/engine/endgameBenchmarks.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const goldMod = await importRepoModule("src/engine/goldCost.ts");
const f1Mod = await importRepoModule("src/engine/multiTeamSolver.ts");
const f2Mod = await importRepoModule("src/engine/discEvaluator.ts");
const enkaParser = await importRepoModule("src/enka/parser.ts");
const enkaDemo = await importRepoModule("src/enka/demoShowcase.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_WEPS, STAGE_BUFFS, deepClone } = store;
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

// Curated 20-agent roster spanning Armorer, Anomaly, Rupture, Attack, Stun, Support, Defense
// including multiple v3.1 Anniversary 5-pick-1 selector agents (1261 Jane, 1361 Trigger, 1451 Lucia)
const TEST_ROSTER_20 = [
  "1601", "1621", "1661", // Sunbringer + Roxy + Robin (Armorer)
  "1651", "1331", "1581", // Kafka + Vivian + Remielle (Anomaly)
  "1371", "1391", "1451", // Yixuan + Ju Fufu + Lucia (Rupture)
  "1091", "1221", "1311", // Miyabi + Yanagi + Astra (Ice/Elec)
  "1261", "1411", "1511", // Jane + Yuzuha + Nangong Yu (Anomaly)
  "1321", "1361", "1031", // Evelyn + Trigger + Nicole (Attack/Stun/Support)
  "1541", "1561"          // Promia + Velina
];

test("F1 Multi-Team Solver: DA 3 Trials (locked carry, disjoint 9 agents & Bangboos, single v3.1 exemption) + Phase-3 disc borrowing", async () => {
  const daOngoing = egMod.ENDGAME_BOSS_PRESETS.filter(
    (b) => b.mode === "da" && b.status === "ongoing"
  );
  assert.ok(daOngoing.length >= 3, `Expected >= 3 ongoing DA trials, got ${daOngoing.length}`);
  const trialBosses = daOngoing.slice(0, 3);
  const bossIds = trialBosses.map((b) => b.id);

  const res = await f1Mod.solveMultiTeamEndgame({
    bossIds,
    baseEnv: makeBaseEnv(),
    ownedCharIds: TEST_ROSTER_20,
    roomConstraints: {
      [bossIds[0]]: { lockedCids: ["1601"] }
    },
    objective: "max_total",
    options: {
      topKPerRoom: 18,
      topSolutions: 3,
      enforceUniqueBangboo: true,
      enforceSingleAnniv31: true
    }
  });

  assert.equal(res.cancelled, false, "Solver should not be cancelled");
  assert.ok(res.solutions.length >= 1, `Expected >= 1 DA 3-room solution, warnings=${JSON.stringify(res.warnings)}`);

  const top = res.solutions[0];
  assert.equal(top.rooms.length, 3, "Top solution must assign all 3 rooms");
  assert.ok(top.totalScore > 0 && Number.isFinite(top.totalScore), `Invalid totalScore=${top.totalScore}`);
  assert.ok(top.rooms[0].cids.includes("1601"), `Room 0 must deploy locked agent 1601, got ${top.rooms[0].cids}`);

  // 1) Strict 9-agent disjointness
  const allCids = top.rooms.flatMap((r) => r.cids);
  assert.equal(allCids.length, 9, "3 rooms must deploy 9 agents");
  assert.equal(new Set(allCids).size, 9, `Duplicate agent deployed across DA rooms: ${allCids.join(", ")}`);

  // 2) Strict Bangboo disjointness
  assert.equal(top.bangbooConflicts, 0, `Expected 0 Bangboo conflicts, got ${top.bangbooConflicts}`);
  const activeBangboos = top.rooms.map((r) => r.bangbooId).filter((id) => id && id !== "none");
  assert.equal(
    new Set(activeBangboos).size,
    activeBangboos.length,
    `Duplicate Bangboo across DA rooms: ${activeBangboos.join(", ")}`
  );

  // 3) Every room has valid positive score and DPS
  for (const rm of top.rooms) {
    assert.ok(Number.isFinite(rm.roomScore) && rm.roomScore > 0, `Room ${rm.bossId} invalid score=${rm.roomScore}`);
    assert.ok(Number.isFinite(rm.teamActualDps) && rm.teamActualDps > 0, `Room ${rm.bossId} invalid DPS`);
  }

  // 4) Account-wide v3.1 Anniversary 5-pick-1 selector single-exemption invariant
  // Construct 2 teams each containing a distinct v3.1 selector 0+1 agent (Jane 1261 & Lucia 1451):
  // independently each team gets 2 gold exempted (-2 each = -4 total),
  // but account-wide at most ONE selector can be exempted (-2 total => accountTotalGold === sumTeamGold + 2).
  const teamJane = [makeDefaultSlot("1261", 0, "14126", 1), makeDefaultSlot("1151"), makeDefaultSlot("1031")];
  const teamLucia = [makeDefaultSlot("1371", 0, "14137", 1), makeDefaultSlot("1391", 0, "14139", 1), makeDefaultSlot("1451", 0, "14145", 1)];
  const indJaneGold = goldMod.analyzeTeamGoldCost(teamJane, CHAR_MAP, SC_WEPS).totalGold;
  const indLuciaGold = goldMod.analyzeTeamGoldCost(teamLucia, CHAR_MAP, SC_WEPS).totalGold;
  const acctGold = f1Mod.computeAccountGoldAcrossTeams([teamJane, teamLucia], CHAR_MAP, SC_WEPS, true);

  assert.ok(
    acctGold.anniv31GlobalCid === "1261" || acctGold.anniv31GlobalCid === "1451",
    `Account-wide v3.1 exemption must select exactly 1 eligible CID, got ${acctGold.anniv31GlobalCid}`
  );
  assert.equal(
    acctGold.totalGold,
    indJaneGold + indLuciaGold + 2,
    `Account gold (${acctGold.totalGold}) must only exempt 1 v3.1 0+1 selector across 2 rooms (ind sum=${indJaneGold + indLuciaGold})`
  );

  // 5) Phase-3 multi-team non-overlapping disc allocation on Enka Demo 36 discs
  const demoParsed = enkaParser.parseEnkaShowcasePayload(
    deepClone(enkaDemo.DEMO_ENKA_PAYLOAD),
    enkaDemo.DEMO_ENKA_UID
  );
  const alloc = await f1Mod.solveMultiTeamDiscAllocation({
    solution: top,
    bosses: trialBosses,
    baseEnv: makeBaseEnv(),
    discPool: deepClone(demoParsed.discs)
  });

  assert.equal(alloc.cancelled, false);
  assert.equal(alloc.updatedRooms.length, 3);
  assert.ok(Number.isFinite(alloc.afterTotalScore) && alloc.afterTotalScore > 0);

  const poolUidSet = new Set(demoParsed.discs.map((d) => String(d.uid)));
  const assignedPoolUids = [];
  for (const uids of Object.values(alloc.assignedDiscUidsByCid)) {
    for (const u of uids) {
      if (poolUidSet.has(String(u))) assignedPoolUids.push(String(u));
    }
  }
  assert.ok(assignedPoolUids.length >= 6, `Expected Phase-3 allocator to assign pool discs, got ${assignedPoolUids.length}`);
  assert.equal(
    new Set(assignedPoolUids).size,
    assignedPoolUids.length,
    `Duplicate disc UID assigned across teams in Phase-3: ${assignedPoolUids.join(", ")}`
  );
});

test("F1 Multi-Team Solver: Ongoing 2026/12/11 Shiyu 3.4.1 3-room threshold_clear", async () => {
  const shiyuOngoing = egMod.ENDGAME_BOSS_PRESETS.filter(
    (b) => b.mode === "shiyu" && b.status === "ongoing"
  );
  assert.equal(shiyuOngoing.length, 3, `Expected 3 ongoing Shiyu 3.4.1 rooms, got ${shiyuOngoing.length}`);

  const res = await f1Mod.solveMultiTeamEndgame({
    bossIds: shiyuOngoing.map((b) => b.id),
    baseEnv: makeBaseEnv(),
    ownedCharIds: TEST_ROSTER_20,
    objective: "threshold_clear",
    options: {
      topKPerRoom: 16,
      topSolutions: 2,
      enforceUniqueBangboo: true,
      enforceSingleAnniv31: true
    }
  });

  assert.equal(res.cancelled, false);
  assert.ok(res.solutions.length >= 1, "Expected >= 1 Shiyu 3-room solution");
  const sol = res.solutions[0];
  assert.equal(sol.rooms.length, 3);
  const cids = sol.rooms.flatMap((r) => r.cids);
  assert.equal(new Set(cids).size, 9, `Duplicate agent across Shiyu rooms: ${cids.join(", ")}`);
  assert.equal(sol.bangbooConflicts, 0, `Expected 0 Bangboo conflicts in Shiyu, got ${sol.bangbooConflicts}`);
  assert.ok(sol.totalScore > 0 && Number.isFinite(sol.totalScore));
  for (const rm of sol.rooms) {
    assert.ok(rm.roomScore > 0 && Number.isFinite(rm.roomScore), `Shiyu room ${rm.bossId} invalid score`);
  }
});

test("F2 Disc Evaluator: Zero double-count identity, exact 56 / <=245 states, probability sum = 1.0, and stopping checkpoints", () => {
  const env = makeBaseEnv();
  const carrySlot = makeDefaultSlot("1601"); // Sunbringer
  const ch = CHAR_MAP["1601"];
  carrySlot.buildMode = "pieces";
  carrySlot.discAuto = false;
  carrySlot.subAuto = false;
  carrySlot.pieces = simMod.buildDefaultSixPieces(ch, "星碑", "折枝", "CD", "ELEM", "DEF%", {
    CR: 8,
    CD: 10,
    "DEF%": 8,
    DEF_FLAT: 2
  });
  const slots = [carrySlot, makeDefaultSlot("1621"), makeDefaultSlot("1661")];

  // 1) Equipped disc gaps radar
  const gaps = f2Mod.evaluateEquippedDiscGaps(deepClone(slots), 0, env);
  assert.equal(gaps.slots.length, 6, "Must evaluate all 6 disc slots");
  assert.ok(gaps.vsRef28Pct > 0 && gaps.vsRef36Pct > 0, "Reference ratios must be positive");
  assert.ok(gaps.weakestSlot >= 1 && gaps.weakestSlot <= 6, `Invalid weakestSlot=${gaps.weakestSlot}`);
  for (const sg of gaps.slots) {
    assert.ok(Number.isFinite(sg.gapToGradPct), `Slot ${sg.slot} gapToGradPct must be finite`);
    assert.ok(sg.topDesiredSubs.length >= 1, `Slot ${sg.slot} must report topDesiredSubs`);
  }

  // 2) Zero double-count identity: evaluating a clone of currently equipped Lv.15 Slot-1 piece gives |Δ| < 1e-4
  const equippedClone = deepClone(gaps.piecesUsed[0]);
  equippedClone.uid = "clone_equipped_s1";
  const evSame = f2Mod.evaluateDiscRollupEV(equippedClone, deepClone(slots), 0, env);
  assert.equal(evSame.remainingRolls, 0);
  assert.equal(evSame.exactStateCount, 1);
  assert.ok(
    Math.abs(evSame.expectedDeltaPct) < 1e-4,
    `Zero double-count identity violated: equipped +15 clone gave Δ=${evSame.expectedDeltaPct}`
  );

  // 3) Lv.0 4-liner exact enumeration: C(5+3, 3) = 56 states + valid quantiles & checkpoints
  const cand4Liner = {
    uid: "cand_4liner_lv0",
    slot: 1,
    set: "星碑",
    main: "HP_FLAT",
    level: 0,
    rarity: 4,
    mainScale: 1.0,
    subs: { CR: 1, CD: 1, "DEF%": 1, HP_FLAT: 1 }
  };
  const ev4 = f2Mod.evaluateDiscRollupEV(cand4Liner, deepClone(slots), 0, env);
  assert.equal(ev4.isThreeLiner, false);
  assert.equal(ev4.remainingRolls, 5);
  assert.equal(ev4.exactStateCount, 56, `Lv.0 4-liner must enumerate exactly 56 states, got ${ev4.exactStateCount}`);
  assert.ok(ev4.pBeatCurrent >= 0 && ev4.pBeatCurrent <= 1);
  assert.ok(ev4.pBeatBy1Pct >= 0 && ev4.pBeatBy1Pct <= ev4.pBeatCurrent + 1e-9);
  assert.ok(ev4.pTopTier >= 0 && ev4.pTopTier <= 1);
  assert.ok(ev4.expectedUpgradeGainPct >= 0);
  assert.ok(
    ev4.minDeltaPct <= ev4.p10DeltaPct + 1e-9 &&
      ev4.p10DeltaPct <= ev4.p50DeltaPct + 1e-9 &&
      ev4.p50DeltaPct <= ev4.p90DeltaPct + 1e-9 &&
      ev4.p90DeltaPct <= ev4.maxDeltaPct + 1e-9,
    "Quantiles must be monotonically ordered"
  );
  const cpLevels = ev4.checkpoints.map((c) => c.level);
  assert.deepEqual(cpLevels, [3, 6, 9, 12], `Expected checkpoints [3,6,9,12], got ${JSON.stringify(cpLevels)}`);
  for (const cp of ev4.checkpoints) {
    assert.ok(cp.pContinue >= 0 && cp.pContinue <= 1, `Invalid pContinue at +${cp.level}`);
    assert.ok(Number.isFinite(cp.condEvPct) && cp.condEvPct >= 0, `Invalid condEvPct at +${cp.level}`);
  }

  // 4) Lv.0 3-liner exact enumeration: <= 245 states (6 candidates * 35 = 210 on Slot 1)
  const cand3Liner = {
    uid: "cand_3liner_lv0",
    slot: 1,
    set: "星碑",
    main: "HP_FLAT",
    level: 0,
    rarity: 4,
    mainScale: 1.0,
    subs: { CR: 1, CD: 1, "DEF%": 1 }
  };
  const ev3 = f2Mod.evaluateDiscRollupEV(cand3Liner, deepClone(slots), 0, env);
  assert.equal(ev3.isThreeLiner, true);
  assert.equal(ev3.remainingRolls, 5);
  assert.ok(
    ev3.exactStateCount > 56 && ev3.exactStateCount <= 245,
    `Lv.0 3-liner must enumerate (56..245] exact states, got ${ev3.exactStateCount}`
  );
  assert.deepEqual(ev3.checkpoints.map((c) => c.level), [3, 6, 9, 12]);

  // 5) Exact probability sum === 1.0 invariant (both 4-liner 56 states & 3-liner 210 states):
  // Replace equipped Slot-1 with an empty 0-substat piece so EVERY possible roll outcome strictly beats it ->
  // pBeatCurrent equals sum(p_state) across all enumerated states!
  const zeroSubSlots = deepClone(slots);
  zeroSubSlots[0].pieces[0].subs = {};
  const ev4Sum = f2Mod.evaluateDiscRollupEV(cand4Liner, zeroSubSlots, 0, env);
  const ev3Sum = f2Mod.evaluateDiscRollupEV(cand3Liner, zeroSubSlots, 0, env);
  assert.ok(
    Math.abs(ev4Sum.pBeatCurrent - 1.0) < 1e-9,
    `4-liner probability mass must sum to 1.0, got ${ev4Sum.pBeatCurrent}`
  );
  assert.ok(
    Math.abs(ev3Sum.pBeatCurrent - 1.0) < 1e-9,
    `3-liner probability mass must sum to 1.0, got ${ev3Sum.pBeatCurrent}`
  );
});

test("F2 Disc Evaluator: Support threshold sensitivity (Lucia HP% & Astra ATK%) + 16-domain farming & calibrator ROI", async () => {
  const env = makeBaseEnv();

  // 1) Lucia (1451) below 24k HP cap -> Slot-1 top desired substat must be HP%
  const luciaSlot = makeDefaultSlot("1451", 0, "13115", 5);
  luciaSlot.buildMode = "pieces";
  luciaSlot.discAuto = false;
  luciaSlot.subAuto = false;
  luciaSlot.pieces = simMod.buildDefaultSixPieces(CHAR_MAP["1451"], "月光", "云岿", "HP%", "HP%", "ER", {
    "HP%": 4,
    HP_FLAT: 2,
    CR: 4,
    CD: 4
  });
  const luciaGaps = f2Mod.evaluateEquippedDiscGaps(
    [makeDefaultSlot("1371"), makeDefaultSlot("1391"), luciaSlot],
    2,
    env
  );
  const luciaS1Top = luciaGaps.slots[0].topDesiredSubs[0];
  assert.equal(
    luciaS1Top.key,
    "HP%",
    `Lucia Slot-1 top desired substat must be HP% (below 24k cap), got ${JSON.stringify(luciaGaps.slots[0].topDesiredSubs)}`
  );
  assert.ok(luciaS1Top.gainPerRollPct > 0.001, `Lucia HP% gainPerRollPct must be significant, got ${luciaS1Top.gainPerRollPct}`);

  // 2) Astra Yao (1311) below 3,429 ATK cap -> Slot-1 top desired substat must be ATK%
  const astraSlot = makeDefaultSlot("1311", 0, "13115", 5);
  astraSlot.buildMode = "pieces";
  astraSlot.discAuto = false;
  astraSlot.subAuto = false;
  astraSlot.pieces = simMod.buildDefaultSixPieces(CHAR_MAP["1311"], "静听", "摇摆", "ATK%", "ATK%", "ER", {
    "ATK%": 4,
    ATK_FLAT: 2,
    CR: 4,
    CD: 4
  });
  const astraGaps = f2Mod.evaluateEquippedDiscGaps(
    [makeDefaultSlot("1091"), astraSlot, makeDefaultSlot("1031")],
    1,
    env
  );
  const astraS1Top = astraGaps.slots[0].topDesiredSubs[0];
  assert.equal(
    astraS1Top.key,
    "ATK%",
    `Astra Slot-1 top desired substat must be ATK% (below 3429 cap), got ${JSON.stringify(astraGaps.slots[0].topDesiredSubs)}`
  );
  assert.ok(astraS1Top.gainPerRollPct > 0.001, `Astra ATK% gainPerRollPct must be significant, got ${astraS1Top.gainPerRollPct}`);

  // 3) Batch warehouse triage on Enka Demo 36 discs
  const demoParsed = enkaParser.parseEnkaShowcasePayload(
    deepClone(enkaDemo.DEMO_ENKA_PAYLOAD),
    enkaDemo.DEMO_ENKA_UID
  );
  const miyabiSlots = [makeDefaultSlot("1091"), makeDefaultSlot("1221"), makeDefaultSlot("1311")];
  const batch = await f2Mod.evaluateDiscPoolBatch(deepClone(demoParsed.discs), miyabiSlots, 0, env);
  assert.equal(batch.cancelled, false);
  assert.equal(batch.evaluatedCount, demoParsed.discs.length);
  const totalActions = Object.values(batch.countsByAction).reduce((a, b) => a + b, 0);
  assert.equal(totalActions, batch.evaluatedCount, "Action counts must sum to evaluatedCount");

  // 4) 16 Area Patrol 60-Battery Farming ROI & Tuning Calibrator matrix
  const sunSlots = [makeDefaultSlot("1601"), makeDefaultSlot("1621"), makeDefaultSlot("1661")];
  const roi = f2Mod.evaluateFarmingAndTuningROI(sunSlots, env);
  assert.equal(roi.domains.length, 16, `Expected all 16 Area Patrol domains, got ${roi.domains.length}`);
  assert.ok(
    roi.domains[0].domain.sets.includes("星碑") || roi.domains[0].domain.sets.includes("赤翼"),
    `Sunbringer+Roxy+Robin top farming domain should contain 星碑/赤翼, got ${roi.domains[0].domain.name} (${roi.domains[0].domain.sets.join("/")})`
  );
  for (let i = 0; i < roi.domains.length; i++) {
    const d = roi.domains[i];
    assert.ok(Number.isFinite(d.evGainPctPer60Battery) && d.evGainPctPer60Battery >= 0);
    assert.ok(d.pAnyUpgradePer60Battery >= 0 && d.pAnyUpgradePer60Battery <= 1);
    if (i > 0) {
      assert.ok(
        roi.domains[i - 1].evGainPctPer60Battery >= d.evGainPctPer60Battery - 1e-12,
        "Domains must be sorted descending by evGainPctPer60Battery"
      );
    }
  }

  assert.ok(roi.tuningCalibrator.length >= 9, `Expected >= 9 Tuning Calibrator entries, got ${roi.tuningCalibrator.length}`);
  for (let i = 0; i < roi.tuningCalibrator.length; i++) {
    const tc = roi.tuningCalibrator[i];
    assert.ok([4, 5, 6].includes(tc.slot), `Tuning Calibrator slot must be 4/5/6, got ${tc.slot}`);
    assert.ok(Number.isFinite(tc.evGainPctPerCalibrator) && tc.evGainPctPerCalibrator >= 0);
    assert.ok(tc.pBeatCurrent >= 0 && tc.pBeatCurrent <= 1);
    if (i > 0) {
      assert.ok(
        roi.tuningCalibrator[i - 1].evGainPctPerCalibrator >= tc.evGainPctPerCalibrator - 1e-12,
        "Tuning Calibrator entries must be sorted descending by evGainPctPerCalibrator"
      );
    }
  }
});

test("v3.4.1 Deadly Assault boss calibration & buildEndgameSquadMeta completeness", () => {
  const b1 = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_cur_1");
  const b2 = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_cur_2");
  const b3 = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_cur_3");
  assert.ok(b1 && b2 && b3, "v3.4.1 ongoing DA trial bosses must exist");

  // 1) Official v3.4.1 live boss parameter checks
  assert.equal(b1.stunMultBase, 1.25, "Newborn Chain base stun multiplier must be 125%");
  assert.ok(
    typeof b1.roomMods?.critDmgSub === "number" && b1.roomMods.critDmgSub >= 1.0 && (b1.roomMods.critDmgSubUptime || 0) > 0,
    "Newborn Chain must include Corruptive Barrier -100% additive CRIT DMG reduction for non-Armorer squads"
  );
  assert.equal(
    b2.roomMods?.opsScoreCapNoAnom,
    3500,
    "Phaethon must cap baseline ops score at 3500 when squad has zero Anomaly agents"
  );
  assert.equal(b3.stunDurationBase, 15.0, "Truvia base stun duration must match live 15s");

  // 2) buildEndgameSquadMeta populates full quantization & parry fields
  const slots = [makeDefaultSlot("1321"), makeDefaultSlot("1161"), makeDefaultSlot("1311")]; // Evelyn + Lighter + Astra
  const env3 = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(b3, "da_34_blazing"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_blazing),
    daOpsScore: 5000
  });
  const sim3 = simMod.simulateTeamV2(deepClone(slots), env3, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const meta3 = egMod.buildEndgameSquadMeta(sim3);
  assert.equal(meta3.carryWt, "Attack");
  assert.equal(meta3.anomCount, 0);
  assert.equal(typeof meta3.hasDefAssist, "boolean");
  assert.ok(Number.isFinite(meta3.cycleSec) && meta3.cycleSec > 8, `Expected finite cycleSec, got ${meta3.cycleSec}`);
  assert.ok(
    Number.isFinite(meta3.carryStunShare) && meta3.carryStunShare > 0 && meta3.carryStunShare <= 1,
    `Expected finite carryStunShare, got ${meta3.carryStunShare}`
  );
  assert.ok(
    Number.isFinite(meta3.outStunFrac) && meta3.outStunFrac >= 0.15 && meta3.outStunFrac <= 0.85,
    `Expected bounded outStunFrac, got ${meta3.outStunFrac}`
  );

  // 3) Phaethon non-Anomaly ops cap applies automatically via buildEndgameSquadMeta
  const env2 = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(b2, "da_34_armorer"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_armorer),
    daOpsScore: 5000
  });
  const est2NoAnom = egMod.estimateEndgamePerformance(sim3.teamActualDps, sim3.da3MinTotal, env2, meta3);
  assert.equal(est2NoAnom.daOpsScore, 3500, "Zero-Anomaly squad must be capped at 3500 ops on Phaethon");
  assert.ok(est2NoAnom.opsCappedReason, "Expected opsCappedReason tooltip on Phaethon without Anomaly");

  const est2WithAnom = egMod.estimateEndgamePerformance(sim3.teamActualDps, sim3.da3MinTotal, env2, {
    ...meta3,
    anomCount: 1
  });
  assert.equal(est2WithAnom.daOpsScore, 5000, "Squad with >=1 Anomaly must retain 5000 ops on Phaethon");

  // 4) Zero-Defensive-Assist penalty on parry-shield boss (requiresParry)
  const est1NoParry = egMod.estimateEndgamePerformance(
    sim3.teamActualDps,
    sim3.da3MinTotal,
    makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(b1, "da_34_blazing"), daOpsScore: 5000 }),
    { ...meta3, hasDefAssist: false }
  );
  assert.equal(est1NoParry.daOpsScore, 3500, "Parry-shield boss without Defensive Assist must cap ops at 3500");
  assert.ok(
    est1NoParry.combatUptimeFactor < (b1.roomMods.uptimeByArchetype.attack - 0.05),
    "Parry-shield boss without Defensive Assist must apply 0.90x uptime penalty"
  );

  // 5) Fire-weak Truvia 15s stun duration must not penalize Fire Stun-Attack below neutral Electric Attack
  const elecSlots = [makeDefaultSlot("1551"), makeDefaultSlot("1461"), makeDefaultSlot("1311")]; // Sissyf + Seed + Astra
  const simElec3 = simMod.simulateTeamV2(deepClone(elecSlots), env3, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const estFire3 = egMod.estimateEndgamePerformance(sim3.teamActualDps, sim3.da3MinTotal, env3, meta3);
  const estElec3 = egMod.estimateEndgamePerformance(
    simElec3.teamActualDps,
    simElec3.da3MinTotal,
    env3,
    egMod.buildEndgameSquadMeta(simElec3)
  );
  assert.ok(
    estFire3.daTotalScore > estElec3.daTotalScore,
    `Fire Attack (Evelyn+Lighter ${estFire3.daTotalScore}) must outperform neutral Electric Attack (${estElec3.daTotalScore}) on Fire-weak Truvia`
  );
});

test("v3.4.1 Counter Assist (反制支援/角力) roster, boss eligibility & clash time savings", () => {
  // 1) Exact v3.4.1 live Counter Assist roster: 2 Armorer + 3 Defense (Robin, Caesar, Seth)
  const expectedCaIds = ["1071", "1271", "1601", "1611", "1661"];
  const actualCaIds = Object.values(CHAR_MAP)
    .filter((c) => Boolean(c.counterAssist))
    .map((c) => c.id)
    .sort();
  assert.deepEqual(
    actualCaIds,
    expectedCaIds,
    `Expected exact v3.4.1 Counter Assist roster ${expectedCaIds.join(",")}, got ${actualCaIds.join(",")}`
  );
  // Defense agents not yet upgraded in live v3.4.1 must remain false/undefined
  for (const nonCaDefId of ["1121", "1341", "1421"]) {
    assert.ok(!CHAR_MAP[nonCaDefId]?.counterAssist, `Defense ${nonCaDefId} must NOT have counterAssist in v3.4.1`);
  }

  // 2) Boss controlSkillClash classification checks
  const byId = Object.fromEntries(egMod.ENDGAME_BOSS_PRESETS.map((b) => [b.id, b]));
  for (const id of ["da_v34_cur_1", "da_v34_cur_2", "da_v34_adv_1", "da_v34_next_t1", "da_v34_next_1"]) {
    assert.equal(byId[id]?.controlSkillClash, "clashable", `${id} must be clashable`);
    assert.ok((byId[id]?.clashTimeSavedSec || 0) >= 7.0, `${id} must define >= 7s clashTimeSavedSec`);
  }
  for (const id of ["da_v34_cur_3", "da_v34_next_t2", "da_v34_next_t3", "shiyu_v34_p1_r1", "da_v33_arc_1"]) {
    assert.equal(byId[id]?.controlSkillClash, "none", `${id} must have controlSkillClash === "none"`);
  }

  // 3) Clashable boss (Boss 1 Newborn Chain): Counter-Assist Defense (Caesar / Robin) triggers +7s uptime gain
  const b1 = byId.da_v34_cur_1;
  const env1 = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(b1, "da_34_armorer"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_armorer),
    daOpsScore: 5000
  });
  const yxRobinSlots = [makeDefaultSlot("1371"), makeDefaultSlot("1451"), makeDefaultSlot("1661")]; // Yixuan + Lucia + Robin
  const yxPanSlots = [makeDefaultSlot("1371"), makeDefaultSlot("1451"), makeDefaultSlot("1421")];   // Yixuan + Lucia + Pan Yinhu (no CA)
  const simYxRobin = simMod.simulateTeamV2(deepClone(yxRobinSlots), env1, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const simYxPan = simMod.simulateTeamV2(deepClone(yxPanSlots), env1, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const metaYxRobin = egMod.buildEndgameSquadMeta(simYxRobin);
  const metaYxPan = egMod.buildEndgameSquadMeta(simYxPan);
  assert.equal(metaYxRobin.hasCounterAssist, true);
  assert.deepEqual(metaYxRobin.counterAssistNames, ["知更鸟"]);
  assert.equal(metaYxPan.hasCounterAssist, false, "Pan Yinhu must not grant Counter Assist in v3.4.1");

  // Compare at identical base DPS to verify pure clash gain without confounding buff differences
  const est1WithCa = egMod.estimateEndgamePerformance(
    simYxPan.teamActualDps,
    simYxPan.da3MinTotal,
    env1,
    { ...metaYxPan, hasCounterAssist: true, counterAssistNames: ["知更鸟"] }
  );
  const est1NoCa = egMod.estimateEndgamePerformance(
    simYxPan.teamActualDps,
    simYxPan.da3MinTotal,
    env1,
    metaYxPan
  );
  assert.equal(est1WithCa.counterAssistTriggered, true);
  assert.equal(est1WithCa.counterAssistTimeSavedSec, 7.0);
  assert.ok(est1WithCa.counterAssistNote?.includes("知更鸟"));
  assert.equal(est1NoCa.counterAssistTriggered, false);
  assert.ok(
    Math.abs(est1WithCa.combatUptimeFactor - (est1NoCa.combatUptimeFactor + 7 / 180)) < 1e-6,
    "Clashable DA boss must add clashTimeSavedSec/180 to combatUptimeFactor"
  );
  assert.ok(
    est1WithCa.daTotalScore > est1NoCa.daTotalScore + 350 &&
      est1WithCa.daDmgScore / Math.max(1, est1NoCa.daDmgScore) > 1.035,
    `Expected >350 DA pt & >3.5% dmg gain from clashing Newborn Chain (with=${est1WithCa.daTotalScore}, without=${est1NoCa.daTotalScore})`
  );

  // 4) Armorer + Counter-Assist Defense must prioritize Armorer first and NOT double-count uptime on Boss 1
  const armSlots = [makeDefaultSlot("1601"), makeDefaultSlot("1621"), makeDefaultSlot("1661")]; // Wanzhou + Luoke + Robin
  const simArm1 = simMod.simulateTeamV2(deepClone(armSlots), env1, CHAR_MAP, SC_WEPS, {
    fastMode: true,
    skipSoloBaseline: true
  });
  const metaArm1 = egMod.buildEndgameSquadMeta(simArm1);
  assert.deepEqual(metaArm1.counterAssistNames, ["挽昼", "知更鸟"], "Armorer must be listed ahead of Defense");
  const estArm1 = egMod.estimateEndgamePerformance(simArm1.teamActualDps, simArm1.da3MinTotal, env1, metaArm1);
  assert.equal(estArm1.counterAssistTriggered, true);
  assert.ok(
    Math.abs(estArm1.combatUptimeFactor - (180 - 24.5) / 180) < 1e-6,
    `Expected exact non-double-counted Armorer uptime ${(180 - 24.5) / 180} on Boss 1, got ${estArm1.combatUptimeFactor}`
  );

  // 5) Non-clashable boss (Boss 3 Truvia): even Wanzhou + Robin must NOT trigger Counter Assist
  const b3 = byId.da_v34_cur_3;
  const env3 = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(b3, "da_34_armorer"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_armorer),
    daOpsScore: 5000
  });
  const estArm3 = egMod.estimateEndgamePerformance(simArm1.teamActualDps, simArm1.da3MinTotal, env3, metaArm1);
  assert.equal(estArm3.counterAssistTriggered, false, "Truvia has no Control Skill and must NOT trigger Counter Assist");
  assert.equal(estArm3.counterAssistTimeSavedSec, 0);
  assert.equal(
    estArm3.combatUptimeFactor,
    b3.roomMods.uptimeByArchetype.armorer,
    "Truvia uptime must remain exact base armorer uptime without clash bonus"
  );

  // 6) Phaethon (Boss 2): Counter Assist saves 7s on opening Control Skill, while still capping non-Anomaly ops at 3500
  const b2 = byId.da_v34_cur_2;
  const env2 = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(b2, "da_34_armorer"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_armorer),
    daOpsScore: 5000
  });
  const estArm2 = egMod.estimateEndgamePerformance(simArm1.teamActualDps, simArm1.da3MinTotal, env2, metaArm1);
  assert.equal(estArm2.counterAssistTriggered, true, "Phaethon opening Control Skill must be clashable");
  assert.equal(estArm2.counterAssistTimeSavedSec, 7.0);
  assert.equal(estArm2.daOpsScore, 3500, "Counter Assist does not bypass Phaethon Anomaly part-break ops cap");
});

test("Structured mid-fight boss mechanic phases, × Chain Parry defAssistCount & additive Shiyu downtime", () => {
  const byId = Object.fromEntries(egMod.ENDGAME_BOSS_PRESETS.map((b) => [b.id, b]));
  const combatBosses = egMod.ENDGAME_BOSS_PRESETS.filter((b) => b.mode !== "dummy");
  assert.equal(combatBosses.length, 25, "Expected 25 combat endgame boss presets");

  // 1) Every combat boss defines structured mechanicPhases with positive baseline seconds; dummy has 0
  for (const bp of combatBosses) {
    assert.ok(
      Array.isArray(bp.mechanicPhases) && bp.mechanicPhases.length > 0,
      `${bp.id} must define non-empty mechanicPhases`
    );
    const resolved = egMod.resolveBossMechanicPhases(bp);
    assert.ok(resolved.totalSec >= 6.0, `${bp.id} expected >= 6s baseline mechanic downtime, got ${resolved.totalSec}`);
    assert.ok(resolved.summary && resolved.summary.includes("机制总耗时约"), `${bp.id} must format mechanic summary`);
  }
  const dummyResolved = egMod.resolveBossMechanicPhases(byId[egMod.STANDARD_DUMMY_ID]);
  assert.equal(dummyResolved.totalSec, 0);
  assert.equal(dummyResolved.summary, null);

  // 2) Exact DA uptime conservation (zero double-counting with Counter Assist)
  for (const bp of combatBosses.filter((b) => b.mode === "da")) {
    const env = makeBaseEnv({
      ...egMod.buildEnvPatchForEndgamePreset(bp),
      stageBuffs: deepClone(STAGE_BUFFS[bp.stageId] || STAGE_BUFFS.none),
      daOpsScore: 5000
    });
    for (const hasCA of [false, true]) {
      const est = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, env, {
        carryWt: "Armorer",
        anomCount: 0,
        hasDefAssist: true,
        defAssistCount: 3,
        hasCounterAssist: hasCA,
        counterAssistNames: hasCA ? ["挽昼"] : []
      });
      const expectedUptime = Math.max(0.45, Math.min(0.95, (180 - est.mechanicDowntimeSec) / 180));
      assert.ok(
        Math.abs(est.combatUptimeFactor - expectedUptime) < 1e-6,
        `${bp.id} (CA=${hasCA}) uptime ${est.combatUptimeFactor} must exactly equal (180 - ${est.mechanicDowntimeSec})/180`
      );
    }
  }

  // 3) Ye Shiyuan (da_v34_next_t2) models opening 9s invuln + Sobek swap + 6-parry Miasma rush (~36–47s)
  const ysEnv = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(byId.da_v34_next_t2),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_armorer),
    daOpsScore: 5000
  });
  const ysAtk = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, ysEnv, {
    carryWt: "Attack",
    anomCount: 0,
    hasDefAssist: true,
    defAssistCount: 2
  });
  const ysAnom = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, ysEnv, {
    carryWt: "Anomaly",
    anomCount: 2,
    hasDefAssist: true,
    defAssistCount: 2
  });
  assert.ok(ysAtk.mechanicDowntimeSec >= 36 && ysAtk.combatUptimeFactor <= 0.80, `Ye Shiyuan Attack downtime expected >=36s, got ${ysAtk.mechanicDowntimeSec}`);
  assert.ok(ysAnom.mechanicDowntimeSec >= 45 && ysAnom.combatUptimeFactor <= 0.75, `Ye Shiyuan Anomaly downtime expected >=45s, got ${ysAnom.mechanicDowntimeSec}`);

  // 4) buildEndgameSquadMeta accurately counts Defensive Assist agents (0 / 1 / 2) and applies × Chain Parry tiers on Truvia
  const truviaEnv = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(byId.da_v34_cur_3, "da_34_blazing"),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_blazing),
    daOpsScore: 5000
  });
  const simTwoParry = simMod.simulateTeamV2(
    [makeDefaultSlot("1321"), makeDefaultSlot("1161"), makeDefaultSlot("1311")], // Evelyn(T) + Lighter(T) + Astra(F)
    truviaEnv,
    CHAR_MAP,
    SC_WEPS,
    { fastMode: true, skipSoloBaseline: true }
  );
  const simOneParry = simMod.simulateTeamV2(
    [makeDefaultSlot("1241"), makeDefaultSlot("1251"), makeDefaultSlot("1311")], // Zhu Yuan(F) + Qingyi(T) + Astra(F)
    truviaEnv,
    CHAR_MAP,
    SC_WEPS,
    { fastMode: true, skipSoloBaseline: true }
  );
  const simZeroParry = simMod.simulateTeamV2(
    [makeDefaultSlot("1181"), makeDefaultSlot("1211"), makeDefaultSlot("1311")], // Grace(F) + Rina(F) + Astra(F)
    truviaEnv,
    CHAR_MAP,
    SC_WEPS,
    { fastMode: true, skipSoloBaseline: true }
  );
  assert.equal(egMod.buildEndgameSquadMeta(simTwoParry).defAssistCount, 2);
  assert.equal(egMod.buildEndgameSquadMeta(simOneParry).defAssistCount, 1);
  assert.equal(egMod.buildEndgameSquadMeta(simZeroParry).defAssistCount, 0);

  const truvia2P = egMod.estimateEndgamePerformance(240_000, 240_000 * 180, truviaEnv, {
    carryWt: "Attack",
    anomCount: 0,
    hasDefAssist: true,
    defAssistCount: 2
  });
  const truvia1P = egMod.estimateEndgamePerformance(240_000, 240_000 * 180, truviaEnv, {
    carryWt: "Attack",
    anomCount: 0,
    hasDefAssist: true,
    defAssistCount: 1
  });
  const truvia0P = egMod.estimateEndgamePerformance(240_000, 240_000 * 180, truviaEnv, {
    carryWt: "Attack",
    anomCount: 0,
    hasDefAssist: false,
    defAssistCount: 0
  });
  assert.equal(truvia2P.daOpsScore, 5000);
  assert.equal(truvia1P.daOpsScore, 3000, "1-parry squad on Truvia must lose 2x1000 × Chain Parry ops");
  assert.equal(truvia0P.daOpsScore, 500, "0-parry squad on Truvia must cap ops at 500");
  assert.ok(
    Math.abs((truvia1P.mechanicDowntimeSec - truvia2P.mechanicDowntimeSec) - 13.0) < 1e-6,
    `Expected +13s single-parry Chain Parry penalty on Truvia, got ${truvia1P.mechanicDowntimeSec - truvia2P.mechanicDowntimeSec}`
  );
  assert.ok(
    Math.abs((truvia0P.mechanicDowntimeSec - truvia2P.mechanicDowntimeSec) - 30.0) < 1e-6,
    `Expected +30s zero-parry penalty on Truvia, got ${truvia0P.mechanicDowntimeSec - truvia2P.mechanicDowntimeSec}`
  );
  assert.ok(truvia2P.daTotalScore > truvia1P.daTotalScore && truvia1P.daTotalScore > truvia0P.daTotalScore);

  // 5) Phaethon (da_v34_cur_2): airborne 3-parry ops penalty stacks cleanly with non-Anomaly ops cap
  const phEnv = makeBaseEnv({
    ...egMod.buildEnvPatchForEndgamePreset(byId.da_v34_cur_2),
    stageBuffs: deepClone(STAGE_BUFFS.da_34_encircle),
    daOpsScore: 5000
  });
  const phAnom0P = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, phEnv, {
    carryWt: "Anomaly",
    anomCount: 1,
    hasDefAssist: false,
    defAssistCount: 0
  });
  const phNoAnom0P = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, phEnv, {
    carryWt: "Attack",
    anomCount: 0,
    hasDefAssist: false,
    defAssistCount: 0
  });
  assert.equal(phAnom0P.daOpsScore, 3500, "Anomaly 0-parry squad on Phaethon must lose 1500 airborne shootdown ops");
  assert.equal(phNoAnom0P.daOpsScore, 2000, "Non-Anomaly 0-parry squad on Phaethon must lose both 1500 Anomaly + 1500 parry ops");

  // 6) Additive Shiyu Defense mechanic phases: Tepes & Avarus penalize 0-parry, while Conqueror (red-flash dodge) does NOT
  const tepesEnv = makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(byId.shiyu_v34_p1_r1) });
  const tepesParry = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, tepesEnv, {
    carryWt: "Attack",
    hasDefAssist: true,
    defAssistCount: 2
  });
  const tepesNoParry = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, tepesEnv, {
    carryWt: "Attack",
    hasDefAssist: false,
    defAssistCount: 0
  });
  assert.equal(tepesParry.mechanicDowntimeSec, 8.0);
  assert.equal(tepesNoParry.mechanicDowntimeSec, 18.0);
  assert.ok(
    Math.abs((tepesNoParry.shiyuClearSec - tepesParry.shiyuClearSec) - 10.0) < 1e-6,
    `Tepes 0-parry must add exact +10s to Shiyu clear time, got ${tepesNoParry.shiyuClearSec - tepesParry.shiyuClearSec}`
  );
  assert.ok(tepesParry.shiyuScore > tepesNoParry.shiyuScore);

  const conqEnv = makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(byId.shiyu_v333_r1) });
  const conqParry = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, conqEnv, {
    carryWt: "Attack",
    hasDefAssist: true,
    defAssistCount: 2
  });
  const conqNoParry = egMod.estimateEndgamePerformance(220_000, 220_000 * 180, conqEnv, {
    carryWt: "Attack",
    hasDefAssist: false,
    defAssistCount: 0
  });
  assert.equal(conqParry.mechanicDowntimeSec, 10.5);
  assert.equal(conqNoParry.mechanicDowntimeSec, 10.5, "Conqueror uses red-flash Dodge Counter — must NOT penalize 0-parry squads");
  assert.equal(conqParry.shiyuClearSec, conqNoParry.shiyuClearSec);
  assert.equal(conqParry.shiyuScore, conqNoParry.shiyuScore);
});

test("v3.4.1 boss shields, Notorious +40% RES, additive critDmgSub, Armorer immunity & Phaethon calibration", async () => {
  const formulas = await importRepoModule("src/engine/formulas.ts");
  const optMod = await importRepoModule("src/engine/substatOptimizer.ts");
  const byId = Object.fromEntries(egMod.ENDGAME_BOSS_PRESETS.map((b) => [b.id, b]));

  // 1) Official Notorious DA +40% resistance vs Shiyu +20% resistance + Wiki boss stats
  const phPatch = egMod.buildEnvPatchForEndgamePreset(byId.da_v34_cur_2);
  const trPatch = egMod.buildEnvPatchForEndgamePreset(byId.da_v34_cur_3);
  const s1Patch = egMod.buildEnvPatchForEndgamePreset(byId.shiyu_v34_p1_r1);
  assert.equal(phPatch.elemResMap.Physical, 0.40, "DA Notorious Boss Phaethon must have +40% Physical RES");
  assert.equal(phPatch.elemResMap.Ice, -0.20, "DA Phaethon must have -20% Ice weakness");
  assert.equal(trPatch.elemResMap.Ice, 0.40, "DA Notorious Boss Truvia must have +40% Ice RES");
  assert.equal(s1Patch.elemResMap.Ice, 0.20, "Shiyu Boss Tepes must retain +20% Ice RES");
  assert.equal(byId.shiyu_v34_p1_r1.stunMultBase, 1.25, "Tepes official base stun mult must be 125%");
  assert.equal(byId.da_v34_next_1.stunMultBase, 1.25, "Adversity Girtablullu DB 900031678 base stun mult must be 125%");
  assert.ok(byId.da_v34_next_t2.weaknesses.includes("Ice"), "Ye Shiyuan must include Ice weakness");

  // 2) Phase-coupled additive CRIT DMG reduction (Corruptive Barrier -100% / Into Flames -125%) & Armorer immunity
  const normCrit = formulas.calcCritMult(1.0, 2.0, false, 1.0, 0, 0);
  const halfBarrier = formulas.calcCritMult(1.0, 2.0, false, 1.0, 1.0, 0.5);
  assert.ok(Math.abs(normCrit - 3.0) < 1e-12);
  assert.ok(Math.abs(halfBarrier - 2.5) < 1e-12, `Expected 0.5*3.0 + 0.5*2.0 = 2.5, got ${halfBarrier}`);
  const armPlain = formulas.calcCritMult(1.5, 1.2, true, 1.0, 0, 0);
  const armBarrier = formulas.calcCritMult(1.5, 1.2, true, 1.0, 1.25, 1.0);
  assert.equal(armPlain, armBarrier, "Armorer Laceration DMG must be 100% immune to additive critDmgSub");

  // Helper to evaluate a squad on a boss preset with best allowed stage buff
  const evalBestDa = (slotsSpec, bossId, bangbooId = "b_snap") => {
    const bp = byId[bossId];
    const stageIds = bp.allowedStageIds?.length ? bp.allowedStageIds : [bp.stageId];
    let best = null;
    for (const sid of stageIds) {
      const env = makeBaseEnv({
        bangbooId,
        ...egMod.buildEnvPatchForEndgamePreset(bp, sid),
        stageBuffs: deepClone(STAGE_BUFFS[sid] || STAGE_BUFFS.none),
        daOpsScore: 5000
      });
      const slots = slotsSpec.map(([cid, m = 0, wid, ref = 1, fourPc]) => {
        const s = makeDefaultSlot(cid);
        s.m = m;
        if (wid) s.wid = wid;
        s.ref = ref;
        if (fourPc) s.fourPc = fourPc;
        return s;
      });
      const sim = simMod.simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { fastMode: true, skipSoloBaseline: true });
      const est = egMod.estimateEndgamePerformance(sim.teamActualDps, sim.da3MinTotal, env, egMod.buildEndgameSquadMeta(sim));
      if (!best || est.daTotalScore > best.est.daTotalScore) best = { sim, est, env };
    }
    return best;
  };

  // 3) Phaethon (cur_2) & Truvia (cur_3) live v3.4.1 score calibration sanity
  const proVivYuz = [["1541", 0, "14154", 1, "囚徒"], ["1331", 0, "14133", 1, "法厄同"], ["1411", 0, "14141", 1, "月光"]];
  const proVivRem = [["1541", 0, "14154", 1], ["1331", 0, "14133", 1], ["1581", 0, "14158", 1]];
  const miyNanYuz = [["1091", 0, "14109", 1], ["1511", 0, "14151", 1], ["1411", 0, "14141", 1]];
  const miyAstNic = [["1091", 0, "14109", 1], ["1311", 0, "14131", 1], ["1031", 6, "13103", 5]];
  const sunRoxRob = [["1601", 0, "14160", 1, "星碑"], ["1621", 0, "14162", 1, "赤翼"], ["1661", 0, "14166", 1, "雪兔"]];
  const eveLigAst = [["1321", 0, "14132", 1], ["1161", 0, "14116", 1], ["1311", 0, "14131", 1]];

  const pvy2 = evalBestDa(proVivYuz, "da_v34_cur_2", "b_robin");
  const pvr2 = evalBestDa(proVivRem, "da_v34_cur_2", "b_prism");
  const mny2 = evalBestDa(miyNanYuz, "da_v34_cur_2", "b_snap");
  const man2 = evalBestDa(miyAstNic, "da_v34_cur_2", "b_resonaboo");
  const srr1 = evalBestDa(sunRoxRob, "da_v34_cur_1", "b_sleepwalker");
  const srr2 = evalBestDa(sunRoxRob, "da_v34_cur_2", "b_sleepwalker");
  const srr3 = evalBestDa(sunRoxRob, "da_v34_cur_3", "b_sleepwalker");
  const ela1 = evalBestDa(eveLigAst, "da_v34_cur_1", "b_snap");
  const ela2 = evalBestDa(eveLigAst, "da_v34_cur_2", "b_snap");
  const ela3 = evalBestDa(eveLigAst, "da_v34_cur_3", "b_snap");

  assert.ok(
    pvy2.est.daTotalScore >= 34000 && pvy2.est.daTotalScore <= 46000,
    `0+1 Promeia/Vivian/Yuzuha on Phaethon must calibrate to 34k-46k, got ${pvy2.est.daTotalScore}`
  );
  assert.ok(
    pvr2.est.daTotalScore >= 40000 && pvr2.est.daTotalScore <= 52000,
    `0+1 Promeia/Vivian/Remielle on Phaethon must calibrate to 40k-52k (not 65k kill), got ${pvr2.est.daTotalScore}`
  );
  assert.ok(
    mny2.est.daTotalScore > man2.est.daTotalScore,
    `Miyabi+Nangong+Yuzuha (${mny2.est.daTotalScore}) must outperform Miyabi+Astra+Nicole (${man2.est.daTotalScore}) on Phaethon`
  );
  assert.ok(
    srr1.est.daTotalScore >= srr2.est.daTotalScore,
    `Sunbringer+Roxy+Robin on Fire-weak Newborn Chain (${srr1.est.daTotalScore}) must not trail Phaethon (${srr2.est.daTotalScore})`
  );
  assert.ok(
    srr3.est.daTotalScore >= 29000,
    `Sunbringer+Roxy+Robin on Truvia (Armorer immune to purple barrier -100% CD) must reach >=29k, got ${srr3.est.daTotalScore}`
  );
  assert.ok(
    ela1.est.daTotalScore > ela2.est.daTotalScore && ela3.est.daTotalScore > ela2.est.daTotalScore,
    `Fire Attack Evelyn+Lighter+Astra must score higher on Fire-weak cur_1 (${ela1.est.daTotalScore}) & cur_3 (${ela3.est.daTotalScore}) than Phaethon (${ela2.est.daTotalScore})`
  );

  // 4) Strict IEEE-754 parity between evalSlotDamage and buildCompiledSlotKernel under additive critDmgSub + bossSelfWindswept
  const keys = ["atk_pct", "atk_flat", "hp_pct", "hp_flat", "def_pct", "def_flat", "cr", "cd", "ap", "pen_flat"];
  for (const run of [pvr2, man2, srr3, ela2]) {
    for (let i = 0; i < run.sim.slotResults.length; i++) {
      const sr = run.sim.slotResults[i];
      const { kernel } = simMod.buildCompiledSlotKernel(
        sr.ch, sr.m, sr.w, sr.refLevel, sr.fourPc, sr.twoPc, sr.d4, sr.d5, sr.d6,
        sr.aaActive, sr.tb, run.env, run.sim.ctx, sr.cfg, i, sr.selfMemberCtx
      );
      const vec = new Int32Array(keys.length);
      keys.forEach((k, idx) => { vec[idx] = Math.round(sr.sub?.[k] || 0); });
      const kDmg = optMod.evalCompiledKernelVec(kernel, vec);
      const exact = simMod.evalSlotDamage(
        sr.ch, sr.m, sr.w, sr.refLevel, sr.fourPc, sr.twoPc, sr.d4, sr.d5, sr.d6,
        sr.sub, sr.aaActive, sr.tb, run.env, run.sim.ctx, sr.cfg, i, sr.selfMemberCtx
      ).rawDmg;
      const relErr = Math.abs(kDmg - exact) / Math.max(1e-6, exact);
      assert.ok(relErr < 1e-12, `Compiled kernel drift for ${sr.ch.n} (${relErr})`);
    }
  }
});

test("DPS Leaderboard continuous 0-36 gold range filtering (normalize, exact point, arbitrary slice, bucket migration)", async () => {
  const lbMod = await importRepoModule("src/engine/dpsLeaderboard.ts");
  const {
    LEADERBOARD_GOLD_MIN,
    LEADERBOARD_GOLD_MAX,
    normalizeGoldRange,
    matchesGoldRange,
    bucketToGoldRange,
    filterAndRankLeaderboard
  } = lbMod;

  assert.equal(LEADERBOARD_GOLD_MIN, 0);
  assert.equal(LEADERBOARD_GOLD_MAX, 36);
  assert.deepEqual(normalizeGoldRange(10, 4), { min: 4, max: 10 });
  assert.deepEqual(normalizeGoldRange(-3, 50), { min: 0, max: 36 });
  assert.deepEqual(normalizeGoldRange(undefined, undefined), { min: 0, max: 36 });

  // Exact single-gold match (min === max)
  assert.equal(matchesGoldRange(4, 4, 4), true);
  assert.equal(matchesGoldRange(3, 4, 4), false);
  assert.equal(matchesGoldRange(5, 4, 4), false);

  // Arbitrary interval match (e.g. 2..8金)
  assert.equal(matchesGoldRange(1, 2, 8), false);
  assert.equal(matchesGoldRange(2, 2, 8), true);
  assert.equal(matchesGoldRange(7, 2, 8), true);
  assert.equal(matchesGoldRange(8, 2, 8), true);
  assert.equal(matchesGoldRange(9, 2, 8), false);

  // Full range & open upper bound at 36
  assert.equal(matchesGoldRange(0, 0, 36), true);
  assert.equal(matchesGoldRange(36, 0, 36), true);
  assert.equal(matchesGoldRange(40, 13, 36), true);

  // Legacy bucket migration
  assert.deepEqual(bucketToGoldRange("all", "exact"), { min: 0, max: 36 });
  assert.deepEqual(bucketToGoldRange("4", "exact"), { min: 4, max: 4 });
  assert.deepEqual(bucketToGoldRange("4", "max"), { min: 0, max: 4 });
  assert.deepEqual(bucketToGoldRange("7-8", "exact"), { min: 7, max: 8 });
  assert.deepEqual(bucketToGoldRange("7-8", "max"), { min: 0, max: 8 });
  assert.deepEqual(bucketToGoldRange("13+", "exact"), { min: 13, max: 36 });

  // End-to-end filtering over mock entries
  const makeEntry = (id, carryCid, totalGold, dps) => ({
    id,
    templateId: id,
    teamName: id,
    profileTag: `${totalGold}g`,
    cat: "test",
    bangbooId: "b_snap",
    bangbooName: "Snap",
    carryCid,
    carryName: carryCid,
    carryEb: "Ice",
    carryWt: "Attack",
    carryWtZh: "强攻",
    slots: [],
    slotBriefs: [],
    goldBreakdown: null,
    totalGold,
    hasLimitedS: totalGold > 0,
    limitedSAgentCount: totalGold > 0 ? 1 : 0,
    teamActualDps: dps,
    teamDpr: dps * 20,
    cycleSec: 20,
    aaLitCount: 3,
    activeCount: 3,
    goldEfficiency: totalGold > 0 ? dps / totalGold : dps,
    searchHaystack: id.toLowerCase()
  });

  const sample = [
    makeEntry("e0", "c1", 0, 100000),
    makeEntry("e4", "c1", 4, 220000),
    makeEntry("e7", "c2", 7, 260000),
    makeEntry("e10", "c3", 10, 310000),
    makeEntry("e16", "c1", 16, 480000),
    makeEntry("e36", "c2", 36, 900000)
  ];

  const baseFilter = {
    limitedS: "all",
    viewMode: "allTeams",
    roleFilter: "ALL",
    elemFilter: "ALL",
    search: "",
    sortBy: "dps"
  };

  const sliceRows = filterAndRankLeaderboard(sample, { ...baseFilter, goldMin: 4, goldMax: 10 });
  assert.deepEqual(
    sliceRows.map((r) => r.entry.id),
    ["e10", "e7", "e4"]
  );

  const exactRows = filterAndRankLeaderboard(sample, { ...baseFilter, goldMin: 7, goldMax: 7 });
  assert.deepEqual(
    exactRows.map((r) => r.entry.id),
    ["e7"]
  );

  const fullRows = filterAndRankLeaderboard(sample, { ...baseFilter, goldMin: 0, goldMax: 36 });
  assert.equal(fullRows.length, 6);
});
