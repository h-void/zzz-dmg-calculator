import type { DiscMainCode, DiscSubKey } from "../types";

export interface CleanupDomain {
  id: string;
  name: string;
  nameEn: string;
  /** Exact pair of Drive Disc set IDs matching keys in DEFAULT_DISC_SETS */
  sets: [string, string];
  version: string;
  note?: string;
}

export type CleanupSubWeightMode = "uniform" | "weighted";

/**
 * Average S-rank Drive Discs dropped per 60 Battery Charge at Lv.60 Area Patrol (formerly Routine Cleanup).
 * Official Lv.60 drop range is 2-3 S-rank discs (expected 2.5; 50:50 split across the two featured sets).
 */
export const AREA_PATROL_S_DROPS_PER_60_BATTERY = 2.5;

/**
 * Probability that a freshly dropped/tuned S-rank Drive Disc starts with 4 substats (vs 3 substats).
 */
export const S_DISC_FOUR_SUB_START_PROB = 0.20;

/**
 * Number of distinct Elemental DMG% main stats in the Slot 5 pool (v3.0+ includes Wind:
 * Physical, Fire, Ice, Electric, Ether, Wind). Lumiflux uses Ether or ATK%.
 */
export const DISC_SLOT5_ELEM_POOL_COUNT = 6;

/**
 * Total probability mass on Slot 5 occupied by the 5 non-matching elemental DMG% main stats
 * (5 * 0.05 = 0.25; matching target ELEM = 0.05; total Elemental DMG% pool = 0.30).
 */
export const DISC_SLOT5_OFF_ELEM_PROB = 0.25;

/**
 * Complete ZZZ v1.0 - v3.4 Area Patrol (区域巡防 / 定期清剿) Domain Registry.
 * All 16 domains partition the 32 Drive Disc sets in DEFAULT_DISC_SETS with zero omissions.
 */
export const CLEANUP_DOMAINS: readonly CleanupDomain[] = [
  {
    id: "ap_monster_weirdo",
    name: "怪兽与怪客",
    nameEn: "Monster and Weirdo",
    sets: ["摇摆", "混沌重"],
    version: "1.0",
    note: "摇摆爵士 + 混沌重金属（回能拐与以太直伤）"
  },
  {
    id: "ap_fist_gun",
    name: "拳与枪",
    nameEn: "Fist and Gun",
    sets: ["激素", "獠牙"],
    version: "1.0",
    note: "激素朋克 + 獠牙重金属（失衡爆发与物理强击）"
  },
  {
    id: "ap_hunter_hound",
    name: "猎手与猎犬",
    nameEn: "Hunter and Hound",
    sets: ["震星", "雷暴"],
    version: "1.0",
    note: "震星迪斯科 + 雷暴重金属（击破失衡与电感电）"
  },
  {
    id: "ap_tower_cannon",
    name: "高塔与巨炮",
    nameEn: "Tower and Cannon",
    sets: ["啄木", "灵魂"],
    version: "1.0",
    note: "啄木鸟电音 + 灵魂摇滚（通用双暴2/4件与防御2件）"
  },
  {
    id: "ap_madman_follower",
    name: "疯子与追随者",
    nameEn: "Madman and Follower",
    sets: ["河豚", "炎狱"],
    version: "1.0",
    note: "河豚电音 + 炎狱重金属（通用穿透2件与火灼烧暴击）"
  },
  {
    id: "ap_fang_axe",
    name: "利牙与钝斧",
    nameEn: "Sharp Fang and Blunt Axe",
    sets: ["自由", "极地"],
    version: "1.0",
    note: "自由蓝调 + 极地重金属（异常降积蓄抗与冰普攻）"
  },
  {
    id: "ap_hunter_beast",
    name: "猎人与野兽",
    nameEn: "Hunter and Beast",
    sets: ["混沌爵士", "原始"],
    version: "1.2",
    note: "混沌爵士 + 原始朋克（后台火电异常与招架全队增伤）"
  },
  {
    id: "ap_monster_duet",
    name: "怪兽二重奏",
    nameEn: "Monster Duet",
    sets: ["折枝", "静听"],
    version: "1.4",
    note: "折枝剑歌 + 静听嘉音（全游高泛用暴伤2件 + 快支全队增伤）"
  },
  {
    id: "ap_gunslinger_guardian",
    name: "枪手与守卫",
    nameEn: "Gunslinger vs Guardian",
    sets: ["如影", "法厄同"],
    version: "1.6",
    note: "如影相随 + 法厄同之歌（追击/冲刺直伤与掌控/后台以太异常）"
  },
  {
    id: "ap_words_weapons",
    name: "文与武",
    nameEn: "Words and Weapons",
    sets: ["云岿", "山大王"],
    version: "2.0",
    note: "云岿如我 + 山大王（命破毕业4件 + 击破全队暴伤核心本）"
  },
  {
    id: "ap_iron_law",
    name: "铁律与狂徒",
    nameEn: "Iron Law and Outlaws",
    sets: ["拂晓", "月光"],
    version: "2.2",
    note: "拂晓生花 + 月光骑士颂（强攻普攻与支援通用+18%全队增伤）"
  },
  {
    id: "ap_deceits_bulwarks",
    name: "诡计与壁垒",
    nameEn: "Deceits and Bulwarks",
    sets: ["沧浪", "流光"],
    version: "2.5",
    note: "沧浪行歌 + 流光咏叹（以太帷幕物理强攻与以太异放）"
  },
  {
    id: "ap_dragon_chariot",
    name: "驯龙战车",
    nameEn: "Dragon Taming Chariot",
    sets: ["雪兔", "囚徒"],
    version: "2.7",
    note: "雪兔梦游仙境 + 囚徒手记（防护全队增伤与冰系异放/紊乱）"
  },
  {
    id: "ap_pilot_mech",
    name: "机师与叛机",
    nameEn: "Pilot and the Rebel Mech",
    sets: ["呼啸", "拂晓行纪"],
    version: "3.0",
    note: "呼啸沙龙 + 拂晓行纪（风异常涡流与以太强攻双暴）"
  },
  {
    id: "ap_swiftspine_splitclaw",
    name: "疾棘与裂爪",
    nameEn: "Swiftspine and Splitclaw",
    sets: ["谶羽", "荆棘"],
    version: "3.1",
    note: "谶羽之誓 + 荆棘玫瑰（流明异常毕业与通用锋御防御双暴）"
  },
  {
    id: "ap_attendant_bodyguard",
    name: "扈从与私兵",
    nameEn: "Attendant and Bodyguard",
    sets: ["星碑", "赤翼"],
    version: "3.4",
    note: "星之碑 + 赤翼夜曲（v3.4 火锋御挽昼毕业 + 锋御专拐击破锐化增伤）"
  }
];

/**
 * Exact empirical S-rank main stat drop probabilities for Slots 4, 5, and 6
 * (aligned to StarDB large-sample ZZZ drop telemetry & v3.0+ 6-element Slot 5 pool).
 *
 * Note on Slot 5:
 *   `ELEM` represents the probability of rolling the SINGLE matching target Elemental DMG%
 *   (0.30 total elemental pool / 6 elements = 0.05). The remaining 0.25 (`DISC_SLOT5_OFF_ELEM_PROB`)
 *   belongs to the 5 non-matching elements, so every value below is already a true probability in (0, 1].
 */
export const DISC_SLOT_MAIN_WEIGHTS: Readonly<Record<4 | 5 | 6, Readonly<Partial<Record<DiscMainCode, number>>>>> = {
  4: {
    "ATK%": 0.20,
    "HP%": 0.20,
    "DEF%": 0.20,
    AP: 0.15,
    CR: 0.125,
    CD: 0.125
  },
  5: {
    "ATK%": 0.20,
    "HP%": 0.20,
    "DEF%": 0.20,
    PEN: 0.10,
    ELEM: 0.05
  },
  6: {
    "ATK%": 0.20,
    "HP%": 0.20,
    "DEF%": 0.20,
    AM: 0.15,
    IMP: 0.15,
    ER: 0.10
  }
};

/**
 * Substat appearance weights for drawing the 4th substat on a 3-liner (or generating fresh S-rank discs).
 * - `uniform`: Equal probability across all remaining eligible substats (standard theoretical baseline).
 * - `weighted`: Empirical community telemetry weighting (flats ~1.5x, %/AP/PEN 1.0x, CR/CD ~0.75x).
 * Note: Once all 4 substat slots are filled, upgrade rolls at +3/+6/+9/+12/+15 are strictly uniform (1/4 each).
 */
export const DISC_SUBSTAT_WEIGHTS: Readonly<Record<CleanupSubWeightMode, Readonly<Record<DiscSubKey, number>>>> = {
  uniform: {
    CR: 1,
    CD: 1,
    "ATK%": 1,
    ATK_FLAT: 1,
    "HP%": 1,
    HP_FLAT: 1,
    "DEF%": 1,
    DEF_FLAT: 1,
    AP: 1,
    PEN: 1
  },
  weighted: {
    HP_FLAT: 15,
    ATK_FLAT: 15,
    DEF_FLAT: 15,
    "HP%": 10,
    "ATK%": 10,
    "DEF%": 10,
    AP: 10,
    PEN: 10,
    CR: 7.5,
    CD: 7.5
  }
};

/**
 * Exact fixed per-roll substat increments for S-rank Drive Discs (zero high/low roll variance in ZZZ).
 * Strictly synchronized with `DISC_SUB_META` in `src/engine/constants.ts`.
 */
export const DISC_SUBSTAT_STEP: Readonly<Record<DiscSubKey, number>> = {
  CR: 0.024,
  CD: 0.048,
  "ATK%": 0.030,
  ATK_FLAT: 19.0,
  "HP%": 0.030,
  HP_FLAT: 112.0,
  "DEF%": 0.048,
  DEF_FLAT: 15.0,
  AP: 9.0,
  PEN: 9.0
};

/** Helper lookup: find the Area Patrol domain dropping a given Drive Disc set ID. */
export function findCleanupDomainForSet(setId: string): CleanupDomain | undefined {
  return CLEANUP_DOMAINS.find((d) => d.sets[0] === setId || d.sets[1] === setId);
}
