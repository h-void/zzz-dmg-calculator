// ============================================================================
// ZZZ v3.4 Unified Limited-Gold Cost & Free/Gifted S-Rank Exemption Engine
// ============================================================================
// Rules aligned with actual ZZZ v1.4 - v3.4 welfare history:
//   - A-Rank agents & A-Rank W-Engines: 0 limited gold, not Limited S.
//   - Standard S-Rank agents (猫又/11号/格莉丝/珂蕾妲/莱卡恩/丽娜) & Standard S W-Engines:
//       0 limited gold (any M/R), not Limited S.
//   - v3.0 Main-story free M6+R5 S-Rank: 佩洛伊斯 (1551) + 日冕遗蜕 (14155):
//       0 limited gold (M0-M6, R1-R5), not Limited S.
//   - Direct Login Giveaway Limited S-Rank (0-mindscape base copy free):
//       v1.4 浅羽悠真 (1201), v2.5 照 (1341), v3.4 知更鸟 (1661):
//       M0 base copy = 0 limited gold & does NOT count as a Limited S agent;
//       pulled mindscapes M1..M6 cost `m` limited gold & count as Limited S.
//       Their limited S signature W-Engine still costs `ref` limited gold.
//   - v3.1 2nd Anniversary 5-Pick-1 Selector (AT MOST ONE 0+1 per team):
//       简 (1261 + 14126), 零号·安比 (1381 + 14138), 「扳机」 (1361 + 14136),
//       卢西娅 (1451 + 14145), 雨果 (1291 + 14129):
//       Each team automatically assigns the single 3.1 selector exemption to whichever
//       eligible candidate minimizes (totalGold, limitedSAgentCount):
//       - Up to 1 base copy (M0) of the chosen agent is 0 gold & not Limited S
//         (M1+ extra mindscapes still cost `m` gold & count as Limited S).
//       - Up to 1 copy (R1) of that chosen agent's matching signature W-Engine is 0 gold
//         (R2..R5 extra refinements cost `ref - 1` gold).
// ============================================================================

import { CHAR_MAP, NON_LIM_S_CHARS, NON_LIM_S_WEPS, SC_WEPS } from "../data/store";
import type { AgentDef, SlotConfig, WEngineDef } from "../types";

export const PERMA_FREE_FULL_S_CHARS = new Set<string>(["1551"]);

export const DIRECT_GIVEAWAY_M0_CHARS: Record<string, string> = {
  "1661": "v3.4登录赠送0影",
  "1201": "v1.4登录赠送0影",
  "1341": "v2.5登录赠送0影"
};

export interface Anniv31PoolEntry {
  cid: string;
  sigWid: string;
  label: string;
}

export const ANNIV_31_SELECTOR_POOL: Record<string, Anniv31PoolEntry> = {
  "1261": { cid: "1261", sigWid: "14126", label: "v3.1二周年五选一(0+1)" },
  "1381": { cid: "1381", sigWid: "14138", label: "v3.1二周年五选一(0+1)" },
  "1361": { cid: "1361", sigWid: "14136", label: "v3.1二周年五选一(0+1)" },
  "1451": { cid: "1451", sigWid: "14145", label: "v3.1二周年五选一(0+1)" },
  "1291": { cid: "1291", sigWid: "14129", label: "v3.1二周年五选一(0+1)" }
};

export interface SlotGoldDetail {
  slotIdx: number;
  cid: string;
  agentName: string;
  m: number;
  wid: string;
  wepName: string;
  wepRank: string;
  ref: number;
  agentGold: number;
  wepGold: number;
  totalGold: number;
  countsAsLimitedSAgent: boolean;
  exemptReason: string | null;
  wepExemptReason: string | null;
}

export interface TeamGoldBreakdown {
  totalGold: number;
  agentGold: number;
  wepGold: number;
  limitedSAgentCount: number;
  hasLimitedS: boolean;
  anniv31UsedCid: string | null;
  anniv31UsedName: string | null;
  anniv31SavedGold: number;
  exemptNotes: string[];
  slots: SlotGoldDetail[];
}

function evaluateWithAnnivChoice(
  slots: Array<Partial<SlotConfig> | null | undefined>,
  annivCid: string | null,
  charMap: Record<string, AgentDef>,
  wepMap: Record<string, WEngineDef>
): TeamGoldBreakdown {
  const annivEntry = annivCid ? ANNIV_31_SELECTOR_POOL[annivCid] : null;
  let annivAgentUsed = false;
  let annivWepUsed = false;
  let annivSavedGold = 0;

  let totalAgentGold = 0;
  let totalWepGold = 0;
  let limitedSAgentCount = 0;
  const details: SlotGoldDetail[] = [];
  const exemptNotes: string[] = [];

  for (let i = 0; i < slots.length; i++) {
    const sl = slots[i];
    if (!sl || !sl.cid || !charMap[sl.cid]) continue;
    const ch = charMap[sl.cid];
    const m = Math.max(0, Math.min(6, Math.round(Number(sl.m ?? (ch.r === "A" ? 6 : 0)) || 0)));
    const w = sl.wid ? wepMap[sl.wid] : null;
    const ref = w ? Math.max(1, Math.min(5, Math.round(Number(sl.ref ?? (w.r === "S" ? 1 : 5)) || 1))) : 0;

    // 1) Agent limited gold & Limited-S classification
    let agentGold = 0;
    let countsAsLimitedSAgent = false;
    let exemptReason: string | null = null;

    if (ch.r === "S") {
      if (PERMA_FREE_FULL_S_CHARS.has(ch.id)) {
        agentGold = 0;
        countsAsLimitedSAgent = false;
        exemptReason = "v3.0主线满配免费";
        exemptNotes.push(`${ch.n}(主线满配0金)`);
      } else if (NON_LIM_S_CHARS.has(ch.id)) {
        agentGold = 0;
        countsAsLimitedSAgent = false;
        exemptReason = "常驻S";
      } else if (DIRECT_GIVEAWAY_M0_CHARS[ch.id]) {
        agentGold = m;
        countsAsLimitedSAgent = m >= 1;
        exemptReason = DIRECT_GIVEAWAY_M0_CHARS[ch.id];
        exemptNotes.push(`${ch.n}0影免算(${DIRECT_GIVEAWAY_M0_CHARS[ch.id]})`);
      } else if (annivEntry && ch.id === annivEntry.cid && !annivAgentUsed) {
        annivAgentUsed = true;
        annivSavedGold += 1;
        agentGold = m;
        countsAsLimitedSAgent = m >= 1;
        exemptReason = annivEntry.label;
      } else {
        agentGold = 1 + m;
        countsAsLimitedSAgent = true;
      }
    }

    // 2) W-Engine limited gold
    let wepGold = 0;
    let wepExemptReason: string | null = null;
    if (w && w.r === "S") {
      if (w.id === "14155") {
        wepGold = 0;
        wepExemptReason = "v3.0主线满精免费";
      } else if (NON_LIM_S_WEPS.has(w.id)) {
        wepGold = 0;
        wepExemptReason = "常驻S音擎";
      } else if (annivEntry && w.id === annivEntry.sigWid && !annivWepUsed) {
        annivWepUsed = true;
        annivSavedGold += 1;
        wepGold = Math.max(0, ref - 1);
        wepExemptReason = annivEntry.label;
      } else {
        wepGold = ref;
      }
    }

    if (countsAsLimitedSAgent) limitedSAgentCount++;
    totalAgentGold += agentGold;
    totalWepGold += wepGold;

    details.push({
      slotIdx: i,
      cid: ch.id,
      agentName: ch.n,
      m,
      wid: w ? w.id : "",
      wepName: w ? w.n : "",
      wepRank: w ? w.r : "A",
      ref,
      agentGold,
      wepGold,
      totalGold: agentGold + wepGold,
      countsAsLimitedSAgent,
      exemptReason,
      wepExemptReason
    });
  }

  const annivUsedAny = annivAgentUsed || annivWepUsed;
  const annivUsedName = annivEntry && annivUsedAny ? charMap[annivEntry.cid]?.n || annivEntry.cid : null;
  if (annivUsedAny && annivUsedName) {
    const scopeTxt = annivAgentUsed && annivWepUsed ? "0+1" : annivAgentUsed ? "0影本体" : "R1专武";
    exemptNotes.push(`3.1二周年五选一免算: ${annivUsedName}(${scopeTxt})`);
  }

  return {
    totalGold: totalAgentGold + totalWepGold,
    agentGold: totalAgentGold,
    wepGold: totalWepGold,
    limitedSAgentCount,
    hasLimitedS: limitedSAgentCount > 0,
    anniv31UsedCid: annivUsedAny ? annivCid : null,
    anniv31UsedName: annivUsedName,
    anniv31SavedGold: annivSavedGold,
    exemptNotes,
    slots: details
  };
}

/**
 * Computes exact limited-gold cost and Limited-S classification for a team,
 * automatically assigning the single v3.1 2nd Anniversary 5-pick-1 (0+1)
 * exemption to the candidate that minimizes total gold & limited-S count.
 */
export function analyzeTeamGoldCost(
  slots: Array<Partial<SlotConfig> | null | undefined>,
  charMap: Record<string, AgentDef> = CHAR_MAP,
  wepMap: Record<string, WEngineDef> = SC_WEPS
): TeamGoldBreakdown {
  const validSlots = (slots || []).filter((s): s is Partial<SlotConfig> => Boolean(s && s.cid && charMap[s.cid]));
  if (validSlots.length === 0) {
    return {
      totalGold: 0,
      agentGold: 0,
      wepGold: 0,
      limitedSAgentCount: 0,
      hasLimitedS: false,
      anniv31UsedCid: null,
      anniv31UsedName: null,
      anniv31SavedGold: 0,
      exemptNotes: [],
      slots: []
    };
  }

  // Fast path: collect only relevant 3.1 selector candidates present in this team
  const relevantCids: string[] = [];
  const seen = new Set<string>();
  for (const sl of validSlots) {
    if (sl.cid && ANNIV_31_SELECTOR_POOL[sl.cid] && !seen.has(sl.cid)) {
      seen.add(sl.cid);
      relevantCids.push(sl.cid);
    }
  }
  for (const sl of validSlots) {
    if (!sl.wid) continue;
    for (const entry of Object.values(ANNIV_31_SELECTOR_POOL)) {
      if (entry.sigWid === sl.wid && !seen.has(entry.cid)) {
        seen.add(entry.cid);
        relevantCids.push(entry.cid);
      }
    }
  }

  if (relevantCids.length === 0) {
    return evaluateWithAnnivChoice(slots, null, charMap, wepMap);
  }

  let best = evaluateWithAnnivChoice(slots, relevantCids[0], charMap, wepMap);
  for (let k = 1; k < relevantCids.length; k++) {
    const cand = evaluateWithAnnivChoice(slots, relevantCids[k], charMap, wepMap);
    const better =
      cand.totalGold < best.totalGold ||
      (cand.totalGold === best.totalGold && cand.limitedSAgentCount < best.limitedSAgentCount) ||
      (cand.totalGold === best.totalGold &&
        cand.limitedSAgentCount === best.limitedSAgentCount &&
        cand.anniv31SavedGold > best.anniv31SavedGold);
    if (better) best = cand;
  }
  return best;
}

/**
 * Formats a concise human-readable gold breakdown tooltip for any team.
 */
export function formatTeamGoldTooltip(bd: TeamGoldBreakdown): string {
  if (!bd.slots.length) return "空编队：0 限定金";
  const parts = bd.slots.map((s) => {
    const invest = s.wepRank === "S" ? `${s.m}+${s.ref}` : `M${s.m}·A${s.ref}`;
    const tags: string[] = [];
    if (s.exemptReason) tags.push(s.exemptReason);
    if (s.wepExemptReason && s.wepExemptReason !== s.exemptReason) tags.push(`音擎:${s.wepExemptReason}`);
    const tagStr = tags.length ? `[${tags.join("/")}]` : "";
    return `${s.agentName}(${invest})=${s.totalGold}金${tagStr}`;
  });
  const limStr = bd.hasLimitedS ? `含 ${bd.limitedSAgentCount} 名限定S` : "不含限定S（零限平民）";
  return `总计 ${bd.totalGold} 限定金（${limStr}）\n${parts.join(" · ")}`;
}
