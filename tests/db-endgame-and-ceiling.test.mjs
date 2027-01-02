import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const egMod = await importRepoModule("src/engine/endgameBenchmarks.ts");
const f1Mod = await importRepoModule("src/engine/multiTeamSolver.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const dbReg = await importRepoModule("src/data/dbSkillRegistry.ts");
const asmMod = await importRepoModule("src/engine/actionStateMachine.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_CHARS, SC_WEPS, STAGE_BUFFS, deepClone } = store;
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
    potAwakening: true,
    daOpsScore: 5000,
    ...overrides
  };
}

test("DB Group 101 (29-bar Trial) & Group 103 (24-bar Adversity) exact curves and 30k 3-star rule", () => {
  // Check exact sums
  const trialHpSum = egMod.DA_TRIAL_29_BARS.reduce((s, [w]) => s + w, 0);
  const trialPtsSum = egMod.DA_TRIAL_29_BARS.reduce((s, [, p]) => s + p, 0);
  const advHpSum = egMod.DA_ADVERSITY_24_BARS.reduce((s, [w]) => s + w, 0);
  const advPtsSum = egMod.DA_ADVERSITY_24_BARS.reduce((s, [, p]) => s + p, 0);

  assert.equal(egMod.DA_TRIAL_29_BARS.length, 29, "Trial table must have 29 bars");
  assert.equal(trialHpSum, 87400, "Trial hpW sum must equal 87400");
  assert.equal(trialPtsSum, 60000, "Trial pts sum must equal 60000");

  assert.equal(egMod.DA_ADVERSITY_24_BARS.length, 24, "Adversity table must have 24 bars");
  assert.equal(advHpSum, 158000, "Adversity hpW sum must equal 158000");
  assert.equal(advPtsSum, 60000, "Adversity pts sum must equal 60000");

  // Exact checkpoints: 0, 0.5, 1.0 and intermediate bar boundary
  assert.equal(egMod.computeDaDamageScore(0, false), 0);
  assert.equal(egMod.computeDaDamageScore(1.0, false), 60000);
  assert.equal(egMod.computeDaDamageScore(0, true), 0);
  assert.equal(egMod.computeDaDamageScore(1.0, true), 60000);

  // First 4 bars of Trial: 4 * 1200 = 4800 / 87400 -> 4 * 1000 = 4000 pts
  const trial4 = egMod.computeDaDamageScore(4800 / 87400, false);
  assert.ok(Math.abs(trial4 - 4000) <= 2, `Expected ~4000 at 4th bar of Trial, got ${trial4}`);

  // First 10 bars of Adversity: 10 * 3600 = 36000 / 158000 -> 4*750 + 4*1000 + 2*1500 = 10000 pts
  const adv10 = egMod.computeDaDamageScore(36000 / 158000, true);
  assert.ok(Math.abs(adv10 - 10000) <= 2, `Expected ~10000 at 10th bar of Adversity, got ${adv10}`);

  const trialHalf = egMod.computeDaDamageScore(0.5, false);
  const advHalf = egMod.computeDaDamageScore(0.5, true);
  assert.ok(trialHalf > 0 && trialHalf < 60000);
  assert.ok(advHalf > 0 && advHalf < 60000);

  // Adversity star tier boundary: 27,500 -> 2★, 30,000 -> 3★
  const advPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_1");
  assert.ok(advPreset && advPreset.isAdversity, "Expected da_v34_next_1 Adversity preset");
  const advEnv = makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(advPreset), daOpsScore: 5000 });
  const hpAdv = advPreset.daRefHp || 641_600_000;

  // Binary search DPS whose daTotalScore lands cleanly inside [27000, 28500] and [30000, 32000]
  const findDpsForScore = (target) => {
    let lo = 10000;
    let hi = 12_000_000;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const e = egMod.estimateEndgamePerformance(mid, mid * 180, advEnv);
      if (e.daTotalScore < target) lo = mid;
      else hi = mid;
    }
    return hi;
  };
  const est275 = egMod.estimateEndgamePerformance(findDpsForScore(27500), findDpsForScore(27500) * 180, advEnv);
  assert.ok(est275.daTotalScore >= 27000 && est275.daTotalScore < 30000, `Expected ~27.5k, got ${est275.daTotalScore}`);
  assert.match(est275.daTierLabel, /2★/, `Expected 2★ for ${est275.daTotalScore}, got ${est275.daTierLabel}`);

  const est30k = egMod.estimateEndgamePerformance(findDpsForScore(30500), findDpsForScore(30500) * 180, advEnv);
  assert.ok(est30k.daTotalScore >= 30000 && est30k.daTotalScore < 45000, `Expected >=30k, got ${est30k.daTotalScore}`);
  assert.match(est30k.daTierLabel, /3★/, `Expected 3★ for ${est30k.daTotalScore}, got ${est30k.daTierLabel}`);
  assert.ok(hpAdv > 0);
});

test("Shiyu 5th Frontier official 1000+2x500 / 8000 split, Grade A = 16000, and Wave-1 Ice RES penalty", () => {
  // Verify exact score at full 5.0x multiplier (<= 60s)
  const sFast = egMod.computeShiyu5Score(55, 0.25);
  assert.equal(sFast.score, 50000, "Clearing in 55s must yield 50,000 points (10,000 * 5.0x)");
  assert.equal(sFast.timedOut, false);

  // Verify official 1000 + 2x500 Wave-1 / 8000 Boss split with 0 overhead at 80s (20s W1, 60s W2):
  // W1 [0..20s] all at 5.0x = 2000 * 5.0 = 10000
  // W2 [20..80s] (8000/60 pts/s): 40s*5.0 + 10s*4.2 + 10s*3.5 = 36933.33 -> total = 46933
  const s80 = egMod.computeShiyu5Score(80, 0.25, 0, 0);
  assert.ok(Math.abs(s80.score - 46933) <= 2, `Expected exact analytical Shiyu score ~46933, got ${s80.score}`);
  assert.equal(s80.timedOut, false);

  // Verify Grade A boundary at 16,000
  const r3 = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "shiyu_v34_p2_r3");
  assert.ok(r3, "Expected live Shiyu 3.4.2 5-3 preset shiyu_v34_p2_r3");
  const r3Env = makeBaseEnv(egMod.buildEnvPatchForEndgamePreset(r3));

  const iceEst = egMod.estimateEndgamePerformance(350_000, 350_000 * 180, r3Env, {
    carryElem: "Ice",
    hasGroupingAoE: false
  });
  const etherEst = egMod.estimateEndgamePerformance(350_000, 350_000 * 180, r3Env, {
    carryElem: "Ether",
    hasGroupingAoE: false
  });
  assert.ok(
    iceEst.shiyuClearSec > etherEst.shiyuClearSec,
    `Expected Ice carry (${iceEst.shiyuClearSec}s) slower than Ether carry (${etherEst.shiyuClearSec}s) on Ice-RES Wave-1 Miasma Thracian`
  );

  // Confirm Grade A ([16000, 25000)) and Grade B ([8000, 16000)) rating directly from 300s score
  const gradeAEst = egMod.estimateEndgamePerformance(40_000, 40_000 * 180, r3Env);
  assert.ok(gradeAEst.shiyuScore >= 16000 && gradeAEst.shiyuScore < 25000, `Expected Grade A band score at 40k DPS, got ${gradeAEst.shiyuScore}`);
  assert.match(gradeAEst.shiyuGradeLabel, /^A/, `Expected A grade at ${gradeAEst.shiyuScore}, got ${gradeAEst.shiyuGradeLabel}`);

  const gradeBEst = egMod.estimateEndgamePerformance(25_000, 25_000 * 180, r3Env);
  assert.ok(gradeBEst.shiyuScore >= 8000 && gradeBEst.shiyuScore < 16000, `Expected Grade B band score at 25k DPS, got ${gradeBEst.shiyuScore}`);
  assert.match(gradeBEst.shiyuGradeLabel, /^B/, `Expected B grade at ${gradeBEst.shiyuScore}, got ${gradeBEst.shiyuGradeLabel}`);
});

test("Multi-team solver: DA 3+1 Adversity reuse (target=30k, gold not double-charged) & Shiyu S-rank W-Engine lock", async () => {
  const baseEnv = makeBaseEnv();
  const roster = [
    "1091", "1221", "1411", "1311", "1031", "1171",
    "1201", "1451", "1421", "1391", "1371", "1211",
    "1011", "1151", "1181", "1281", "1361", "1381"
  ];

  // DA 3+1 with only 11 agents in pool would fail if Adversity were locked; with reuse enabled it succeeds!
  const smallRoster = roster.slice(0, 11);
  const da34 = await f1Mod.solveMultiTeamEndgame({
    bossIds: ["da_v34_next_t1", "da_v34_next_t2", "da_v34_next_t3", "da_v34_next_1"],
    baseEnv,
    ownedCharIds: smallRoster,
    options: {
      requireAllAA: false,
      topKPerRoom: 10,
      topSolutions: 1,
      enforceAdversityDisjoint: false
    }
  });
  assert.equal(da34.bosses[3].targetScore, 30000, "Adversity default targetScore must be 30,000");
  assert.ok(da34.solutions.length >= 1, "3+1 DA should succeed with 11 agents when Adversity reuses Trial builds");

  // Verify account gold does not double-charge reused agent CIDs
  const sol = da34.solutions[0];
  const trialGold = f1Mod.computeAccountGoldAcrossTeams(
    sol.rooms.slice(0, 3).map((r) => r.slots),
    CHAR_MAP,
    SC_WEPS,
    true
  );
  const fullGold = f1Mod.computeAccountGoldAcrossTeams(
    sol.rooms.map((r) => r.slots),
    CHAR_MAP,
    SC_WEPS,
    true
  );
  assert.equal(
    fullGold.totalGold,
    sol.accountTotalGold,
    "Solution accountTotalGold must match deduplicated computeAccountGoldAcrossTeams"
  );
  // Sum of individual rooms exceeds deduplicated gold when an agent is reused
  const trialCids = new Set(sol.rooms.slice(0, 3).flatMap((r) => r.cids));
  const reusedCount = sol.rooms[3].cids.filter((c) => trialCids.has(c)).length;
  if (reusedCount > 0) {
    assert.ok(
      fullGold.totalGold < trialGold.totalGold + sol.rooms[3].goldBreakdown.totalGold,
      "Reused Adversity agents must not be double-charged in account gold"
    );
  }

  // Shiyu 3.4.2 cross-room S-rank W-Engine lock: no S-rank W-Engine appears more than once across 3 rooms
  const shiyuRes = await f1Mod.solveMultiTeamEndgame({
    bossIds: ["shiyu_v34_p2_r1", "shiyu_v34_p2_r2", "shiyu_v34_p2_r3"],
    baseEnv,
    ownedCharIds: roster,
    options: {
      requireAllAA: false,
      topKPerRoom: 12,
      topSolutions: 1,
      enforceUniqueWeapons: true
    }
  });
  assert.ok(shiyuRes.solutions.length >= 1, "Shiyu 3.4.2 solver must return a solution");
  const sWepCounts = new Map();
  for (const r of shiyuRes.solutions[0].rooms) {
    for (const s of r.slots) {
      const w = SC_WEPS[s.wid];
      if (w?.r === "S") {
        sWepCounts.set(s.wid, (sWepCounts.get(s.wid) || 0) + 1);
      }
    }
  }
  for (const [wid, cnt] of sWepCounts.entries()) {
    assert.equal(cnt, 1, `S-rank W-Engine ${wid} should appear at most once across Shiyu rooms, got ${cnt}`);
  }
  assert.equal(shiyuRes.solutions[0].weaponConflicts || 0, 0, "Expected 0 weapon conflicts on Shiyu 3.4.2");
});

test("DB_SKILL_BY_AVATAR coverage, Lv.12 MV accuracy, 60f switch CD, ceiling monotonicity & .blk override", () => {
  // All SC_CHARS have DB skill entries
  const charIds = SC_CHARS.map((c) => c.id);
  const covered = charIds.filter((id) => (dbReg.DB_SKILL_BY_AVATAR[id] || []).length > 0);
  assert.equal(covered.length, charIds.length, `Expected all ${charIds.length} SC_CHARS covered in DB_SKILL_BY_AVATAR`);

  // Verify Anby EX & Miyabi Ult exact Lv.12 MVs
  const anbyEx = dbReg.DB_SKILL_BY_AVATAR["1011"].find((e) => e.id === 1011007);
  const miyUlt = dbReg.DB_SKILL_BY_AVATAR["1091"].find((e) => e.id === 1091018);
  assert.ok(anbyEx && miyUlt);
  assert.equal(dbReg.evalDbSkillAtLevel(anbyEx, 12).mv, 1166);
  assert.equal(dbReg.evalDbSkillAtLevel(miyUlt, 12).mv, 4776.1);
  assert.equal(dbReg.evalDbSkillAtLevel(miyUlt, 12).decibelGen, 0);

  // 60f switch cooldown enforcement & QA / Chain / Parry bypass
  const cdMap = { "1091": 120 };
  const blocked = asmMod.canSwitchToAgentAtFrame({ cid: "1091", frame: 90, trigger: "normal", switchCdUntilFrame: cdMap });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.waitFrames, 30);
  const qaBypass = asmMod.canSwitchToAgentAtFrame({ cid: "1091", frame: 90, trigger: "quick_assist", switchCdUntilFrame: cdMap });
  assert.equal(qaBypass.allowed, true);
  assert.equal(qaBypass.bypassedCd, true);
  const chainBypass = asmMod.canSwitchToAgentAtFrame({ cid: "1091", frame: 90, trigger: "chain", switchCdUntilFrame: cdMap });
  assert.equal(chainBypass.allowed, true);
  assert.equal(chainBypass.bypassedCd, true);

  // Ceiling >= P90 >= P50 >= P20 monotonicity & cliff warning on Nicole short buff
  const slots = [makeDefaultSlot("1091"), makeDefaultSlot("1311"), makeDefaultSlot("1031")];
  const daPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t1");
  const env = makeBaseEnv(egMod.buildEnvPatchForEndgamePreset(daPreset));
  const sim = simMod.simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  asmMod.clearBlkActionFrameDumps();
  const resCal = asmMod.evaluateTheoreticalCeilingAndSensitivity(sim, env);
  assert.equal(resCal.frameSource, "calibrated_60fps");
  const tc = resCal.theoreticalCeiling;
  const { p90, p50, p20, cliffWarnings } = resCal.executionSensitivity;
  assert.ok(tc.ceilingDps >= p90.dps && p90.dps >= p50.dps && p50.dps >= p20.dps, "DPS must be monotonic");
  assert.ok(tc.ceilingDaScore >= p90.daScore && p90.daScore >= p50.daScore && p50.daScore >= p20.daScore, "DA score must be monotonic");
  assert.ok(cliffWarnings.some((w) => w.code === "short_buff_clip"), "Expected short_buff_clip warning for Nicole");

  // Register .blk frame override -> switches frameSource to "blk_exact"
  const registered = asmMod.registerBlkActionFrameDump([
    {
      actionId: "1091_ult_exact",
      label: "Miyabi Ult Exact",
      cat: "ult",
      skillDmgIds: [1091018],
      totalFrames: 138,
      firstSwapFrame: 108,
      firstDodgeCancelFrame: 96,
      firstComboFrame: 108,
      hitFrames: [32, 64, 96],
      frameHaltTotal: 9,
      timerFreezeFrames: 102,
      invulnRanges: [[0, 138]],
      frameSource: "blk_exact"
    }
  ]);
  assert.equal(registered, 1);
  const resBlk = asmMod.evaluateTheoreticalCeilingAndSensitivity(sim, env);
  assert.equal(resBlk.frameSource, "blk_exact");
  assert.equal(resBlk.theoreticalCeiling.frameSource, "blk_exact");
  asmMod.clearBlkActionFrameDumps();
});

test("CorruptiveBarrier (Purple Shield) 0-score absorption, full 5k Ops Score & S52 cross-team calibration", () => {
  const girtablu = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t3");
  const girReborn = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_1");
  const yeShiyuan = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t2");
  assert.ok(girtablu && girReborn && yeShiyuan, "S52 presets must exist");
  assert.ok(!girtablu.mechanicsNote.includes("弱电/火抗冰"), "mechanicsNote must not carry outdated beta text");

  const runDa = (preset, spec, stageId, bangbooId) => {
    const env = makeBaseEnv({
      ...egMod.buildEnvPatchForEndgamePreset(preset, stageId),
      stageBuffs: deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none),
      bangbooId,
      daOpsScore: 5000
    });
    const slots = spec.map(([cid, m, wid, ref, fourPc, twoPc]) => {
      const s = makeDefaultSlot(cid);
      s.m = m;
      s.wid = wid;
      s.ref = ref;
      if (fourPc) s.fourPc = fourPc;
      if (twoPc) s.twoPc = twoPc;
      return s;
    });
    const sim = simMod.simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    return egMod.estimateEndgamePerformance(sim.teamActualDps, sim.da3MinTotal, env, egMod.buildEndgameSquadMeta(sim));
  };

  const runBestDa = (preset, spec, bangbooId) => {
    let best = null;
    for (const sid of preset.allowedStageIds || [preset.stageId]) {
      const est = runDa(preset, spec, sid, bangbooId);
      if (!best || est.daTotalScore > best.est.daTotalScore) best = { sid, est };
    }
    return best;
  };

  const claretEst = runDa(
    girtablu,
    [["1611", 0, "14161", 1, "荆棘", "河豚"], ["1211", 1, "14121", 1, "月光", "河豚"], ["1141", 1, "13005", 5, "摇摆", "山王"]],
    "da_342_pierce",
    "b_snap"
  );
  const kafkaYanagiEst = runBestDa(
    girtablu,
    [["1651", 0, "14165", 1], ["1221", 0, "14122", 1], ["1411", 0, "14141", 1]],
    "b_plugboo"
  ).est;
  const kafkaVivRemSurge = runDa(
    girtablu,
    [["1651", 0, "14165", 1], ["1331", 0, "14133", 1], ["1581", 0, "14158", 1]],
    "da_342_surge",
    "b_ariel"
  );
  const kafkaVivRemRuin = runDa(
    girtablu,
    [["1651", 0, "14165", 1], ["1331", 0, "14133", 1], ["1581", 0, "14158", 1]],
    "da_342_ruinveil",
    "b_ariel"
  );
  const miyYanYuz = runBestDa(girtablu, [["1091", 0, "14109", 1], ["1221", 0, "14122", 1], ["1411", 0, "14141", 1]], "b_gulliver").est;
  const miyNanYuz = runBestDa(girtablu, [["1091", 0, "14109", 1], ["1511", 0, "14151", 1], ["1411", 0, "14141", 1]], "b_sharkboo").est;
  const miyAstNic = runBestDa(girtablu, [["1091", 0, "14109", 1], ["1311", 0, "14131", 1], ["1031", 6, "13103", 5]], "b_resonaboo").est;

  assert.equal(claretEst.daOpsScore, 5000, "2+ Defensive Assist teams must pick up full 5,000 Ops Score via slam + Chain Parries");
  assert.ok(claretEst.purpleShieldAbsorbedPct > 0.08, `Expected >8% Purple Shield absorption, got ${claretEst.purpleShieldAbsorbedPct}`);
  assert.ok(claretEst.purpleShieldBrokenCount < 2, `Expected 0-Anomaly Claret team to fail breaking both shields, got ${claretEst.purpleShieldBrokenCount}`);
  assert.ok(claretEst.daTotalScore < 20000, `Expected off-element 0-Anomaly Claret team < 20,000 even with 5k ops, got ${claretEst.daTotalScore}`);
  assert.equal(claretEst.daTierLabel, "2★");
  assert.equal(claretEst.daTierClass, "info");

  assert.ok(kafkaYanagiEst.daTotalScore > 38000, `Expected Kafka+Yanagi+Yuzuha > 38,000 on Girtablu 3.0, got ${kafkaYanagiEst.daTotalScore}`);
  assert.ok(kafkaYanagiEst.daTotalScore - claretEst.daTotalScore > 18000, `Expected >18,000 gap over Claret 0-Anomaly team`);
  assert.equal(kafkaYanagiEst.daTierLabel, "3★");
  assert.equal(kafkaYanagiEst.daTierClass, "ok");

  assert.ok(kafkaVivRemSurge.daTotalScore >= 45000 && kafkaVivRemSurge.daTotalScore <= 61000, `Expected 0+1 Kafka+Vivian+Remielle in 45k-61k, got ${kafkaVivRemSurge.daTotalScore}`);
  assert.ok(kafkaVivRemSurge.daTotalScore > kafkaVivRemRuin.daTotalScore, `Triple Anomaly must prefer da_342_surge (${kafkaVivRemSurge.daTotalScore}) over da_342_ruinveil (${kafkaVivRemRuin.daTotalScore})`);
  assert.ok(miyYanYuz.daTotalScore > miyAstNic.daTotalScore, `Miyabi+Yanagi+Yuzuha (${miyYanYuz.daTotalScore}) must beat Miyabi+Astra+Nicole (${miyAstNic.daTotalScore}) on Girtablu 3.0`);
  assert.ok(miyNanYuz.daTotalScore > miyAstNic.daTotalScore, `Miyabi+Nangong+Yuzuha (${miyNanYuz.daTotalScore}) must beat Miyabi+Astra+Nicole (${miyAstNic.daTotalScore}) on Girtablu 3.0`);

  // S52 Adversity GirReborn (da_v34_next_1): synced P1 shield + Maim/Dazzle buffs
  const advSun = runBestDa(girReborn, [["1601", 0, "14160", 1, "星碑"], ["1621", 0, "14162", 1, "赤翼"], ["1661", 0, "14166", 1, "雪兔"]], "b_sleepwalker").est;
  const advKaf = runBestDa(girReborn, [["1651", 0, "14165", 1], ["1331", 0, "14133", 1], ["1581", 0, "14158", 1]], "b_ariel").est;
  const advYsg = runBestDa(girReborn, [["1431", 0, "14143", 1], ["1481", 0, "14148", 1], ["1491", 0, "14149", 1]], "b_belion").est;
  assert.ok(advSun.daTotalScore >= 24000, `Expected Sunbringer+Roxy+Robin >= 24k on GirReborn, got ${advSun.daTotalScore}`);
  assert.ok(advKaf.daTotalScore >= 24000, `Expected Kafka+Vivian+Remielle >= 24k on GirReborn, got ${advKaf.daTotalScore}`);
  assert.ok(advSun.daTotalScore - advYsg.daTotalScore > 10000 && advKaf.daTotalScore - advYsg.daTotalScore > 10000, `Expected GirReborn shill teams to beat off-role YSG (${advYsg.daTotalScore}) by >10k`);

  // S52 Trial 2 Ye Shiyuan (da_v34_next_t2): Stun +50% CRIT DMG lets Attack/Rupture beat Armorer
  const ysYsg = runBestDa(yeShiyuan, [["1431", 0, "14143", 1], ["1481", 0, "14148", 1], ["1491", 0, "14149", 1]], "b_belion").est;
  const ysSun = runBestDa(yeShiyuan, [["1601", 0, "14160", 1, "星碑"], ["1621", 0, "14162", 1, "赤翼"], ["1661", 0, "14166", 1, "雪兔"]], "b_sleepwalker").est;
  assert.ok(ysYsg.daTotalScore > ysSun.daTotalScore, `Expected Ye Shunguang (${ysYsg.daTotalScore}) > Sunbringer (${ysSun.daTotalScore}) on Ye Shiyuan`);
});

test("DA star and Shiyu grade badges contain only bare star/grade labels and color classes", () => {
  const validDaLabels = new Set(["0★", "1★", "2★", "3★"]);
  const validShiyuLabels = new Set(["C", "B", "A", "S", "S+"]);
  const trialPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_t2");
  const advPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "da_v34_next_1");
  const shiyuPreset = egMod.ENDGAME_BOSS_PRESETS.find((b) => b.id === "shiyu_v34_p2_r1");

  for (const preset of [trialPreset, advPreset]) {
    const env = makeBaseEnv({ ...egMod.buildEnvPatchForEndgamePreset(preset), daOpsScore: 0 });
    for (const totalDmg of [0, 8_000_000, 30_000_000, 60_000_000, 100_000_000, 160_000_000]) {
      const est = egMod.estimateEndgamePerformance(totalDmg / 180, totalDmg, env);
      assert.ok(validDaLabels.has(est.daTierLabel), `Unexpected DA label "${est.daTierLabel}" for score ${est.daTotalScore}`);
      assert.ok(["ok", "info", "warn"].includes(est.daTierClass));
    }
  }

  const sEnv = makeBaseEnv(egMod.buildEnvPatchForEndgamePreset(shiyuPreset));
  for (const dps of [0, 10_000, 25_000, 50_000, 90_000, 160_000, 300_000]) {
    const est = egMod.estimateEndgamePerformance(dps, dps * 180, sEnv);
    assert.ok(validShiyuLabels.has(est.shiyuGradeLabel), `Unexpected Shiyu label "${est.shiyuGradeLabel}" for score ${est.shiyuScore}`);
    assert.ok(["ok", "info", "warn"].includes(est.shiyuGradeClass));
  }
});

