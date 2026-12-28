export type ElementCode = "Physical" | "Fire" | "Ice" | "Electric" | "Ether" | "Wind" | "Lumiflux";
export type SpecialtyCode = "Attack" | "Anomaly" | "Rupture" | "Armorer" | "Stun" | "Support" | "Defense";
export type DiscMainCode =
  | "HP_FLAT"
  | "ATK_FLAT"
  | "DEF_FLAT"
  | "CR"
  | "CD"
  | "AP"
  | "ATK%"
  | "HP%"
  | "DEF%"
  | "ELEM"
  | "PEN"
  | "AM"
  | "IMP"
  | "ER";

export type DiscSubKey =
  | "CR"
  | "CD"
  | "ATK%"
  | "ATK_FLAT"
  | "HP%"
  | "HP_FLAT"
  | "DEF%"
  | "DEF_FLAT"
  | "AP"
  | "PEN";

export interface DiscPiece {
  uid?: string | number;
  slot?: number; // 1..6
  set: string;   // e.g. "啄木", "沧浪"
  main: DiscMainCode | string;
  elemType?: ElementCode;
  level?: number;    // 0..15 (defaults to 15)
  rarity?: number;   // 4=S, 3=A, 2=B (defaults to 4)
  mainScale?: number; // Exact ratio relative to S-rank Lv.15 main stat (defaults to 1.0)
  subs: Record<string, number>; // S-rank equivalent substat roll counts
  rawSubs?: Array<{ key: DiscSubKey; rolls: number; displayVal: string }>;
  equippedBy?: string; // Agent ID if known
  locked?: boolean;    // Warehouse user lock flag
  trash?: boolean;     // Warehouse user fodder/trash mark
}

export interface AgentDef {
  id: string;
  n: string;
  r: "S" | "A";
  wt: SpecialtyCode | string;
  p: string;
  e: string;
  eb: ElementCode | string;
  sig: string;
  pot?: number;
  hp: number;
  atk: number;
  def: number;
  cp_hp?: number;
  cp_atk?: number;
  cr: number;
  cd: number;
  scd?: number;
  pen: number;
  imp: number;
  am: number;
  ap: number;
  er: number;
  prof?: Record<string, any>;
  m_rec?: string;
  m_stages?: Array<Record<string, any>>;
  base_disc?: string;
  cands?: string[];
  anomBar?: string;
  campId?: string;
  camp: string;
  defAssist?: boolean;
  /** True when agent has Counter Assist (反制支援/角力) in v3.4.1 to interrupt clashable Boss Control Skills (Armorer + Robin/Caesar/Seth) */
  counterAssist?: boolean;
  def4pc: string;
  def2pc: string;
  aa?: {
    roles?: string[];
    sameElem?: boolean;
    sameCamp?: boolean;
    needDefAssist?: boolean;
    condText?: string;
    effText?: string;
  };
  mvScale?: number;
  isFreeS?: boolean;
  swapProfile?: Record<string, any>;
  customBuffs?: Record<string, any>;
  [key: string]: any;
}

export interface WEngineDef {
  id: string;
  n: string;
  r: "S" | "A" | "B";
  wt: SpecialtyCode | string;
  p: string;
  batk: number;
  bdef?: number;
  sn: string;
  sv: number;
  isFreeS?: boolean;
  descR1?: string;
  descR5?: string;
  customMods?: Record<string, any>;
  [key: string]: any;
}

export interface DiscSetDef {
  id: string;
  name: string;
  cat: string;
  d2: string;
  d4: string;
  roleReq?: string;
  maxStacks?: number;
  customEffects?: Record<string, any>;
  [key: string]: any;
}

export interface BangbooDef {
  id: string;
  n: string;
  r: "S" | "A" | "-";
  elem: string;
  camp: string;
  dazeBonus: number;
  teamDmg: number;
  teamAtkFlat: number;
  teamAp: number;
  teamSheer: number;
  erFlat: number;
  elemBuildup: Record<string, number>;
  chainMv: number;
  desc: string;
  [key: string]: any;
}

export interface StageBuffRule {
  /** Optional specialty filter for the recipient agent (e.g. ["Armorer"], ["Anomaly"], ["Attack"]) */
  roles?: Array<SpecialtyCode | string>;
  /** Optional element filter for the recipient agent (e.g. ["Fire"], ["Ice", "Ether"], ["Wind"]) */
  elems?: Array<ElementCode | string>;
  /** Optional squad-level mechanic requirement */
  requireTeam?: "veil" | "anomCrit" | "elecAnom" | "fireAnom" | "anomaly" | "anom2" | "anom3" | "armorer" | "hasDefense" | "hasSupport";
  dmg?: number;
  dmg_basic?: number;
  atk_pct?: number;
  hp_pct?: number;
  def_pct?: number;
  cr?: number;
  cd?: number;
  def_shred?: number;
  res_shred?: number;
  anom_dmg?: number;
  disorder_dmg?: number;
  abloom_dmg?: number;
  buildup?: number;
  ap?: number;
  sheer_dmg?: number;
  lac_dmg?: number;
  sharp_dmg?: number;
  stun_mult?: number;
}

export interface CorruptiveBarrierSpec {
  /** Single Purple Shield capacity as fraction of Boss MaxHP (e.g. 0.09 = 9% MaxHP on Girtablu 3.0) */
  shieldHpPct: number;
  /** Number of Purple Shield openings across a 3-minute DA fight (typically 2) */
  countIn3Min: number;
  /** [活性转化] Boss HP fraction lost per completely broken Purple Shield (e.g. 0.045 = 4.5% MaxHP; 0 on GirReborn) */
  breakHpRefundPct: number;
  /** Extra Boss HP fraction dealt via parry mechanics (e.g. Kelim sword break) when defAssistCount >= 1 */
  extraParryHpBreakPct?: number;
  /** Extra Boss HP fraction dealt via Counter Assist Perfect Counter when counterAssistTriggered is true */
  extraClashHpBreakPct?: number;
  /** Max fraction of total 3m squad output spent during Purple Shield windows (default 0.36) */
  shieldWindowShare?: number;
  /** Fraction of shield shaved by parries when defAssistCount >= 2 (scaled by 0.45 at 1, 0 at 0) */
  parryShaveFrac?: number;
  /** Fraction of shield shaved by Anomaly mechanics indexed by squad Anomaly count [0, 1, 2+] (e.g. Girtablu [残翳]) */
  anomShaveByCount?: [number, number, number];
  /** Effective damage multiplier against the Purple Shield by carry archetype (Attack/Rupture suffer -100% CRIT DMG; GirReborn boosts Anomaly/Armorer barrier dmg) */
  barrierDmgMultByRole?: Partial<Record<"armorer" | "anomaly" | "rupture" | "attack", number>>;
  /** Effective 3m output multiplier indexed by Anomaly count [0, 1, 2+] due to LockStunModifier freezing stun loops until shield break */
  lockStunPenaltyByAnom?: [number, number, number];
  /** True for GirReborn (GirReborn_P1_HP_Manager) where ShieldDamage syncs directly to P2 Boss HP instead of being lost for 0 score */
  syncedToBossHp?: boolean;
}

export interface BossRoomMods {
  /** Multiplier on all Anomaly/Disorder/Abloom damage taken (e.g. 0.60 for Newborn Chain -40% Anomaly DMG) */
  anomDmgTakenMult?: number;
  /** Anomaly/Disorder/Abloom damage taken multiplier indexed by squad Anomaly count [0, 1, 2+] (e.g. Truvia 蜡翼) */
  anomDmgTakenMultByAnom?: [number, number, number];
  /** Extra Anomaly damage taken multiplier strictly for Wind agents indexed by squad Anomaly count [0, 1, 2+] (e.g. Girtablu [残翳] Wind Turbulence) */
  windAnomExtraMultByAnom?: [number, number, number];
  /** Bonus Abloom DMG granted when squad has >=1 Anomaly agent (e.g. Phaethon 赴火 dispel +30% Abloom) */
  abloomBonusIfAnom?: number;
  /** Bonus anomaly buildup rate granted by room effect (e.g. Truvia +10%) */
  buildupBonus?: number;
  /** Bonus anomaly buildup rate indexed by squad Anomaly count [0, 1, 2+] (e.g. Girtablu 裂伤) */
  buildupBonusByAnom?: [number, number, number];
  /** Effective CRIT DMG taken multiplier for regular CRIT teams (Attack/Rupture) under legacy/custom rules */
  critDmgResMult?: number;
  /** Apply critDmgResMult only when squad has 0 Anomaly agents (legacy/custom) */
  critDmgResOnlyWithoutAnom?: boolean;
  /** Authentic additive CRIT DMG subtraction (e.g. 1.00 = -100% Corruptive Barrier, 1.25 = -125% 5-stack Into Flames).
   *  Armorer (锋御) uses Laceration DMG (锐暴), NOT CRIT DMG, and is immune. */
  critDmgSub?: number;
  /** Authentic additive CRIT DMG subtraction indexed by squad Anomaly count [0, 1, 2+] (e.g. Phaethon 赴火).
   *  For 1-Anomaly squads, dynamically interpolated using squad totalAnomProcsPerCycle. */
  critDmgSubByAnom?: [number, number, number];
  /** Fraction of active combat spent under additive CRIT DMG subtraction (0..1) */
  critDmgSubUptime?: number;
  /** True for Phaethon Gale Scorcher: boss self-inflicts weak boss-level Windswept during Gale Scorcher,
   *  diluting non-Velina Abloom underlays and partially intercepting non-Wind Disorder into weak Vortex. */
  bossSelfWindswept?: boolean;
  /** Room Sharp DMG bonus for Armorer (e.g. Newborn Chain 裂核 +30%, Adversity Kusarikku 识破 +45%) */
  roomSharpDmg?: number;
  /** Room Laceration DMG bonus for Armorer (e.g. Adversity Kusarikku 识破 +15%) */
  roomLacDmg?: number;
  /** Room Laceration DMG bonus for Armorer when squad can clash Control Skill (e.g. S52 Kelim 69015407 +30%) */
  roomLacDmgIfClash?: number;
  /** Room non-Armorer CRIT DMG bonus (e.g. Ye Shiyuan Stun +50% CRIT DMG cycle-weighted 0.25) */
  roomCd?: number;
  /** Room Anomaly Proficiency bonus (e.g. GirReborn +40 AP) */
  roomAp?: number;
  /** Room Stun DMG Multiplier bonus (e.g. Newborn Chain 裂核 +20%) */
  roomStunMult?: number;
  /** Room Stun DMG Multiplier bonus when squad can clash Control Skill (e.g. S52 Kelim 69015407 +35%) */
  roomStunMultIfClash?: number;
  /** Room Stun DMG Multiplier bonus indexed by squad Anomaly count [0, 1, 2+] (e.g. Girtablu 裂伤 +30%) */
  roomStunMultByAnom?: [number, number, number];
  /** Authentic [侵蚀壁垒] Purple Shield (HpShieldMixin) 0-score absorption & break refund spec */
  corruptiveBarrier?: CorruptiveBarrierSpec;
  /** Practical combat uptime overrides by primary carry archetype (reflects purple shields / phase invuln / parry stalls) */
  uptimeByArchetype?: {
    armorer?: number;
    anomaly?: number;
    rupture?: number;
    attack?: number;
  };
  /** Cap on realistic Deadly Assault ops score when squad lacks Anomaly triggers (e.g. Phaethon 焚风 3500 max) */
  opsScoreCapNoAnom?: number;
  /** Short badge summary displayed on boss cards / environment bar */
  mechanicSummary?: string;
  /** Optional authentic Miasma Shield DEF bonus (e.g. 0.80 = +80% enemy DEF, additive with DEF shred, bypassed by Rupture) */
  miasmaDefBonus?: number;
  /** Optional authentic Miasma Shield DMG Taken reduction (e.g. 0.25 or 0.60 Thracian, applies to ALL classes incl. Rupture) */
  miasmaDmgRed?: number;
  /** Optional fraction of combat spent under Miasma Shield (0..1) */
  miasmaUptime?: number;
}

export interface StageBuffDef {
  id: string;
  name: string;
  desc?: string;
  rules?: StageBuffRule[];
  [key: string]: any;
}

export interface PresetTeamDef {
  id: string;
  cat: string;
  tag: string;
  name: string;
  desc: string;
  bangboo?: string;
  slots: Array<[string, number, string, number, string?]>;
  fullSlots?: Array<SlotConfig | null>;
  swapConfig?: SwapConfig | null;
  [key: string]: any;
}

export interface UniversalShellDef {
  id: string;
  name?: string;
  label?: string;
  tag?: string;
  hint?: string;
  desc?: string;
  defCarry: string;
  pair: Array<[string, number, string, number, string?]>;
  [key: string]: any;
}

export interface SlotConfig {
  cid: string;
  m: number;
  wid: string;
  ref: number;
  fourPc: string;
  twoPc: string;
  buildMode: "auto" | "pieces" | "panel";
  discAuto: boolean;
  d4: string;
  d5: string;
  d6: string;
  subAuto: boolean;
  subAllocMode?: "optimal" | "fast" | "custom";
  rolls: number;
  subRollCap: number;
  sub: Record<string, number>;
  activePieceIdx: number;
  pieces: DiscPiece[] | null;
  panel: Record<string, any> | null;
  uptime: number;
  fourPcUptime: number;
  wepUptime: number;
  allowCrossWep: boolean;
  agentLv: number;
  wepLv: number;
  skillLv: number;
  coreLv: number;
  aaMode: string;
  potOverride: string;
  weightMode: string;
  weight: number;
  mvMult: number;
  stunShareOverride: number | null;
  customSharesEnabled: boolean;
  customShares: Record<string, number> | null;
  customAnomSplitEnabled: boolean;
  customAnomSplit: Record<string, number> | null;
  slotExtra: Record<string, number>;
  enkaSourceUid?: string;
}

export interface SwapConfig {
  presetId?: string;
  preset?: string;
  swapCancelRate?: number;
  dodgeSafetyRate?: number;
  parryDoubleRate?: number;
  manualChainCancel?: boolean;
  disorderPreload99?: boolean;
  assistBudgetMax?: number;
  reactionTaxMs?: number;
  useCustomTimeline?: boolean;
  [key: string]: any;
}

export interface TimelineBlock {
  uid?: string;
  id?: string;
  slotIdx: number;
  cid: string;
  moveId?: string;
  startSec: number;
  [key: string]: any;
}

export interface EnvConfig {
  metricMode: "dps" | "dpr";
  stageBuffId?: string;
  stageId?: string;
  bangbooId: string;
  bangbooStar?: number;
  elemResMap: Record<string, number>;
  enemyDef: number;
  stunMultBase: number;
  dazeThreshold: number;
  stunDurationBase: number;
  anomThresholdScale: number;
  disorderSec: number;
  miasmaFactor: number;
  /** Optional explicit Miasma Shield DEF bonus (+0.80 default when Miasma active) */
  miasmaDefBonus?: number;
  /** Optional explicit Miasma Shield DMG Taken reduction (0.25 default / 0.60 Thracian) */
  miasmaDmgRed?: number;
  /** Optional explicit Miasma Shield uptime fraction (0..1) */
  miasmaUptime?: number;
  rollBudget: number;
  stunPhysicsMode: string;
  highAggro: boolean;
  potAwakening: boolean;
  er2pcCountsInit: boolean;
  swapConfig: SwapConfig;
  timelineBlocks?: TimelineBlock[];
  bossRoomMods?: BossRoomMods | null;
  [key: string]: any;
}

/* ---------------- Core Formula & Engine Contract Types ---------------- */

export interface MiasmaParams {
  /** Fraction of fight with Miasma Shield active (0..1) */
  uptime: number;
  /** Additive enemy DEF bonus while Miasma active (e.g. 0.80 = +80% DEF, bypassed by Rupture) */
  defBonus: number;
  /** DMG Taken reduction while Miasma active (e.g. 0.25 or 0.60, applies to ALL classes incl. Rupture) */
  dmgRed: number;
}

export interface DmgZoneBreakdown {
  /** Universal elemental / all-DMG% bonus (shared across Direct, Anomaly, Disorder, Abloom, Sheer, Sharp) */
  universalDmgBonus: number;
  /** Skill-category specific DMG% weighted by direct shares (Basic/Dash/EX/Chain/Ult/Aftershock) */
  skillCatDmgBonus: number;
  /** Separate multiplicative Attribute Anomaly DMG% zone (does NOT apply to Disorder) */
  anomDmgZone: number;
  /** Separate multiplicative Disorder DMG% zone (does NOT inherit generic anomDmgZone) */
  disorderDmgZone: number;
  /** Separate multiplicative Abloom ratio/DMG% modifier zone */
  abloomDmgZone: number;
  /** Separate multiplicative Sheer DMG% zone (Rupture) */
  sheerDmgZone: number;
  /** Separate multiplicative Sharp DMG% zone (Armorer) */
  sharpDmgZone: number;
  /** Independent Direct DMG% multiplier (e.g. Wind Tempest / Contamination +10% + Roxy AA +8%) */
  directDmgMult: number;
  /** DMG Taken zone multiplier (e.g. Miasma Shield 1 - uptime * dmgRed, applies to ALL classes incl. Rupture) */
  dmgTakenMult: number;
}

/**
 * Converged in-combat stats per squad member passed from simulator.ts into anomalyEngine.ts
 * so Virtual Agent snapshot blending and buildup rates reflect true combat conversions & team buffs.
 */
export interface ConvergedMemberCombatStats {
  cid: string;
  combatAtk: number;
  combatAp: number;
  combatAm: number;
  combatCr: number;
  combatCd: number;
  /** Total additive Anomaly Buildup Rate% (excl. Buildup RES zone) */
  buildupRate: number;
  /** Total Anomaly Buildup RES Shred (e.g. Freedom Blues 0.20, Grace M2 0.085, Aria M1 0.10) */
  buildupResShred: number;
  /** Universal Elemental/All DMG% bonus (for Virtual Agent snapshot blending) */
  dmgBonus: number;
  /** Separate multiplicative Anomaly DMG% zone */
  anomDmgZone: number;
  /** Separate multiplicative Disorder DMG% zone */
  disorderDmgZone: number;
  /** Total in-combat PEN Ratio (0..1) */
  penRatio: number;
  /** Total Flat PEN */
  penFlat: number;
  /** Total enemy DEF Shred / Ignore */
  defShred: number;
  /** Total Elemental RES Ignore / Shred */
  resIgn: number;
  /** Agent level (1..60) for Virtual Agent blended level & Anomaly level multiplier */
  agentLv: number;
  /** Enemy elemental resistance for this agent's element (-1..1) */
  enemyElemRes: number;
  /** Effective Stun DMG multiplier */
  stunMult: number;
  /** Stun damage share (0..1) */
  sShare: number;
  /** Whether Jane's Gnawed Assault CRIT is active on the squad */
  hasJaneGnawed?: boolean;
  /** Jane's M2 / Pot Assault CD override if applicable */
  janePotOn?: boolean;
  /** Initial out-of-combat AM (for Aria Abloom AM/10 scaling, Phoenix initial AM, etc.) */
  initAm?: number;
  /** Total realized single-proc Anomaly power proxy (for Lumiflux Voidflare storage) */
  anomEffectStrength?: number;
}

export interface VirtualAgentSnapshot {
  bar: string;
  totalBuildup: number;
  blendedAtk: number;
  blendedAp: number;
  blendedDmgBonus: number;
  blendedPenRatio: number;
  blendedPenFlat: number;
  blendedLv: number;
  /** Blended effective Anomaly damage power (ATK * (AP/100) * anomLvMult * (1+DMG%) * defM) without live enemy CRIT debuffs */
  blendedBasePower: number;
  /** Kept for backwards compatibility (same as blendedBasePower when JaneCrit is applied live) */
  blendedFullPower: number;
  blendedJaneCrit: number;
  hasJaneCrit: boolean;
  hasAnomAgent: boolean;
  leadCid: string;
  leadName: string;
}

export type SubstatRollVector = Record<string, number>;

export interface DiscMainSpec {
  d4: string;
  d5: string;
  d6: string;
}

/**
 * First-order marginal damage derivatives (∂(weightedDmg)/∂buff) of teammates with respect to
 * each buff stat, enabling exact support/stunner build optimization instead of hardcoded heuristics.
 */
export interface TeammateSensitivities {
  dAtkFlat: number;
  dAtkPct: number;
  dHpPct: number;
  dDefFlat: number;
  dDefPct: number;
  dSheer: number;
  dDmg: number;
  dCr: number;
  dCd: number;
  dLacDmg: number;
  dPen: number;
  dDefShred: number;
  dResShred: number;
  dAp: number;
  dAnomDmg: number;
  dDisorderDmg: number;
  dBuildup: number;
  dStunMult: number;
  dSharpMult: number;
  dRefringe: number;
  dDazePower: number;
}

export interface SubstatOptResult {
  sub: SubstatRollVector;
  score: number;
  rawDmg: number;
  utilDelta: number;
  evalCount: number;
}

/* ---------------- Enka.Network ZZZ Showcase Types ---------------- */

export interface RawEnkaProperty {
  PropertyId: number;
  PropertyLevel?: number;
  PropertyValue: number;
  [key: string]: any;
}

export interface RawEnkaEquipment {
  Slot: number; // 1..6
  Equipment: {
    Id: number;
    Uid?: number | string;
    Level: number;
    BreakLevel?: number;
    Exp?: number;
    IsLocked?: boolean;
    MainPropertyList?: RawEnkaProperty[];
    MainStatList?: RawEnkaProperty[];
    RandomPropertyList?: RawEnkaProperty[];
    [key: string]: any;
  };
  [key: string]: any;
}

export interface RawEnkaAvatar {
  Id: number;
  Level: number;
  PromotionLevel?: number;
  TalentLevel?: number; // 0..6 Mindscape
  CoreSkillEnhancement?: number; // 0..6 Core A-F
  SkillLevelList?: Array<{ Index: number; Level: number }>;
  Weapon?: {
    Id: number;
    Uid?: number | string;
    Level: number;
    Exp?: number;
    BreakLevel?: number;
    UpgradeLevel?: number; // 1..5 Refinement
    [key: string]: any;
  };
  EquippedList?: RawEnkaEquipment[];
  [key: string]: any;
}

export interface RawEnkaUidResponse {
  uid?: string | number;
  ttl?: number;
  region?: string;
  PlayerInfo?: {
    SocialDetail?: {
      Desc?: string;
      ProfileDetail?: {
        Uid?: number | string;
        Nickname?: string;
        Level?: number;
        [key: string]: any;
      };
      [key: string]: any;
    };
    ShowcaseDetail?: {
      AvatarList?: RawEnkaAvatar[];
      [key: string]: any;
    };
    [key: string]: any;
  };
  [key: string]: any;
}

export type DiscGradeTier = "ACE" | "SSS" | "SS" | "S" | "A" | "B";

export interface ScoredPieceSummary {
  slot: number;
  set: string;
  setName: string;
  main: string;
  mainZh: string;
  level: number;
  rarity: number;
  effectiveRolls: number;
  totalRolls: number;
  grade: DiscGradeTier;
}

export interface SyncedAgentRecord {
  uid: string;
  cid: string;
  agentLv: number;
  m: number;
  coreLv: number;
  skillLv: number;
  wid: string;
  wepLv: number;
  ref: number;
  fourPc: string;
  twoPc: string;
  pieces: DiscPiece[];
  pieceSummaries: ScoredPieceSummary[];
  effectiveRollsTotal: number;
  rawRollsTotal: number;
  overallGrade: DiscGradeTier;
  updatedAt: string;
}

export interface EnkaVaultState {
  lastUid: string;
  nickname: string;
  interKnotLv: number;
  signature: string;
  region: string;
  ttlUntilMs: number;
  agents: Record<string, SyncedAgentRecord>; // key: `${uid}:${cid}` or `cid`
  discPool: DiscPiece[]; // Deduplicated discs from Enka showcase & third-party JSON scanners
}

/* ---------------- Web Worker RPC Types ---------------- */

export interface GlobalBuildOptOptions {
  /** Also optimize W-Engines jointly with Drive Discs (default false for legacy disc-only callers). */
  includeWeapons?: boolean;
  /** When includeWeapons is true, restrict W-Engine search pool to 4-star (A-rank) W-Engines only. */
  onlyFourStarWeapons?: boolean;
}

export interface WeaponOptOptions {
  /** When true, restrict W-Engine search pool to 4-star (A-rank) W-Engines only; false = all S+A W-Engines. */
  onlyFourStar?: boolean;
}

export interface SlotWeaponOptResult {
  slotIdx: number;
  cid: string;
  name: string;
  onlyFourStar: boolean;
  metricMode: "dps" | "dpr";
  beforeWid: string;
  beforeRef: number;
  beforeWepName: string;
  beforeWepRank: string;
  afterWid: string;
  afterRef: number;
  afterWepName: string;
  afterWepRank: string;
  beforeMetric: number;
  afterMetric: number;
  gainPct: number;
  evaluatedCount: number;
  alreadyOptimal: boolean;
  switchedForConstraint: boolean;
  noCandidates: boolean;
}

export interface GlobalDiscOptSlotDiff {
  slotIdx: number;
  cid: string;
  name: string;
  eb: string;
  beforeBuildMode: "auto" | "pieces" | "panel";
  afterBuildMode: "auto" | "pieces" | "panel";
  beforeWid: string;
  afterWid: string;
  beforeRef: number;
  afterRef: number;
  beforeWepName: string;
  afterWepName: string;
  beforeWepRank: string;
  afterWepRank: string;
  wepChanged: boolean;
  beforeFourPc: string;
  afterFourPc: string;
  beforeTwoPc: string;
  afterTwoPc: string;
  beforeDisc: string;
  afterDisc: string;
  changed: boolean;
}

export interface GlobalDiscOptResult {
  optimizedSlots: Array<SlotConfig | null>;
  metricMode: "dps" | "dpr";
  includeWeapons: boolean;
  onlyFourStarWeapons: boolean;
  switchedForConstraint: boolean;
  beforeMetric: number;
  afterMetric: number;
  beforeTeamDps: number;
  afterTeamDps: number;
  beforeTeamDpr: number;
  afterTeamDpr: number;
  gainPct: number;
  evaluatedCount: number;
  alreadyOptimal: boolean;
  switchedFromPieces: boolean;
  slotDiffs: GlobalDiscOptSlotDiff[];
}

export type WorkerRequest =
  | {
      id: number;
      type: "FIND_VIABLE_TEAMS";
      payload: {
        anchorCid: string;
        ownedIds: string[] | null;
        env: EnvConfig;
        chars: Record<string, AgentDef>;
        weps: Record<string, WEngineDef>;
        discSets: Record<string, DiscSetDef>;
        bangboos: Record<string, BangbooDef>;
        stageBuffs: Record<string, StageBuffDef>;
        options: {
          requireAllAA?: boolean;
          useF2PWeps?: boolean;
          maxSGold?: number;
          limit?: number;
          syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
        };
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_SLOT_FROM_POOL";
      payload: {
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        discPool: DiscPiece[];
        excludeEquippedByOthers: boolean;
        env: EnvConfig;
        chars: Record<string, AgentDef>;
        weps: Record<string, WEngineDef>;
        discSets: Record<string, DiscSetDef>;
        bangboos: Record<string, BangbooDef>;
        stageBuffs: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_TEAM_DISCS_GLOBAL";
      payload: {
        slots: Array<SlotConfig | null>;
        env: EnvConfig;
        options?: GlobalBuildOptOptions;
        chars: Record<string, AgentDef>;
        weps: Record<string, WEngineDef>;
        discSets: Record<string, DiscSetDef>;
        bangboos: Record<string, BangbooDef>;
        stageBuffs: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "OPTIMIZE_SLOT_WEAPON";
      payload: {
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        env: EnvConfig;
        options?: WeaponOptOptions;
        chars: Record<string, AgentDef>;
        weps: Record<string, WEngineDef>;
        discSets: Record<string, DiscSetDef>;
        bangboos: Record<string, BangbooDef>;
        stageBuffs: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "COMPUTE_DPS_LEADERBOARD";
      payload: {
        env: EnvConfig;
        chars: Record<string, AgentDef>;
        weps: Record<string, WEngineDef>;
        discSets: Record<string, DiscSetDef>;
        bangboos: Record<string, BangbooDef>;
        stageBuffs: Record<string, StageBuffDef>;
      };
    }
  | {
      id: number;
      type: "SOLVE_ENDGAME_ROSTER";
      payload: {
        bossIds: string[];
        baseEnv: EnvConfig;
        ownedCharIds?: string[] | null;
        syncedSlotsByCid?: Record<string, Partial<SlotConfig>>;
        roomConstraints?: Record<string, {
          lockedCids?: string[];
          bannedCids?: string[];
          overrideStageId?: string;
          targetScore?: number;
        }>;
        availableBangbooIds?: string[] | null;
        bangbooStarMap?: Record<string, number>;
        objective?: "max_total" | "max_min" | "threshold_clear";
        options?: {
          requireAllAA?: boolean;
          useF2PWeps?: boolean;
          maxGoldPerTeam?: number;
          maxTotalGold?: number;
          topKPerRoom?: number;
          topSolutions?: number;
          enforceUniqueBangboo?: boolean;
          enforceSingleAnniv31?: boolean;
          enforceAdversityDisjoint?: boolean;
          enforceUniqueWeapons?: boolean;
          weaponCopyCaps?: Record<string, number>;
        };
      };
    }
  | {
      id: number;
      type: "EVAL_DISC_WAREHOUSE";
      payload: {
        discPool: DiscPiece[];
        slots: Array<SlotConfig | null>;
        targetSlotIdx: number;
        env: EnvConfig;
        weightMode?: "weighted" | "uniform";
        excludeCurrentlyEquippedByTarget?: boolean;
      };
    };

export type WorkerResponse =
  | {
      id: number;
      ok: true;
      elapsedMs: number;
      result: any;
    }
  | {
      id: number;
      ok: false;
      elapsedMs: number;
      error: string;
    };

export type ActionCategory =
  | "basic"
  | "ex"
  | "ult"
  | "chain"
  | "assist_followup"
  | "dodge_counter"
  | "special_branch";

export interface ActionFrameSpec {
  actionId: string;
  label: string;
  cat: ActionCategory;
  skillDmgIds: number[];
  /** Total animation clip duration in canonical 60 FPS logic frames */
  totalFrames: number;
  /** Earliest legal swap-cancel frame (AnimatorEventSwitchPhaseEntry) */
  firstSwapFrame: number;
  /** Earliest dodge-cancel frame */
  firstDodgeCancelFrame: number;
  /** Earliest combo follow-up transition frame */
  firstComboFrame: number;
  /** Sub-hit impact frames within [0, totalFrames] */
  hitFrames: number[];
  /** Attacker hitlag frames (ConfigEntityAttackProperty.AttackerFrameHalt) */
  frameHaltTotal: number;
  /** Stage countdown freeze frames (AnimatorEventPushStopLogicTimerEntry..Pop) */
  timerFreezeFrames: number;
  invulnRanges?: Array<[number, number]>;
  energyCost?: number;
  decibelCost?: number;
  gaugeCost?: Record<string, number>;
  gaugeGain?: Record<string, number>;
  requiresEntry?: "parry_assist" | "evasive_assist" | "quick_assist" | "chain" | "stun_window";
  triggersQuickAssist?: boolean;
  triggersPolarityDisorder?: boolean;
  triggersTotalize?: boolean;
  triggersJinmie?: boolean;
  safety?: "safe_iframe" | "assist_protected" | "unsafe_exposed";
  buffTag?: { id: string; label: string; dur: number };
  frameSource: "blk_exact" | "db_hybrid";
}

