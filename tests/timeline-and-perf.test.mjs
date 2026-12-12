import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const blockMod = await importRepoModule("src/engine/blockInspector.ts");
const settMod = await importRepoModule("src/engine/settlements.ts");
const enkaParser = await importRepoModule("src/enka/parser.ts");
const enkaDemo = await importRepoModule("src/enka/demoShowcase.ts");
const workerMod = await importRepoModule("src/worker/calc.worker.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const { CHAR_MAP, SC_WEPS, BANGBOO_MAP, STAGE_BUFFS, deepClone } = store;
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
    ...overrides
  };
}

function makeSyntheticDiscPool(count, seedInit = 42) {
  const sets = ["折枝", "啄木", "极地", "河豚", "静听", "月光"];
  const mainsBySlot = {
    1: ["HP_FLAT"],
    2: ["ATK_FLAT"],
    3: ["DEF_FLAT"],
    4: ["CR", "CD", "ATK%"],
    5: ["ELEM", "PEN", "ATK%"],
    6: ["ATK%", "AM", "ER"]
  };
  const subKeys = ["CR", "CD", "ATK%", "ATK_FLAT", "AP", "PEN", "HP%", "DEF%"];
  let seed = seedInit;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pool = [];
  for (let i = 0; i < count; i++) {
    const slot = (i % 6) + 1;
    const set = sets[Math.floor(rand() * sets.length)];
    const mArr = mainsBySlot[slot];
    const main = mArr[Math.floor(rand() * mArr.length)];
    const subs = {};
    const picked = new Set();
    while (picked.size < 4) {
      const k = subKeys[Math.floor(rand() * subKeys.length)];
      if (k !== main) picked.add(k);
    }
    const keys = [...picked];
    for (const k of keys) subs[k] = 1;
    for (let r = 0; r < 5; r++) subs[keys[Math.floor(rand() * keys.length)]]++;
    pool.push({
      uid: `syn_${i}`,
      slot,
      set,
      main,
      elemType: main === "ELEM" ? "Ice" : undefined,
      level: 15,
      rarity: 4,
      mainScale: 1.0,
      subs
    });
  }
  return pool;
}

test("SwapTimeline prevents same-timestamp Disorder+Vortex dual proc and enforces 3.0s Vortex ICD", () => {
  const slots = [makeDefaultSlot("1651"), makeDefaultSlot("1331"), makeDefaultSlot("1561")];
  const env = makeBaseEnv({ bangbooId: "b_snap" });
  const activeMembers = slots.map((s, i) => ({
    slotIdx: i,
    ch: CHAR_MAP[s.cid],
    m: s.m,
    w: SC_WEPS[s.wid],
    ref: s.ref,
    slot: s,
    cfg: s
  }));
  const blocks = swapMod.generateSmartTimeline(activeMembers, env.swapConfig, env);
  const analysis = swapMod.analyzeTimeline(blocks, activeMembers, env, BANGBOO_MAP[env.bangbooId]);

  const unblockedDisorderTs = new Set(
    (analysis.disorderEvents || []).filter((e) => !e.icdBlocked).map((e) => Number(e.t).toFixed(3))
  );
  const vortexEvents = (analysis.vortexEvents || []).filter((e) => !e.icdBlocked);
  const sameTsDual = vortexEvents.filter((e) => unblockedDisorderTs.has(Number(e.t).toFixed(3)));

  assert.equal(
    sameTsDual.length,
    0,
    `Expected 0 same-timestamp Disorder+Vortex dual procs, found ${sameTsDual.length}`
  );

  const sortedVortexT = vortexEvents.map((e) => Number(e.t)).sort((a, b) => a - b);
  const icdSec = settMod.VORTEX_ICD_SEC ?? 3.0;
  for (let i = 1; i < sortedVortexT.length; i++) {
    const dt = sortedVortexT[i] - sortedVortexT[i - 1];
    assert.ok(
      dt >= icdSec - 1e-3,
      `Vortex ICD violated: events at t=${sortedVortexT[i - 1]}s and t=${sortedVortexT[i]}s (dt=${dt.toFixed(3)}s < ${icdSec}s)`
    );
  }
});

test("BlockInspector strictly conserves per-agent damage share (sum(pctOfAgent) === 100.0%)", () => {
  const testSquads = [
    {
      label: "ZhuYuan(Hormone)+Qingyi+Nicole",
      build: () => {
        const s0 = makeDefaultSlot("1241");
        s0.fourPc = "激素";
        return [s0, makeDefaultSlot("1251"), makeDefaultSlot("1031")];
      }
    },
    {
      label: "Miyabi+Yanagi+Astra",
      build: () => [makeDefaultSlot("1091"), makeDefaultSlot("1221"), makeDefaultSlot("1311")]
    },
    {
      label: "Sunbringer+Roxy+Robin",
      build: () => [makeDefaultSlot("1601"), makeDefaultSlot("1621"), makeDefaultSlot("1661")]
    }
  ];

  for (const sq of testSquads) {
    const slots = sq.build();
    const env = makeBaseEnv();
    const activeMembers = slots.map((s, i) => ({
      slotIdx: i,
      ch: CHAR_MAP[s.cid],
      m: s.m,
      w: SC_WEPS[s.wid],
      ref: s.ref,
      slot: s,
      cfg: s
    }));
    const blocks = swapMod.generateSmartTimeline(activeMembers, env.swapConfig, env);
    const analysis = swapMod.analyzeTimeline(blocks, activeMembers, env, BANGBOO_MAP[env.bangbooId]);
    env.timelineCoupled = true;
    env.timelineAnalysis = analysis;
    env.timelineCids = activeMembers.map((x) => x.ch.id);

    const sim = simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { skipSoloBaseline: true });
    const sumByCid = new Map();
    const countByCid = new Map();

    for (const blk of blocks) {
      const det = blockMod.evaluateTimelineBlockDetail(blk, sim, env, analysis);
      assert.ok(det && Number.isFinite(det.blockDmg) && det.blockDmg >= 0, `Invalid block detail on ${sq.label}`);
      sumByCid.set(blk.cid, (sumByCid.get(blk.cid) || 0) + det.pctOfAgent);
      countByCid.set(blk.cid, (countByCid.get(blk.cid) || 0) + 1);
    }

    for (const [cid, totalPct] of sumByCid.entries()) {
      if ((countByCid.get(cid) || 0) > 0) {
        assert.ok(
          Math.abs(totalPct - 1.0) <= 0.0005,
          `${sq.label} agent ${cid} block conservation failed: sum(pctOfAgent) = ${(totalPct * 100).toFixed(3)}% (expected 100.00% ± 0.05%)`
        );
      }
    }
  }
});

test("G1 Performance Gate: optimizeSlotFromDiscPool handles 120 random S-rank discs in < 2.0s & preserves demo quality", () => {
  const env = makeBaseEnv();
  const miyabiSlots = [makeDefaultSlot("1091"), makeDefaultSlot("1221"), makeDefaultSlot("1311")];

  // 1) 120 random S-rank discs hard performance gate (< 2000ms; previously hung >60s!)
  const pool120 = makeSyntheticDiscPool(120, 42);
  const t0 = performance.now();
  const res120 = workerMod.optimizeSlotFromDiscPool({
    slots: deepClone(miyabiSlots),
    targetSlotIdx: 0,
    discPool: pool120,
    excludeEquippedByOthers: false,
    env: deepClone(env)
  });
  const elapsed120 = performance.now() - t0;

  assert.ok(
    elapsed120 < 2000,
    `G1 performance gate failed: 120-disc pool took ${elapsed120.toFixed(1)} ms (limit < 2000 ms)`
  );
  assert.equal(res120.bestPieces.length, 6, "Must return 6 discs");
  assert.equal(new Set(res120.bestPieces.map((p) => p.uid)).size, 6, "Selected 6 discs must have distinct UIDs");
  assert.ok(Number.isFinite(res120.afterTeamDps) && res120.afterTeamDps > 0, "afterTeamDps must be finite positive");

  // 2) Demo 36-disc pool sanity & non-regression
  const demoParsed = enkaParser.parseEnkaShowcasePayload(
    deepClone(enkaDemo.DEMO_ENKA_PAYLOAD),
    enkaDemo.DEMO_ENKA_UID
  );
  const tDemo = performance.now();
  const resDemo = workerMod.optimizeSlotFromDiscPool({
    slots: deepClone(miyabiSlots),
    targetSlotIdx: 0,
    discPool: deepClone(demoParsed.discs),
    excludeEquippedByOthers: false,
    env: deepClone(env)
  });
  const elapsedDemo = performance.now() - tDemo;
  assert.ok(elapsedDemo < 1500, `Demo 36-disc pool took ${elapsedDemo.toFixed(1)} ms (expected < 1500 ms)`);
  assert.equal(resDemo.bestPieces.length, 6);
  assert.ok(Number.isFinite(resDemo.afterTeamDps) && resDemo.afterTeamDps > 0);
});

test("G1 Support Threshold Awareness: optimizeSlotFromDiscPool prioritizes Astra ATK% & Lucia HP% substats over self-CR/CD traps", () => {
  const env = makeBaseEnv();

  // Case A: Astra Yao (1311) in Miyabi + Astra + Nicole — needs ATK toward 3,429 cap for team ATK buff
  const astraSlots = [makeDefaultSlot("1091"), makeDefaultSlot("1311", 0, "13115", 5), makeDefaultSlot("1031")];
  // Use A-rank W-Engine (13115 Kaboom) and ER disc 6 so Astra is well below 3,429 ATK cap and substat ATK% directly boosts team buff
  const astraPool = [
    // Slots 1..3: identical set ("静听") & main stat, competing Self-DPS Trap (CR/CD) vs Team-Buff Optimal (ATK%/ATK_FLAT)
    ...[1, 2, 3].flatMap((slot) => {
      const main = slot === 1 ? "HP_FLAT" : slot === 2 ? "ATK_FLAT" : "DEF_FLAT";
      return [
        {
          uid: `astra_trap_${slot}`,
          slot,
          set: "静听",
          main,
          level: 15,
          rarity: 4,
          mainScale: 1.0,
          subs: { CR: 5, CD: 4, PEN: 1, AP: 0 }
        },
        {
          uid: `astra_buff_${slot}`,
          slot,
          set: "静听",
          main,
          level: 15,
          rarity: 4,
          mainScale: 1.0,
          subs: { "ATK%": 5, ATK_FLAT: 4, HP_FLAT: 1 }
        }
      ];
    }),
    // Slots 4..6: fixed 1 disc each so 4pc 静听 + 2pc 摇摆 is unique and only slots 1..3 substats vary
    { uid: "astra_s4", slot: 4, set: "静听", main: "ATK%", level: 15, rarity: 4, mainScale: 1.0, subs: { ATK_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "astra_s5", slot: 5, set: "摇摆", main: "ATK%", level: 15, rarity: 4, mainScale: 1.0, subs: { ATK_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "astra_s6", slot: 6, set: "摇摆", main: "ER", level: 15, rarity: 4, mainScale: 1.0, subs: { "ATK%": 1, CR: 1, CD: 1 } }
  ];

  const astraOpt = workerMod.optimizeSlotFromDiscPool({
    slots: deepClone(astraSlots),
    targetSlotIdx: 1,
    discPool: astraPool,
    excludeEquippedByOthers: false,
    env: deepClone(env)
  });
  const astraBuffPicks = astraOpt.bestPieces.filter((p) => String(p.uid).startsWith("astra_buff_")).length;
  assert.equal(
    astraBuffPicks,
    3,
    `Astra disc-pool optimizer must pick all 3 ATK% team-buff discs over CR/CD trap discs, picked ${astraBuffPicks}/3 (${astraOpt.bestPieces.map((p) => p.uid).join(", ")})`
  );

  // Case B: Lucia (1451) in Yixuan + Ju Fufu + Lucia — needs HP toward 24,000 cap for Sheer Force buff
  const luciaSlots = [makeDefaultSlot("1371"), makeDefaultSlot("1391"), makeDefaultSlot("1451", 0, "13115", 5)];
  const luciaPool = [
    ...[1, 2, 3].flatMap((slot) => {
      const main = slot === 1 ? "HP_FLAT" : slot === 2 ? "ATK_FLAT" : "DEF_FLAT";
      return [
        {
          uid: `lucia_trap_${slot}`,
          slot,
          set: "月光",
          main,
          level: 15,
          rarity: 4,
          mainScale: 1.0,
          subs: { CR: 5, CD: 4, "ATK%": 1 }
        },
        {
          uid: `lucia_buff_${slot}`,
          slot,
          set: "月光",
          main,
          level: 15,
          rarity: 4,
          mainScale: 1.0,
          subs: { "HP%": 5, HP_FLAT: 4, DEF_FLAT: 1 }
        }
      ];
    }),
    { uid: "lucia_s4", slot: 4, set: "月光", main: "HP%", level: 15, rarity: 4, mainScale: 1.0, subs: { HP_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "lucia_s5", slot: 5, set: "云岿", main: "HP%", level: 15, rarity: 4, mainScale: 1.0, subs: { HP_FLAT: 2, CR: 1, CD: 1 } },
    { uid: "lucia_s6", slot: 6, set: "云岿", main: "ER", level: 15, rarity: 4, mainScale: 1.0, subs: { "HP%": 1, CR: 1, CD: 1 } }
  ];

  const luciaOpt = workerMod.optimizeSlotFromDiscPool({
    slots: deepClone(luciaSlots),
    targetSlotIdx: 2,
    discPool: luciaPool,
    excludeEquippedByOthers: false,
    env: deepClone(env)
  });
  const luciaBuffPicks = luciaOpt.bestPieces.filter((p) => String(p.uid).startsWith("lucia_buff_")).length;
  assert.equal(
    luciaBuffPicks,
    3,
    `Lucia disc-pool optimizer must pick all 3 HP% team-buff discs over CR/CD trap discs, picked ${luciaBuffPicks}/3 (${luciaOpt.bestPieces.map((p) => p.uid).join(", ")})`
  );
});
