import { escHtml } from "../engine/constants";

export const ENKA_CDN = "https://enka.network";

export interface AgentVisualAsset {
  /** Full half-body / splash portrait path on Enka CDN */
  s: string;
  /** Circular avatar icon path on Enka CDN */
  c: string;
  /** Curated accent hex (zero purple on dark theme) */
  a: string;
  /** Calibrated full-art focal framing [fx%, fy%, height%] for consistent face/bust alignment in banners */
  f?: readonly [number, number, number];
}

/**
 * 100% v3.4 Agent Visual Registry (65/65 matched with Enka.Network ZZZ store + v3.4 pre-launch fallbacks)
 */
export const AGENT_ASSETS: Record<string, AgentVisualAsset> = {
  "1011": { s: "/ui/zzz/IconRole01.png", c: "/ui/zzz/IconRoleCircle01.png", a: "#aece32", f: [63, 13, 250] },
  "1021": { s: "/ui/zzz/IconRole11.png", c: "/ui/zzz/IconRoleCircle11.png", a: "#ca4b3d", f: [59, 20, 225] },
  "1031": { s: "/ui/zzz/IconRole12.png", c: "/ui/zzz/IconRoleCircle12.png", a: "#e06b8b", f: [68, 16, 250] },
  "1041": { s: "/ui/zzz/IconRole05.png", c: "/ui/zzz/IconRoleCircle05.png", a: "#ffc300", f: [52, 15, 275] },
  "1051": { s: "/ui/zzz/IconRole52.png", c: "/ui/zzz/IconRoleCircle52.png", a: "#ab373e", f: [41, 11, 290] },
  "1061": { s: "/ui/zzz/IconRole09.png", c: "/ui/zzz/IconRoleCircle09.png", a: "#b2b2b2", f: [53, 14, 240] },
  "1071": { s: "/ui/zzz/IconRole25.png", c: "/ui/zzz/IconRoleCircle25.png", a: "#ffdd4f", f: [57, 16, 265] },
  "1081": { s: "/ui/zzz/IconRole10.png", c: "/ui/zzz/IconRoleCircle10.png", a: "#c94b3d", f: [53, 14, 275] },
  "1091": { s: "/ui/zzz/IconRole13.png", c: "/ui/zzz/IconRoleCircle13.png", a: "#22bdcc", f: [49, 19, 280] },
  "1101": { s: "/ui/zzz/IconRole14.png", c: "/ui/zzz/IconRoleCircle14.png", a: "#d4d4d4", f: [48, 19, 225] },
  "1111": { s: "/ui/zzz/IconRole15.png", c: "/ui/zzz/IconRoleCircle15.png", a: "#d4d4d4", f: [48, 15, 280] },
  "1121": { s: "/ui/zzz/IconRole16.png", c: "/ui/zzz/IconRoleCircle16.png", a: "#d4d4d4", f: [43, 19, 260] },
  "1131": { s: "/ui/zzz/IconRole17.png", c: "/ui/zzz/IconRoleCircle17.png", a: "#22bdcc", f: [55, 15, 240] },
  "1141": { s: "/ui/zzz/IconRole18.png", c: "/ui/zzz/IconRoleCircle18.png", a: "#b2b2b2", f: [47, 11, 290] },
  "1151": { s: "/ui/zzz/IconRole27.png", c: "/ui/zzz/IconRoleCircle27.png", a: "#ffdd4f", f: [54, 18, 240] },
  "1161": { s: "/ui/zzz/IconRole26.png", c: "/ui/zzz/IconRoleCircle26.png", a: "#ffdd4f", f: [54, 11, 300] },
  "1171": { s: "/ui/zzz/IconRole32.png", c: "/ui/zzz/IconRoleCircle32.png", a: "#ffdd4f", f: [57, 16, 265] },
  "1181": { s: "/ui/zzz/IconRole20.png", c: "/ui/zzz/IconRoleCircle20.png", a: "#d4d4d4", f: [55, 11, 285] },
  "1191": { s: "/ui/zzz/IconRole21.png", c: "/ui/zzz/IconRoleCircle21.png", a: "#b2b2b2", f: [58, 12, 290] },
  "1201": { s: "/ui/zzz/IconRole35.png", c: "/ui/zzz/IconRoleCircle35.png", a: "#22bdcc", f: [56, 15, 295] },
  "1211": { s: "/ui/zzz/IconRole22.png", c: "/ui/zzz/IconRoleCircle22.png", a: "#b2b2b2", f: [41, 12, 275] },
  "1221": { s: "/ui/zzz/IconRole31.png", c: "/ui/zzz/IconRoleCircle31.png", a: "#22bdcc", f: [33, 13, 290] },
  "1241": { s: "/ui/zzz/IconRole23.png", c: "/ui/zzz/IconRoleCircle23.png", a: "#3a89d9", f: [53, 12, 290] },
  "1251": { s: "/ui/zzz/IconRole29.png", c: "/ui/zzz/IconRoleCircle29.png", a: "#3a89d9", f: [54, 17, 235] },
  "1261": { s: "/ui/zzz/IconRole24.png", c: "/ui/zzz/IconRoleCircle24.png", a: "#91daed", f: [45, 11, 285] },
  "1271": { s: "/ui/zzz/IconRole30.png", c: "/ui/zzz/IconRoleCircle30.png", a: "#3a89d9", f: [52, 12, 295] },
  "1281": { s: "/ui/zzz/IconRole28.png", c: "/ui/zzz/IconRoleCircle28.png", a: "#ffdd4f", f: [48, 22, 255] },
  "1291": { s: "/ui/zzz/IconRole42.png", c: "/ui/zzz/IconRoleCircle42.png", a: "#cc6677", f: [57, 11, 310] },
  "1301": { s: "/ui/zzz/IconRole49.png", c: "/ui/zzz/IconRoleCircle49.png", a: "#db602a", f: [32, 19, 265] },
  "1311": { s: "/ui/zzz/IconRole36.png", c: "/ui/zzz/IconRoleCircle36.png", a: "#dbb368", f: [45, 15, 285] },
  "1321": { s: "/ui/zzz/IconRole37.png", c: "/ui/zzz/IconRoleCircle37.png", a: "#e69055", f: [57, 12, 295] },
  "1331": { s: "/ui/zzz/IconRole41.png", c: "/ui/zzz/IconRoleCircle41.png", a: "#cc6677", f: [62, 28, 325] },
  "1341": { s: "/ui/zzz/IconRole56.png", c: "/ui/zzz/IconRoleCircle56.png", a: "#56c3c1", f: [36, 26, 210] },
  "1351": { s: "/ui/zzz/IconRole38.png", c: "/ui/zzz/IconRoleCircle38.png", a: "#ff8916", f: [55, 20, 260] },
  "1361": { s: "/ui/zzz/IconRole39.png", c: "/ui/zzz/IconRoleCircle39.png", a: "#ffc300", f: [48, 11, 295] },
  "1371": { s: "/ui/zzz/IconRole44.png", c: "/ui/zzz/IconRoleCircle44.png", a: "#f1cc4d", f: [57, 12, 280] },
  "1381": { s: "/ui/zzz/IconRole40.png", c: "/ui/zzz/IconRoleCircle40.png", a: "#ffbc2e", f: [45, 12, 285] },
  "1391": { s: "/ui/zzz/IconRole43.png", c: "/ui/zzz/IconRoleCircle43.png", a: "#ffbf16", f: [38, 23, 235] },
  "1401": { s: "/ui/zzz/IconRole46.png", c: "/ui/zzz/IconRoleCircle46.png", a: "#d54553", f: [49, 13, 270] },
  "1411": { s: "/ui/zzz/IconRole47.png", c: "/ui/zzz/IconRoleCircle47.png", a: "#d54553", f: [55, 27, 315] },
  "1421": { s: "/ui/zzz/IconRole45.png", c: "/ui/zzz/IconRoleCircle45.png", a: "#ffbf16", f: [49, 13, 255] },
  "1431": { s: "/ui/zzz/IconRole55.png", c: "/ui/zzz/IconRoleCircle55.png", a: "#f5b42e", f: [49, 15, 285] },
  "1441": { s: "/ui/zzz/IconRole51.png", c: "/ui/zzz/IconRoleCircle51.png", a: "#ab373e", f: [49, 11, 310] },
  "1451": { s: "/ui/zzz/IconRole50.png", c: "/ui/zzz/IconRoleCircle50.png", a: "#4bbbc0", f: [44, 16, 270] },
  "1461": { s: "/ui/zzz/IconRole48.png", c: "/ui/zzz/IconRoleCircle48.png", a: "#6fa6cc", f: [53, 13, 270] },
  "1471": { s: "/ui/zzz/IconRole53.png", c: "/ui/zzz/IconRoleCircle53.png", a: "#d66556", f: [50, 20, 315] },
  "1481": { s: "/ui/zzz/IconRole54.png", c: "/ui/zzz/IconRoleCircle54.png", a: "#d6a24a", f: [48, 15, 255] },
  "1491": { s: "/ui/zzz/IconRole58.png", c: "/ui/zzz/IconRoleCircle58.png", a: "#57ddca", f: [55, 15, 240] },
  "1501": { s: "/ui/zzz/IconRole57.png", c: "/ui/zzz/IconRoleCircle57.png", a: "#65dcc9", f: [51, 13, 255] },
  "1511": { s: "/ui/zzz/IconRole59.png", c: "/ui/zzz/IconRoleCircle59.png", a: "#57ddca", f: [63, 19, 265] },
  "1521": { s: "/ui/zzz/IconRole60.png", c: "/ui/zzz/IconRoleCircle60.png", a: "#da5b74", f: [60, 15, 275] },
  "1531": { s: "/ui/zzz/IconRole62.png", c: "/ui/zzz/IconRoleCircle62.png", a: "#c94b3d", f: [54, 15, 285] },
  "1541": { s: "/ui/zzz/IconRole61.png", c: "/ui/zzz/IconRoleCircle61.png", a: "#78b4d6", f: [47, 11, 315] },
  "1551": { s: "/ui/zzz/IconRole63.png", c: "/ui/zzz/IconRoleCircle63.png", a: "#d6a24a", f: [55, 13, 300] },
  "1561": { s: "/ui/zzz/IconRole64.png", c: "/ui/zzz/IconRoleCircle64.png", a: "#58b08c", f: [53, 12, 285] },
  "1571": { s: "/ui/zzz/IconRole65.png", c: "/ui/zzz/IconRoleCircle65.png", a: "#d66556", f: [42, 23, 255] },
  "1581": { s: "/ui/zzz/IconRole67.png", c: "/ui/zzz/IconRoleCircle67.png", a: "#e0c167", f: [51, 12, 285] },
  "1591": { s: "/ui/zzz/IconRole66.png", c: "/ui/zzz/IconRoleCircle66.png", a: "#78b4d6", f: [33, 17, 290] },
  "1601": { s: "/ui/zzz/IconRole1601.png", c: "/ui/zzz/IconRoleCircle1601.png", a: "#ff6d2e", f: [58, 19, 310] },
  "1611": { s: "/ui/zzz/IconRole1611.png", c: "/ui/zzz/IconRoleCircle1611.png", a: "#5789c7", f: [62, 25, 315] },
  "1621": { s: "/ui/zzz/IconRole68.png", c: "/ui/zzz/IconRoleCircle68.png", a: "#58b08c", f: [50, 13, 260] },
  "1631": { s: "/ui/zzz/IconRole1631.png", c: "/ui/zzz/IconRoleCircle1631.png", a: "#58b08c", f: [53, 11, 315] },
  "1641": { s: "/ui/zzz/IconRole1641.png", c: "/ui/zzz/IconRoleCircle1641.png", a: "#d66556", f: [32, 17, 290] },
  "1651": { s: "/ui/zzz/IconRole1651.png", c: "/ui/zzz/IconRoleCircle1651.png", a: "#3a89d9", f: [51, 13, 300] },
  "1661": { s: "/ui/zzz/IconRole1661.png", c: "/ui/zzz/IconRoleCircle1661.png", a: "#e06b8b", f: [56, 15, 255] }
};

/**
 * 100% v3.4 W-Engine Icon Registry (106/106 matched with Enka.Network ZZZ store + graceful monogram fallback)
 */
export const WEAPON_ICONS: Record<string, string> = {
  "12001": "/ui/zzz/Weapon_B_Common_01.png",
  "12002": "/ui/zzz/Weapon_B_Common_02.png",
  "12003": "/ui/zzz/Weapon_B_Common_03.png",
  "12004": "/ui/zzz/Weapon_B_Common_04.png",
  "12005": "/ui/zzz/Weapon_B_Common_05.png",
  "12006": "/ui/zzz/Weapon_B_Common_06.png",
  "12007": "/ui/zzz/Weapon_B_Common_07.png",
  "12008": "/ui/zzz/Weapon_B_Common_08.png",
  "12009": "/ui/zzz/Weapon_B_Common_09.png",
  "12010": "/ui/zzz/Weapon_B_Common_10.png",
  "12011": "/ui/zzz/Weapon_B_Common_11.png",
  "12012": "/ui/zzz/Weapon_B_Common_12.png",
  "12013": "/ui/zzz/Weapon_B_Common_13.png",
  "12014": "/ui/zzz/Weapon_B_Common_14.png",
  "12015": "/ui/zzz/Weapon_B_Common_15.png",
  "12016": "/ui/zzz/Weapon_B_Common_16.png",
  "13001": "/ui/zzz/Weapon_A_Common_01.png",
  "13002": "/ui/zzz/Weapon_A_Common_02.png",
  "13003": "/ui/zzz/Weapon_A_Common_03.png",
  "13004": "/ui/zzz/Weapon_A_Common_04.png",
  "13005": "/ui/zzz/Weapon_A_Common_05.png",
  "13006": "/ui/zzz/Weapon_A_Common_06.png",
  "13007": "/ui/zzz/Weapon_A_Common_07.png",
  "13008": "/ui/zzz/Weapon_A_Common_08.png",
  "13009": "/ui/zzz/Weapon_A_Common_09.png",
  "13010": "/ui/zzz/Weapon_A_Common_10.png",
  "13011": "/ui/zzz/Weapon_A_Common_11.png",
  "13012": "/ui/zzz/Weapon_A_Common_12.png",
  "13013": "/ui/zzz/Weapon_A_Common_13.png",
  "13014": "/ui/zzz/Weapon_A_Common_14.png",
  "13015": "/ui/zzz/Weapon_A_Common_15.png",
  "13016": "/ui/zzz/Weapon_A_Common_16.png",
  "13017": "/ui/zzz/Weapon_A_Common_17.png",
  "13018": "/ui/zzz/Weapon_A_Common_18.png",
  "13019": "/ui/zzz/Weapon_A_Common_19.png",
  "13020": "/ui/zzz/Weapon_A_Common_20.png",
  "13021": "/ui/zzz/Weapon_A_Common_21.png",
  "13022": "/ui/zzz/Weapon_A_Common_22.png",
  "13101": "/ui/zzz/Weapon_A_1011.png",
  "13103": "/ui/zzz/Weapon_A_1031.png",
  "13106": "/ui/zzz/Weapon_A_1061.png",
  "13108": "/ui/zzz/Weapon_A_1081.png",
  "13111": "/ui/zzz/Weapon_A_1111.png",
  "13112": "/ui/zzz/Weapon_A_1121.png",
  "13113": "/ui/zzz/Weapon_A_1131.png",
  "13115": "/ui/zzz/Weapon_A_1151.png",
  "13127": "/ui/zzz/Weapon_A_1271.png",
  "13128": "/ui/zzz/Weapon_A_1281.png",
  "13135": "/ui/zzz/Weapon_A_1351.png",
  "13142": "/ui/zzz/Weapon_A_1421.png",
  "13144": "/ui/zzz/Weapon_A_1441.png",
  "14001": "/ui/zzz/Weapon_S_Common_01.png",
  "14002": "/ui/zzz/Weapon_S_Common_02.png",
  "14003": "/ui/zzz/Weapon_S_Common_03.png",
  "14102": "/ui/zzz/Weapon_S_1021.png",
  "14104": "/ui/zzz/Weapon_S_1041.png",
  "14105": "/ui/zzz/Weapon_S_1051.png",
  "14107": "/ui/zzz/Weapon_S_1071.png",
  "14109": "/ui/zzz/Weapon_S_1091.png",
  "14110": "/ui/zzz/Weapon_S_1101.png",
  "14114": "/ui/zzz/Weapon_S_1141.png",
  "14116": "/ui/zzz/Weapon_S_1161.png",
  "14117": "/ui/zzz/Weapon_S_1171.png",
  "14118": "/ui/zzz/Weapon_S_1181.png",
  "14119": "/ui/zzz/Weapon_S_1191.png",
  "14120": "/ui/zzz/Weapon_S_1201.png",
  "14121": "/ui/zzz/Weapon_S_1211.png",
  "14122": "/ui/zzz/Weapon_S_1221.png",
  "14124": "/ui/zzz/Weapon_S_1241.png",
  "14125": "/ui/zzz/Weapon_S_1251.png",
  "14126": "/ui/zzz/Weapon_S_1261.png",
  "14129": "/ui/zzz/Weapon_S_1291.png",
  "14130": "/ui/zzz/Weapon_S_1301.png",
  "14131": "/ui/zzz/Weapon_S_1311.png",
  "14132": "/ui/zzz/Weapon_S_1321.png",
  "14133": "/ui/zzz/Weapon_S_1331.png",
  "14134": "/ui/zzz/Weapon_S_1341.png",
  "14136": "/ui/zzz/Weapon_S_1361.png",
  "14137": "/ui/zzz/Weapon_S_1371.png",
  "14138": "/ui/zzz/Weapon_S_1381.png",
  "14139": "/ui/zzz/Weapon_S_1391.png",
  "14140": "/ui/zzz/Weapon_S_1401.png",
  "14141": "/ui/zzz/Weapon_S_1411.png",
  "14143": "/ui/zzz/Weapon_S_1431.png",
  "14145": "/ui/zzz/Weapon_S_1451.png",
  "14146": "/ui/zzz/Weapon_S_1461.png",
  "14147": "/ui/zzz/Weapon_S_1471.png",
  "14148": "/ui/zzz/Weapon_S_1481.png",
  "14149": "/ui/zzz/Weapon_S_1491.png",
  "14150": "/ui/zzz/Weapon_S_1501.png",
  "14151": "/ui/zzz/Weapon_S_1511.png",
  "14152": "/ui/zzz/Weapon_S_1521.png",
  "14153": "/ui/zzz/Weapon_S_1531.png",
  "14154": "/ui/zzz/Weapon_S_1541.png",
  "14155": "/ui/zzz/Weapon_S_Common_04.png",
  "14156": "/ui/zzz/Weapon_S_1561.png",
  "14157": "/ui/zzz/Weapon_S_1571.png",
  "14158": "/ui/zzz/Weapon_S_1581.png",
  "14159": "/ui/zzz/Weapon_S_1591.png",
  "14160": "/ui/zzz/Weapon_S_1601.png",
  "14161": "/ui/zzz/Weapon_S_1611.png",
  "14162": "/ui/zzz/Weapon_S_1621.png",
  "14163": "/ui/zzz/Weapon_S_1631.png",
  "14164": "/ui/zzz/Weapon_S_1641.png",
  "14165": "/ui/zzz/Weapon_S_1651.png",
  "14166": "/ui/zzz/Weapon_S_1661.png"
};

/**
 * 100% v3.4 Drive Disc Suit Vinyl Artwork Registry (32/32 matched with Enka.Network ZZZ store + fallback)
 */
export const DISC_SET_ICONS: Record<string, string> = {
  "啄木": "/ui/zzz/SuitWoodpeckerElectro.png",
  "河豚": "/ui/zzz/SuitPufferElectro.png",
  "震星": "/ui/zzz/SuitShockstarDisco.png",
  "自由": "/ui/zzz/SuitFreedomBlues.png",
  "激素": "/ui/zzz/SuitHormonePunk.png",
  "灵魂": "/ui/zzz/SuitSoulRock.png",
  "摇摆": "/ui/zzz/SuitSwingJazz.png",
  "混沌爵士": "/ui/zzz/SuitChaosJazz.png",
  "原始": "/ui/zzz/SuitProtoPunk.png",
  "炎狱": "/ui/zzz/SuitInfernoMetal.png",
  "混沌重": "/ui/zzz/SuitChaosMetal.png",
  "雷暴": "/ui/zzz/SuitThunderMetal.png",
  "极地": "/ui/zzz/SuitPolarMetal.png",
  "獠牙": "/ui/zzz/SuitFangedMetal.png",
  "折枝": "/ui/zzz/SuitBranch&BladeSong.png",
  "静听": "/ui/zzz/SuitAstralVoice.png",
  "如影": "/ui/zzz/SuitShadow.png",
  "法厄同": "/ui/zzz/SuitSavior.png",
  "云岿": "/ui/zzz/SuitYunkuiTales.png",
  "山大王": "/ui/zzz/SuitKingoftheSummit.png",
  "拂晓": "/ui/zzz/SuitDawnsBloom.png",
  "月光": "/ui/zzz/SuitMoonlightLullaby.png",
  "沧浪": "/ui/zzz/SuitWhiteWaterBallad.png",
  "流光": "/ui/zzz/SuitShiningAria.png",
  "雪兔": "/ui/zzz/SuitBunnyinWonderland.png",
  "囚徒": "/ui/zzz/SuitNotesFromtheChained.png",
  "呼啸": "/ui/zzz/SuitWutheringSalon.png",
  "拂晓行纪": "/ui/zzz/SuitTheSkyAblaze.png",
  "谶羽": "/ui/zzz/SuitFeatheredFate.png",
  "荆棘": "/ui/zzz/SuitThornedRose.png",
  "星碑": "/ui/zzz/SuitMonumentoftheStar.png",
  "赤翼": "/ui/zzz/SuitBloodwingNocturne.png"
};

export function getAgentSplashUrl(cid: string | undefined): string | null {
  if (!cid) return null;
  const rec = AGENT_ASSETS[cid];
  if (!rec) return null;
  // Convert /ui/zzz/IconRoleXX.png -> /ui/zzz/IconRoleSelectXX.png (official 256x250 slanted bust, 12x faster & face-centered)
  return `${ENKA_CDN}${rec.s.replace("/IconRole", "/IconRoleSelect")}`;
}

export function getAgentFullArtUrl(cid: string | undefined): string | null {
  if (!cid) return null;
  const rec = AGENT_ASSETS[cid];
  return rec ? `${ENKA_CDN}${rec.s}` : null;
}

export function getAgentCircleUrl(cid: string | undefined): string | null {
  if (!cid) return null;
  const rec = AGENT_ASSETS[cid];
  return rec ? `${ENKA_CDN}${rec.c}` : null;
}

const DEFAULT_PORTRAIT_FRAME: readonly [number, number, number] = [50, 14, 270];

export function getAgentPortraitFrame(cid: string | undefined): readonly [number, number, number] {
  if (!cid) return DEFAULT_PORTRAIT_FRAME;
  return AGENT_ASSETS[cid]?.f ?? DEFAULT_PORTRAIT_FRAME;
}

export function getAgentPortraitStyleAttr(cid: string | undefined): string {
  const [fx, fy, h] = getAgentPortraitFrame(cid);
  return `--art-fx:${fx};--art-fy:${fy};--art-h:${h};`;
}

export const ELEM_ACCENT_HEX: Record<string, string> = {
  Physical: "#f0c419",
  Fire: "#ff5a1f",
  Ice: "#6fdcf2",
  Electric: "#2f9dff",
  Ether: "#ff3d8b",
  Wind: "#3fe0a0",
  Lumiflux: "#ffe98a"
};

export function getAgentAccentHex(cid: string | undefined, fallback = "#dbb368"): string {
  if (!cid) return fallback;
  return AGENT_ASSETS[cid]?.a || fallback;
}

export function getElemAccentHex(
  eb: string | undefined,
  cid?: string,
  fallback = "#ffe01b"
): string {
  if (eb && ELEM_ACCENT_HEX[eb]) return ELEM_ACCENT_HEX[eb];
  return getAgentAccentHex(cid, fallback);
}

export const BANGBOO_CDN = "https://static.nanoka.cc";

/**
 * 100% Verified ZZZ v3.4 Bangboo Portrait Registry (29/29 real Bangboos matched with official
 * client BangbooGarageRole*.webp via static.nanoka.cc CDN + graceful monogram fallback
 * for "none" and custom Workshop Bangboos).
 */
export const BANGBOO_ICONS: Record<string, string> = {
  b_snap: "/assets/zzz/BangbooGarageRole30.webp",         // 54015 咔嚓仔 (Snap)
  b_butler: "/assets/zzz/BangbooGarageRole09.webp",       // 54004 巴特勒 (Butler)
  b_resonaboo: "/assets/zzz/BangbooGarageRole20.webp",    // 54009 共鸣布 (Resonaboo)
  b_sharkboo: "/assets/zzz/BangbooGarageRole07.webp",     // 54001 鲨牙布 (Sharkboo)
  b_plugboo: "/assets/zzz/BangbooGarageRole19.webp",      // 54008 插头布 (Plugboo)
  b_rocketboo: "/assets/zzz/BangbooGarageRole15.webp",    // 54006 飚速布 (Rocketboo)
  b_revolver: "/assets/zzz/BangbooGarageRole23.webp",     // 54013 左轮布 (Bangvolver)
  b_gulliver: "/assets/zzz/BangbooGarageRole28.webp",     // 54014 格列佛探员 (Agent Gulliver)
  b_robin: "/assets/zzz/BangbooGarageRole31.webp",        // 54016 罗宾 (Robin)
  b_belion: "/assets/zzz/BangbooGarageRole36.webp",       // 54017 狮耶 (Belion)
  b_mercury: "/assets/zzz/BangbooGarageRole38.webp",      // 54019 「墨丘利」 (Mercury)
  b_cui: "/assets/zzz/BangbooGarageRole25.webp",          // 54012 阿崔巡查 (Officer Cui)
  b_redmoccus: "/assets/zzz/BangbooGarageRole26.webp",    // 54011 赤红莫库斯 (Red Moccus)
  b_amillion: "/assets/zzz/BangbooGarageRole13.webp",     // 54005 艾米莉安 (Amillion)
  b_knightboo: "/assets/zzz/BangbooGarageRole27.webp",    // 53017 骑士布 (Knightboo)
  b_sumoboo: "/assets/zzz/BangbooGarageRole05.webp",      // 53004 扑击布 (Sumoboo)
  b_avocaboo: "/assets/zzz/BangbooGarageRole03.webp",     // 53008 果核布 (Avocaboo)
  b_sleepwalker: "/assets/zzz/BangbooGarageRole49.webp",  // 54024 梦游布 (Sleepwalkerboo)
  b_pompom: "/assets/zzz/BangbooGarageRole50.webp",       // 54025 「帕姆」 (Pom-Pom)
  b_ariel: "/assets/zzz/BangbooGarageRole48.webp",        // 54023 艾瑞儿 (Ariel)
  b_sprout: "/assets/zzz/BangbooGarageRole43.webp",       // 54021 芽芽 (Sprout)
  b_ultrajake: "/assets/zzz/BangbooGarageRole47.webp",    // 54022 超极杰克 (Ultra Jake)
  b_biggestfan: "/assets/zzz/BangbooGarageRole46.webp",   // 54010 阿饭 (Biggest Fan)
  b_birkblick: "/assets/zzz/BangbooGarageRole42.webp",    // 54020 比克布利克 (Birkblick)
  b_esme: "/assets/zzz/BangbooGarageRole37.webp",         // 54018 艾丝弥小姐 (Miss Esme)
  b_safety: "/assets/zzz/BangbooGarageRole10.webp",       // 54002 阿全/阿炮 (Safety)
  b_excaliboo: "/assets/zzz/BangbooGarageRole39.webp",    // 53016 圣剑布 (Excaliboo)
  b_booltergeist: "/assets/zzz/BangbooGarageRole45.webp", // 53021 幽浮布 (Booltergeist)
  b_overtimeboo: "/assets/zzz/BangbooGarageRole32.webp"   // 53014 加班布 (Overtimeboo)
};

export function getWeaponIconUrl(wid: string | undefined): string | null {
  if (!wid) return null;
  const p = WEAPON_ICONS[wid];
  return p ? `${ENKA_CDN}${p}` : null;
}

export function getDiscSetIconUrl(setId: string | undefined): string | null {
  if (!setId || setId === "无") return null;
  const p = DISC_SET_ICONS[setId];
  return p ? `${ENKA_CDN}${p}` : null;
}

export function getBangbooIconUrl(bid: string | undefined): string | null {
  if (!bid || bid === "none") return null;
  const p = BANGBOO_ICONS[bid];
  if (!p) return null;
  return /^https?:\/\//i.test(p) ? p : `${BANGBOO_CDN}${p}`;
}

const IMG_ONERROR =
  "this.style.display='none';this.parentElement&&this.parentElement.classList.add('asset-fallback');";

/**
 * Renders a circular Agent avatar with graceful monogram fallback
 */
export function renderAgentAvatar(
  cid: string | undefined,
  name: string,
  eb = "Physical",
  sizeCls = "av-sm"
): string {
  const url = getAgentCircleUrl(cid);
  const initial = (name || "?").trim().slice(0, 1);
  return `<span class="agent-av ${sizeCls} elem-ring-${escHtml(eb)} ${url ? "" : "asset-fallback"}" data-no-i18n="1"><span class="av-fallback-txt">${escHtml(initial)}</span>${
    url
      ? `<img src="${escHtml(url)}" alt="${escHtml(name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="${IMG_ONERROR}">`
      : ""
  }</span>`;
}

/**
 * Renders a spherical W-Engine socket icon with rarity accent & fallback
 */
export function renderWeaponThumb(
  wid: string | undefined,
  name: string,
  rarity = "S",
  sizeCls = "wep-md"
): string {
  const url = getWeaponIconUrl(wid);
  return `<span class="wep-thumb ${sizeCls} wep-r-${escHtml(rarity)} ${url ? "" : "asset-fallback"}" data-no-i18n="1"><span class="wep-fallback-txt">${escHtml(rarity)}</span>${
    url
      ? `<img src="${escHtml(url)}" alt="${escHtml(name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="${IMG_ONERROR}">`
      : ""
  }</span>`;
}

/**
 * Renders a grooved Drive Disc Vinyl icon with spindle center & fallback
 */
export function renderDiscVinyl(
  setId: string | undefined,
  name: string,
  sizeCls = "disc-sm"
): string {
  const url = getDiscSetIconUrl(setId);
  const shortTxt = !setId || setId === "无" ? "—" : setId.slice(0, 1);
  return `<span class="disc-vinyl ${sizeCls} ${url ? "" : "asset-fallback"}" data-no-i18n="1"><span class="disc-fallback-txt">${escHtml(shortTxt)}</span>${
    url
      ? `<img src="${escHtml(url)}" alt="${escHtml(name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="${IMG_ONERROR}">`
      : ""
  }</span>`;
}

/**
 * Renders a Bangboo portrait badge with rarity/element accent & graceful monogram fallback
 */
export function renderBangbooAvatar(
  bid?: string,
  name = "邦布",
  rarity = "S",
  elem = "Physical",
  sizeCls = "bb-md"
): string {
  const isNone = !bid || bid === "none";
  const url = isNone ? null : getBangbooIconUrl(bid);
  const rarityCode = isNone || rarity === "-" ? "none" : rarity === "A" ? "A" : "S";
  const elemCls = !isNone && elem && ELEM_ACCENT_HEX[elem] ? ` elem-ring-${escHtml(elem)}` : "";
  const cleaned = (name || "布").replace(/^[「『【(\[]+/, "").trim();
  const fallbackTxt = isNone ? "—" : cleaned.slice(0, 1) || "布";
  const altText = isNone ? "不携带邦布" : name || "邦布";
  return `<span class="bangboo-av ${escHtml(sizeCls)} bb-r-${escHtml(rarityCode)}${elemCls}${isNone ? " is-none" : ""} ${url ? "" : "asset-fallback"}" data-no-i18n="1"><span class="bb-fallback-txt" aria-hidden="true">${escHtml(fallbackTxt)}</span>${
    url
      ? `<img src="${escHtml(url)}" alt="${escHtml(altText)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="${IMG_ONERROR}">`
      : ""
  }</span>`;
}
