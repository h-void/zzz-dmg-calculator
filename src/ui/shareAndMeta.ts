// ============================================================================
// URL Configuration Share Code (#s=...) + Changelog / Roadmap / Feedback Modal
// ============================================================================

import { BANGBOO_MAP, CHAR_MAP, SC_WEPS, STAGE_BUFFS, deepClone } from "../data/store";
import { escHtml } from "../engine/constants";
import { resolveMatchedEndgamePreset } from "../engine/endgameBenchmarks";
import { getDefaultBangbooStar } from "../engine/simulator";
import { makeDefaultSwapConfig } from "../engine/swapTimeline";
import { localizeDOM, translateText } from "../i18n";
import {
  type StudioViewTab,
  appStore,
  ensureTimelineInitialized,
  makeDefaultElemResMap,
  makeDefaultSlot,
  migrateLegacyBangbooId,
  triggerRefreshUI
} from "./appState";
import {
  attachFocusTrap,
  bindTablistKeyboard,
  clampNum,
  focusFirstIn,
  pushAppFrameInert,
  restoreFocusSafe,
  showStudioPrompt
} from "./studioDialog";

const REPO_ISSUES_URL = "https://github.com/h-void/zzz-dmg-calculator/issues/new";

export const STUDIO_VERSION = "v3.4.2";
export const STUDIO_UPDATED_AT = "2026/12/27";

export const MODULE_UPDATES: Array<{ module: string; date: string; summary: string }> = [
  { module: "v3.4.2 客户端数据库精校 & 60 FPS 理论极限/断轴容错引擎", date: "2026/12/27", summary: "对照 ZZZ 3.4.0 离线解包数据库完成终局规则与招式库精校：危局绝境 3★ 满奖线修正为 30,000 分并写入官方 29/24 管分段血条曲线；式舆第五防线对齐 1,000+2×500/8,000 官方计分口径、按 300s 累计分定级并新增跨间 S 级音擎锁定；危局 3+1 绝境支持复用试炼角色/邦布/驱动盘且账号总金不重复计费；同步危局 S52/S53 与式舆 3.4.2/3.4.3 档期预设（战斗预设 15→25）；提取全部 65 代理人 1,558 条 SkillDamageTemplateTb 招式倍率接入排轴器，新增 .blk 就绪 60 FPS 双层状态机输出「理论极限上限 vs 实战 P90~P50 容错区间与断轴悬崖预警」" },
  { module: "05 强度排行 · 按金数与「是否限定S」选项实时 DPS 横评榜", date: "2026/12/06", summary: "参考原神强度研究院新增独立「强度排行」视图，在单一总榜内提供限定金数挡位（全金数 / 0金~13金+，支持「同金=」与「预算内≤」）、同榜内「是否限定S」开关（全部队伍 / 仅含限定S / 不含限定S零限平民）及「每主C最强队 / 全部配队展开」双视角；统一全站计金口径：A级、常驻S(含常驻S音擎)、佩洛伊斯(满配)、知更鸟(0影)、悠真(0影)、照(0影)均0金且不算限定S，3.1二周年五选一（简/零号·安比/扳机/卢西娅/雨果）每队自动免算最优的1只0+1；支持实时置顶当前工作台配队排名与一键套用" },
  { module: "01 选人交互 · 全站角色选择升级为头像搜索弹窗", date: "2026/12/06", summary: "将 1~3 号位配装槽位、空槽位及机制百科回能计算器的原生下拉框全部升级为带元素环圆形头像的搜索选人弹窗，支持中/英/日姓名、阵营、职业与属性实时搜索（IME 安全）、展柜实盘快捷筛选及回车/ESC 键盘操作；同步补齐自由选人目标槽位头像、核心搜队按钮头像、Box 拥有列表搜索框与自定义工坊角色头像" },
  { module: "01 伤害引擎 & 02 实轴状态机 · 全结算伤害补齐（烬灭 / 毁伤 / 决算 / 极性紊乱 / 异放底色 / 感电追加）", date: "2026/12/06", summary: "全面实装绝区零 6 大特殊结算伤害：1) 挽昼「烬痕→烬灭」真伤扣血独立拆项（核心招式60%+全队锋御毁伤40%含双锋御跨人录伤+M2/M4/M6，时间轴拆分一段大转愿核与二段大0喧响/+1.0s延失衡/烬灭引爆）；2) 锋御「毁伤/痛击(Maim)」独立于常规技能等级拆项及克拉蕾 M1/M6 显式放大；3) 雨果「决算」官方剩余失衡秒数动态倍率公式(+1000%~+3400%)、精确失衡返还与 M2 大招+强E双决算；4) 实轴状态机正式触发柳/爱丽丝/南宫羽/卡芙卡「极性紊乱」（不清除原异常、免疫3.0s常规CD）；5) 异放(Abloom)跨队友底色元素比例、快照质量与简物理强击暴击继承联算；6) 安东爆发期45%原感电追加结算实装；乘区账本、体检雷达、时间轴甘特图与单招明细同步可视化" },
  { module: "02 合轴 & 驱动盘寻优 · 静听嘉音4真叠层 + 邦布1★~5★切换 + 旧存档操作分迁移", date: "2026/12/06", summary: "修正全 65 代理人真实快速支援产出（清零无快支主C/击破/防护的虚高快支），移除招架支援误计入快支与基础 +0.55 虚高保底，改用 15 秒刷新衰减模型结算【静听嘉音4】层数；4号位邦布新增 1★~5★ 快捷切换按钮并实时缩放梦游布/咔嚓仔/狮耶等增益、削韧、异常积蓄与连携直伤；老用户本地缓存中遗留的危局默认操作分 4000 自动迁移为满分 5000" },
  { module: "05 敌人环境 · v3.4.1 正式服当期对齐", date: "2026/12/05", summary: "校准 2026/12/05 线上危局 3.4.1（3 试炼：新生之结 3.40亿 / 法厄同 2.25亿 / 特里薇亚 2.65亿 + 1 绝境：异构·库萨里库 6.14亿非线性计分，全员 953 防，自动匹配淬火/环缭/炽灭三选一增益）与当期式舆第五防线 3 间（50,000 分制分段计时，S≥25,000）；补全场地 Buff 职业/属性/机制条件门控与首领房间特殊机制（异常减伤40%/裂核/赴火/蜡翼/侵蚀盾/识破）" },
  { module: "v3.4.1 公测正式服实装精校", date: "2026/12/02", summary: "对照 EnkaNetwork v3.4 正式服解包与 12/02 更新公告全量校准：挽昼(极昼+40%暴击/20%无视防、M1-M6、掌控78/精通77)、卡芙卡(生命7788/核心+90精通/蛛蜕遗歌35%伤+15%紊乱/M1-M6)、知更鸟(M6全队+15%锐化伤、防拐无额外能力锁)、赤翼夜曲4件套50%暴击阈值门控修正、薇薇安/橘福福潜能终值、Enka 公共跨域中继升级(r.jina.ai)、槽位新增「局外面板」速览与全12项角色详情抽屉、锋御基防显示与立绘锚点精校、老用户本地存档自动迁移与 v3.4 危局/式舆正式首领档期" },
  { module: "v3.4.0 数据大更 · 长日终尽", date: "2026/11/28", summary: "基于 3.4.5 创作体验服 (Beta V5) 与官方前瞻预校准（12/02 公测上线）：新增挽昼、卡芙卡、知更鸟 3 名 S 级代理人及专武、星之碑/赤翼夜曲驱动盘、梦游布/帕姆邦布、薇薇安&橘福福潜能激发、佩洛伊斯免费 M6 满影与 v3.4 危局/式舆首领档期" },
  { module: "04 养成收益 · 金数矩阵", date: "2026/11/20", summary: "新增主C×队友二维金数矩阵 DPS 热力图、金数效率前沿与 1→N 金最优加金路径，点击格子一键套用" },
  { module: "01 词条寻优 & 03 乘区账本", date: "2026/11/20", summary: "升级 1 词条精度边际爬山+局部交换最优分配（极限最优/快速均衡/自定义三态）；开放全 3 槽位乘区来源账本" },
  { module: "02 合轴排轴 · 单招明细", date: "2026/11/20", summary: "点击甘特图任意动作块实时展示该招式伤害占比、瞬时六维乘区与短轴拐覆盖窗口状态" },
  { module: "06 机制百科 & 回能计算器", date: "2026/11/20", summary: "新增四大伤害公式与异常系数表、全 65 代理人底层帧数表、独立回能/喧响阈值计算器、新手术语速查表与全装备图鉴" },
  { module: "分享码 & 站点透明度", date: "2026/11/20", summary: "支持纯前端 URL 配置分享链接 (#s=...)、站内更新公告、公开开发计划与强制重新加载页面" }
];

export const ROADMAP_ITEMS: Array<{ status: "done" | "doing" | "planned"; title: string; detail: string }> = [
  { status: "done", title: "1 词条精度最优副词条求解器 + 三态切换", detail: "取代固定步长网格，避免暴击溢出并自动贴合辅助转模阈值" },
  { status: "done", title: "二维金数矩阵 DPS 热力图 + 一键套用", detail: "覆盖 0+0 ~ 6+5 全段位，直观评估抽卡投入产出比" },
  { status: "done", title: "单招式乘区拆解 & 机制/回能百科", detail: "让每一笔伤害与循环能耗均可核对、可追溯" },
  { status: "doing", title: "移动端紧凑工作台与触屏排轴手势优化", detail: "优化小屏下的甘特图滑动与卡片折叠密度" },
  { status: "planned", title: "社区低金作业分享码合集（无后端纯静态）", detail: "基于 URL 分享码一键还原危局低金满星配装与排轴手法" },
  { status: "planned", title: "自定义多期深渊血量/分数校准导入", detail: "支持版本更新后直接导入当期危局/式舆首领血量配置文件" }
];

/* ---------------- Compact UTF-8 Base64URL Share Encoder ---------------- */

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function getShareCodeOmissionNotes(): string[] {
  const st = appStore.state;
  const notes: string[] = [];
  if (st.slots.some((s) => s && s.buildMode === "pieces")) {
    notes.push("1-6号逐盘词条明细");
  }
  if (st.slots.some((s) => s && s.customSharesEnabled)) {
    notes.push("自定义招式占比");
  }
  if (st.timelineDirty || st.env?.timelineCoupled || st.env?.swapConfig?.preset === "custom") {
    notes.push("手动排轴与自定义合轴参数");
  }
  return notes;
}

export function encodeWorkspaceToShareCode(): string {
  const st = appStore.state;
  const compactSlots = st.slots.map((s) => {
    if (!s || !s.cid) return null;
    const item: Record<string, any> = {
      c: s.cid,
      m: s.m,
      w: s.wid,
      r: s.ref,
      f: s.fourPc,
      t: s.twoPc
    };
    if (s.buildMode && s.buildMode !== "auto") item.bm = s.buildMode;
    if (s.discAuto === false) {
      item.da = 0;
      item.d = [s.d4, s.d5, s.d6];
    }
    if (s.subAllocMode && s.subAllocMode !== "optimal") item.sm = s.subAllocMode;
    if (s.subAllocMode === "custom" || s.subAuto === false) item.sb = s.sub;
    if (s.rolls !== 28) item.rl = s.rolls;
    if (s.weightMode === "manual") item.wt = s.weight;
    if (s.agentLv !== 60) item.lv = s.agentLv;
    if (s.wepLv !== 60) item.wl = s.wepLv;
    if (s.skillLv !== 12) item.sl = s.skillLv;
    if (s.coreLv !== 6) item.cl = s.coreLv;
    if (s.mvMult !== undefined && Math.abs(s.mvMult - 1) > 1e-4) item.mv = s.mvMult;
    if (s.aaMode && s.aaMode !== "auto") item.aa = s.aaMode;
    if (s.potOverride === "on" || s.potOverride === "off") item.po = s.potOverride;
    if (s.subRollCap !== undefined && s.subRollCap !== 18) item.rc = s.subRollCap;
    if (s.allowCrossWep) item.cw = 1;
    if (
      (s.uptime ?? 1) !== 1 ||
      (s.fourPcUptime ?? 1) !== 1 ||
      (s.wepUptime ?? 1) !== 1
    ) {
      item.up = [s.uptime ?? 1, s.fourPcUptime ?? 1, s.wepUptime ?? 1];
    }
    if (s.slotExtra) {
      const nonZeroExtra: Record<string, number> = {};
      for (const [k, v] of Object.entries(s.slotExtra)) {
        const n = Number(v) || 0;
        if (Math.abs(n) > 1e-4) nonZeroExtra[k] = n;
      }
      if (Object.keys(nonZeroExtra).length > 0) item.se = nonZeroExtra;
    }
    if (s.buildMode === "panel" && s.panel) item.pn = s.panel;
    return item;
  });

  const nonZeroRes: Record<string, number> = {};
  for (const [k, v] of Object.entries(st.env.elemResMap || {})) {
    const n = Number(v) || 0;
    if (Math.abs(n) > 1e-4) nonZeroRes[k] = Number(n.toFixed(3));
  }

  const sc = st.env.swapConfig;
  const customSwap =
    sc && sc.preset === "custom"
      ? {
          co: sc.commitOverlap,
          sp: sc.safetyPolicy,
          pc: sc.protectChanneled !== false ? 1 : 0,
          bw: sc.buffWeave,
          ct: sc.chainTech,
          pr: sc.parryCount,
          cd: sc.cancelDensity,
          ap: sc.anomPrestack,
          ds: sc.decibelSync
        }
      : undefined;

  const payload: Record<string, any> = {
    v: 2,
    s: compactSlots,
    e: {
      mm: st.env.metricMode || "dps",
      bb: st.env.bangbooId || "none",
      bs: st.env.bangbooId && st.env.bangbooId !== "none"
        ? (st.env.bangbooStar ?? getDefaultBangbooStar(BANGBOO_MAP[st.env.bangbooId]))
        : undefined,
      ibd: st.env.includeBangbooDmg === false ? 0 : undefined,
      st: st.env.stageId || "none",
      sw: st.env.swapConfig?.preset || st.env.swapMode || "standard",
      sc: customSwap,
      df: st.env.enemyDef ?? 953,
      sm: st.env.stunMultBase ?? 1.5,
      dz: st.env.dazeThreshold ?? 4200,
      sd: st.env.stunDurationBase ?? 12,
      at: st.env.anomThresholdScale !== undefined && Math.abs(st.env.anomThresholdScale - 1.0) > 1e-3 ? st.env.anomThresholdScale : undefined,
      di: st.env.disorderSec !== undefined && Math.abs(st.env.disorderSec - 5.0) > 1e-3 ? st.env.disorderSec : undefined,
      rb: st.env.rollBudget !== undefined && st.env.rollBudget !== 28 ? st.env.rollBudget : undefined,
      spm: st.env.stunPhysicsMode && st.env.stunPhysicsMode !== "physics" ? st.env.stunPhysicsMode : undefined,
      pa: st.env.potAwakening === false ? 0 : undefined,
      er2: st.env.er2pcCountsInit === false ? 0 : undefined,
      mi: st.env.miasmaFactor ?? 1,
      ag: st.env.highAggro ? 1 : 0,
      eg: st.env.activeEndgameId || "",
      op: st.env.daOpsScore ?? 5000,
      rs: Object.keys(nonZeroRes).length > 0 ? nonZeroRes : undefined
    }
  };
  if (st.studioView && st.studioView !== "build") payload.vw = st.studioView;

  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function previewShareCode(code: string): { teamNames: string; stageName: string; slotCount: number } | null {
  try {
    if (!code || code.length < 8) return null;
    const bytes = base64UrlToBytes(code);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed || !Array.isArray(parsed.s)) return null;
    const names = parsed.s
      .filter((it: any) => it && it.c && CHAR_MAP[it.c])
      .map((it: any) => CHAR_MAP[it.c].n);
    const stId = parsed.e?.st || "none";
    const stageName = STAGE_BUFFS[stId]?.name || STAGE_BUFFS.none.name;
    return {
      teamNames: names.join(" + ") || "空编队",
      stageName,
      slotCount: names.length
    };
  } catch {
    return null;
  }
}

export function decodeAndApplyShareCode(code: string): boolean {
  try {
    if (!code || code.length < 8) return false;
    const bytes = base64UrlToBytes(code);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed || !Array.isArray(parsed.s)) return false;

    const EXTRA_BOUNDS: Record<string, [number, number]> = {
      atk_pct: [-100, 500],
      atk_flat: [-2000, 10000],
      cr: [-100, 200],
      cd: [-100, 500],
      dmg: [-100, 500],
      def_shred: [0, 100],
      pen: [0, 100],
      res_shred: [-100, 100],
      ap: [-500, 2000],
      final_mult: [-80, 300]
    };
    const PANEL_BOUNDS: Record<string, [number, number, number]> = {
      hp: [100, 100000, 10000],
      atk: [100, 30000, 2500],
      def: [50, 20000, 800],
      cr: [0, 200, 50],
      cd: [50, 600, 120],
      elemBonus: [0, 300, 30],
      penRatio: [0, 100, 0],
      penFlat: [0, 2000, 0],
      ap: [0, 2000, 120],
      am: [0, 1000, 100],
      imp: [0, 1000, 100],
      er: [0, 20, 1.2]
    };

    const nextSlots = [0, 1, 2].map((i) => {
      const it = parsed.s[i];
      if (!it || !it.c || !CHAR_MAP[it.c]) return null;
      const wid = it.w && SC_WEPS[it.w] ? it.w : null;
      const sl = makeDefaultSlot(
        it.c,
        clampNum(it.m, 0, 6, 0, true).value,
        wid,
        clampNum(it.r, 1, 5, 1, true).value,
        it.f || null
      );
      if (!sl) return null;
      if (it.t) sl.twoPc = it.t;
      if (it.bm === "pieces" || it.bm === "panel") sl.buildMode = it.bm;
      if (it.da === 0 && Array.isArray(it.d) && it.d.length === 3) {
        sl.discAuto = false;
        sl.d4 = it.d[0];
        sl.d5 = it.d[1];
        sl.d6 = it.d[2];
      }
      if (it.sm === "fast" || it.sm === "custom" || it.sm === "optimal") {
        sl.subAllocMode = it.sm;
        sl.subAuto = it.sm !== "custom";
      }
      if (it.sb && typeof it.sb === "object") {
        const cleanSub: Record<string, number> = {};
        for (const [k, v] of Object.entries(it.sb)) {
          cleanSub[k] = clampNum(v, 0, 36, 0, true).value;
        }
        sl.sub = cleanSub;
        sl.subAllocMode = "custom";
        sl.subAuto = false;
      }
      if (it.rl !== undefined) sl.rolls = clampNum(it.rl, 0, 45, 28, true).value;
      if (it.wt !== undefined) {
        sl.weightMode = "manual";
        sl.weight = clampNum(it.wt, 0, 2.5, 1.0).value;
      }
      if (it.lv !== undefined) sl.agentLv = clampNum(it.lv, 1, 60, 60, true).value;
      if (it.wl !== undefined) sl.wepLv = clampNum(it.wl, 1, 60, 60, true).value;
      if (it.sl !== undefined) sl.skillLv = clampNum(it.sl, 1, 12, 12, true).value;
      if (it.cl !== undefined) sl.coreLv = clampNum(it.cl, 0, 6, 6, true).value;
      if (it.mv !== undefined) sl.mvMult = clampNum(it.mv, 0.2, 3.0, 1.0).value;
      if (it.aa === "on" || it.aa === "off" || it.aa === "auto") sl.aaMode = it.aa;
      if (it.po === "on" || it.po === "off" || it.po === "auto") sl.potOverride = it.po;
      if (it.rc !== undefined) sl.subRollCap = clampNum(it.rc, 4, 36, 18, true).value;
      if (it.cw === 1) sl.allowCrossWep = true;
      if (Array.isArray(it.up) && it.up.length === 3) {
        sl.uptime = clampNum(it.up[0], 0.2, 1.0, 1.0).value;
        sl.fourPcUptime = clampNum(it.up[1], 0, 1.0, 1.0).value;
        sl.wepUptime = clampNum(it.up[2], 0, 1.0, 1.0).value;
      }
      if (it.se && typeof it.se === "object") {
        const cleanExtra = { ...sl.slotExtra };
        for (const [k, bounds] of Object.entries(EXTRA_BOUNDS)) {
          if (it.se[k] !== undefined) {
            (cleanExtra as any)[k] = clampNum(it.se[k], bounds[0], bounds[1], 0).value;
          }
        }
        sl.slotExtra = cleanExtra;
      }
      if (it.pn && typeof it.pn === "object") {
        const cleanPanel: Record<string, number> = {};
        for (const [k, [min, max, fb]] of Object.entries(PANEL_BOUNDS)) {
          cleanPanel[k] = clampNum(it.pn[k], min, max, fb).value;
        }
        sl.panel = cleanPanel as any;
      }
      return sl;
    });

    appStore.state.slots = nextSlots;

    const e = parsed.e || {};
    appStore.state.env.metricMode = e.mm === "dpr" ? "dpr" : "dps";
    const migratedBb = migrateLegacyBangbooId(e.bb);
    if (migratedBb && BANGBOO_MAP[migratedBb]) {
      appStore.state.env.bangbooId = migratedBb;
      const defStar = getDefaultBangbooStar(BANGBOO_MAP[migratedBb]);
      appStore.state.env.bangbooStar = e.bs !== undefined
        ? clampNum(e.bs, 1, 5, defStar, true).value
        : defStar;
    }
    appStore.state.env.includeBangbooDmg = e.ibd !== 0;
    if (e.st && STAGE_BUFFS[e.st]) {
      appStore.state.env.stageId = e.st;
      appStore.state.env.stageBuffs = deepClone(STAGE_BUFFS[e.st]);
    }
    if (e.sw) {
      appStore.state.env.swapMode = e.sw;
      appStore.state.env.swapConfig = makeDefaultSwapConfig(e.sw);
      if (e.sc && typeof e.sc === "object") {
        const sc = appStore.state.env.swapConfig;
        sc.preset = "custom";
        if (e.sc.co !== undefined) sc.commitOverlap = clampNum(e.sc.co, 0, 1, 0.74).value;
        if (e.sc.sp) sc.safetyPolicy = e.sc.sp;
        if (e.sc.pc !== undefined) sc.protectChanneled = Boolean(e.sc.pc);
        if (e.sc.bw !== undefined) sc.buffWeave = clampNum(e.sc.bw, 0.4, 1, 0.92).value;
        if (e.sc.ct) sc.chainTech = e.sc.ct;
        if (e.sc.pr !== undefined) sc.parryCount = clampNum(e.sc.pr, 0, 6, 2.5).value;
        if (e.sc.cd !== undefined) sc.cancelDensity = clampNum(e.sc.cd, 0, 1, 0.6).value;
        if (e.sc.ap) sc.anomPrestack = e.sc.ap;
        if (e.sc.ds) sc.decibelSync = e.sc.ds;
      }
    }
    if (e.df !== undefined) appStore.state.env.enemyDef = clampNum(e.df, 50, 4000, 953).value;
    if (e.sm !== undefined) appStore.state.env.stunMultBase = clampNum(e.sm, 1.0, 3.0, 1.5).value;
    if (e.dz !== undefined) appStore.state.env.dazeThreshold = clampNum(e.dz, 1500, 10000, 4200).value;
    if (e.sd !== undefined) appStore.state.env.stunDurationBase = clampNum(e.sd, 5, 25, 12).value;
    if (e.at !== undefined) appStore.state.env.anomThresholdScale = clampNum(e.at, 0.5, 2.5, 1.0).value;
    if (e.di !== undefined) appStore.state.env.disorderSec = clampNum(e.di, 0, 10, 5.0).value;
    if (e.rb !== undefined) appStore.state.env.rollBudget = clampNum(e.rb, 10, 42, 28, true).value;
    if (e.spm === "profile" || e.spm === "physics") appStore.state.env.stunPhysicsMode = e.spm;
    appStore.state.env.potAwakening = e.pa !== 0;
    appStore.state.env.er2pcCountsInit = e.er2 !== 0;
    if (e.mi !== undefined) appStore.state.env.miasmaFactor = clampNum(e.mi, 0.2, 1.0, 1.0).value;
    delete appStore.state.env.miasmaDefBonus;
    delete appStore.state.env.miasmaDmgRed;
    delete appStore.state.env.miasmaUptime;
    appStore.state.env.highAggro = Boolean(e.ag);
    if (e.eg !== undefined) appStore.state.env.activeEndgameId = e.eg;
    if (e.op !== undefined) appStore.state.env.daOpsScore = clampNum(e.op, 0, 5000, 5000, true).value;
    const nextRes = makeDefaultElemResMap();
    if (e.rs && typeof e.rs === "object") {
      for (const k of Object.keys(nextRes)) {
        if (e.rs[k] !== undefined) nextRes[k] = clampNum(e.rs[k], -0.6, 0.8, 0).value;
      }
    }
    appStore.state.env.elemResMap = nextRes;
    const matchedPreset = resolveMatchedEndgamePreset(appStore.state.env);
    appStore.state.env.activeEndgameId = matchedPreset?.id || "";
    appStore.state.env.bossRoomMods = matchedPreset?.roomMods ? deepClone(matchedPreset.roomMods) : null;
    if (matchedPreset?.miasmaDefBonus !== undefined) appStore.state.env.miasmaDefBonus = matchedPreset.miasmaDefBonus;
    if (matchedPreset?.miasmaDmgRed !== undefined) appStore.state.env.miasmaDmgRed = matchedPreset.miasmaDmgRed;
    if (matchedPreset?.miasmaUptime !== undefined) appStore.state.env.miasmaUptime = matchedPreset.miasmaUptime;

    if (
      parsed.vw &&
      ["build", "enka", "timeline", "diag", "eval", "rank", "planner", "env", "wiki", "all"].includes(parsed.vw)
    ) {
      appStore.state.studioView = parsed.vw as StudioViewTab;
    }

    ensureTimelineInitialized(true);
    return true;
  } catch {
    return false;
  }
}

export function buildShareUrl(): string {
  const code = encodeWorkspaceToShareCode();
  if (typeof location === "undefined") return `#s=${code}`;
  const base = `${location.origin}${location.pathname}${location.search}`;
  return `${base}#s=${code}`;
}

export interface StudioToastOptions {
  durationMs?: number;
  tone?: "info" | "ok" | "warn" | "error";
  undoLabel?: string;
  onUndo?: () => void;
}

export function showStudioToast(
  message: string,
  optsOrDuration: number | StudioToastOptions = 2600
): void {
  if (typeof document === "undefined") return;
  const opts: StudioToastOptions =
    typeof optsOrDuration === "number" ? { durationMs: optsOrDuration } : optsOrDuration || {};
  const lang = appStore.state.lang || "zh";
  const localizedMsg = lang === "zh" ? message : translateText(message, lang);
  const durationMs = opts.durationMs ?? (opts.onUndo ? 5500 : 2800);

  let toast = document.getElementById("studioToastEl");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "studioToastEl";
    toast.className = "studio-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }

  toast.classList.remove("tone-warn", "tone-error", "tone-ok");
  if (opts.tone === "warn") toast.classList.add("tone-warn");
  else if (opts.tone === "error") toast.classList.add("tone-error");
  else if (opts.tone === "ok") toast.classList.add("tone-ok");

  const undoLabel = opts.undoLabel
    ? lang === "zh"
      ? opts.undoLabel
      : translateText(opts.undoLabel, lang)
    : lang === "en"
    ? "Undo"
    : lang === "ja"
    ? "元に戻す"
    : "撤销";

  toast.innerHTML = `
    <span class="studio-toast-msg">${escHtml(localizedMsg)}</span>
    ${
      opts.onUndo
        ? `<button type="button" class="studio-toast-undo" id="studioToastUndoBtn">${escHtml(undoLabel)}</button>`
        : ""
    }
  `;

  if (opts.onUndo) {
    const undoBtn = toast.querySelector<HTMLButtonElement>("#studioToastUndoBtn");
    undoBtn?.addEventListener("click", () => {
      toast?.classList.remove("show");
      opts.onUndo?.();
    });
  }

  toast.classList.add("show");
  const prevTimer = (toast as any)._hideTimer;
  if (prevTimer) clearTimeout(prevTimer);
  (toast as any)._hideTimer = setTimeout(() => {
    toast?.classList.remove("show");
  }, durationMs);
}

export async function copyCurrentShareUrl(): Promise<void> {
  const url = buildShareUrl();
  const omissions = getShareCodeOmissionNotes();
  const omissionSuffix =
    omissions.length > 0
      ? `（注：${omissions.join("、")}不随短链传输，完整备份请用「导出全盘配置 JSON」）`
      : "";
  try {
    // IMPORTANT: Never write #s=... into the current address bar, otherwise refreshing
    // the page would re-apply the old share code and roll back subsequent edits!
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      showStudioToast(
        `✓ 已复制分享链接到剪贴板，发送给好友打开即可还原配队！${omissionSuffix}`,
        { durationMs: omissions.length > 0 ? 5200 : 3000, tone: "ok" }
      );
      return;
    }
  } catch {
    // Fallback below
  }
  await showStudioPrompt({
    title: "复制分享链接",
    message: `当前浏览器未允许自动写入剪贴板，请复制下方链接分享：${omissionSuffix}`,
    defaultValue: url,
    confirmLabel: "完成",
    cancelLabel: "关闭",
    readOnly: true
  });
}

/* ---------------- Changelog / Roadmap / Disclaimer / Feedback Modal ---------------- */

let activeMetaTab: "changelog" | "roadmap" | "disclaimer" = "changelog";
let metaPrevFocus: HTMLElement | null = null;
let metaDetachTrap: (() => void) | null = null;
let metaReleaseInert: (() => void) | null = null;

export function closeMetaModal(): void {
  const modal = document.getElementById("metaModal");
  if (metaDetachTrap) {
    metaDetachTrap();
    metaDetachTrap = null;
  }
  if (metaReleaseInert) {
    metaReleaseInert();
    metaReleaseInert = null;
  }
  if (modal) {
    modal.hidden = true;
    modal.replaceChildren();
  }
  restoreFocusSafe(metaPrevFocus);
  metaPrevFocus = null;
}

export function openMetaModal(tab: "changelog" | "roadmap" | "disclaimer" = "changelog"): void {
  activeMetaTab = tab;
  const modal = document.getElementById("metaModal");
  if (!modal) return;
  if (modal.hidden) {
    metaPrevFocus = document.activeElement as HTMLElement | null;
    metaReleaseInert = pushAppFrameInert();
  }
  modal.hidden = false;
  renderMetaModal();
}

function renderMetaModal(): void {
  const modal = document.getElementById("metaModal");
  if (!modal) return;
  if (metaDetachTrap) {
    metaDetachTrap();
    metaDetachTrap = null;
  }

  const statusLabels: Record<string, { text: string; cls: string }> = {
    done: { text: "已上线", cls: "b-ok" },
    doing: { text: "开发中", cls: "b-info" },
    planned: { text: "规划中", cls: "" }
  };

  let bodyHtml = "";
  if (activeMetaTab === "changelog") {
    bodyHtml = `
      <div class="meta-version-strip">
        <div>
          <span class="badge b-info mono">${STUDIO_VERSION}</span>
          <strong style="margin-left:6px;">各模块最近更新记录</strong>
        </div>
        <span class="muted mono">最后更新：${STUDIO_UPDATED_AT}</span>
      </div>
      <div class="meta-list">
        ${MODULE_UPDATES.map(
          (u) => `
          <div class="meta-row">
            <div class="row" style="justify-content:space-between;margin-bottom:4px;">
              <strong>${escHtml(u.module)}</strong>
              <span class="muted mono" style="font-size:11px;">${escHtml(u.date)}</span>
            </div>
            <div class="muted" style="font-size:12px;line-height:1.5;">${escHtml(u.summary)}</div>
          </div>
        `
        ).join("")}
      </div>
    `;
  } else if (activeMetaTab === "roadmap") {
    bodyHtml = `
      <div class="muted" style="font-size:12px;margin-bottom:10px;">
        公开开发计划：欢迎通过 GitHub Issues 提交角色公式勘误、配队建议或新功能需求。
      </div>
      <div class="meta-list">
        ${ROADMAP_ITEMS.map((item) => {
          const st = statusLabels[item.status] || statusLabels.planned;
          return `
            <div class="meta-row">
              <div class="row" style="justify-content:space-between;margin-bottom:4px;">
                <strong>${escHtml(item.title)}</strong>
                <span class="badge ${st.cls}">${st.text}</span>
              </div>
              <div class="muted" style="font-size:12px;line-height:1.5;">${escHtml(item.detail)}</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="meta-list">
        <div class="meta-row">
          <strong>计算口径与数据隐私说明</strong>
          <p class="muted" style="font-size:12px;line-height:1.65;margin:6px 0 0;">
            本工作台为绝区零数值模型与八维合轴物理推演模拟器，所有伤害计算、词条寻优与自定义数据均在浏览器本地完成；仅当你主动使用「UID 展柜同步」时，输入的 UID 会向 Enka.Network 查询（直连受限时自动经公开 CORS 中继转发）。由于实战中存在首领转场无敌帧、索敌偏移与手法波动，<strong>计算结果仅用于配队对比、词条配平与抽卡 ROI 决策参考，一切表现请以游戏内实战为准</strong>。
          </p>
        </div>
        <div class="meta-row">
          <strong>危局强袭战 / 式舆第五防线参考线说明</strong>
          <p class="muted" style="font-size:12px;line-height:1.65;margin:6px 0 0;">
            右侧输出轨与「07 敌人与环境」中的危局预估分与式舆第五防线积分，会先将理论全轴输出按正式服血量尺度校准并乘以各首领与流派对应的实战有效输出率（约 <code>78%~90%</code>，扣除转场/紫盾/升空无敌帧），同时严格结算场地 Buff 的职业/属性/机制触发条件与首领房间特殊机制；危局绝境首领采用 <code>28%→15,000 / 39%→25,000</code> 非线性计分（30,000 分满奖），式舆第五防线按 <code>5.0×→1.0×</code> 官方分段计时积分（单间 S≥25,000，三间 S+≥100,000），并结合操作分（默认 5,000 满操作分，可手动微调 0~5,000）给出实战过本参考。
          </p>
        </div>
        <div class="meta-row">
          <strong>静态资源缓存与强制重新加载</strong>
          <p class="muted" style="font-size:12px;line-height:1.65;margin:6px 0 0;">
            若浏览器或 CDN 缓存了旧版本静态资源导致数据未及时更新，可点击下方「强制重新加载页面」按钮携带时间戳重新拉取最新构建（不会清空你的本地配队、练度柜与自定义工坊数据）。
          </p>
        </div>
      </div>
    `;
  }

  modal.innerHTML = `
    <div class="ws-backdrop" data-meta-close="1"></div>
    <div class="ws-dialog meta-dialog" role="dialog" aria-modal="true" aria-labelledby="metaModalTitle">
      <div class="ws-head">
        <div>
          <strong id="metaModalTitle" style="font-size:15px;">绝区零精算台 ${STUDIO_VERSION} · 更新日志 · 开发计划 · 口径反馈</strong>
          <div style="font-size:11px;opacity:0.78;margin-top:2px;">纯前端本地运算 · GPL-3.0 开源 · 数据更新 ${STUDIO_UPDATED_AT}</div>
        </div>
        <button type="button" class="btn btn-sm" id="closeMetaModalBtn" aria-label="关闭窗口">关闭 ×</button>
      </div>
      <div class="meta-body">
        <div class="ws-tabs" role="tablist" aria-label="信息分类" style="margin-bottom:12px;">
          <button type="button" role="tab" aria-selected="${activeMetaTab === "changelog"}" class="tab-btn ${activeMetaTab === "changelog" ? "active" : ""}" data-meta-tab="changelog">更新日志</button>
          <button type="button" role="tab" aria-selected="${activeMetaTab === "roadmap"}" class="tab-btn ${activeMetaTab === "roadmap" ? "active" : ""}" data-meta-tab="roadmap">开发计划</button>
          <button type="button" role="tab" aria-selected="${activeMetaTab === "disclaimer"}" class="tab-btn ${activeMetaTab === "disclaimer" ? "active" : ""}" data-meta-tab="disclaimer">口径说明 &amp; 隐私</button>
        </div>
        ${bodyHtml}
      </div>
      <div class="meta-foot">
        <div class="row" style="gap:8px;">
          <a class="btn btn-sm btn-primary" href="${REPO_ISSUES_URL}" target="_blank" rel="noopener noreferrer">提交 Bug / 数值勘误 (GitHub)</a>
          <button type="button" class="btn btn-sm" id="metaShareCopyBtn">复制分享链接</button>
        </div>
        <button type="button" class="btn btn-sm btn-tonal" id="metaForceReloadBtn" title="携带时间戳重新加载页面，绕过静态资源缓存，不会清空本地数据">强制重新加载页面 ↻</button>
      </div>
    </div>
  `;

  modal.querySelectorAll<HTMLElement>("[data-meta-close]").forEach((el) => {
    el.addEventListener("click", closeMetaModal);
  });
  document.getElementById("closeMetaModalBtn")?.addEventListener("click", closeMetaModal);
  modal.querySelectorAll<HTMLButtonElement>("[data-meta-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMetaTab = (btn.dataset.metaTab as any) || "changelog";
      renderMetaModal();
    });
  });
  bindTablistKeyboard(modal.querySelector<HTMLElement>('.ws-tabs[role="tablist"]'));
  document.getElementById("metaShareCopyBtn")?.addEventListener("click", () => {
    void copyCurrentShareUrl();
  });
  document.getElementById("metaForceReloadBtn")?.addEventListener("click", () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("_t", String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  });

  if (appStore.state.lang !== "zh") {
    localizeDOM(modal, appStore.state.lang || "zh");
  }
  const dialogEl = modal.querySelector<HTMLElement>(".meta-dialog");
  if (dialogEl) {
    metaDetachTrap = attachFocusTrap(dialogEl);
    focusFirstIn(dialogEl, "#closeMetaModalBtn");
  }
  void triggerRefreshUI;
}
