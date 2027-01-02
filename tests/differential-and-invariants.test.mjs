import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const subMod = await importRepoModule("src/engine/substatOptimizer.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_CHARS, SC_WEPS, STAGE_BUFFS, PRESET_TEAMS, DISC_SETS, deepClone } = store;
const {
  simulateTeamV2,
  evalSlotDamage,
  buildCompiledSlotKernel,
  optimizeTeamDiscsGlobal,
  optimizeWeaponForSlot,
  emptyTeamBuffs,
  buildDefaultSixPieces
} = simMod;
const { evalCompiledKernelVec, SUB_KEY_ORDER } = subMod;
const { makeDefaultSlot, makeDefaultElemResMap } = appMod;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBaseEnv(overrides = {}) {
  const stageId = overrides.stageId || "none";
  return {
    metricMode: "dps",
    bangbooId: overrides.bangbooId ?? "b_snap",
    includeBangbooDmg: overrides.includeBangbooDmg ?? true,
    swapMode: "standard",
    swapConfig: swapMod.makeDefaultSwapConfig("standard"),
    timelineCoupled: false,
    timelineAnalysis: null,
    timelineCids: [],
    stageId,
    stageBuffs: deepClone(STAGE_BUFFS[stageId] || STAGE_BUFFS.none),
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
    rollBudget: overrides.rollBudget ?? 28,
    subRollCap: overrides.subRollCap ?? 18,
    potAwakening: true,
    er2pcCountsInit: true,
    ...overrides
  };
}

function makeRandomSub(rng, budget = 28) {
  const vec = new Int32Array(10);
  const sub = {};
  let rem = budget;
  for (let k = 0; k < 5 && rem > 0; k++) {
    const idx = Math.floor(rng() * 10);
    const add = k === 4 ? rem : Math.floor(rng() * Math.min(rem, 12));
    if (add > 0) {
      vec[idx] += add;
      rem -= add;
    }
  }
  for (let i = 0; i < 10; i++) {
    if (vec[i] > 0) sub[SUB_KEY_ORDER[i]] = vec[i];
  }
  return { vec, sub };
}

test("All-65-agent Oracle (evalSlotDamage) vs CompiledSlotKernel differential parity (< 1e-6) across solo & synergy squads", () => {
  const rng = mulberry32(20270102);
  const stdEnv = makeBaseEnv();
  const res100Map = Object.fromEntries(Object.keys(makeDefaultElemResMap()).map((k) => [k, 1.0]));
  const specialEnvs = [
    { name: "std", env: stdEnv },
    { name: "miasma_partial", env: makeBaseEnv({ miasmaUptime: 0.48, miasmaDefBonus: 0.80, miasmaDmgRed: 0.25 }) },
    { name: "corruptive_cdsub", env: makeBaseEnv({ bossRoomMods: { critDmgSub: 1.0, critDmgSubUptime: 0.72, anomDmgTakenMult: 1.2 } }) },
    { name: "res_100", env: makeBaseEnv({ enemyRes: 1.0, elemResMap: res100Map }) },
    { name: "zero_def", env: makeBaseEnv({ enemyDef: 0 }) }
  ];

  let checks = 0;
  const assertParity = (label, slots, env, sampleCount = 3) => {
    const sim = simulateTeamV2(deepClone(slots), deepClone(env), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    for (let i = 0; i < sim.slotResults.length; i++) {
      const sr = sim.slotResults[i];
      const cfg = slots[sr.slotIdx];
      const d4 = sr.st.d4 || "CR";
      const d5 = sr.st.d5 || "ELEM";
      const d6 = sr.st.d6 || "ATK%";
      const selfCtx = {
        idx: i, slotIdx: sr.slotIdx, ch: sr.ch, w: sr.w, m: sr.m, ref: sr.ref,
        fourPc: sr.fourPc, twoPc: sr.twoPc, uptime: sr.uptime, aa: sr.aa, cfg, sheet: sr.st
      };
      for (const [modeLabel, tbArg, smCtx] of [
        ["nullSelf", sr.tb, null],
        ["liveSelf", emptyTeamBuffs(), selfCtx]
      ]) {
        const { kernel } = buildCompiledSlotKernel(
          sr.ch, sr.m, sr.w, sr.ref, sr.fourPc, sr.twoPc, d4, d5, d6,
          sr.aa.active, tbArg, env, sim.ctx, cfg, i, smCtx
        );
        for (let t = 0; t < sampleCount; t++) {
          const { vec, sub } = t === 0 ? { vec: new Int32Array(10), sub: {} } : makeRandomSub(rng, 28);
          const oracle = evalSlotDamage(
            sr.ch, sr.m, sr.w, sr.ref, sr.fourPc, sr.twoPc, d4, d5, d6,
            sub, sr.aa.active, tbArg, env, sim.ctx, cfg, i, smCtx
          ).rawDmg;
          const fast = evalCompiledKernelVec(kernel, vec);
          checks++;
          assert.ok(Number.isFinite(oracle) && Number.isFinite(fast), `${label} [${sr.ch.id}] non-finite`);
          const relErr = Math.abs(fast - oracle) / Math.max(1e-6, Math.abs(oracle));
          assert.ok(
            relErr < 1e-6,
            `Kernel drift ${(relErr * 100).toFixed(5)}% on ${label} [${sr.ch.id} ${sr.ch.n}, ${modeLabel}]: oracle=${oracle.toFixed(4)} fast=${fast.toFixed(4)} sub=${JSON.stringify(sub)}`
          );
        }
      }
    }
  };

  // 1. Exhaustive sweep over ALL 65 agents solo
  assert.equal(SC_CHARS.length, 65, "Roster must contain all 65 agents");
  for (const ch of SC_CHARS) {
    assertParity(`solo:${ch.id}`, [makeDefaultSlot(ch.id), null, null], stdEnv, 3);
  }

  // 2. Synergy squads exercising every special combat mechanic across boss envs
  const synergySquads = [
    { tag: "Miyabi(core3)+Burnice+Astra", slots: [{ ...makeDefaultSlot("1091"), coreLv: 3 }, makeDefaultSlot("1171"), makeDefaultSlot("1311")] },
    { tag: "Yanagi(TW)+Vivian+Yuzuha", slots: [{ ...makeDefaultSlot("1221"), wid: "14122" }, makeDefaultSlot("1331"), makeDefaultSlot("1411")] },
    { tag: "JaneM2+Alice+VelinaM1", slots: [makeDefaultSlot("1261", 2), makeDefaultSlot("1401"), makeDefaultSlot("1561", 1)] },
    { tag: "RemielleM2+Vivian+Burnice", slots: [makeDefaultSlot("1581", 2), makeDefaultSlot("1331"), makeDefaultSlot("1171")] },
    { tag: "Sunbringer(Thorn+BM)+Claret+Robin(BC)", slots: [{ ...makeDefaultSlot("1601", 6), fourPc: "荆棘", wid: "13021", ref: 5 }, makeDefaultSlot("1611", 6), { ...makeDefaultSlot("1661"), wid: "13112", ref: 5 }] },
    { tag: "Anton+Grace+Rina", slots: [makeDefaultSlot("1111"), makeDefaultSlot("1181"), makeDefaultSlot("1211")] },
    { tag: "Seed+Orphie+JuFufu(KOTS)", slots: [makeDefaultSlot("1461"), makeDefaultSlot("1301"), { ...makeDefaultSlot("1391"), fourPc: "山大王" }] },
    { tag: "Yixuan+JuFufu+LuciaM2", slots: [makeDefaultSlot("1371"), makeDefaultSlot("1391"), makeDefaultSlot("1451", 2)] },
    { tag: "HugoM2+Lycaon+Lighter", slots: [makeDefaultSlot("1291", 2), makeDefaultSlot("1141"), makeDefaultSlot("1161")] },
    { tag: "Evelyn+Dialyn+Astra", slots: [makeDefaultSlot("1321"), makeDefaultSlot("1481"), makeDefaultSlot("1311")] },
    { tag: "Severian+Roxy(RW)+Norma", slots: [makeDefaultSlot("1631"), { ...makeDefaultSlot("1621"), fourPc: "赤翼" }, makeDefaultSlot("1571")] },
    { tag: "Nicole+ZhuYuan+Qingyi", slots: [makeDefaultSlot("1241"), makeDefaultSlot("1251"), makeDefaultSlot("1031")] }
  ];

  for (const sq of synergySquads) {
    for (const ev of specialEnvs) {
      assertParity(`${sq.tag}@${ev.name}`, sq.slots, ev.env, 2);
    }
  }
  assert.ok(checks >= 1000, `Expected >= 1000 differential checks, ran ${checks}`);
});

test("Fixed-point convergence across all 35 presets & global/weapon optimizer monotonicity + idempotency", () => {
  // 1. All 35 presets: locking solved discs & substats reproduces converged simulateTeamV2 bit-consistently (< 0.01%)
  for (const p of PRESET_TEAMS) {
    const slots = [0, 1, 2].map((i) => (p.slots?.[i] ? makeDefaultSlot(...p.slots[i]) : null));
    const env = makeBaseEnv({ bangbooId: p.bangboo || "b_snap" });
    const r1 = simulateTeamV2(deepClone(slots), deepClone(env), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    assert.ok(Number.isFinite(r1.teamActualDps) && r1.teamActualDps > 0, `Preset ${p.id} invalid DPS`);

    const locked = slots.map((s, idx) => {
      if (!s) return null;
      const sr = r1.slotResults.find((x) => x.slotIdx === idx);
      return {
        ...deepClone(s),
        discAuto: false,
        subAuto: false,
        d4: sr.st.d4,
        d5: sr.st.d5,
        d6: sr.st.d6,
        sub: deepClone(sr.bestSub)
      };
    });
    const rLocked = simulateTeamV2(locked, deepClone(env), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const relDiff = Math.abs(rLocked.teamActualDps - r1.teamActualDps) / Math.max(1, r1.teamActualDps);
    assert.ok(
      relDiff < 1e-4,
      `Fixed-point lock drift on preset ${p.id}: ${(relDiff * 100).toFixed(4)}% (${r1.teamActualDps.toFixed(1)} vs ${rLocked.teamActualDps.toFixed(1)})`
    );
  }

  // 2. optimizeTeamDiscsGlobal (discs-only & disc+weapon) + optimizeWeaponForSlot monotonicity & idempotency
  const samplePresets = [
    PRESET_TEAMS[0], // Armorer flagship
    PRESET_TEAMS.find((p) => p.slots?.some((s) => s?.[0] === "1091")) || PRESET_TEAMS[1] // Anomaly flagship
  ];

  for (const p of samplePresets) {
    const slots = [0, 1, 2].map((i) => (p.slots?.[i] ? makeDefaultSlot(...p.slots[i]) : null));
    const env = makeBaseEnv({ bangbooId: p.bangboo || "b_snap" });

    // 2a. Disc-only global opt: non-decreasing & idempotent
    const optD1 = optimizeTeamDiscsGlobal(deepClone(slots), deepClone(env), CHAR_MAP, SC_WEPS, DISC_SETS, {
      includeWeapons: false
    });
    assert.ok(
      optD1.afterMetric >= optD1.beforeMetric * 0.9999,
      `optimizeTeamDiscsGlobal(disc) regressed on ${p.id}: ${optD1.beforeMetric} -> ${optD1.afterMetric}`
    );
    const optD2 = optimizeTeamDiscsGlobal(deepClone(optD1.optimizedSlots), deepClone(env), CHAR_MAP, SC_WEPS, DISC_SETS, {
      includeWeapons: false
    });
    assert.equal(optD2.alreadyOptimal, true, `optimizeTeamDiscsGlobal(disc) not idempotent on ${p.id}`);

    // 2b. Single-slot weapon optimizer: non-decreasing
    const wOpt = optimizeWeaponForSlot(deepClone(slots), 0, deepClone(env), CHAR_MAP, SC_WEPS, { onlyFourStar: false });
    assert.ok(
      wOpt.afterMetric >= wOpt.beforeMetric * 0.9999,
      `optimizeWeaponForSlot regressed on ${p.id}: ${wOpt.beforeMetric} -> ${wOpt.afterMetric}`
    );
  }

  // 2c. Joint weapon+disc global opt monotonicity & idempotency on flagship squad
  {
    const p = samplePresets[0];
    const slots = [0, 1, 2].map((i) => (p.slots?.[i] ? makeDefaultSlot(...p.slots[i]) : null));
    const env = makeBaseEnv({ bangbooId: p.bangboo || "b_snap" });
    const optW1 = optimizeTeamDiscsGlobal(deepClone(slots), deepClone(env), CHAR_MAP, SC_WEPS, DISC_SETS, {
      includeWeapons: true
    });
    assert.ok(
      optW1.afterMetric >= optW1.beforeMetric * 0.9999,
      `optimizeTeamDiscsGlobal(wep+disc) regressed on ${p.id}: ${optW1.beforeMetric} -> ${optW1.afterMetric}`
    );
    const optW2 = optimizeTeamDiscsGlobal(deepClone(optW1.optimizedSlots), deepClone(env), CHAR_MAP, SC_WEPS, DISC_SETS, {
      includeWeapons: true
    });
    assert.equal(optW2.alreadyOptimal, true, `optimizeTeamDiscsGlobal(wep+disc) not idempotent on ${p.id}`);
  }
});

test("Universal invariants: Rupture DEF/PEN invariance, zero aura/weapon double-counting, and boundary finiteness", () => {
  // 1. Rupture strict DEF / PEN / DEF-shred / Miasma-+80%-DEF (dmgRed=0) invariance
  for (const rupCid of ["1371", "1051", "1471", "1531", "1441"]) {
    const baseSlot = {
      ...makeDefaultSlot(rupCid),
      discAuto: false,
      subAuto: false,
      d4: "CD",
      d5: "ELEM",
      d6: "HP%",
      sub: { CR: 10, CD: 10, "HP%": 8 }
    };
    const noBb = { bangbooId: "none", includeBangbooDmg: false };
    const rDef0 = simulateTeamV2([deepClone(baseSlot), null, null], makeBaseEnv({ ...noBb, enemyDef: 0 }), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const rDef3k = simulateTeamV2([deepClone(baseSlot), null, null], makeBaseEnv({ ...noBb, enemyDef: 3000 }), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const rPenShred = simulateTeamV2(
      [{ ...deepClone(baseSlot), slotExtra: { pen: 50, def_shred: 50 } }, null, null],
      makeBaseEnv({ ...noBb, enemyDef: 953 }),
      CHAR_MAP,
      SC_WEPS,
      { skipSoloBaseline: true }
    );
    const rMiasmaDefOnly = simulateTeamV2(
      [deepClone(baseSlot), null, null],
      makeBaseEnv({ ...noBb, enemyDef: 953, miasmaUptime: 1.0, miasmaDefBonus: 0.80, miasmaDmgRed: 0 }),
      CHAR_MAP,
      SC_WEPS,
      { skipSoloBaseline: true }
    );
    const baseDps = rDef0.teamActualDps;
    for (const [label, r] of [
      ["enemyDef=3000", rDef3k],
      ["+50% PEN/+50% shred", rPenShred],
      ["Miasma +80% DEF (dmgRed=0)", rMiasmaDefOnly]
    ]) {
      assert.ok(
        Math.abs(r.teamActualDps - baseDps) < 1e-6,
        `Rupture ${rupCid} violated DEF invariance under ${label}: base=${baseDps} got=${r.teamActualDps}`
      );
    }
  }

  // 2. Zero double-counting of SQUAD_AURA_4PC_SETS (duplicate 月光 / 摇摆 / 山大王)
  {
    const env = makeBaseEnv({ bangbooId: "none", includeBangbooDmg: false });
    const carry = { ...makeDefaultSlot("1321"), discAuto: false, subAuto: false, d4: "CD", d5: "ELEM", d6: "ATK%", sub: { CR: 10, CD: 10, "ATK%": 8 } };
    const sup1 = { ...makeDefaultSlot("1311"), fourPc: "月光", twoPc: "摇摆", discAuto: false, subAuto: false, d4: "ATK%", d5: "ATK%", d6: "ER", sub: { "ATK%": 12 } };
    const sup2Dup = { ...makeDefaultSlot("1031"), fourPc: "月光", twoPc: "摇摆", discAuto: false, subAuto: false, d4: "ATK%", d5: "ATK%", d6: "ER", sub: { "ATK%": 12 } };
    const sup2Clean = { ...sup2Dup, fourPc: "无" };
    const rDup = simulateTeamV2([deepClone(carry), deepClone(sup1), deepClone(sup2Dup)], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const rClean = simulateTeamV2([deepClone(carry), deepClone(sup1), deepClone(sup2Clean)], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    // Carry DMG bonus must NOT double-stack 月光 (+18% only once!)
    assert.ok(
      Math.abs(rDup.slotResults[0].tb.dmg - rClean.slotResults[0].tb.dmg) < 1e-6,
      `Duplicate 月光 4pc double-counted carry tb.dmg: dup=${rDup.slotResults[0].tb.dmg} vs single=${rClean.slotResults[0].tb.dmg}`
    );
    assert.ok(
      rDup.notes.some((n) => n.includes("套装撞车")),
      "Duplicate 月光 4pc must emit collision diagnostic note"
    );
  }

  // 3. Zero double-counting of SQUAD_UNIQUE_TEAM_WEPS (duplicate 14131 玲珑妆匣 on two Supports)
  {
    const env = makeBaseEnv({ bangbooId: "none", includeBangbooDmg: false });
    const carry = { ...makeDefaultSlot("1321"), discAuto: false, subAuto: false, d4: "CD", d5: "ELEM", d6: "ATK%", sub: { CR: 10, CD: 10, "ATK%": 8 } };
    const s1 = { ...makeDefaultSlot("1311", 0, "14131", 1), fourPc: "月光", twoPc: "摇摆", discAuto: false, subAuto: false, d4: "ATK%", d5: "ATK%", d6: "ER", sub: { "ATK%": 12 } };
    const s2Dup = { ...makeDefaultSlot("1031", 6, "14131", 1), fourPc: "摇摆", twoPc: "啄木", discAuto: false, subAuto: false, d4: "ATK%", d5: "ATK%", d6: "ER", sub: { "ATK%": 12 } };
    const rDupWep = simulateTeamV2([deepClone(carry), deepClone(s1), deepClone(s2Dup)], env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    assert.equal(
      Boolean(rDupWep.slotResults[2].st?.eff?.dupAuraSuppressed),
      true,
      "Second holder of duplicate squad-unique W-Engine 14131 must have dupAuraSuppressed=true"
    );
    assert.ok(
      rDupWep.notes.some((n) => n.includes("音擎撞车")),
      "Duplicate 14131 must emit W-Engine clash diagnostic note"
    );
  }

  // 4. Boundary & mode finiteness: empty, solo, duplicate agent, Lv.1/Core0/Skill1, 0 DEF, +100%/-100% RES, 0/45 rolls, pieces & panel
  {
    const emptyRes = simulateTeamV2([null, null, null], makeBaseEnv(), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    assert.equal(emptyRes.teamActualDps, 0);
    assert.equal(emptyRes.activeCount, 0);

    const dupRes = simulateTeamV2([makeDefaultSlot("1321"), makeDefaultSlot("1321"), null], makeBaseEnv(), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    assert.ok(Number.isFinite(dupRes.teamActualDps) && dupRes.teamActualDps > 0);
    assert.ok(dupRes.notes.some((n) => n.includes("重复角色")), "Duplicate agent must emit warning");

    const res100 = Object.fromEntries(Object.keys(makeDefaultElemResMap()).map((k) => [k, 1.0]));
    const resNeg100 = Object.fromEntries(Object.keys(makeDefaultElemResMap()).map((k) => [k, -1.0]));
    const edgeEnvs = [
      makeBaseEnv({ enemyDef: 0, enemyRes: 1.0, elemResMap: res100 }),
      makeBaseEnv({ enemyRes: -1.0, elemResMap: resNeg100 }),
      makeBaseEnv({ rollBudget: 0 }),
      makeBaseEnv({ rollBudget: 45, subRollCap: 36 }),
      makeBaseEnv({ miasmaUptime: 1.0, miasmaDefBonus: 0.80, miasmaDmgRed: 0.85 })
    ];
    for (const cid of ["1091", "1371", "1601", "1581", "1561", "1291", "1031"]) {
      for (const e of edgeEnvs) {
        const sl = {
          ...makeDefaultSlot(cid),
          agentLv: e.rollBudget === 0 ? 1 : 60,
          wepLv: e.rollBudget === 0 ? 1 : 60,
          coreLv: e.rollBudget === 0 ? 0 : 6,
          skillLv: e.rollBudget === 0 ? 1 : 12
        };
        const r = simulateTeamV2([sl, null, null], deepClone(e), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
        assert.ok(
          Number.isFinite(r.teamActualDps) && r.teamActualDps >= 0 && Number.isFinite(r.teamDpr),
          `Invalid DPS on boundary cid=${cid} enemyDef=${e.enemyDef} enemyRes=${e.enemyRes}`
        );
      }
    }

    // Pieces mode & Panel mode finiteness
    const piecesSlot = {
      ...makeDefaultSlot("1321"),
      buildMode: "pieces",
      pieces: buildDefaultSixPieces(CHAR_MAP["1321"], "啄木", "折枝", "CD", "ELEM", "ATK%", { CR: 10, CD: 10, "ATK%": 8 })
    };
    const panelSlot = {
      ...makeDefaultSlot("1321"),
      buildMode: "panel",
      panel: { hp: 11000, atk: 3100, def: 850, cr: 72, cd: 165, ap: 120, am: 95, penRatio: 24, penFlat: 18, elemBonus: 30, imp: 93, er: 1.2 }
    };
    const rPieces = simulateTeamV2([piecesSlot, makeDefaultSlot("1311"), null], makeBaseEnv(), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const rPanel = simulateTeamV2([panelSlot, makeDefaultSlot("1311"), null], makeBaseEnv(), CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    assert.ok(Number.isFinite(rPieces.teamActualDps) && rPieces.teamActualDps > 0, "pieces mode must produce finite positive DPS");
    assert.ok(Number.isFinite(rPanel.teamActualDps) && rPanel.teamActualDps > 0, "panel mode must produce finite positive DPS");
  }
});
