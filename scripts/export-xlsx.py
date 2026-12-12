#!/usr/bin/env python3
"""
Zero-dependency Python 3.12 OOXML (.xlsx) Exporter for ZZZ v3.4.1 Research Reports.

Generates valid, styled multi-sheet Excel workbooks directly from the JSON outputs
produced by:
  - scripts/calc-dilution.mjs           -> docs/reports/zzz-v3.4-dilution-analysis.xlsx
  - scripts/calc-wengine-mindscape.mjs  -> docs/reports/zzz-v3.4.1-investment-analysis.xlsx
  - scripts/calc-meta-research.mjs      -> docs/reports/zzz-v3.4.1-meta-research.xlsx

Requires ONLY Python standard library (zipfile + xml.sax.saxutils + json) — works
cleanly even when `openpyxl` is not installed.

Usage:
  python3 scripts/export-xlsx.py --kind dilution
  python3 scripts/export-xlsx.py --kind investment
  python3 scripts/export-xlsx.py --kind meta
  python3 scripts/export-xlsx.py --kind all
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import zipfile
from pathlib import Path
from typing import Any, Sequence
from xml.sax.saxutils import escape

REPO_ROOT = Path(__file__).resolve().parent.parent
REPORTS_DIR = REPO_ROOT / "docs" / "reports"


def col_letter(idx: int) -> str:
    """Convert 1-based column index to Excel column letters (1->A, 27->AA)."""
    out = []
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out.append(chr(65 + rem))
    return "".join(reversed(out))


def display_width(val: Any) -> int:
    """Estimate visual column width accounting for wide CJK characters."""
    s = str(val or "")
    w = 0
    for ch in s:
        w += 2 if ord(ch) > 127 else 1
    return w


# Style indices in xl/styles.xml:
# 0: default text
# 1: title banner (bold 13pt, navy fill, white text)
# 2: subtitle / note (italic 9.5pt, light slate fill)
# 3: table header (bold 10pt, dark slate fill, white text, centered)
# 4: integer #,##0
# 5: signed/plain percent 0.0%
# 6: decimal 0.00
# 7: decimal 0.000
# 8: alt-row text (light gray tint)
# 9: alt-row integer
# 10: alt-row percent
# 11: alt-row decimal 0.00
# 12: alt-row decimal 0.000

STYLES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="#,##0"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
    <numFmt numFmtId="166" formatCode="0.00"/>
    <numFmt numFmtId="167" formatCode="0.000"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF475569"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="13">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="167" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="165" fontId="0" fillId="4" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="166" fontId="0" fillId="4" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="167" fontId="0" fillId="4" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>
"""


def build_sheet_xml(
    title: str,
    subtitle: str,
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    col_formats: Sequence[str],
) -> str:
    """
    Build a worksheet XML string.
    col_formats items: 'str' | 'int' | 'pct' | 'dec2' | 'dec3'
    """
    ncols = max(1, len(headers))
    widths = [max(10, min(52, display_width(h) + 4)) for h in headers]
    for row in rows[:200]:
        for i, val in enumerate(row):
            if i < ncols:
                est = 12 if col_formats[i] in ("int", "pct", "dec2", "dec3") else display_width(val) + 3
                widths[i] = max(widths[i], min(54, est))

    cols_xml = "".join(
        f'<col min="{i}" max="{i}" width="{widths[i - 1]}" customWidth="1"/>'
        for i in range(1, ncols + 1)
    )

    def make_cell(ref: str, val: Any, fmt: str, style_id: int) -> str:
        if val is None or val == "":
            return f'<c r="{ref}" s="{style_id}"/>'
        if fmt in ("int", "pct", "dec2", "dec3") and isinstance(val, (int, float)) and not isinstance(val, bool):
            return f'<c r="{ref}" s="{style_id}"><v>{val}</v></c>'
        txt = escape(str(val))
        return f'<c r="{ref}" t="inlineStr" s="{style_id}"><is><t xml:space="preserve">{txt}</t></is></c>'

    row_xmls: list[str] = []
    # Row 1: Title
    row_xmls.append(f'<row r="1" ht="26" customHeight="1">{make_cell("A1", title, "str", 1)}</row>')
    # Row 2: Subtitle
    row_xmls.append(f'<row r="2" ht="20" customHeight="1">{make_cell("A2", subtitle, "str", 2)}</row>')
    # Row 3: Header
    hdr_cells = "".join(make_cell(f"{col_letter(i + 1)}3", h, "str", 3) for i, h in enumerate(headers))
    row_xmls.append(f'<row r="3" ht="26" customHeight="1">{hdr_cells}</row>')

    fmt_to_style = {
        "str": (0, 8),
        "int": (4, 9),
        "pct": (5, 10),
        "dec2": (6, 11),
        "dec3": (7, 12),
    }

    for r_idx, row in enumerate(rows, start=4):
        alt = (r_idx % 2 == 1)
        cells = []
        for c_idx in range(ncols):
            val = row[c_idx] if c_idx < len(row) else ""
            fmt = col_formats[c_idx] if c_idx < len(col_formats) else "str"
            st_pair = fmt_to_style.get(fmt, (0, 8))
            cells.append(make_cell(f"{col_letter(c_idx + 1)}{r_idx}", val, fmt, st_pair[1] if alt else st_pair[0]))
        row_xmls.append(f'<row r="{r_idx}" ht="20" customHeight="1">{"".join(cells)}</row>')

    last_col = col_letter(ncols)
    merge_xml = (
        f'<mergeCells count="2">'
        f'<mergeCell ref="A1:{last_col}1"/>'
        f'<mergeCell ref="A2:{last_col}2"/>'
        f"</mergeCells>"
        if ncols > 1
        else ""
    )

    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>'
        "</sheetView></sheetViews>"
        f"<cols>{cols_xml}</cols>"
        f"<sheetData>{''.join(row_xmls)}</sheetData>"
        f"{merge_xml}"
        "</worksheet>"
    )


def write_xlsx(out_path: Path, sheets: list[tuple[str, str, str, Sequence[str], Sequence[Sequence[Any]], Sequence[str]]]) -> None:
    """Write a complete valid OOXML .xlsx file from sheet specifications."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet_entries = []
    rel_entries = []
    override_entries = []

    for idx, (sheet_name, *_rest) in enumerate(sheets, start=1):
        safe_name = sheet_name[:31].replace("/", "-").replace("\\", "-").replace("*", "").replace("?", "").replace(":", "").replace("[", "").replace("]", "")
        sheet_entries.append(f'<sheet name="{escape(safe_name)}" sheetId="{idx}" r:id="rId{idx}"/>')
        rel_entries.append(
            f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>'
        )
        override_entries.append(
            f'<Override PartName="/xl/worksheets/sheet{idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        )

    style_rid = len(sheets) + 1
    rel_entries.append(
        f'<Relationship Id="rId{style_rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    )

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        f"{''.join(override_entries)}"
        "</Types>"
    )

    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f"<sheets>{''.join(sheet_entries)}</sheets>"
        "</workbook>"
    )

    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f"{''.join(rel_entries)}"
        "</Relationships>"
    )

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", STYLES_XML)
        for idx, (_name, title, subtitle, headers, rows, fmts) in enumerate(sheets, start=1):
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", build_sheet_xml(title, subtitle, headers, rows, fmts))


def export_dilution(json_path: Path, out_xlsx: Path) -> None:
    d = json.loads(json_path.read_text("utf-8"))
    ver = d.get("version", "3.4.1")
    gen = d.get("generatedAt", "")
    sub = f"ZZZ v{ver} 自动精算生成 ({gen}) · S级0+1 / A级6+5 / 潜能Lv.6 / 28有效词条寻优"

    s1_rows = [
        [
            c["name"], c["rankCfg"], c["wtZh"], c["elemZh"], c["teamLabel"],
            f'{c["setCombo"]} ({c["bestDiscZh"]})', c["combatBase"], c["baseExpand"],
            c["critOrAnomStr"], c["effCritOrApMult"], c["dmgM"], c["defM"], c["resM"],
            c["stunMult"], c["teamDps"], c["subCr"], c["subCd"], c["subStat"],
            c["gDmg30"], c["gCd40"], c["gPen24"], c["gShred20"], c["d5BestZh"], c["diag"],
        ]
        for c in d["charRowsData"]
    ]
    s1 = (
        f"全{len(s1_rows)}角色乘区稀释榜",
        f"绝区零 v{ver} 全 {len(s1_rows)} 角色入队乘区饱和度、词条边际收益与 5 号盘最优解",
        sub,
        [
            "角色", "配置", "定位", "属性", "代表配队", "最优配装", "局内主属", "膨胀×",
            "双暴/精通明细", "双暴/精通区×", "增伤×", "防御×", "抗性×", "失衡×", "全队DPS",
            "+1暴击", "+1暴伤", "+1主属%", "+30%增伤", "+40%暴伤", "+24%穿透", "+20%减防",
            "5号最优", "稀释诊断与配装结论",
        ],
        s1_rows,
        [
            "str", "str", "str", "str", "str", "str", "int", "dec2",
            "str", "dec2", "dec2", "dec3", "dec2", "dec2", "int",
            "pct", "pct", "pct", "pct", "pct", "pct", "pct", "str", "str",
        ],
    )

    stage_keys = [k for k in d.get("stageKeys", []) if k != "none"] or [
        "da_34_armorer", "da_34_encircle", "da_34_blazing",
        "shiyu_341_r1", "shiyu_341_r2", "shiyu_341_r3", "da_veil", "tower_high",
    ]
    s2_rows = []
    for r in d["stageMatrixRows"]:
        row = [r["cat"], r["name"], r["baseDps"], r["baseD5"]]
        for sk in stage_keys:
            row.append(r["perStage"].get(sk, {}).get("gainVsNone", 0))
        row.append(r["shiftNote"])
        s2_rows.append(row)
    s2 = (
        "深渊与式舆天气稀释矩阵",
        f"绝区零 v{ver} {len(s2_rows)} 支主流强队跨危局 / 12·11式舆3间 / 高塔天气增幅与 5 号盘变阵矩阵",
        sub,
        ["体系分类", "预设队伍", "无Buff基准DPS", "基准5号盘", *stage_keys, "跨天气5号盘变阵"],
        s2_rows,
        ["str", "str", "int", "str", *(["pct"] * len(stage_keys)), "str"],
    )

    boss_keys = ["b2_weak", "b3_res", "b4_highdef", "b5_fragile", "b6_aggro", "b7_miasma", "b8_anomres"]
    s3_rows = [
        [
            r["cat"], r["name"], r["baseDps"],
            *[r["perBoss"].get(bk, {}).get("ratio", 1.0) for bk in boss_keys],
            r["perBoss"].get("b1_std", {}).get("sShare", 0),
            r["perBoss"].get("b6_aggro", {}).get("sShare", 0),
        ]
        for r in d["bossMatrixRows"]
    ]
    s3 = (
        "8类首领Boss抗压保持率",
        f"绝区零 v{ver} 8 类首领 Boss 防御 / 抗性 / 失衡 / 秽盾 / 积蓄抗压制保持率（B1标准=100%）",
        sub,
        [
            "体系分类", "预设队伍", "B1标准DPS", "B2顺弱(-20%抗)", "B3逆抗(+20%抗)",
            "B4重甲(1588防)", "B5脆皮(600防)", "B6疯狗(5800韧/8s)", "B7秽盾(+80%防/-25%伤)",
            "B8防异常(1.4x)", "标准失衡占比", "疯狗失衡占比",
        ],
        s3_rows,
        ["str", "str", "int", "pct", "pct", "pct", "pct", "pct", "pct", "pct", "pct", "pct"],
    )

    s4_rows = [
        [
            r["bossTag"], r["shredLabel"], r["defM0"], r["defM24"], r["defM30"], r["defM54"],
            r["gainPen24"], r["gainPen24WithRina"], r["gainShred20"], r["gainShred20AtPen24"], r["breakEvenDmg"],
        ]
        for r in d["defCrossRows"]
    ]
    s4 = (
        "减防x穿透互稀释精算表",
        f"绝区零 v{ver} 防御乘区减防×穿透二维精算速查表（32 档含秽盾+80%加防）",
        sub,
        [
            "首领防御档位", "队伍已有减防/无视防", "0穿乘区", "24%穿乘区", "30%穿乘区", "54%穿乘区",
            "0穿换24%穿净增幅", "丽娜30%穿再叠24%穿", "0穿续叠+20%减防", "24%穿续叠+20%减防", "24%穿反超30%属伤临界",
        ],
        s4_rows,
        ["str", "str", "dec3", "dec3", "dec3", "dec3", "pct", "pct", "pct", "pct", "str"],
    )

    s5_rows = [
        [
            r["group"], r["desc"], r["teamNames"], r["barZh"], r["otherContribs"],
            r["purity"], r["dilutionMult"], r["dilutionLoss"], r["underlayZh"],
            r["disorderMvPct"], r["overwriteLoss"], r["teamDps"],
        ]
        for r in d["anomDilutionRows"]
    ]
    s5 = (
        "异常染色稀释与覆写实测",
        f"绝区零 v{ver} 异常同条染色稀释与单色覆写丢跳专项实测",
        sub,
        [
            "组别", "测试场景", "三人配队", "异常条", "同条分摊队友",
            "主C积蓄纯度", "快照稀释系数", "染色亏损", "紊乱底色", "紊乱倍率%", "单色覆写丢跳", "全队DPS",
        ],
        s5_rows,
        ["str", "str", "str", "str", "str", "pct", "dec3", "pct", "str", "int", "pct", "int"],
    )

    s6_rows = [
        [
            r["bar"], r["zhName"], r["kindZh"], r["baseGauge"], r["baseTotalMvPct"], r["debuffZh"],
            r["mv3"], r["mv5"], r["mv7"], r["mv9"], r["mvExt10"],
        ]
        for r in d["anomBarSpecRows"]
    ]
    s6 = (
        "异常条与紊乱底色参数",
        f"绝区零 v{ver} 全 {len(s6_rows)} 种异常条倍率与不同剩余时间(t_rem)紊乱倍率速查表",
        sub,
        ["异常条", "中文名", "结算形态", "积蓄阈值", "打满总倍率%", "次级Debuff", "剩3s%", "剩5s%", "剩7s%", "剩9s%", "延长满额%"],
        s6_rows,
        ["str", "str", "str", "int", "int", "str", "int", "int", "int", "int", "int"],
    )

    write_xlsx(out_xlsx, [s1, s2, s3, s4, s5, s6])


def export_investment(json_path: Path, out_xlsx: Path) -> None:
    d = json.loads(json_path.read_text("utf-8"))
    ver = d.get("version", "3.4.1")
    gen = d.get("generatedAt", "")
    sub = f"ZZZ v{ver} 期望抽数口径：限定角色金 93.5 抽 vs 限定音擎金 66.7 抽 ({gen})"

    s1_rows = [
        [
            r["name"], r["rarity"], r["wtZh"], r["elemZh"], r["teamLabel"], r["sigName"],
            r["bestF2PName"], r["bestF2PTeamPct"], r["sigVsF2PTeamGain"], r["sigVsF2PSelfGain"],
            r["bestARankName"], r["bestARankTeamPct"], r["sigRoiPer100Pulls"], r["auraClashCount"],
        ]
        for r in d["wepOverviewRows"]
    ]
    s1 = (
        "专武依赖与百抽ROI榜",
        f"绝区零 v{ver} 全 {len(s1_rows)} 角色 0+1 专武依赖度、最佳免费/4星平替与每百抽 ROI",
        sub,
        [
            "角色", "星级", "定位", "属性", "代表配队", "专武", "最佳免费平替", "平替全队%",
            "专武相对平替全队增幅", "专武相对平替个人增幅", "最佳A级R5", "A级全队%", "专武/百抽ROI", "撞车光环数",
        ],
        s1_rows,
        ["str", "str", "str", "str", "str", "str", "str", "pct", "pct", "pct", "str", "pct", "pct", "int"],
    )

    s2_rows = [
        [
            r["name"], r["wtZh"], r["elemZh"], r["teamLabel"], r["f2pWepLabel"],
            r["dps00"], r["dps01"], r["dps10"], r["dps20"], r["dps11"], r["dps21"], r["dps61"],
            r["m1TeamGainVs01"], r["m2TeamGainVs01"], r["m6TeamGainVs01"],
            r["roi01Per100"], r["roi10Per100"], r["roi20Per100"], r["firstUpgradeVerdict"],
        ]
        for r in d["mindscapeSummaryRows"]
    ]
    s2 = (
        "S级影画与抽数决策总览",
        f"绝区零 v{ver} 全 {len(s2_rows)} 名 S 级角色 M0-M6 影画增幅与 0+1 vs 1+0 vs 2+0 每百抽 ROI 裁定",
        sub,
        [
            "角色", "定位", "属性", "代表配队", "0+0平民武器", "0+0 DPS", "0+1 DPS", "1+0 DPS",
            "2+0 DPS", "1+1 DPS", "2+1 DPS", "6+1 DPS", "M1全队(相对0+1)", "M2全队(相对0+1)",
            "M6全队(相对0+1)", "0+1/百抽", "1+0/百抽", "2+0/百抽", "首金最优路径裁定",
        ],
        s2_rows,
        [
            "str", "str", "str", "str", "str", "int", "int", "int", "int", "int", "int", "int",
            "pct", "pct", "pct", "pct", "pct", "pct", "str",
        ],
    )

    s3_rows = [
        [
            r["name"], r["wtZh"], f'M{r["m"]}', r["teamDps"], r["teamGainVs01"],
            r["selfGainVs01"], r["stepGain"], r["stepRoiPer100Pulls"],
            "质变" if r["isKeySpike"] else "", r["desc"],
        ]
        for r in d["mindscapeStepRows"]
    ]
    s3 = (
        "S级M0-M6逐影画拆解",
        f"绝区零 v{ver} 全 S 级角色逐影画边际增幅与百抽效率明细",
        sub,
        ["角色", "定位", "影画", "全队DPS", "累计全队增幅", "累计个人增幅", "单影步进增幅", "单影/百抽ROI", "质变标记", "影画机制说明"],
        s3_rows,
        ["str", "str", "str", "int", "pct", "pct", "pct", "pct", "str", "str"],
    )

    s4_rows = [
        [
            r["name"], r["rarity"], r["wtZh"], r["elemZh"], r["teamLabel"], r["wepName"], r["wepSpec"],
            "专武" if r["isSig"] else "", "撞车" if r["dupAuraSuppressed"] else "",
            r["teamDps"], r["relTeamPct"], r["diffVsSig"], r["dazeEffPct"], r["effEr"],
        ]
        for r in d["supportWepDetailRows"]
    ]
    s4 = (
        "辅助击破防护音擎拐力榜",
        f"绝区零 v{ver} 支援 / 击破 / 防护音擎全队拐力、失衡效率与光环防撞车明细",
        sub,
        ["角色", "星级", "定位", "属性", "代表配队", "音擎", "规格", "专武", "撞车", "全队DPS", "相对专武%", "差值%", "失衡效率%", "有效回能/s"],
        s4_rows,
        ["str", "str", "str", "str", "str", "str", "str", "str", "str", "int", "pct", "pct", "pct", "dec2"],
    )

    s5_rows = [
        [
            r["name"], r["rarity"], r["elemZh"], r["camp"], r["testTeam"],
            r["dpsNone"], r["dps1"], r["dps3"], r["dps5"],
            r["gain1VsNone"], r["gain3VsNone"], r["gain5VsNone"], r["gain5Vs1"], r["bbDmgShare5"], r["desc"],
        ]
        for r in d["bangbooRows"]
    ]
    s5 = (
        "全邦布1-5星边际收益榜",
        f"绝区零 v{ver} 全 {len(s5_rows)} 只邦布 1★→3★→5★ 实战增幅与升星边际收益榜",
        sub,
        ["邦布", "星级", "属性", "阵营", "代表配队", "无邦布DPS", "1★DPS", "3★DPS", "5★DPS", "1★增幅", "3★增幅", "5★增幅", "1★→5★边际", "5★直伤占比", "机制说明"],
        s5_rows,
        ["str", "str", "str", "str", "str", "int", "int", "int", "int", "pct", "pct", "pct", "pct", "pct", "str"],
    )

    write_xlsx(out_xlsx, [s1, s2, s3, s4, s5])


def export_meta(json_path: Path, out_xlsx: Path) -> None:
    d = json.loads(json_path.read_text("utf-8"))
    ver = d.get("version", "3.4.1")
    gen = d.get("generatedAt", "")
    sub = f"ZZZ v{ver} 专题精算 ({gen}) · 含潜能激发胜负边界与 477/953/1588/秽盾 × 0-6 金曲线"

    a1_rows = []
    for grp in d["topicA"]["vivianMatchups"]:
        for e in grp["entries"]:
            a1_rows.append([
                f'{grp["carryName"]}+{grp["anchorName"]}', e["label"],
                e["tiers"]["0+0"]["teamDps"], e["tiers"]["0+1"]["teamDps"],
                e["tiers"]["1+1"]["teamDps"], e["tiers"]["2+1"]["teamDps"],
                e["relVsPotVivian01"], e["tiers"]["0+1"]["rivalShare"],
            ])
    s1 = (
        "专题A1_潜能薇薇安边界",
        f"绝区零 v{ver} 潜能薇薇安 (1331) vs 同位副C/拐位跨金数精算",
        sub,
        ["主C+锚点组合", "对比副C/拐位", "0+0 DPS", "0+1 DPS", "1+1 DPS", "2+1 DPS", "0+1相对潜能薇薇安", "0+1自身占比"],
        a1_rows,
        ["str", "str", "int", "int", "int", "int", "pct", "pct"],
    )

    a2_rows = []
    for grp in d["topicA"]["fufuMatchups"]:
        for e in grp["entries"]:
            a2_rows.append([
                f'{grp["carryName"]}+{grp["anchorName"]}', e["label"],
                e["tiers"]["0+0"]["teamDps"], e["tiers"]["0+1"]["teamDps"],
                e["tiers"]["1+1"]["teamDps"], e["tiers"]["2+1"]["teamDps"],
                e["relVsPotFufu01"], e["tiers"]["0+1"]["sShare"], e["tiers"]["0+1"]["cycleSec"],
            ])
    s2 = (
        "专题A2_潜能橘福福边界",
        f"绝区零 v{ver} 潜能橘福福 (1391) vs 琉音/扳机/洛克茜/诺姆跨金数精算",
        sub,
        ["主C+锚点组合", "对比击破位", "0+0 DPS", "0+1 DPS", "1+1 DPS", "2+1 DPS", "0+1相对潜能橘福福", "失衡占比", "周期(s)"],
        a2_rows,
        ["str", "str", "int", "int", "int", "int", "pct", "pct", "dec2"],
    )

    b1_rows = [
        [
            r["archetype"], r["name"], r["goldAt01"],
            r["perRegime"]["d477"]["dps"], r["perRegime"]["d477"]["ratioVs953"],
            r["perRegime"]["d953"]["dps"],
            r["perRegime"]["d1588"]["dps"], r["perRegime"]["d1588"]["ratioVs953"],
            r["perRegime"]["miasma25"]["dps"], r["perRegime"]["miasma25"]["ratioVs953"],
            r["perRegime"]["miasma60"]["dps"], r["perRegime"]["miasma60"]["ratioVs953"],
            r["perRegime"]["d1588"]["d5"],
        ]
        for r in d["topicB"]["archetypeDefRows"]
    ]
    s3 = (
        "专题B1_四大体系跨防御",
        f"绝区零 v{ver} 锋御×命破×异常×强攻跨 477/953/1588/秽盾 保持率对比",
        sub,
        [
            "体系", "代表阵容", "0+1限S金", "477低防DPS", "477保持率", "953标防DPS",
            "1588重甲DPS", "1588保持率", "秽盾-25%DPS", "秽盾-25%保持率", "秽盾-60%DPS", "秽盾-60%保持率", "重甲5号盘",
        ],
        b1_rows,
        ["str", "str", "int", "int", "pct", "int", "int", "pct", "int", "pct", "int", "pct", "str"],
    )

    b2_rows = []
    for sq in d["topicB"]["archetypeGoldCurveRows"]:
        for pt in sq["points"]:
            b2_rows.append([
                sq["archetype"], sq["name"], pt["gold"], pt["cfgTag"],
                pt["d477"], pt["d953"], pt["d1588"], pt["miasma25"], pt["miasma60"],
            ])
    s4 = (
        "专题B2_0至6金成长曲线",
        f"绝区零 v{ver} 四大体系 0-6 限定 S 金全防御档位成长曲线",
        sub,
        ["体系", "阵容", "限定金数", "配置", "477低防DPS", "953标防DPS", "1588重甲DPS", "秽盾-25%DPS", "秽盾-60%DPS"],
        b2_rows,
        ["str", "str", "int", "str", "int", "int", "int", "int", "int"],
    )

    write_xlsx(out_xlsx, [s1, s2, s3, s4])


def main() -> int:
    parser = argparse.ArgumentParser(description="Zero-dependency OOXML .xlsx exporter for ZZZ v3.4.1 research JSONs")
    parser.add_argument("--kind", choices=["dilution", "investment", "meta", "all"], default="all")
    parser.add_argument("--in-json", type=str, default=None, help="Override input JSON path (single-kind mode)")
    parser.add_argument("--out-xlsx", type=str, default=None, help="Override output .xlsx path (single-kind mode)")
    args = parser.parse_args()

    jobs = {
        "dilution": (
            REPORTS_DIR / "zzz-v3.4-dilution-data.json",
            REPORTS_DIR / "zzz-v3.4-dilution-analysis.xlsx",
            export_dilution,
        ),
        "investment": (
            REPORTS_DIR / "zzz-v3.4.1-investment-data.json",
            REPORTS_DIR / "zzz-v3.4.1-investment-analysis.xlsx",
            export_investment,
        ),
        "meta": (
            REPORTS_DIR / "zzz-v3.4.1-meta-research.json",
            REPORTS_DIR / "zzz-v3.4.1-meta-research.xlsx",
            export_meta,
        ),
    }

    selected = list(jobs.keys()) if args.kind == "all" else [args.kind]
    for k in selected:
        in_p, out_p, fn = jobs[k]
        if len(selected) == 1 and args.in_json:
            in_p = Path(args.in_json)
        if len(selected) == 1 and args.out_xlsx:
            out_p = Path(args.out_xlsx)
        if not in_p.exists():
            print(f"[SKIP] Missing input JSON for {k}: {in_p}", file=sys.stderr)
            if args.kind != "all":
                return 1
            continue
        fn(in_p, out_p)
        print(f"[OK] Exported {k}: {os.path.relpath(out_p, REPO_ROOT)} ({out_p.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
