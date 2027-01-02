// ============================================================================
// Section 07: Mechanics Wiki, 62-Agent Frame/Anomaly Table, Energy Calculator & Gear Codex
// ============================================================================

import { BANGBOOS, CHAR_MAP, DISC_SETS, SC_CHARS, SC_WEPS, WEP_LIST } from "../data/store";
import { renderAgentAvatar, renderBangbooAvatar, renderDiscVinyl, renderWeaponThumb } from "../data/enkaAssets";
import { ANOMALY_BAR_SPECS, DISORDER_ICD_SEC, resolveAgentAnomalyBar } from "../engine/anomalyEngine";
import {
  ALL_ELEMENTS,
  ALL_SPECIALTIES,
  SN_ZH,
  calcAnomLevelMult,
  calcBaseStatLvMult,
  calcDefLevelFactor,
  escHtml
} from "../engine/constants";
import { getWeaponEffects } from "../engine/simulator";
import { ARCHETYPE_LABELS, SAFETY_LABELS, getCharSwapProfile } from "../engine/swapTimeline";
import { localizeDOM } from "../i18n";
import { openAgentPickerModal } from "./agentPicker";
import { appStore, assignCharacterToSlot, triggerRefreshUI } from "./appState";
import { runWithPreservedScroll } from "./scrollGuard";
import { bindTablistKeyboard } from "./studioDialog";

type WikiTab = "glossary" | "formulas" | "agents" | "energy" | "gear";

interface EnergyCalcState {
  cid: string;
  baseEr: number;
  wepErPct: number;
  wepErFlat: number;
  wepErRate: number;
  has2pcEr: boolean;
  hasD6Er: boolean;
  cycleSec: number;
  exCount: number;
  exCost: number;
  activeEnergyGen: number;
  teamEnergyRestore: number;
  decibelCap: number;
  decibelPerCycle: number;
}

const wikiState: {
  tab: WikiTab;
  agentElem: string;
  agentRole: string;
  agentSearch: string;
  gearKind: "weps" | "discs" | "bangboos";
  gearRole: string;
  gearRank: string;
  gearSearch: string;
  lvTableOpen: boolean;
  energy: EnergyCalcState;
} = {
  tab: "formulas",
  agentElem: "ALL",
  agentRole: "ALL",
  agentSearch: "",
  gearKind: "weps",
  gearRole: "ALL",
  gearRank: "ALL",
  gearSearch: "",
  lvTableOpen: false,
  energy: {
    cid: "1311",
    baseEr: 1.56,
    wepErPct: 0,
    wepErFlat: 0.6,
    wepErRate: 0,
    has2pcEr: true,
    hasD6Er: true,
    cycleSec: 20,
    exCount: 2,
    exCost: 60,
    activeEnergyGen: 18,
    teamEnergyRestore: 0,
    decibelCap: 3000,
    decibelPerCycle: 1650
  }
};

export function setWikiTab(tab: WikiTab): void {
  wikiState.tab = tab;
}

function syncEnergyFromSlot(slotIdx: number): void {
  const sl = appStore.state.slots[slotIdx];
  const sim = appStore.lastSimResult;
  const sr = sim?.slotResults?.find((r: any) => r.slotIdx === slotIdx);
  const ch = sl?.cid ? CHAR_MAP[sl.cid] : null;
  if (!ch) return;

  const w = sl?.wid ? SC_WEPS[sl.wid] : SC_WEPS[ch.sig];
  const ref = sl?.ref ?? (w?.r === "S" ? 1 : 5);
  const weff = w ? getWeaponEffects(ch, w, ref, {}, sl) : null;
  const fp = sr?.fourPc || sl?.fourPc || ch.def4pc;
  const tp = sr?.twoPc || sl?.twoPc || ch.def2pc;
  const d6 = sl?.discAuto === false ? sl.d6 : sr?.st?.d6 || "ATK%";

  wikiState.energy.cid = ch.id;
  wikiState.energy.baseEr = Number((ch.er || 1.2).toFixed(2));
  wikiState.energy.wepErPct = Math.round(((weff?.init_er_pct || 0) * 100));
  wikiState.energy.wepErFlat = Number((weff?.c_er_flat || 0).toFixed(2));
  wikiState.energy.wepErRate = Math.round(((weff?.c_er_rate || 0) * 100));
  wikiState.energy.has2pcEr = fp === "月光" || fp === "摇摆" || fp === "赤翼" || tp === "月光" || tp === "摇摆" || tp === "赤翼";
  wikiState.energy.hasD6Er = d6 === "ER";
  wikiState.energy.cycleSec = Number((sim?.cycleSec || 20).toFixed(1));
  wikiState.energy.decibelCap =
    appStore.state.slots.some((s) => s?.cid === "1391") || ch.id === "1551" || (ch.id === "1601" && (sl?.m ?? 0) >= 2) ? 4000 : 3000;
}

function renderFormulasTab(): string {
  const barSpecs = Object.values(ANOMALY_BAR_SPECS);
  const lvList = [1, 10, 20, 30, 40, 45, 50, 55, 60];

  return `
    <div class="wiki-formula-grid">
      <div class="card wiki-formula-card">
        <div class="wiki-f-head">
          <span class="badge b-info">体系 01</span>
          <strong>强攻直伤乘区公式 (Attack / Direct)</strong>
        </div>
        <div class="wiki-eq mono">
          期望伤害 = 局内攻击 × 技能倍率 × (1 + 暴击率 × 暴伤) × (1 + 通用增伤 + 技能分类增伤) × (1 + 污染直伤区) × 防御区 × 抗性区 × 减易伤区 × 失衡易伤区
        </div>
        <ul class="clean-list wiki-notes">
          <li><strong>防御区（含秽盾+80%加防）</strong>：<code>K(Lv) / [K(Lv) + max(0, 怪物防 × max(0, 1 + 秽盾加防80% − 减防/无视防) × (1 − 穿透率) − 固定穿透)]</code>；精确基数 <code>K(55) = 689</code>、<code>K(60) = 794</code>，Lv.70 首领标准防御 <code>953</code>（精确 <code>952.8</code>）。</li>
          <li><strong>避坑注解</strong>：减防与秽盾+80%加防<strong>加算抵消</strong>，与穿透率<strong>乘算稀释</strong>；面对秽盾 Boss 时穿透率相对减防优势大幅放大。元素抗性（弱点 -20% / 逆抗 +20%）同时作用于<strong>伤害、失衡值（Daze）与异常积蓄</strong>三大通道！</li>
        </ul>
      </div>

      <div class="card wiki-formula-card">
        <div class="wiki-f-head">
          <span class="badge b-ok">体系 02</span>
          <strong>命破贯穿乘区公式 (Rupture / Sheer)</strong>
        </div>
        <div class="wiki-eq mono">
          贯穿力 = ⌊0.1 × 局内生命⌋ + ⌊0.3 × 局内攻击⌋ + 贯穿拐<br>
          期望伤害 = 贯穿力 × 技能倍率 × 双暴区 × (1 + 通用/技能增伤) × (1 + 贯穿独立增伤) × (1 + 污染直伤区) × 抗性区 × 减易伤区 × 失衡易伤区
        </div>
        <ul class="clean-list wiki-notes">
          <li><strong>核心特性与秽盾真相</strong>：贯穿伤害<strong>天生 100% 无视敌人基础防御与秽盾+80%加防</strong>（防御区恒为 <code>×1.000</code>），但<strong>仍会吃满秽盾的 -25%（秽蚀色雷斯人 -60%）通用减伤（减易伤区）</strong>！</li>
          <li><strong>独立贯穿增伤 &amp; 闪能</strong>：四大 S 级命破专武（青溟笼舍/海妖摇篮/怒目金刚/辉骑面铠）与云岿 4 件套均计入<strong>独立乘算的「贯穿增伤区」</strong>；命破消耗<strong>闪能（自动 2.0/s）</strong>，不吃常规回能%词条；5 号盘仅在「属伤%」与「生命%」间择优。</li>
        </ul>
      </div>

      <div class="card wiki-formula-card">
        <div class="wiki-f-head">
          <span class="badge b-warn">体系 03</span>
          <strong>异常 / 紊乱 / 涡流 / 异放 / 耀化公式 (Anomaly)</strong>
        </div>
        <div class="wiki-eq mono">
          异常伤害 = 虚拟人攻击 × 异常倍率 × (精通 / 100) × 等级区 × (1 + 通用增伤) × (1 + 异常独立增伤) × 防御区 × 抗性区 × 减易伤区 × 失衡区 × 异常暴击<br>
          紊乱伤害 = 虚拟人攻击 × [450% + 柳(+250%) + 爱丽丝(+18%/s) + ⌊t_rem / 步长⌋ × 单跳] × (精通/100) × 等级区 × (1 + 通用增伤) × (1 + 紊乱独立增伤) × ... （ICD = ${DISORDER_ICD_SEC.toFixed(1)}s）
        </div>
        <ul class="clean-list wiki-notes">
          <li><strong>独立乘区 &amp; 等级公式</strong>：<strong>异常增伤区</strong>与<strong>紊乱增伤区</strong>均独立乘算于通用增伤区之外，且通用「属性异常增伤」<strong>不作用于紊乱</strong>；异常等级系数严格按官方 <code>(1 + (Lv − 1)/59) / 2</code>（Lv.1=0.500，Lv.60=1.000）。</li>
          <li><strong>完整虚拟代理人快照 &amp; 积蓄税</strong>：同条异常按积蓄占比加权混合 <strong>攻击、精通、通用增伤%、穿透率、固定穿透、等级</strong>（无下限硬截断，简「啃咬」/菲欧妮「焦灼」暴击为实时敌方减益）；自由蓝调 -20% 积蓄抗性处于独立<code>积蓄抗性区</code>与积蓄效率乘算；同条反复触发每轮递增 <code>+2%</code> 积蓄阈值（上限 <code>1.20×</code>）。</li>
          <li><strong>风化涡流（Wind）</strong>：风化（<code>1250%</code> 瞬爆，持续 30s / 洛克茜 AA 50s）挂上<strong>单元素生效</strong>的独立乘区<code>污染直伤区</code>（基础 +10%、洛克茜 AA +8%，风系吃满、多非风元素按积蓄占比分摊且仅对直伤生效）；与异色异常交汇触发<strong>涡流（非紊乱，3.0s CD）</strong>，终结异色底色异常并继承<strong>底色虚拟人面板、底色元素抗性及简强击暴击</strong>，归入异常增伤区（不吃紊乱增伤，维琳娜 M1 无视 20% 全抗、风噬消耗 +150% 涡流倍率）。</li>
          <li><strong>流明耀化（Lumiflux · 蕾米埃尔）</strong>：4 节点<strong>折光池</strong>（非传统 DoT/紊乱条），队友触发异常消耗节点获得<code>折光增幅</code>（<code>0.02%×精通 + 10%[3异常] + 20%[M2]</code>）并按底色虚拟人强度与倍率蓄积至多 3 枚<strong>虚耀</strong>（不吃简强击暴击）；耀化按 <code>底色虚耀 × (1+0.2%×蕾米精通) × 通用异常增伤</code> 结算（不吃蕾米自身穿透/属伤/超阈值攻击），M1 耀化<strong>无视 50% 全抗</strong>、M2 异常<strong>无视 15% 防御</strong>、M4 独立 <code>×1.12</code>、M6 强化普攻双耀化。</li>
          <li><strong>20s 烈霜 &amp; 燎源独立虚狩条</strong>：星见雅烈霜霜寒持续 <strong>20s</strong>（紊乱上限 600%）；挽昼（1601）拥有独立虚狩火属性<strong>「燎源 (Genesis Flare)」</strong>——独立积蓄条不稀释常规火灼烧，触发<strong>1000% 瞬爆焚火</strong>并每 20s 附加少量残痕积蓄。</li>
        </ul>
      </div>

      <div class="card wiki-formula-card">
        <div class="wiki-f-head">
          <span class="badge">体系 04</span>
          <strong>锋御二次撕裂与毁伤公式 (Armorer / Lacerate)</strong>
        </div>
        <div class="wiki-eq mono">
          设 cr₁ = min(1, 暴击率)，cr₂ = clamp(暴击率 − 1, 0, 1)<br>
          撕裂期望乘区 = (1 + cr₁ × 撕裂伤) × (1 + cr₂ × 撕裂伤)<br>
          锐利伤害 = 防御 × 技能倍率 × (1 + 通用/技能增伤) × (1 + 锐化独立增伤) × 撕裂乘区 × (1 + 污染直伤区) × 防御区 × 抗性区 × 减易伤区 × 失衡区
        </div>
        <ul class="clean-list wiki-notes">
          <li><strong>核心特性</strong>：以<strong>局内防御力</strong>为基础区，不吃局内暴伤（仅局外初始暴伤按 1:0.35 转局外暴击），超出 100% 暴击（上限 200%）享二次撕裂乘方收益；消耗<strong>锋芒</strong>（不吃回能%）；<strong>「毁伤 / 痛击 (Maim)」倍率随触发招式的战斗技能等级（Lv.1~16，含 M3/M5）成长</strong>！</li>
          <li><strong>挽昼「燎源 + 烬痕 → 烬灭」</strong>：虚狩独立火条<strong>「燎源」</strong>瞬爆焚火并附加残痕（20s CD）；聚锋/链齿强E/一段大/二段大录伤 <strong>60%</strong>、全队（含克拉蕾等锋御队友）「毁伤」录伤 <strong>40%</strong>；M2 其余招式+30%且全队录伤×1.35；M4 危局 180s 冷却内首轮爆发+65%；M6 仅对<strong>二段大自身录伤</strong>追加 80% 烬灭（不放大全池与队友毁伤）。</li>
        </ul>
      </div>

      <div class="card wiki-formula-card" style="grid-column:1 / -1;">
        <div class="wiki-f-head">
          <span class="badge b-info">体系 05</span>
          <strong>特殊结算与 6 盘词条合法性规则（极性紊乱 / 异放底色 / 决算 / 局外初始面板）</strong>
        </div>
        <div class="wiki-eq mono">
          柳【极性紊乱】基础区 = 虚拟人攻击 × 原紊乱倍率 × 15% + 3200% × 柳异常精通（精通平方收益，M2/M6 提高比例）<br>
          雨果【决算】额外倍率 = +1000% + 280% × min(5, t_rem) + 100% × max(0, min(10, t_rem − 5)) （上限 +3400%，返还 min(25%, 5%×t_rem) 失衡值）
        </div>
        <ul class="clean-list wiki-notes">
          <li><strong>异放（薇薇安 / 爱芮）底层快照</strong>：异放按目标当前底色异常的<strong>完整虚拟代理人属性（攻击/精通/增伤/穿透/防御/抗性）</strong> × 触发者倍率（薇薇安按精通，自身侵蚀享 <code>AP²</code>；爱芮按初始掌控，<strong>失衡目标额外 ×1.50</strong>）结算，不吃触发者自身攻击/穿透/属伤；简核心「啃咬」使<strong>全队物理强击/异放/涡流</strong>均可暴击并延长畏缩 +5s。</li>
          <li><strong>局外初始面板 &amp; 6 盘合法性铁律</strong>：<strong>所有音擎被动特效均属局内加成</strong>，绝不计入「初始生命 / 初始掌控 / 初始防御 / 初始攻击」阈值（如爱丽丝专武 +60 掌控无法帮菲欧妮堆满 255 初始掌控）；驱动盘严格遵守<strong>主副词条互斥</strong>（如 [4]暴击盘禁出暴击副词条，唯 [5]穿透率不与固定穿透互斥）、单盘单属性上限 6 词条、单盘总升级 ≤ 5 次的物理可行性约束。</li>
        </ul>
      </div>
    </div>

    <div class="card" style="margin-top:14px;">
      <div class="sec-mini-title">十一大属性异常条规格与反应结算表（实时读取引擎常量 · 含四大虚狩独立条 / 涡流 / 流明折光）</div>
      <div class="dil-table-wrap">
        <table class="dil-table">
          <thead>
            <tr>
              <th>异常条</th>
              <th>类型</th>
              <th>基础总倍率</th>
              <th>持续/跳伤</th>
              <th>紊乱 / 反应结算规则</th>
              <th>基础积蓄条</th>
              <th>附加次级减益</th>
            </tr>
          </thead>
          <tbody>
            ${barSpecs
              .map(
                (sp) => `
              <tr>
                <td><strong>${escHtml(sp.zhName)}</strong> <span class="muted mono">(${escHtml(sp.bar)})</span></td>
                <td><span class="badge ${sp.isRefringePool ? "b-warn" : sp.kind === "instant" ? "b-info" : "b-ok"}">${sp.isRefringePool ? "折光节点池" : sp.triggersVortex ? "瞬爆·涡流" : sp.kind === "instant" ? "瞬爆型" : "持续DoT"}</span></td>
                <td class="mono"><strong>${sp.isRefringePool ? "队友折光" : `${Math.round(sp.baseTotalMv * 100)}%`}</strong></td>
                <td class="mono">${sp.isRefringePool ? "4节点流明槽" : sp.kind === "instant" ? `即时结算 (${sp.baseDurSec}s状态)` : `${(sp.tickMv * 100).toFixed(1)}% / ${sp.tickIntervalSec}s (${sp.baseDurSec}s)`}</td>
                <td class="mono">${sp.isRefringePool ? "不触发紊乱 · 虚耀耀化" : sp.triggersVortex ? "触发涡流(非紊乱)" : `450% + ⌊t/${sp.disorderTickSec}s⌋ × ${(sp.disorderTickMv * 100).toFixed(1)}%`}</td>
                <td class="mono">${sp.isRefringePool ? "4 节点" : sp.baseGauge}</td>
                <td>${escHtml(sp.debuffZh)}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>

    <details class="card wiki-appendix" style="margin-top:14px;" ${wikiState.lvTableOpen ? "open" : ""} id="wikiLvDetails">
      <summary class="wiki-appendix-sum">
        <span>附录：代理人等级系数表（Lv.1 ~ Lv.60 · 防御基数 K / 异常等级系数 / 白值缩放）</span>
        <span class="muted mono">点击展开 / 收起</span>
      </summary>
      <div class="dil-table-wrap" style="margin-top:10px;">
        <table class="dil-table">
          <thead>
            <tr>
              <th>等级</th>
              <th>防御基数 K(Lv)</th>
              <th>对 953 防基础防御区</th>
              <th>对 1588 重甲防御区</th>
              <th>异常等级倍率</th>
              <th>基础属性缩放</th>
            </tr>
          </thead>
          <tbody>
            ${lvList
              .map((lv) => {
                const k = calcDefLevelFactor(lv);
                const defStd = k / (k + 953);
                const defHeavy = k / (k + 1588);
                return `
                <tr class="${lv === 60 ? "dil-row-active" : ""}">
                  <td class="mono"><strong>Lv.${lv}</strong></td>
                  <td class="mono">${k.toFixed(1)}</td>
                  <td class="mono">×${defStd.toFixed(3)} (${(defStd * 100).toFixed(1)}%)</td>
                  <td class="mono">×${defHeavy.toFixed(3)} (${(defHeavy * 100).toFixed(1)}%)</td>
                  <td class="mono">×${calcAnomLevelMult(lv).toFixed(3)}</td>
                  <td class="mono">×${calcBaseStatLvMult(lv).toFixed(3)}</td>
                </tr>
              `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </details>
  `;
}

function renderAgentsTab(): string {
  const q = wikiState.agentSearch.trim().toLowerCase();
  const list = SC_CHARS.filter((c) => {
    if (wikiState.agentElem !== "ALL" && c.eb !== wikiState.agentElem) return false;
    if (wikiState.agentRole !== "ALL" && c.wt !== wikiState.agentRole) return false;
    if (q) {
      const hay = `${c.n} ${c.id} ${c.e} ${c.p} ${c.camp || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="card">
      <div class="wiki-filter-bar">
        <input type="text" id="wikiAgentSearch" placeholder="搜索代理人名称 / 阵营 / ID..." value="${escHtml(wikiState.agentSearch)}" style="width:220px;">
        <div class="pill-bar">
          <button type="button" class="pill ${wikiState.agentElem === "ALL" ? "active" : ""}" data-wa-elem="ALL">全属性</button>
          ${ALL_ELEMENTS.map(
            (el) => `<button type="button" class="pill ${wikiState.agentElem === el.eb ? "active" : ""}" data-wa-elem="${el.eb}"><i class="elem-dot elem-${el.eb}"></i>${el.zh}</button>`
          ).join("")}
        </div>
        <div class="pill-bar">
          <button type="button" class="pill ${wikiState.agentRole === "ALL" ? "active" : ""}" data-wa-role="ALL">全职业</button>
          ${ALL_SPECIALTIES.map(
            (sp) => `<button type="button" class="pill ${wikiState.agentRole === sp.wt ? "active" : ""}" data-wa-role="${sp.wt}">${sp.zh}</button>`
          ).join("")}
        </div>
        <span class="badge b-info mono">匹配 ${list.length} / ${SC_CHARS.length}</span>
      </div>

      <div class="dil-table-wrap" style="margin-top:10px;">
        <table class="dil-table wiki-agent-table">
          <thead>
            <tr>
              <th>代理人</th>
              <th>Lv.60 基础白值 (攻/生/防)</th>
              <th>回能 / 掌控 / 冲击</th>
              <th>合轴形态与脱手帧</th>
              <th>安全等级 / 支援</th>
              <th>异常条</th>
              <th style="text-align:right;">快捷测试</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((c) => {
                const sp = getCharSwapProfile(c);
                const bar = resolveAgentAnomalyBar(c);
                const barSpec = ANOMALY_BAR_SPECS[bar];
                const safetyCls =
                  sp.safety === "unsafe_exposed" ? "b-warn" : sp.safety === "safe_invuln" ? "b-ok" : "b-info";
                return `
                  <tr>
                    <td>
                      <div class="row" style="gap:8px;flex-wrap:nowrap;">
                        ${renderAgentAvatar(c.id, c.n, c.eb, "av-sm")}
                        <div>
                          <div class="row" style="gap:4px;">
                            <strong>${escHtml(c.n)}</strong>
                            <span class="badge">${escHtml(c.r)}</span>
                            <span class="muted" style="font-size:11px;">${escHtml(c.e)}·${escHtml(c.p)}</span>
                          </div>
                          <div class="muted" style="font-size:11px;">${escHtml(c.camp || "-")}</div>
                        </div>
                      </div>
                    </td>
                    <td class="mono" style="font-size:11.5px;">
                      <div>攻 <strong>${Math.round(c.atk)}</strong> · 血 ${Math.round(c.hp)}</div>
                      <div class="muted">防 ${Math.round(c.def)} · 暴 ${(c.cr * 100).toFixed(1)}%</div>
                    </td>
                    <td class="mono" style="font-size:11.5px;">
                      <div>回能 <strong>${(c.er || 1.2).toFixed(2)}</strong>/s</div>
                      <div class="muted">掌控 ${Math.round(c.am || 0)} · 冲击 ${Math.round(c.imp || 0)}</div>
                    </td>
                    <td style="font-size:11.5px;">
                      <div><strong>${escHtml(ARCHETYPE_LABELS[sp.archetype] || sp.archetype)}</strong> · <span class="mono">脱手 ${sp.commitSec}s</span></div>
                      <div class="muted">快支 ${sp.qaOut}/轮${sp.stunExtSec ? ` · 延失衡 +${sp.stunExtSec}s` : ""}</div>
                    </td>
                    <td style="font-size:11.5px;">
                      <span class="badge ${safetyCls}">${escHtml(SAFETY_LABELS[sp.safety] || sp.safety)}</span>
                      <div class="muted" style="margin-top:2px;">${c.defAssist ? "招架振刀" : "回避时停"}${c.counterAssist ? " · <span class=\"txt-ok\">反制角力</span>" : ""}</div>
                    </td>
                    <td style="font-size:11.5px;">
                      <span class="mpill">${escHtml(barSpec.zhName)} (${Math.round(barSpec.baseTotalMv * 100)}%)</span>
                    </td>
                    <td style="text-align:right;">
                      <button type="button" class="btn btn-xs btn-tonal" data-wiki-deploy="${escHtml(c.id)}">载入1号位</button>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderEnergyCalcTab(): string {
  const e = wikiState.energy;
  const ch = CHAR_MAP[e.cid] || SC_CHARS[0];
  const pctBonus = (e.wepErPct / 100) + (e.has2pcEr ? 0.20 : 0) + (e.hasD6Er ? 0.60 : 0);
  const initEr = e.baseEr * (1 + pctBonus);
  const effErPerSec = (initEr + e.wepErFlat) * (1 + e.wepErRate / 100);

  const passiveEnergy = effErPerSec * e.cycleSec;
  const totalEnergyIn = passiveEnergy + e.activeEnergyGen + e.teamEnergyRestore;
  const totalEnergyNeed = e.exCount * e.exCost;
  const energyNet = totalEnergyIn - totalEnergyNeed;
  const energyOk = energyNet >= -0.05;

  // Solve minimum required passive ER% bonus (on top of baseEr + wepErFlat + active/team energy)
  const neededPassiveTotal = Math.max(0, totalEnergyNeed - e.activeEnergyGen - e.teamEnergyRestore);
  const neededEffEr = e.cycleSec > 0 ? neededPassiveTotal / e.cycleSec : 0;
  const neededInitEr = Math.max(0, neededEffEr / Math.max(0.1, 1 + e.wepErRate / 100) - e.wepErFlat);
  const minErPctBonus = Math.max(0, neededInitEr / Math.max(0.1, e.baseEr) - 1);
  const minErPctDisp = Math.round(minErPctBonus * 100);
  const curErPctDisp = Math.round(pctBonus * 100);

  let verdict = "";
  let verdictCls = "b-ok";
  if (minErPctBonus <= 0.001) {
    verdict = "无需任何回能盘/回能2件套即可无缝循环，6号盘可放心带攻击%/掌控%/冲击%";
  } else if (minErPctBonus <= 0.201) {
    verdict = "仅需 2件套(摇摆/月光 +20%回能) 或低词条音擎即可达标，可省下6号盘";
    verdictCls = "b-info";
  } else if (minErPctBonus <= 0.601) {
    verdict = "需要携带「6号回能盘 (+60%)」或音擎回能主词条才不断档";
    verdictCls = energyOk ? "b-ok" : "b-warn";
  } else if (minErPctBonus <= 0.801) {
    verdict = "高压循环：需同时携带「6号回能盘 (+60%) + 摇摆/月光2件套 (+20%)」";
    verdictCls = energyOk ? "b-ok" : "b-warn";
  } else {
    verdict = "仅靠驱动盘回能无法单人自循环，需配合队友回能/回能音擎，或减少每轮强化E次数";
    verdictCls = "b-warn";
  }

  const cyclesPerUlt = e.decibelPerCycle > 0 ? e.decibelCap / e.decibelPerCycle : 99;
  const activeSlots = appStore.state.slots
    .map((s, idx) => (s?.cid && CHAR_MAP[s.cid] ? { idx, name: CHAR_MAP[s.cid].n } : null))
    .filter((x): x is { idx: number; name: string } => Boolean(x));

  return `
    <div class="ws-grid-2">
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:10px;">
          <div class="sec-mini-title" style="margin:0;">回能 &amp; 喧响循环参数配置</div>
          <div class="row" style="gap:4px;">
            ${activeSlots
              .map(
                (s) =>
                  `<button type="button" class="btn btn-xs btn-tonal" data-er-sync-slot="${s.idx}">同步${s.idx + 1}号·${escHtml(s.name)}</button>`
              )
              .join("")}
          </div>
        </div>

        <div class="ws-grid-3">
          <div class="ws-field"><span>目标代理人</span>
            <button type="button" class="er-agent-trigger" id="erAgentPickBtn" title="点击搜索并切换目标代理人">
              ${renderAgentAvatar(ch.id, ch.n, ch.eb, "av-xs")}
              <span class="er-agent-trigger-txt">[${escHtml(ch.p)}] <strong>${escHtml(ch.n)}</strong> <span class="muted mono">(${(ch.er || 1.2).toFixed(2)}/s)</span></span>
              <span class="anchor-trigger-caret" aria-hidden="true">▾</span>
            </button>
          </div>
          <label class="ws-field"><span>基础自动回能 (/s)</span><input type="number" step="0.02" min="0.5" max="3.5" id="er_base" value="${e.baseEr}"></label>
          <label class="ws-field"><span>循环轴长 (秒)</span><input type="number" step="0.5" min="8" max="45" id="er_cycle" value="${e.cycleSec}"></label>

          <label class="ws-field"><span>音擎/外部回能%</span><input type="number" step="5" min="0" max="120" id="er_wep_pct" value="${e.wepErPct}"></label>
          <label class="ws-field"><span>局内固定回能 (+/s)</span><input type="number" step="0.05" min="0" max="3.0" id="er_wep_flat" value="${e.wepErFlat}"></label>
          <label class="ws-field"><span>局内产球效率 (+%)</span><input type="number" step="2" min="0" max="100" id="er_wep_rate" value="${e.wepErRate}"></label>

          <label class="ws-field"><span>每轮强化E释放次数</span><input type="number" step="0.5" min="0" max="6" id="er_ex_cnt" value="${e.exCount}"></label>
          <label class="ws-field"><span>单次强化E耗能</span><input type="number" step="5" min="20" max="100" id="er_ex_cost" value="${e.exCost}"></label>
          <label class="ws-field"><span>普攻/振刀主动回能</span><input type="number" step="2" min="0" max="120" id="er_active" value="${e.activeEnergyGen}"></label>

          <label class="ws-field"><span>队友固定回能 (如柚叶大招)</span><input type="number" step="5" min="0" max="80" id="er_team" value="${e.teamEnergyRestore}"></label>
          <label class="ws-field"><span>喧响上限 (橘福福/叶瞬光4000)</span>
            <select id="er_dec_cap">
              <option value="3000" ${e.decibelCap === 3000 ? "selected" : ""}>3000 标准上限</option>
              <option value="4000" ${e.decibelCap === 4000 ? "selected" : ""}>4000 扩容上限</option>
            </select>
          </label>
          <label class="ws-field"><span>单轮动作获取喧响</span><input type="number" step="50" min="300" max="5000" id="er_dec_gen" value="${e.decibelPerCycle}"></label>
        </div>

        <div class="row" style="gap:10px;margin-top:10px;">
          <label class="chk-pill"><input type="checkbox" id="er_2pc" ${e.has2pcEr ? "checked" : ""}> 佩戴摇摆/月光 2 件套 (+20% 回能)</label>
          <label class="chk-pill"><input type="checkbox" id="er_d6" ${e.hasD6Er ? "checked" : ""}> 佩戴 6 号回能主词条盘 (+60% 回能)</label>
        </div>
      </div>

      <div class="card wiki-er-result">
        <div class="row" style="justify-content:space-between;margin-bottom:10px;">
          <div class="sec-mini-title" style="margin:0;">循环达标诊断 · ${escHtml(ch.n)}</div>
          <span class="badge ${energyOk ? "b-ok" : "b-warn"}">${energyOk ? "✓ 回能达标" : "⚠ 回能未达标"}</span>
        </div>

        <div class="wiki-er-kpis">
          <div class="wiki-er-kpi">
            <span class="muted">有效每秒回能</span>
            <strong class="mono">${effErPerSec.toFixed(2)} / s</strong>
            <small class="muted">局外面板 ${initEr.toFixed(2)}/s (+${curErPctDisp}%)</small>
          </div>
          <div class="wiki-er-kpi">
            <span class="muted">单轮能量收支</span>
            <strong class="mono ${energyOk ? "txt-ok" : "txt-warn"}">${totalEnergyIn.toFixed(1)} / ${totalEnergyNeed.toFixed(0)}</strong>
            <small class="mono ${energyOk ? "txt-ok" : "txt-warn"}">${energyNet >= 0 ? `结余 +${energyNet.toFixed(1)}` : `缺口 ${energyNet.toFixed(1)} 点`}</small>
          </div>
          <div class="wiki-er-kpi">
            <span class="muted">最低回能%阈值</span>
            <strong class="mono">+${minErPctDisp}%</strong>
            <small class="muted">当前已配 +${curErPctDisp}%</small>
          </div>
          <div class="wiki-er-kpi">
            <span class="muted">大招终结技频率</span>
            <strong class="mono">${cyclesPerUlt <= 1.05 ? "每轮 1 大" : `约 ${cyclesPerUlt.toFixed(2)} 轮 1 大`}</strong>
            <small class="muted">3分钟约开 ${(180 / Math.max(8, e.cycleSec) / Math.max(0.5, cyclesPerUlt)).toFixed(1)} 次大招</small>
          </div>
        </div>

        <div class="dil-breakeven-box" style="margin-top:12px;">
          <span class="badge ${verdictCls}" style="margin-right:6px;">配装建议</span>
          <span>${escHtml(verdict)}</span>
        </div>
        ${
          ch.wt === "Rupture"
            ? `<div class="dil-breakeven-box" style="margin-top:8px;border-color:rgba(245,158,11,0.45);"><span class="badge b-warn" style="margin-right:6px;">命破·闪能机制</span><span><strong>${escHtml(ch.n)}</strong> 使用「闪能」(基础自动积蓄 <code>2.0/s</code>，上限 120) 而非常规能量；<strong>回能% 2件套 / 6号回能盘 / 巴特勒等能量回复加成均不对闪能生效</strong>。</span></div>`
            : ch.wt === "Armorer"
            ? `<div class="dil-breakeven-box" style="margin-top:8px;border-color:rgba(245,158,11,0.45);"><span class="badge b-warn" style="margin-right:6px;">锋御·锋芒机制</span><span><strong>${escHtml(ch.n)}</strong> 使用「锋芒 / 锐意」槽替代常规能量；<strong>常规回能% 词条不对锋芒生效</strong>，资源依赖普攻命中 / 招架 / 触发毁伤回复。</span></div>`
            : ""
        }

        <div class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.6;">
          <div>• 自动回能贡献：<strong>${passiveEnergy.toFixed(1)}</strong> 点 (${effErPerSec.toFixed(2)}/s × ${e.cycleSec}s)</div>
          <div>• 主动受击/普攻 + 队友回能：<strong>${(e.activeEnergyGen + e.teamEnergyRestore).toFixed(0)}</strong> 点</div>
          <div>• 提示：若在「02 合轴与排轴」开启实轴驱动，主计算器会自动按 0.05s 步长实时校验能量断档与喧响缺口。</div>
        </div>
      </div>
    </div>
  `;
}

function renderGearCodexTab(): string {
  const q = wikiState.gearSearch.trim().toLowerCase();
  const isWep = wikiState.gearKind === "weps";

  let tableHtml = "";
  if (isWep) {
    const list = WEP_LIST.filter((w) => {
      if (wikiState.gearRole !== "ALL" && w.wt !== wikiState.gearRole) return false;
      if (wikiState.gearRank !== "ALL" && w.r !== wikiState.gearRank) return false;
      if (q) {
        const hay = `${w.n} ${w.id} ${w.p} ${w.sn} ${w.descR1 || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    tableHtml = `
      <div class="dil-table-wrap" style="margin-top:10px;">
        <table class="dil-table">
          <thead>
            <tr>
              <th>音擎</th>
              <th>职业 / 稀有度</th>
              <th>Lv.60 白值与副属性</th>
              <th>特效摘要</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((w) => {
                const subTxt =
                  w.sn === "Anomaly Proficiency"
                    ? `异常精通 +${Math.round(w.sv || 0)}`
                    : `${SN_ZH[w.sn] || w.sn} +${((w.sv || 0) * 100).toFixed(1)}%`;
                const owner = SC_CHARS.find((c) => c.sig === w.id);
                return `
                  <tr>
                    <td>
                      <div class="row" style="gap:8px;flex-wrap:nowrap;">
                        ${renderWeaponThumb(w.id, w.n, w.r, "wep-sm")}
                        <div>
                          <strong>${escHtml(w.n)}</strong>
                          ${owner ? `<span class="badge b-info">${escHtml(owner.n)}专</span>` : ""}
                        </div>
                      </div>
                    </td>
                    <td><span class="badge">${escHtml(w.r)}级 · ${escHtml(w.p)}</span></td>
                    <td class="mono" style="font-size:11.5px;">${w.bdef && !w.batk ? `基础防 ${w.bdef}` : `基础攻 ${w.batk}${w.bdef ? ` / 防 ${w.bdef}` : ""}`} · <strong>${escHtml(subTxt)}</strong></td>
                    <td class="muted" style="font-size:11.5px;max-width:440px;">${escHtml(w.descR1 || "内置精算模型已完整建模")}</td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else {
    const sets = Object.values(DISC_SETS).filter((s) => {
      if (s.id === "无") return false;
      if (q) {
        const hay = `${s.name} ${s.id} ${s.d2 || ""} ${s.d4 || ""} ${s.cat || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    tableHtml = `
      <div class="dil-table-wrap" style="margin-top:10px;">
        <table class="dil-table">
          <thead>
            <tr>
              <th>驱动盘套装</th>
              <th>定位标签</th>
              <th>2 件套效果</th>
              <th>4 件套效果</th>
            </tr>
          </thead>
          <tbody>
            ${sets
              .map(
                (s) => `
              <tr>
                <td>
                  <div class="row" style="gap:8px;flex-wrap:nowrap;">
                    ${renderDiscVinyl(s.id, s.name, "disc-sm")}
                    <strong>${escHtml(s.name)}</strong>
                  </div>
                </td>
                <td>
                  <span class="badge">${escHtml(s.cat || "通用")}</span>
                  ${s.roleReq ? `<span class="badge b-warn">限${escHtml(s.roleReq)}</span>` : ""}
                </td>
                <td style="font-size:12px;">${escHtml(s.d2 || "-")}</td>
                <td style="font-size:12px;max-width:460px;">${escHtml(s.d4 || "-")}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  const isBangboo = wikiState.gearKind === "bangboos";
  const realBangboos = BANGBOOS.filter((b) => b.id !== "none");
  if (isBangboo) {
    const filteredBb = realBangboos.filter((b) => {
      if (q && !`${b.n} ${b.camp || ""} ${b.desc || ""} ${b.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
    tableHtml = `
      <div class="table-wrap">
        <table class="wiki-table">
          <thead>
            <tr>
              <th>邦布名称</th>
              <th>稀有度</th>
              <th>属性 / 阵营</th>
              <th>协同增益与效果摘要</th>
            </tr>
          </thead>
          <tbody>
            ${filteredBb
              .map(
                (b) => `
              <tr>
                <td><div class="row" style="gap:8px;align-items:center;">${renderBangbooAvatar(b.id, b.n, b.r, b.elem, "bb-sm")}<strong>${escHtml(b.n)}</strong></div></td>
                <td class="mono"><span class="badge ${b.r === "S" ? "b-warn" : ""}" data-no-i18n>${escHtml(b.r)}</span></td>
                <td>${escHtml(b.camp || "通用")}</td>
                <td style="font-size:12px;max-width:460px;">${escHtml(b.desc || "-")}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <div class="card">
      <div class="wiki-filter-bar">
        <div class="ws-tabs" style="margin:0;">
          <button type="button" class="tab-btn ${isWep ? "active" : ""}" data-wg-kind="weps">全音擎图鉴 (${WEP_LIST.length})</button>
          <button type="button" class="tab-btn ${wikiState.gearKind === "discs" ? "active" : ""}" data-wg-kind="discs">全驱动盘套装 (${Object.keys(DISC_SETS).length - 1})</button>
          <button type="button" class="tab-btn ${isBangboo ? "active" : ""}" data-wg-kind="bangboos">全邦布图鉴 (${realBangboos.length})</button>
        </div>
        <input type="text" id="wikiGearSearch" placeholder="搜索名称 / 效果关键字..." value="${escHtml(wikiState.gearSearch)}" style="width:210px;">
        ${
          isWep
            ? `
          <div class="pill-bar">
            ${["ALL", "S", "A", "B"]
              .map(
                (rk) =>
                  `<button type="button" class="pill ${wikiState.gearRank === rk ? "active" : ""}" data-wg-rank="${rk}">${rk === "ALL" ? "全稀有度" : `${rk}级`}</button>`
              )
              .join("")}
          </div>
          <div class="pill-bar">
            <button type="button" class="pill ${wikiState.gearRole === "ALL" ? "active" : ""}" data-wg-role="ALL">全职业</button>
            ${ALL_SPECIALTIES.map(
              (sp) => `<button type="button" class="pill ${wikiState.gearRole === sp.wt ? "active" : ""}" data-wg-role="${sp.wt}">${sp.zh}</button>`
            ).join("")}
          </div>
        `
            : ""
        }
      </div>
      ${tableHtml}
    </div>
  `;
}

function renderGlossaryTab(): string {
  const entries: Array<{ term: string; en: string; desc: string }> = [
    { term: "DPS / DPR", en: "Damage Per Second / Rotation", desc: "DPS 是每秒平均伤害（DPR ÷ 一轮循环秒数），反映带合轴压缩后的实战通关速度；DPR 是单轮完整爆发的总伤害（不除以循环时间）。" },
    { term: "词条 / 有效副词条", en: "Substat Rolls", desc: "驱动盘强化产生的有效属性条数（如暴击率 +2.4%、暴伤 +4.8%、大攻击 +3%、异常精通 +9）。28 词条≈主流小毕业，32+ 词条≈高练毕业。" },
    { term: "局外面板 vs 局内面板", en: "Sheet vs Combat Stats", desc: "局外初始面板仅包含白值 + 音擎副属性 + 驱动盘2件套/主副词条；所有音擎被动特效、4件套特效与队友Buff均属局内加成，不计入「初始生命/初始掌控/初始防御」阈值，且局内百分比按局外总面板二次相乘。" },
    { term: "合轴 / 脱手帧", en: "Swap-Cancel / Off-field Frames", desc: "在角色长动画招式出手后立刻切人，前一名角色会在后台把动画播完，实现双人同屏并行输出，大幅缩短一轮循环秒数（实轴）。" },
    { term: "失衡 / 破韧", en: "Stun / Daze", desc: "攻击打满首领失衡条后进入失衡期（默认 150% 易伤倍率，持续 12s），是直伤主C倾泻连携技与终结技的核心爆发窗口；元素弱点(-20%抗)同样放大失衡值 ×1.20。" },
    { term: "拐 / 吃拐 / 吃拐倍率", en: "Buffer / Buff Amplification", desc: "「拐」指提供增伤、攻击、减防、减抗、双暴等增益的辅助角色；「吃拐倍率」= 主C在当前队伍的伤害 ÷ 主C单人无拐裸伤。" },
    { term: "独立乘区 & 稀释", en: "Multipliers & Dilution", desc: "除基础/双暴/通用增伤/防御/抗性/失衡外，异常增伤、紊乱增伤、贯穿增伤、锐化增伤、污染直伤与减易伤区均为独立乘算区；减防与秽盾+80%加防加算、与穿透率乘算。" },
    { term: "寻优 / 6盘合法性", en: "Optimizer & 6-Disc Legality", desc: "在给定有效词条预算下，严格按真实6盘物理约束（主副词条互斥、单盘单属性≤6条、总升级≤5次）精确求解全队4+2套装、主词条与副词条，并自动规避光环撞车。" },
    { term: "限定金 / 0+1 / M6R5", en: "Limited Gold Pulls", desc: "限定金 = 队伍中限定 S 级角色（含影画）与限定 S 级音擎的抽取总数。0+1 表示 0 影（M0 本体）+ 1 精专属音擎（R1）；M6R5 表示满影画 6 影 + 满精炼 5 精。" },
    { term: "光环撞车", en: "Aura Clash", desc: "两名队友同时装备同名全队增益 4 件套（如两套月光骑士或两套静听嘉音）时，套装全队 Buff 不会叠加，造成浪费。" },
    { term: "转模", en: "Stat Conversion", desc: "辅助角色按自身局外初始面板（如初始攻击、初始生命、初始回能、初始掌控）按比例转化为全队增益的机制，达到阈值即可吃满拐力。" },
    { term: "喧响值 / 闪能 / 锋芒", en: "Decibels / Adrenaline / Sharpness", desc: "喧响值为全队共享大招能量槽（上限 3000）；命破消耗闪能(2.0/s)、锋御消耗锋芒，二者均不吃常规回能%词条。" },
    { term: "异常 / 紊乱 / 涡流 / 耀化", en: "Anomaly / Disorder / Vortex / Luminize", desc: "常规异色异常叠加引爆「紊乱」（3.0s ICD）；风化与其他异常触发「涡流」（非紊乱）并附加独立污染直伤区；流明（蕾米埃尔）通过折光增幅队友异常并积蓄虚芒触发耀化。" }
  ];

  return `
    <div class="card">
      <div class="sec-mini-title">绝区零配队与计算器常用术语速查表（新手必读）</div>
      <div class="muted" style="font-size:12px;margin-bottom:12px;">不熟悉数值圈黑话也没关系——下面用通俗语言解释本工作台里出现的高频术语。</div>
      <div class="wiki-glossary-grid">
        ${entries
          .map(
            (e) => `
          <div class="wiki-glossary-card">
            <div class="wiki-glossary-head">
              <strong>${escHtml(e.term)}</strong>
              <span class="muted mono" style="font-size:11px;" data-no-i18n>${escHtml(e.en)}</span>
            </div>
            <div class="wiki-glossary-desc">${escHtml(e.desc)}</div>
          </div>
        `
          )
          .join("")}
      </div>
    </div>
  `;
}

export function renderMechanicsWikiSection(): void {
  const wrap = document.getElementById("sec07WikiBody");
  if (!wrap) return;
  const view = appStore.state.studioView || "build";
  if (view !== "wiki" && view !== "all") return;

  const tabs: Array<{ id: WikiTab; label: string }> = [
    { id: "glossary", label: "新手术语速查表" },
    { id: "formulas", label: "伤害公式与异常系数" },
    { id: "agents", label: `全 ${SC_CHARS.length} 代理人帧数与底层表` },
    { id: "energy", label: "回能与喧响阈值计算器" },
    { id: "gear", label: "音擎 & 驱动盘图鉴速查" }
  ];

  let bodyHtml = "";
  if (wikiState.tab === "glossary") bodyHtml = renderGlossaryTab();
  else if (wikiState.tab === "formulas") bodyHtml = renderFormulasTab();
  else if (wikiState.tab === "agents") bodyHtml = renderAgentsTab();
  else if (wikiState.tab === "energy") bodyHtml = renderEnergyCalcTab();
  else bodyHtml = renderGearCodexTab();

  wrap.innerHTML = `
    <div class="ws-tabs" role="tablist" aria-label="机制百科分类" style="margin-bottom:12px;">
      ${tabs
        .map(
          (t) =>
            `<button type="button" role="tab" aria-selected="${wikiState.tab === t.id}" class="tab-btn ${wikiState.tab === t.id ? "active" : ""}" data-wiki-tab="${t.id}">${escHtml(t.label)}</button>`
        )
        .join("")}
    </div>
    <div id="wikiTabBody">${bodyHtml}</div>
  `;

  bindWikiEvents(wrap);
  if (appStore.state.lang !== "zh") {
    localizeDOM(wrap, appStore.state.lang || "zh");
  }
}

function rerenderWikiBody(wrap: HTMLElement, anchorEl?: HTMLElement | null, anchorSelector?: string): void {
  const bodyEl = wrap.querySelector<HTMLElement>("#wikiTabBody");
  if (!bodyEl) {
    renderMechanicsWikiSection();
    return;
  }
  runWithPreservedScroll(
    () => {
      wrap.querySelectorAll<HTMLButtonElement>("[data-wiki-tab]").forEach((b) => {
        const isSel = b.dataset.wikiTab === wikiState.tab;
        b.classList.toggle("active", isSel);
        b.setAttribute("aria-selected", isSel ? "true" : "false");
      });
      let bodyHtml = "";
      if (wikiState.tab === "glossary") bodyHtml = renderGlossaryTab();
      else if (wikiState.tab === "formulas") bodyHtml = renderFormulasTab();
      else if (wikiState.tab === "agents") bodyHtml = renderAgentsTab();
      else if (wikiState.tab === "energy") bodyHtml = renderEnergyCalcTab();
      else bodyHtml = renderGearCodexTab();
      bodyEl.innerHTML = bodyHtml;
      bindWikiBodyEvents(wrap, bodyEl);
      if (appStore.state.lang !== "zh") {
        localizeDOM(bodyEl, appStore.state.lang || "zh");
      }
    },
    { anchorEl, anchorSelector, lockEls: [bodyEl] }
  );
}

function bindWikiEvents(wrap: HTMLElement): void {
  wrap.querySelectorAll<HTMLButtonElement>("[data-wiki-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = (btn.dataset.wikiTab as WikiTab) || "formulas";
      if (nextTab === wikiState.tab) return;
      wikiState.tab = nextTab;
      rerenderWikiBody(wrap, btn);
    });
  });
  bindTablistKeyboard(wrap.querySelector<HTMLElement>('.wiki-tabs[role="tablist"]'));

  const bodyEl = wrap.querySelector<HTMLElement>("#wikiTabBody");
  if (bodyEl) bindWikiBodyEvents(wrap, bodyEl);
}

function bindInPlaceTableSearch(
  inputEl: HTMLInputElement | null,
  bodyEl: HTMLElement,
  onSyncQuery: (val: string) => void
): void {
  if (!inputEl) return;
  let composing = false;
  const applyFilter = () => {
    const q = (inputEl.value || "").trim().toLowerCase();
    onSyncQuery(inputEl.value);
    const rows = bodyEl.querySelectorAll<HTMLTableRowElement>("tbody tr");
    rows.forEach((tr) => {
      const text = (tr.textContent || "").toLowerCase();
      tr.hidden = Boolean(q && !text.includes(q));
    });
  };
  inputEl.addEventListener("compositionstart", () => { composing = true; });
  inputEl.addEventListener("compositionend", () => { composing = false; applyFilter(); });
  inputEl.addEventListener("input", (e: any) => {
    onSyncQuery(inputEl.value);
    if (composing || e.isComposing) return;
    applyFilter();
  });
}

function bindWikiBodyEvents(wrap: HTMLElement, bodyEl: HTMLElement): void {
  const lvDet = bodyEl.querySelector<HTMLDetailsElement>("#wikiLvDetails");
  lvDet?.addEventListener("toggle", () => {
    wikiState.lvTableOpen = !!lvDet.open;
  });

  // Agents filter bindings (IME-safe in-place row filter — never tears down input or breaks composition)
  const aSearch = bodyEl.querySelector<HTMLInputElement>("#wikiAgentSearch");
  bindInPlaceTableSearch(aSearch, bodyEl, (v) => { wikiState.agentSearch = v; });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wa-elem]").forEach((b) => {
    b.addEventListener("click", () => {
      wikiState.agentElem = b.dataset.waElem || "ALL";
      rerenderWikiBody(wrap, b, `[data-wa-elem="${wikiState.agentElem}"]`);
    });
  });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wa-role]").forEach((b) => {
    b.addEventListener("click", () => {
      wikiState.agentRole = b.dataset.waRole || "ALL";
      rerenderWikiBody(wrap, b, `[data-wa-role="${wikiState.agentRole}"]`);
    });
  });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wiki-deploy]").forEach((b) => {
    b.addEventListener("click", () => {
      const cid = b.dataset.wikiDeploy;
      if (!cid) return;
      appStore.state.studioView = "build";
      assignCharacterToSlot(0, cid);
    });
  });

  // Energy calculator bindings
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-er-sync-slot]").forEach((b) => {
    b.addEventListener("click", () => {
      const slotIdx = Number(b.dataset.erSyncSlot);
      syncEnergyFromSlot(slotIdx);
      rerenderWikiBody(wrap, b, `[data-er-sync-slot="${slotIdx}"]`);
    });
  });
  const bindErNum = (id: string, key: keyof EnergyCalcState) => {
    const el = bodyEl.querySelector<HTMLInputElement>(`#${id}`);
    el?.addEventListener("change", (ev: any) => {
      (wikiState.energy as any)[key] = parseFloat(ev.target.value) || 0;
      rerenderWikiBody(wrap, el, `#${id}`);
    });
  };
  const erPickBtn = bodyEl.querySelector<HTMLButtonElement>("#erAgentPickBtn");
  erPickBtn?.addEventListener("click", () => {
    openAgentPickerModal({
      title: "选择目标代理人（回能 / 喧响测算）",
      currentCid: wikiState.energy.cid,
      allowClear: false,
      returnFocusEl: erPickBtn,
      onSelect: (cid) => {
        if (!cid) return;
        const ch = CHAR_MAP[cid];
        if (!ch) return;
        wikiState.energy.cid = cid;
        wikiState.energy.baseEr = Number((ch.er || 1.2).toFixed(2));
        const w = SC_WEPS[ch.sig];
        const weff = w ? getWeaponEffects(ch, w, w.r === "S" ? 1 : 5, {}, null) : null;
        wikiState.energy.wepErPct = Math.round((weff?.init_er_pct || 0) * 100);
        wikiState.energy.wepErFlat = Number((weff?.c_er_flat || 0).toFixed(2));
        wikiState.energy.wepErRate = Math.round((weff?.c_er_rate || 0) * 100);
        rerenderWikiBody(wrap, erPickBtn, "#erAgentPickBtn");
      }
    });
  });
  bindErNum("er_base", "baseEr");
  bindErNum("er_cycle", "cycleSec");
  bindErNum("er_wep_pct", "wepErPct");
  bindErNum("er_wep_flat", "wepErFlat");
  bindErNum("er_wep_rate", "wepErRate");
  bindErNum("er_ex_cnt", "exCount");
  bindErNum("er_ex_cost", "exCost");
  bindErNum("er_active", "activeEnergyGen");
  bindErNum("er_team", "teamEnergyRestore");
  bindErNum("er_dec_cap", "decibelCap");
  bindErNum("er_dec_gen", "decibelPerCycle");
  const er2pc = bodyEl.querySelector<HTMLInputElement>("#er_2pc");
  er2pc?.addEventListener("change", (ev: any) => {
    wikiState.energy.has2pcEr = !!ev.target.checked;
    rerenderWikiBody(wrap, er2pc, "#er_2pc");
  });
  const erD6 = bodyEl.querySelector<HTMLInputElement>("#er_d6");
  erD6?.addEventListener("change", (ev: any) => {
    wikiState.energy.hasD6Er = !!ev.target.checked;
    rerenderWikiBody(wrap, erD6, "#er_d6");
  });

  // Gear codex bindings
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wg-kind]").forEach((b) => {
    b.addEventListener("click", () => {
      const k = b.dataset.wgKind;
      wikiState.gearKind = k === "discs" ? "discs" : k === "bangboos" ? "bangboos" : "weps";
      rerenderWikiBody(wrap, b, `[data-wg-kind="${wikiState.gearKind}"]`);
    });
  });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wg-rank]").forEach((b) => {
    b.addEventListener("click", () => {
      wikiState.gearRank = b.dataset.wgRank || "ALL";
      rerenderWikiBody(wrap, b, `[data-wg-rank="${wikiState.gearRank}"]`);
    });
  });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-wg-role]").forEach((b) => {
    b.addEventListener("click", () => {
      wikiState.gearRole = b.dataset.wgRole || "ALL";
      rerenderWikiBody(wrap, b, `[data-wg-role="${wikiState.gearRole}"]`);
    });
  });
  const gSearch = bodyEl.querySelector<HTMLInputElement>("#wikiGearSearch");
  bindInPlaceTableSearch(gSearch, bodyEl, (v) => { wikiState.gearSearch = v; });

  // Suppress unused import warning while allowing future cross-view actions
  void triggerRefreshUI;
}
