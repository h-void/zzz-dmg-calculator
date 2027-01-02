import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const constMod = await importRepoModule("src/engine/constants.ts");
const formMod = await importRepoModule("src/engine/formulas.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const subMod = await importRepoModule("src/engine/substatOptimizer.ts");
const discEvalMod = await importRepoModule("src/engine/discEvaluator.ts");
const settMod = await importRepoModule("src/engine/settlements.ts");
const dilMod = await importRepoModule("src/engine/dilutionEngine.ts");
const gmMod = await importRepoModule("src/engine/goldMatrix.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_WEPS, STAGE_BUFFS, PRESET_TEAMS, deepClone } = store;
const { simulateTeamV2 } = simMod;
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
    elemResMap: overrides.elemResMap ? deepClone(overrides.elemResMap) : makeDefaultElemResMap(),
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
    ...overrides
  };
}

function lockSlotBuild(slot, { d4 = "CR", d5 = "ELEM", d6 = "ATK%", sub = { CR: 10, CD: 10, "ATK%": 8 } } = {}) {
  slot.discAuto = false;
  slot.subAuto = false;
  slot.d4 = d4;
  slot.d5 = d5;
  slot.d6 = d6;
  slot.sub = { ...sub };
  return slot;
}

test("Regular Disorder uses underlay Virtual Agent snapshot & underlay element RES (Miyabi + Burnice + Lucy)", () => {
  const slots = [makeDefaultSlot("1091"), makeDefaultSlot("1171"), makeDefaultSlot("1151")];
  lockSlotBuild(slots[0], { d4: "CR", d5: "ELEM", d6: "ATK%" });
  lockSlotBuild(slots[1], { d4: "AP", d5: "ELEM", d6: "AM", sub: { AP: 12, "ATK%": 12, PEN: 4 } });
  lockSlotBuild(slots[2], { d4: "ATK%", d5: "ATK%", d6: "ER", sub: { "ATK%": 14, CR: 7, CD: 7 } });

  const base = simulateTeamV2(deepClone(slots), makeBaseEnv(), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const fireRes = simulateTeamV2(
    deepClone(slots),
    makeBaseEnv({ elemResMap: { ...makeDefaultElemResMap(), Fire: 0.20 } }),
    CHAR_MAP,
    SC_WEPS,
    { skipSoloBaseline: true }
  );
  const iceRes = simulateTeamV2(
    deepClone(slots),
    makeBaseEnv({ elemResMap: { ...makeDefaultElemResMap(), Ice: 0.20 } }),
    CHAR_MAP,
    SC_WEPS,
    { skipSoloBaseline: true }
  );

  const d0 = base.slotResults[0].bd.subParts?.disorder || 0;
  const dFire = fireRes.slotResults[0].bd.subParts?.disorder || 0;
  const dIce = iceRes.slotResults[0].bd.subParts?.disorder || 0;
  assert.ok(d0 > 0, "Miyabi disorder damage must be positive");

  const fireRatio = dFire / d0;
  const iceRatio = dIce / d0;
  // Burnice's Burn underlay is Fire: +20% Fire RES must drop Miyabi's Disorder strongly (~0.80x),
  // whereas +20% Ice RES should affect it far less than +20% Fire RES (reversing the pre-fix bug!).
  assert.ok(
    fireRatio < 0.88,
    `Expected +20% Fire RES to reduce Burn-underlay Disorder significantly (<0.88), got ${fireRatio.toFixed(4)}`
  );
  assert.ok(
    fireRatio < iceRatio - 0.05,
    `Expected Fire RES impact (${fireRatio.toFixed(4)}) to exceed Ice RES impact (${iceRatio.toFixed(4)})`
  );
});

test("Miasma Shield same-phase DEF × DMG-reduction covariance identity (formulas + simulator)", () => {
  assert.equal(
    typeof formMod.calcMiasmaJointDefDmgMult,
    "function",
    "formulas.ts must export calcMiasmaJointDefDmgMult"
  );

  const dDn = formMod.calcDefMult({ enemyDef: 953, defBonusPct: 0 });
  const dUp = formMod.calcDefMult({ enemyDef: 953, defBonusPct: 0.80 });

  for (const [u, r] of [
    [0.0, 0.25],
    [1.0, 0.25],
    [0.48, 0.25],
    [0.25, 0.60],
    [0.50, 0.60]
  ]) {
    const expected = u * dUp * (1.0 - r) + (1.0 - u) * dDn;
    const actual = formMod.calcMiasmaJointDefDmgMult(dDn, dUp, u, r);
    assert.ok(
      Math.abs(actual - expected) < 1e-12,
      `calcMiasmaJointDefDmgMult mismatch at u=${u}, r=${r}: got ${actual}, expected ${expected}`
    );
    if (u > 0 && u < 1) {
      const splitProduct = (u * dUp + (1.0 - u) * dDn) * (1.0 - u * r);
      assert.ok(actual > splitProduct, `Joint phase product must exceed split product due to positive covariance`);
    }
  }

  // End-to-end check on non-Rupture solo carry with locked discs/subs & fixed stunShare
  const carry = lockSlotBuild(makeDefaultSlot("1191"), { d4: "CD", d5: "ELEM", d6: "ATK%" });
  const cleanEnv = makeBaseEnv({
    bangbooId: "none",
    includeBangbooDmg: false,
    stunPhysicsMode: "manual",
    stunShare: 0.5,
    miasmaUptime: 0,
    miasmaDefBonus: 0.80,
    miasmaDmgRed: 0.60
  });
  const miasmaEnv = { ...deepClone(cleanEnv), miasmaUptime: 0.50 };

  const simClean = simulateTeamV2([deepClone(carry), null, null], cleanEnv, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const simMiasma = simulateTeamV2([deepClone(carry), null, null], miasmaEnv, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });

  const srClean = simClean.slotResults[0];
  const srMiasma = simMiasma.slotResults[0];
  const penRatio = srClean.bd.totalPen || 0;
  const defShred = srClean.bd.shred || 0;
  const penFlat = srClean.st?.pen_flat || 0;
  const dCleanExact = formMod.calcDefMult({ enemyDef: 953, defShred, penRatio, penFlat, defBonusPct: 0 });
  const dUpExact = formMod.calcDefMult({ enemyDef: 953, defShred, penRatio, penFlat, defBonusPct: 0.80 });
  const expectedRatio = formMod.calcMiasmaJointDefDmgMult(dCleanExact, dUpExact, 0.50, 0.60) / dCleanExact;
  const splitBugRatio = ((0.50 * dUpExact + 0.50 * dCleanExact) * 0.70) / dCleanExact;
  const actualRatio = srMiasma.rawDmg / srClean.rawDmg;

  assert.ok(
    Math.abs(actualRatio - expectedRatio) < 0.015,
    `Non-Rupture Miasma ratio (${actualRatio.toFixed(4)}) must match same-phase joint (${expectedRatio.toFixed(4)}), not split bug (${splitBugRatio.toFixed(4)})`
  );

  // Rupture carry ignores +80% DEF and only takes universal (1 - u*r) = 0.70
  const rupCarry = lockSlotBuild(makeDefaultSlot("1371"), {
    d4: "CD",
    d5: "ELEM",
    d6: "HP%",
    sub: { CR: 10, CD: 10, "HP%": 8 }
  });
  const rupClean = simulateTeamV2([deepClone(rupCarry), null, null], cleanEnv, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const rupMiasma = simulateTeamV2([deepClone(rupCarry), null, null], miasmaEnv, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const rupRatio = rupMiasma.slotResults[0].rawDmg / rupClean.slotResults[0].rawDmg;
  assert.ok(
    Math.abs(rupRatio - 0.70) < 0.015,
    `Rupture Miasma ratio must equal 1 - u*r = 0.70, got ${rupRatio.toFixed(4)}`
  );
});

test("Ju Fufu (1391) Potential Lv.6 Chain +10% applies as independent Final DMG (not additive dmg_chain)", () => {
  // Isolate Chain +10%: fix stunShare, turn AA off (disables AA +20% stun_mult),
  // set 100% chain share (ult=0 disables +25% ult), saturate additive DMG% (+300%)
  const carry = lockSlotBuild(makeDefaultSlot("1321"), { d4: "CD", d5: "ELEM", d6: "ATK%" });
  carry.customSharesEnabled = true;
  carry.customShares = { basic: 0, ex: 0, chain: 1.0, ult: 0 };
  carry.slotExtra.dmg = 300;

  const fufu = lockSlotBuild(makeDefaultSlot("1391"), { d4: "CR", d5: "ATK%", d6: "ATK%" });
  fufu.aaMode = "off";

  const baseEnv = makeBaseEnv({
    bangbooId: "none",
    includeBangbooDmg: false,
    stunPhysicsMode: "manual",
    stunShare: 0.5
  });

  const simOff = simulateTeamV2([deepClone(carry), deepClone(fufu), null], { ...baseEnv, potAwakening: false }, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const simOn = simulateTeamV2([deepClone(carry), deepClone(fufu), null], { ...baseEnv, potAwakening: true }, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });

  const teammateGain = simOn.slotResults[0].rawDmg / simOff.slotResults[0].rawDmg - 1;
  // Additive +10% on ~4.6x DMG zone would only yield ~+2.1%; independent Final DMG yields ~+10.0%
  assert.ok(
    teammateGain >= 0.085 && teammateGain <= 0.115,
    `Expected Ju Fufu Pot Chain +10% teammate Final DMG gain ~+10%, got +${(teammateGain * 100).toFixed(2)}%`
  );

  // Also verify Ju Fufu self-buff branch (simulator.ts:1244)
  const soloFufu = lockSlotBuild(makeDefaultSlot("1391"), { d4: "CR", d5: "ATK%", d6: "ATK%" });
  soloFufu.aaMode = "off";
  soloFufu.customSharesEnabled = true;
  soloFufu.customShares = { basic: 0, ex: 0, chain: 1.0, ult: 0 };
  soloFufu.slotExtra.dmg = 300;

  const soloOff = simulateTeamV2([deepClone(soloFufu), null, null], { ...baseEnv, potAwakening: false }, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const soloOn = simulateTeamV2([deepClone(soloFufu), null, null], { ...baseEnv, potAwakening: true }, CHAR_MAP, SC_WEPS, {
    skipSoloBaseline: true
  });
  const selfGain = soloOn.slotResults[0].rawDmg / soloOff.slotResults[0].rawDmg - 1;
  assert.ok(
    selfGain >= 0.085 && selfGain <= 0.115,
    `Expected Ju Fufu Pot Chain +10% self Final DMG gain ~+10%, got +${(selfGain * 100).toFixed(2)}%`
  );
});

test("Remielle (1581) M1 +50% RES Ignore applies strictly to Luminize (no +0.275 leak onto direct DMG)", () => {
  const rem = CHAR_MAP["1581"];
  assert.ok(rem, "Remielle (1581) must exist in CHAR_MAP");
  assert.equal(
    Number(rem.m_stages?.[0]?.res_ign || 0),
    0,
    `Remielle M1 defaults.ts res_ign must be 0 (not 0.275), got ${rem.m_stages?.[0]?.res_ign}`
  );

  const sM0 = lockSlotBuild(makeDefaultSlot("1581", 0), { d4: "AP", d5: "PEN", d6: "AM", sub: { AP: 12, "ATK%": 12, PEN: 4 } });
  const sM1 = lockSlotBuild(makeDefaultSlot("1581", 1), { d4: "AP", d5: "PEN", d6: "AM", sub: { AP: 12, "ATK%": 12, PEN: 4 } });
  const env = makeBaseEnv({ bangbooId: "none" });
  const sim0 = simulateTeamV2([sM0, null, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const sim1 = simulateTeamV2([sM1, null, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });

  assert.ok(
    Math.abs(sim1.slotResults[0].bd.resM - sim0.slotResults[0].bd.resM) < 1e-6,
    `Remielle direct-channel resM should not jump from M0 (${sim0.slotResults[0].bd.resM}) to M1 (${sim1.slotResults[0].bd.resM})`
  );
});

test("Velina (1561) buildup RES shred is 7%/14% and Kafka (1651) ER->AM is AA-gated floor step", () => {
  // Velina 7% base / 14% with AA
  const velOff = lockSlotBuild(makeDefaultSlot("1561"), { d4: "AP", d5: "ELEM", d6: "ER", sub: { AP: 12, "ATK%": 12, PEN: 4 } });
  velOff.aaMode = "off";
  const velOn = deepClone(velOff);
  velOn.aaMode = "on";
  const viv = lockSlotBuild(makeDefaultSlot("1331"), { d4: "AP", d5: "ELEM", d6: "AM", sub: { AP: 12, "ATK%": 12, PEN: 4 } });
  const env = makeBaseEnv({ bangbooId: "none" });

  const simVelOff = simulateTeamV2([deepClone(viv), velOff, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const simVelOn = simulateTeamV2([deepClone(viv), velOn, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const shredOff = simVelOff.slotResults[0].tb.buildup_res_shred || 0;
  const shredOn = simVelOn.slotResults[0].tb.buildup_res_shred || 0;
  assert.ok(Math.abs(shredOff - 0.07) < 1e-4, `Expected Velina AA-off buildup_res_shred=0.07, got ${shredOff}`);
  assert.ok(Math.abs(shredOn - 0.14) < 1e-4, `Expected Velina AA-on buildup_res_shred=0.14, got ${shredOn}`);

  // Kafka ER -> AM: AA-gated, Math.floor((init_er - 1.2) / 0.12) * 10, independent of coreLv
  const kafBase = lockSlotBuild(makeDefaultSlot("1651"), {
    d4: "AP",
    d5: "PEN",
    d6: "ER",
    sub: { AP: 12, "ATK%": 12, PEN: 4 }
  });
  kafBase.twoPc = "摇摆"; // +20% ER so init_er > 1.2 clearly
  const kafAaOff = { ...deepClone(kafBase), aaMode: "off", coreLv: 6 };
  const kafAaOnLv6 = { ...deepClone(kafBase), aaMode: "on", coreLv: 6 };
  const kafAaOnLv0 = { ...deepClone(kafBase), aaMode: "on", coreLv: 0 };

  const sOff = simulateTeamV2([kafAaOff, null, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true }).slotResults[0];
  const sOn6 = simulateTeamV2([kafAaOnLv6, null, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true }).slotResults[0];
  const sOn0 = simulateTeamV2([kafAaOnLv0, null, null], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true }).slotResults[0];

  const initEr = sOn6.st.init_er;
  const expectedBonus = Math.min(140, Math.floor((initEr - 1.2 + 1e-9) / 0.12) * 10);
  const actualBonus6 = sOn6.bd.combat_am - sOff.bd.combat_am;
  const actualBonus0 = sOn0.bd.combat_am - sOff.bd.combat_am;

  assert.ok(expectedBonus > 0, `Test setup must have Kafka init_er > 1.32, got ${initEr}`);
  assert.ok(
    Math.abs(actualBonus6 - expectedBonus) < 1e-4,
    `Kafka AA-on ER->AM bonus at coreLv=6 must equal floor step ${expectedBonus}, got ${actualBonus6}`
  );
  assert.ok(
    Math.abs(actualBonus0 - expectedBonus) < 1e-4,
    `Kafka AA-on ER->AM bonus must NOT scale down with coreLv=0 (expected ${expectedBonus}, got ${actualBonus0})`
  );
});

test("Dilution engine Disc-5 showdown includes HP% for HP-scaling supports (Lucia) and DEF% for Ben", () => {
  const slotsLucia = [makeDefaultSlot("1371"), makeDefaultSlot("1391"), makeDefaultSlot("1451")];
  const env = makeBaseEnv();
  const simLucia = simulateTeamV2(deepClone(slotsLucia), env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const dilLucia = dilMod.analyzeTeamDilution(deepClone(slotsLucia), env, simLucia, 2, CHAR_MAP, SC_WEPS);
  const luciaCands = dilLucia.disc5.items.map((x) => x.main);

  assert.ok(luciaCands.includes("HP%"), `Lucia Disc-5 candidates must include HP%, got ${JSON.stringify(luciaCands)}`);
  assert.equal(dilLucia.disc5.bestMain, "HP%", `Lucia Disc-5 bestMain should be HP%, got ${dilLucia.disc5.bestMain}`);

  const slotsBen = [makeDefaultSlot("1321"), makeDefaultSlot("1101"), makeDefaultSlot("1121")];
  const simBen = simulateTeamV2(deepClone(slotsBen), env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const dilBen = dilMod.analyzeTeamDilution(deepClone(slotsBen), env, simBen, 2, CHAR_MAP, SC_WEPS);
  const benCands = dilBen.disc5.items.map((x) => x.main);
  assert.ok(benCands.includes("DEF%"), `Ben (1121) Disc-5 candidates must include DEF%, got ${JSON.stringify(benCands)}`);
});

test("CORE_BUFF_SCALE cross-module consistency (formulas.ts & settlements.ts)", () => {
  assert.equal(typeof formMod.resolveCoreBuffScale, "function", "formulas.ts must export resolveCoreBuffScale");
  for (let lv = 0; lv <= 6; lv++) {
    assert.equal(
      formMod.resolveCoreBuffScale(lv),
      constMod.CORE_BUFF_SCALE[lv],
      `resolveCoreBuffScale(${lv}) must match CORE_BUFF_SCALE[${lv}]`
    );
  }
  assert.equal(formMod.resolveCoreBuffScale(-2), constMod.CORE_BUFF_SCALE[0]);
  assert.equal(formMod.resolveCoreBuffScale(99), constMod.CORE_BUFF_SCALE[6]);

  // Yanagi squad Disorder MV bonus at coreLv=0 must use 0.52 (1.30), NOT stale 0.45 (1.125)
  const yanagiLv0Bonus = settMod.calcYanagiSquadDisorderMvBonus([
    { ch: CHAR_MAP["1221"], cfg: { coreLv: 0 }, uptime: 1.0 }
  ]);
  assert.ok(
    Math.abs(yanagiLv0Bonus - 2.5 * constMod.CORE_BUFF_SCALE[0]) < 1e-9,
    `Yanagi coreLv=0 Disorder bonus must use CORE_BUFF_SCALE[0]=0.52 (1.30), got ${yanagiLv0Bonus}`
  );
});

test("Gold matrix includes 1+0 and 2+0 carry breakpoints and preserves determinism", () => {
  const slots = [makeDefaultSlot("1091"), makeDefaultSlot("1221"), makeDefaultSlot("1311")];
  const env = makeBaseEnv();
  const gm = gmMod.computeGoldMatrix(deepClone(slots), env, CHAR_MAP, SC_WEPS);
  assert.ok(gm, "computeGoldMatrix must return a result");
  const rowShorts = gm.rows.map((r) => r.shortLabel);
  assert.ok(rowShorts.includes("1+0"), `GoldMatrix carry rows must include 1+0, got ${JSON.stringify(rowShorts)}`);
  assert.ok(rowShorts.includes("2+0"), `GoldMatrix carry rows must include 2+0, got ${JSON.stringify(rowShorts)}`);

  // Determinism check across 5 diverse presets
  for (const p of PRESET_TEAMS.slice(0, 5)) {
    const pSlots = [0, 1, 2].map((i) => {
      const sp = p.slots?.[i];
      return sp ? makeDefaultSlot(sp[0], sp[1], sp[2], sp[3], sp[4]) : null;
    });
    const pEnv = makeBaseEnv({ bangbooId: p.bangboo || "b_snap" });
    const r1 = simulateTeamV2(deepClone(pSlots), deepClone(pEnv), CHAR_MAP, SC_WEPS);
    const r2 = simulateTeamV2(deepClone(pSlots), deepClone(pEnv), CHAR_MAP, SC_WEPS);
    assert.equal(r1.teamActualDps, r2.teamActualDps, `Non-deterministic teamActualDps on preset ${p.id}`);
    assert.equal(r1.teamDpr, r2.teamDpr, `Non-deterministic teamDpr on preset ${p.id}`);
    assert.equal(r1.cycleSec, r2.cycleSec, `Non-deterministic cycleSec on preset ${p.id}`);
  }
});

test("Oracle vs CompiledSlotKernel parity (<1e-6) across +100% RES, Robin Big Cylinder, Miyabi coreLv<6, Anton PEN & Anomaly defIgnExtra", () => {
  const res100Map = Object.fromEntries(Object.keys(makeDefaultElemResMap()).map((k) => [k, 1.0]));
  const scenarios = [
    {
      name: "Remielle M2 + Vivian + Burnice @ +100% RES",
      slots: [makeDefaultSlot("1581", 2), makeDefaultSlot("1331"), makeDefaultSlot("1171")],
      env: makeBaseEnv({ enemyRes: 1.0, elemResMap: res100Map }),
      targetIdx: 0,
      sub: { AP: 10, "ATK%": 10, CR: 8 }
    },
    {
      name: "Jane M2 + Alice + Velina M1 @ +100% RES",
      slots: [makeDefaultSlot("1261", 2), makeDefaultSlot("1401"), makeDefaultSlot("1561", 1)],
      env: makeBaseEnv({ enemyRes: 1.0, elemResMap: res100Map }),
      targetIdx: 0,
      sub: { AP: 12, "ATK%": 10, PEN: 6 }
    },
    {
      name: "Robin + Big Cylinder (13112) dynamic HP->DEF_flat",
      slots: [{ ...makeDefaultSlot("1661"), wid: "13112", ref: 5 }, makeDefaultSlot("1601"), makeDefaultSlot("1621")],
      env: makeBaseEnv({ miasmaUptime: 0.48, miasmaDefBonus: 0.80, miasmaDmgRed: 0.25 }),
      targetIdx: 0,
      sub: { "HP%": 18, HP_FLAT: 4, CD: 6 }
    },
    {
      name: "Miyabi coreLv=3 @ +100% RES (no coreScale on CR->Buildup, resMult>=0.05)",
      slots: [{ ...makeDefaultSlot("1091"), coreLv: 3 }, makeDefaultSlot("1171"), makeDefaultSlot("1311")],
      env: makeBaseEnv({ enemyRes: 1.0, elemResMap: res100Map }),
      targetIdx: 0,
      sub: { CR: 10, CD: 10, "ATK%": 8 }
    },
    {
      name: "Anton + Grace + Rina teammate Shock DEF invariance to Flat PEN",
      slots: [makeDefaultSlot("1111"), makeDefaultSlot("1181"), makeDefaultSlot("1211")],
      env: makeBaseEnv(),
      targetIdx: 0,
      sub: { CR: 8, CD: 10, PEN: 10 }
    },
    {
      name: "Yanagi cross-wep 14146 pure Anomaly DEF mult excludes direct-only def_ign_bu",
      slots: [{ ...makeDefaultSlot("1221"), wid: "14146", allowCrossWep: true }, makeDefaultSlot("1331"), null],
      env: makeBaseEnv({ enemyDef: 1588 }),
      targetIdx: 0,
      sub: { AP: 14, "ATK%": 14 }
    }
  ];

  for (const sc of scenarios) {
    const sim = simulateTeamV2(deepClone(sc.slots), deepClone(sc.env), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const sr = sim.slotResults[sc.targetIdx];
    const cfg = sc.slots[sr.slotIdx];
    const selfCtx = {
      idx: sc.targetIdx, slotIdx: sr.slotIdx, ch: sr.ch, w: sr.w, m: sr.m, ref: sr.ref,
      fourPc: sr.fourPc, twoPc: sr.twoPc, uptime: sr.uptime, aa: sr.aa, cfg, sheet: sr.st
    };
    const vec = new Int32Array(10);
    for (const [k, v] of Object.entries(sc.sub)) {
      const idx = subMod.SUB_KEY_INDEX[k];
      if (idx !== undefined) vec[idx] = v;
    }
    for (const [tbArg, smCtx] of [[sr.tb, null], [simMod.emptyTeamBuffs(), selfCtx]]) {
      const { kernel } = simMod.buildCompiledSlotKernel(
        sr.ch, sr.m, sr.w, sr.ref, sr.fourPc, sr.twoPc, sr.st.d4, sr.st.d5, sr.st.d6,
        sr.aa.active, tbArg, sc.env, sim.ctx, cfg, sc.targetIdx, smCtx
      );
      const oracle = simMod.evalSlotDamage(
        sr.ch, sr.m, sr.w, sr.ref, sr.fourPc, sr.twoPc, sr.st.d4, sr.st.d5, sr.st.d6,
        sc.sub, sr.aa.active, tbArg, sc.env, sim.ctx, cfg, sc.targetIdx, smCtx
      ).rawDmg;
      const fast = subMod.evalCompiledKernelVec(kernel, vec);
      const relErr = Math.abs(fast - oracle) / Math.max(1e-6, Math.abs(oracle));
      assert.ok(
        relErr < 1e-6,
        `${sc.name} kernel drift ${(relErr * 100).toFixed(4)}% (oracle=${oracle.toFixed(2)}, fast=${fast.toFixed(2)})`
      );
    }
  }
});

test("DB-verified W-Engine passives (14125 R1..R5 20%->32% & B-rank 12001/12006/12016 exact R1..R5)", () => {
  const qy = CHAR_MAP["1251"];
  const w14125R1 = simMod.getWeaponEffects(qy, { ...SC_WEPS["14125"], sv: 0 }, 1, {});
  const w14125R5 = simMod.getWeaponEffects(qy, { ...SC_WEPS["14125"], sv: 0 }, 5, {});
  assert.ok(Math.abs(w14125R1.t_dmg - 0.20) < 1e-6, `14125 R1 t_dmg expected 0.20, got ${w14125R1.t_dmg}`);
  assert.ok(Math.abs(w14125R5.t_dmg - 0.32) < 1e-6, `14125 R5 t_dmg expected 0.32, got ${w14125R5.t_dmg}`);
  assert.ok(Math.abs(w14125R5.c_imp_pct - 0.42) < 1e-6, `14125 R5 c_imp_pct expected 0.42, got ${w14125R5.c_imp_pct}`);

  const atkCh = CHAR_MAP["1041"];
  const w12001R1 = simMod.getWeaponEffects(atkCh, { ...SC_WEPS["12001"], sv: 0 }, 1, {});
  const w12001R5 = simMod.getWeaponEffects(atkCh, { ...SC_WEPS["12001"], sv: 0 }, 5, {});
  assert.ok(Math.abs(w12001R1.dmg_basic - 0.12) < 1e-6, `12001 R1 dmg_basic expected 0.12, got ${w12001R1.dmg_basic}`);
  assert.ok(Math.abs(w12001R5.dmg_basic - 0.20) < 1e-6, `12001 R5 dmg_basic expected 0.20, got ${w12001R5.dmg_basic}`);

  const armCh = CHAR_MAP["1601"];
  const w12016R1 = simMod.getWeaponEffects(armCh, { ...SC_WEPS["12016"], sv: 0 }, 1, {});
  const w12016R5 = simMod.getWeaponEffects(armCh, { ...SC_WEPS["12016"], sv: 0 }, 5, {});
  assert.ok(Math.abs(w12016R1.dmg_basic - 0.18) < 1e-6, `12016 R1 dmg_basic expected 0.18, got ${w12016R1.dmg_basic}`);
  assert.ok(Math.abs(w12016R5.dmg_basic - 0.30) < 1e-6, `12016 R5 dmg_basic expected 0.30, got ${w12016R5.dmg_basic}`);
});

test("discEvaluator honors non-default SlotConfig (Lv/Core/Skill) & Robin HP threshold (>16k HP) without returning null teamUtilFn", () => {
  const env = makeBaseEnv();
  // 1) Non-default agentLv=50, coreLv=2, skillLv=8 on Yixuan
  const pcsY = simMod.buildDefaultSixPieces(CHAR_MAP["1371"], "云岿", "啄木", "CD", "ELEM", "HP%", { CR: 8, CD: 8, "HP%": 8 });
  const sY0 = { ...makeDefaultSlot("1371"), agentLv: 50, wepLv: 50, coreLv: 2, skillLv: 8, buildMode: "pieces", discAuto: false, subAuto: false, pieces: pcsY };
  const sY1 = { ...makeDefaultSlot("1391"), agentLv: 50, coreLv: 2 };
  const sY2 = { ...makeDefaultSlot("1451"), agentLv: 50, coreLv: 2 };
  const simY0 = simulateTeamV2([deepClone(sY0), deepClone(sY1), deepClone(sY2)], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const candY = deepClone(pcsY[0]);
  candY.level = 15;
  candY.subs.CR = (candY.subs.CR || 0) + 1;
  const modSY0 = deepClone(sY0);
  modSY0.pieces[0] = deepClone(candY);
  const simY1 = simulateTeamV2([modSY0, deepClone(sY1), deepClone(sY2)], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const trueDeltaY = simY1.teamActualDps / simY0.teamActualDps - 1;
  const evY = discEvalMod.evaluateDiscRollupEV(candY, [deepClone(sY0), deepClone(sY1), deepClone(sY2)], 0, env);
  assert.ok(
    Math.abs(evY.expectedDeltaPct - trueDeltaY) < 0.001,
    `discEvaluator Lv50/Core2 mismatch: eval=${(evY.expectedDeltaPct * 100).toFixed(3)}% vs true=${(trueDeltaY * 100).toFixed(3)}%`
  );

  // 2) Robin (1661) HP% buff utility (>16,000 HP threshold must NOT be dropped by zero-anchored vProbe!)
  const pcsR = simMod.buildDefaultSixPieces(CHAR_MAP["1661"], "雪兔", "云岿", "HP%", "HP%", "HP%", { "HP%": 2, CR: 2, CD: 2 });
  const rSlots = [makeDefaultSlot("1601"), makeDefaultSlot("1611"), { ...makeDefaultSlot("1661"), buildMode: "pieces", discAuto: false, subAuto: false, pieces: pcsR }];
  const simR0 = simulateTeamV2(deepClone(rSlots), env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const candR = deepClone(pcsR[0]);
  candR.level = 15;
  candR.subs["HP%"] = (candR.subs["HP%"] || 0) + 2;
  const modRSlots = deepClone(rSlots);
  modRSlots[2].pieces[0] = deepClone(candR);
  const simR1 = simulateTeamV2(modRSlots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const trueDeltaR = simR1.teamActualDps / simR0.teamActualDps - 1;
  const evR = discEvalMod.evaluateDiscRollupEV(candR, deepClone(rSlots), 2, env);
  assert.ok(
    Math.abs(evR.expectedDeltaPct - trueDeltaR) < 0.0025,
    `discEvaluator Robin +2 HP% mismatch: eval=${(evR.expectedDeltaPct * 100).toFixed(3)}% vs true=${(trueDeltaR * 100).toFixed(3)}%`
  );
});

test("rankWeaponsForSlot preserves timelineCoupled in fastMode screening & dilutionEngine honors bossRoomMods Miasma", () => {
  // 1) Coupled weapon ladder consistency on Hugo + Lighter + Lycaon (>12 Attack weapons)
  const hugoSlots = [makeDefaultSlot("1291"), makeDefaultSlot("1161"), makeDefaultSlot("1141")];
  const tlEnv = makeBaseEnv({ timelineCoupled: true });
  const active = hugoSlots.map((s, i) => ({ slotIdx: i, ch: CHAR_MAP[s.cid], m: s.m, w: SC_WEPS[s.wid], ref: s.ref, cfg: s }));
  tlEnv.timelineBlocks = swapMod.generateSmartTimeline(active, tlEnv.swapConfig, tlEnv);
  tlEnv.timelineCids = active.map((a) => a.ch.id);
  const ladder = simMod.rankWeaponsForSlot(hugoSlots, 0, tlEnv, CHAR_MAP, SC_WEPS);
  assert.ok(ladder.length > 15, "Attack weapon ladder must have >15 candidates");
  const rank15 = ladder[14];
  const exact15 = simulateTeamV2(
    hugoSlots.map((s, i) => (i === 0 ? { ...s, wid: rank15.wid, ref: rank15.ref } : s)),
    tlEnv,
    CHAR_MAP,
    SC_WEPS,
    { skipSoloBaseline: true }
  );
  const relGap = Math.abs(rank15.teamDps - exact15.teamDps) / Math.max(1, exact15.teamDps);
  assert.ok(relGap < 0.015, `Coupled rankWeaponsForSlot #15 fast vs exact gap too large: ${(relGap * 100).toFixed(2)}%`);

  // 2) dilutionEngine pen24BreakEvenDmgBonus reflects env.bossRoomMods Miasma
  const evSlots = [makeDefaultSlot("1321"), makeDefaultSlot("1311"), makeDefaultSlot("1481")];
  const cleanEnv = makeBaseEnv();
  const miasmaRoomEnv = makeBaseEnv({
    bossRoomMods: { miasmaUptime: 0.65, miasmaDefBonus: 0.80, miasmaDmgRed: 0.25 }
  });
  const simClean = simulateTeamV2(deepClone(evSlots), cleanEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const simMias = simulateTeamV2(deepClone(evSlots), miasmaRoomEnv, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
  const dilClean = dilMod.analyzeTeamDilution(deepClone(evSlots), cleanEnv, simClean, 0, CHAR_MAP, SC_WEPS);
  const dilMias = dilMod.analyzeTeamDilution(deepClone(evSlots), miasmaRoomEnv, simMias, 0, CHAR_MAP, SC_WEPS);
  assert.ok(
    dilMias.pen24BreakEvenDmgBonus !== null &&
      dilClean.pen24BreakEvenDmgBonus !== null &&
      dilMias.pen24BreakEvenDmgBonus < dilClean.pen24BreakEvenDmgBonus - 0.05,
    `bossRoomMods Miasma (+80% DEF) must lower pen24BreakEvenDmgBonus (clean=${dilClean.pen24BreakEvenDmgBonus}, miasma=${dilMias.pen24BreakEvenDmgBonus})`
  );
});

