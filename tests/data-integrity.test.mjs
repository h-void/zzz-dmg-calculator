import test from "node:test";
import assert from "node:assert/strict";
import { importRepoModule } from "../scripts/_loader.mjs";

const store = await importRepoModule("src/data/store.ts");
const simMod = await importRepoModule("src/engine/simulator.ts");
const swapMod = await importRepoModule("src/engine/swapTimeline.ts");
const egMod = await importRepoModule("src/engine/endgameBenchmarks.ts");
const enkaParser = await importRepoModule("src/enka/parser.ts");
const enkaDemo = await importRepoModule("src/enka/demoShowcase.ts");
const appMod = await importRepoModule("src/ui/appState.ts");

const {
  CHAR_MAP,
  SC_CHARS,
  SC_WEPS,
  WEP_LIST,
  DISC_SETS,
  BANGBOOS,
  BANGBOO_MAP,
  STAGE_BUFFS,
  PRESET_TEAMS,
  deepClone
} = store;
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

function buildPresetSlots(preset) {
  return [0, 1, 2].map((i) => {
    const sp = preset.slots?.[i];
    if (!sp || !CHAR_MAP[sp[0]]) return null;
    return makeDefaultSlot(sp[0], sp[1], sp[2], sp[3], sp[4]);
  });
}

test("Core database referential integrity (chars, weapons, disc sets, bangboos, presets, endgame)", () => {
  assert.ok(SC_CHARS.length >= 65, `Expected >= 65 agents, got ${SC_CHARS.length}`);
  assert.ok(WEP_LIST.length >= 106, `Expected >= 106 W-Engines, got ${WEP_LIST.length}`);
  assert.ok(Object.keys(DISC_SETS).length >= 33, `Expected >= 33 disc sets`);
  assert.ok(PRESET_TEAMS.length >= 31, `Expected >= 31 preset teams, got ${PRESET_TEAMS.length}`);

  // Legacy Bangboo IDs must remain backwards-compatible for persisted workspaces
  for (const legacyId of [
    "none",
    "b_snap",
    "b_sharkboo",
    "b_plugboo",
    "b_redmoccus",
    "b_resonaboo",
    "b_gulliver",
    "b_rocketboo",
    "b_cui",
    "b_revolver",
    "b_pompom",
    "b_ariel",
    "b_ultrajake"
  ]) {
    assert.ok(BANGBOO_MAP[legacyId], `Missing backwards-compatible bangboo ID: ${legacyId}`);
  }
  assert.ok(!BANGBOO_MAP["b_prism"] && !BANGBOO_MAP["b_zephyr"], "Synthetic non-in-game Bangboos b_prism/b_zephyr must not be in DEFAULT_BANGBOOS");
  assert.ok(BANGBOOS.length >= 28, `Expected >= 28 bangboos after v3.4.1 roster expansion, got ${BANGBOOS.length}`);

  const issues = [];
  for (const ch of SC_CHARS) {
    if (ch.sig && !SC_WEPS[ch.sig]) issues.push(`char ${ch.id}(${ch.n}) missing sig ${ch.sig}`);
    if (ch.def4pc && !DISC_SETS[ch.def4pc]) issues.push(`char ${ch.id}(${ch.n}) missing def4pc ${ch.def4pc}`);
    if (ch.def2pc && !DISC_SETS[ch.def2pc]) issues.push(`char ${ch.id}(${ch.n}) missing def2pc ${ch.def2pc}`);
    for (const field of ["hp", "atk", "def", "imp", "am", "ap", "er"]) {
      if (!Number.isFinite(ch[field]) || ch[field] <= 0) {
        issues.push(`char ${ch.id}(${ch.n}) invalid ${field}=${ch[field]}`);
      }
    }
  }

  for (const p of PRESET_TEAMS) {
    if (p.bangboo && !BANGBOO_MAP[p.bangboo]) issues.push(`preset ${p.id} missing bangboo ${p.bangboo}`);
    for (const sp of p.slots || []) {
      if (!CHAR_MAP[sp[0]]) issues.push(`preset ${p.id} missing char ${sp[0]}`);
      if (sp[2] && !SC_WEPS[sp[2]]) issues.push(`preset ${p.id} missing wep ${sp[2]}`);
      if (sp[4] && !DISC_SETS[sp[4]]) issues.push(`preset ${p.id} missing 4pc ${sp[4]}`);
    }
  }

  for (const bp of egMod.ENDGAME_BOSS_PRESETS) {
    if (bp.stageId && !STAGE_BUFFS[bp.stageId]) {
      issues.push(`endgame ${bp.id} missing stageId ${bp.stageId}`);
    }
    for (const sid of bp.allowedStageIds || []) {
      if (!STAGE_BUFFS[sid]) issues.push(`endgame ${bp.id} missing allowedStageId ${sid}`);
    }
    if (!Number.isFinite(bp.enemyDef) || bp.enemyDef < 0) {
      issues.push(`endgame ${bp.id} invalid enemyDef=${bp.enemyDef}`);
    }
    if (bp.mode !== "dummy" && (!Number.isFinite(bp.refHp) || bp.refHp <= 0)) {
      issues.push(`endgame ${bp.id} invalid refHp=${bp.refHp}`);
    }
  }

  const ongoingShiyu = egMod.ENDGAME_BOSS_PRESETS.filter(
    (bp) => bp.mode === "shiyu" && bp.status === "ongoing"
  );
  assert.ok(
    ongoingShiyu.length >= 3,
    `Expected >= 3 ongoing Shiyu 3.4.1 (2026/12/11) rooms, got ${ongoingShiyu.length}`
  );

  assert.deepEqual(issues, [], `Referential integrity errors:\n${issues.join("\n")}`);
});

test("Cleanup Domains (src/data/cleanupDomains.ts) set mappings and stat weights integrity", async () => {
  const cdMod = await importRepoModule("src/data/cleanupDomains.ts");
  assert.ok(Array.isArray(cdMod.CLEANUP_DOMAINS), "CLEANUP_DOMAINS must be an array");
  assert.ok(cdMod.CLEANUP_DOMAINS.length >= 10, `Expected >= 10 cleanup domains, got ${cdMod.CLEANUP_DOMAINS.length}`);

  const allMappedSets = new Set();
  for (const dom of cdMod.CLEANUP_DOMAINS) {
    assert.ok(dom.id && typeof dom.id === "string", `Domain missing id: ${JSON.stringify(dom)}`);
    assert.ok(dom.name && typeof dom.name === "string", `Domain ${dom.id} missing name`);
    assert.equal(dom.sets?.length, 2, `Domain ${dom.id} must drop exactly 2 disc sets`);
    for (const sid of dom.sets) {
      assert.ok(sid && sid !== "无" && DISC_SETS[sid], `Domain ${dom.id} references unknown disc set: ${sid}`);
      allMappedSets.add(sid);
    }
  }
  assert.ok(allMappedSets.has("星碑"), "CLEANUP_DOMAINS must cover v3.4 星碑");
  assert.ok(allMappedSets.has("赤翼"), "CLEANUP_DOMAINS must cover v3.4 赤翼");

  assert.ok(cdMod.DISC_SLOT_MAIN_WEIGHTS, "Missing DISC_SLOT_MAIN_WEIGHTS");
  for (const slotNum of [4, 5, 6]) {
    const weights = cdMod.DISC_SLOT_MAIN_WEIGHTS[slotNum] ?? cdMod.DISC_SLOT_MAIN_WEIGHTS[String(slotNum)];
    assert.ok(weights && typeof weights === "object", `Missing main weights for slot ${slotNum}`);
    const vals = Object.values(weights);
    assert.ok(vals.length >= 3 && vals.every((v) => Number.isFinite(v) && v > 0), `Invalid main weights on slot ${slotNum}`);
  }

  assert.ok(cdMod.DISC_SUBSTAT_WEIGHTS?.uniform, "Missing DISC_SUBSTAT_WEIGHTS.uniform");
  assert.ok(cdMod.DISC_SUBSTAT_WEIGHTS?.weighted, "Missing DISC_SUBSTAT_WEIGHTS.weighted");
  for (const mode of ["uniform", "weighted"]) {
    for (const k of ["CR", "CD", "ATK%", "AP", "PEN"]) {
      const w = cdMod.DISC_SUBSTAT_WEIGHTS[mode][k];
      assert.ok(Number.isFinite(w) && w > 0, `Invalid substat weight ${mode}.${k}=${w}`);
    }
  }

  assert.ok(cdMod.DISC_SUBSTAT_STEP, "Missing DISC_SUBSTAT_STEP");
  assert.ok(Math.abs(cdMod.DISC_SUBSTAT_STEP.CR - 0.024) < 1e-6, "CR step should be 0.024");
  assert.ok(Math.abs(cdMod.DISC_SUBSTAT_STEP.CD - 0.048) < 1e-6, "CD step should be 0.048");
  assert.ok(Math.abs(cdMod.DISC_SUBSTAT_STEP["ATK%"] - 0.03) < 1e-6, "ATK% step should be 0.03");
  assert.equal(cdMod.DISC_SUBSTAT_STEP.AP, 9, "AP step should be 9");
  assert.equal(cdMod.DISC_SUBSTAT_STEP.PEN, 9, "PEN step should be 9");
});

test("Enka demo showcase parses cleanly without unknown agent/disc references", () => {
  const parsed = enkaParser.parseEnkaShowcasePayload(
    deepClone(enkaDemo.DEMO_ENKA_PAYLOAD),
    enkaDemo.DEMO_ENKA_UID
  );
  assert.ok(parsed.records.length >= 6, `Expected >= 6 demo agents, got ${parsed.records.length}`);
  assert.ok(parsed.discs.length >= 36, `Expected >= 36 demo discs, got ${parsed.discs.length}`);

  for (const rec of parsed.records) {
    assert.ok(CHAR_MAP[rec.cid], `Unknown Enka demo agent cid=${rec.cid}`);
  }
  for (const d of parsed.discs) {
    assert.ok(d.slot >= 1 && d.slot <= 6, `Invalid disc slot=${d.slot}`);
    assert.ok(!d.set || d.set === "无" || DISC_SETS[d.set], `Unknown Enka demo disc set=${d.set}`);
    assert.ok(Number.isFinite(d.level) && d.level >= 0 && d.level <= 15, `Invalid disc level=${d.level}`);
  }
});

test("All preset squads and all agents simulate cleanly with finite positive DPS (0 NaN/Inf/<=0)", () => {
  const badPresets = [];
  for (const p of PRESET_TEAMS) {
    const slots = buildPresetSlots(p);
    const env = makeBaseEnv({ bangbooId: p.bangboo || "b_snap" });
    const sim = simulateTeamV2(slots, env, CHAR_MAP, SC_WEPS, { fastMode: true, skipSoloBaseline: true });
    const ok =
      Number.isFinite(sim.teamActualDps) &&
      sim.teamActualDps > 0 &&
      Number.isFinite(sim.teamDpr) &&
      sim.teamDpr > 0 &&
      Number.isFinite(sim.cycleSec) &&
      sim.cycleSec > 0 &&
      sim.slotResults.every(
        (sr) =>
          Number.isFinite(sr.rawDmg) &&
          sr.rawDmg > 0 &&
          Number.isFinite(sr.bd.dmgM) &&
          Number.isFinite(sr.bd.defM) &&
          Number.isFinite(sr.bd.resM) &&
          Number.isFinite(sr.bd.critM)
      );
    if (!ok) badPresets.push({ id: p.id, dps: sim.teamActualDps, dpr: sim.teamDpr });
  }
  assert.deepEqual(badPresets, [], `Failed preset simulations: ${JSON.stringify(badPresets)}`);

  const badAgents = [];
  const soloEnv = makeBaseEnv();
  for (const ch of SC_CHARS) {
    const sim = simulateTeamV2([makeDefaultSlot(ch.id), null, null], soloEnv, CHAR_MAP, SC_WEPS, {
      fastMode: true,
      skipSoloBaseline: true
    });
    if (
      !Number.isFinite(sim.teamActualDps) ||
      sim.teamActualDps <= 0 ||
      !Number.isFinite(sim.slotResults[0]?.rawDmg) ||
      sim.slotResults[0].rawDmg <= 0
    ) {
      badAgents.push({ id: ch.id, name: ch.n, dps: sim.teamActualDps });
    }
  }
  assert.deepEqual(badAgents, [], `Failed solo agent simulations: ${JSON.stringify(badAgents)}`);
});
