export type LangCode = "zh" | "en" | "ja";

interface LangPair {
  en: string;
  ja: string;
}

const EXACT_PHRASES: Record<string, LangPair> = {
  // Brand & Topbar
  "绝区零 v3.4 战术配队 · 合轴排轴 · UID 展柜精算台": {
    en: "ZZZ v3.4 Tactical Team · Swap Timeline · UID Studio",
    ja: "ゼンレスゾーンゼロ v3.4 戦術編成・合軸・UID精算スタジオ"
  },
  "绝区零 v3.4 战术配队与合轴精算台": {
    en: "ZZZ v3.4 Tactical Team & Swap Studio",
    ja: "ゼンレスゾーンゼロ v3.4 戦術編成・合軸精算スタジオ"
  },
  "绝区零战术配队与合轴精算台": {
    en: "ZZZ Tactical Squad & Swap Studio",
    ja: "ゼンレス 戦術編成・合軸精算スタジオ"
  },
  "65 代理人 · 106 音擎 · 33 驱动盘 · 支持 UID 展柜同步、Worker 盘库寻优与可视化多轨合轴": {
    en: "65 Agents · 106 W-Engines · 33 Drive Sets · Enka UID Sync, Worker Optimizer & Multi-Track Swap Sequencer",
    ja: "65エージェント・106音動機・33ドライバディスク · UID同期・Worker最適化・マルチトラック合軸対応"
  },
  "TS 引擎就绪": { en: "TS Engine Ready", ja: "TSエンジン準備完了" },
  "UID 展柜同步": { en: "UID Sync", ja: "UIDショーケース同期" },
  "UID展柜同步": { en: "UID Sync", ja: "UID同期" },
  "一键优盘": { en: "Auto Discs", ja: "最適ディスク自動" },
  "一键寻优": { en: "Auto Optimize", ja: "一括最適" },
  "含音擎": { en: "W-Engine", ja: "音動機込" },
  "含音擎寻优": { en: "Optimize W-Engines", ja: "音動機も最適化" },
  "仅四星": { en: "4★ Only", ja: "A級のみ" },
  "仅四星(A级)": { en: "4★ (A-Rank) Only", ja: "A級(★4)のみ" },
  "仅四星(A级)寻优": { en: "4★ (A-Rank) Only", ja: "A級(★4)のみ探索" },
  "✦ 自动寻优": { en: "✦ Auto BiS", ja: "✦ 自動最適" },
  "✦ 四星寻优": { en: "✦ 4★ BiS", ja: "✦ A級最適" },
  "寻优中...": { en: "Optimizing...", ja: "探索中..." },
  "调练度 & 一键寻优": { en: "Tune & Auto Optimize", ja: "育成・一括最適" },
  "自定义工坊": { en: "Data Workshop", ja: "カスタム工房" },
  "全量自定义工坊": { en: "Data Workshop", ja: "カスタム工房" },
  "快捷工具 ▾": { en: "Tools ▾", ja: "ツール ▾" },
  "快速练度基准": { en: "Quick Investment Baselines", ja: "育成基準プリセット" },
  "全队设为 0+1 基准": { en: "Set Team to M0W1 Baseline", ja: "全員 無凸+モチーフ完凸なし(M0W1)" },
  "全队设为 M6R5 顶配": { en: "Set Team to M6W5 Whale Max", ja: "全員 完凸+音動機完凸(M6W5)" },
  "1号位单人裸测": { en: "Slot 1 Solo Baseline", ja: "1番枠 ソロ単騎計測" },
  "仅看 1号位吃拐直伤": { en: "Slot 1 Hypercarry Only", ja: "1番枠 キャリー火力のみ表示" },
  "工作区与外观": { en: "Workspace & Appearance", ja: "ワークスペースと外観" },
  "切换亮色主题": { en: "Switch to Light Theme", ja: "ライトテーマに切替" },
  "切换暗色主题": { en: "Switch to Dark Theme", ja: "ダークテーマに切替" },
  "切换亮色": { en: "Switch to Light Theme", ja: "ライトモードへ" },
  "切换暗色": { en: "Switch to Dark Theme", ja: "ダークモードへ" },
  "导出全盘配置 JSON": { en: "Export Workspace JSON", ja: "設定JSONをエクスポート" },
  "导入配置 JSON": { en: "Import Workspace JSON", ja: "設定JSONをインポート" },
  "重置全部默认参数": { en: "Reset All to Defaults", ja: "すべて初期値にリセット" },

  // Telemetry Stage & Snapshot Bank
  "合轴压帧后真实每秒伤害 (DPS)": {
    en: "Swap-Compressed True Damage Per Second (DPS)",
    ja: "合軸フレーム短縮後の実質秒間ダメージ (DPS)"
  },
  "单轮完整爆发总伤害 (DPR)": {
    en: "Full Single-Rotation Burst Damage (DPR)",
    ja: "1ローテーション完全バースト総ダメージ (DPR)"
  },
  "每秒 DPS": { en: "True DPS", ja: "秒間 DPS" },
  "单轮 DPR": { en: "Cycle DPR", ja: "総傷 DPR" },
  "单轮总伤 DPR": { en: "Rotation DPR", ja: "1ローテ DPR" },
  "真实每秒 DPS": { en: "True DPS", ja: "実質秒間 DPS" },
  "合轴实轴周期": { en: "Compressed Cycle", ja: "合軸ローテ周期" },
  "危局3分钟预估": { en: "3m Deadly Assault", ja: "危局3分間予測" },
  "暂无上阵代理人": { en: "No Active Agents", ja: "編成キャラなし" },
  "切换编队 / 搜队 ▾": { en: "Switch Squad / Box Finder ▾", ja: "編成切替 / Box検索 ▾" },
  "当前未上阵角色": { en: "No Agents Deployed", ja: "エージェント未編成" },
  "方案横评记忆槽 (点击空槽存档 · 点击已存槽回档对比)": {
    en: "Build Memory Bank (Click empty slot to save · Click saved slot to restore & compare)",
    ja: "編成メモリバンク (空き枠で保存・保存枠クリックで復元比較)"
  },
  "点击存入当前配装": { en: "Save Current Build", ja: "現在の編成を保存" },
  "热门速切编队": { en: "Quick Meta Squads", ja: "定番クイック編成" },
  "自由选人 / Box智能搜队 ▸": { en: "Free Roster / Smart Box Finder ▸", ja: "自由選択 / 所持Box検索 ▸" },

  // Operator Channel Strips
  "4号位邦布": { en: "Slot 4 Bangboo", ja: "4番枠ボンプ" },
  "精改邦布": { en: "Edit Bangboo", ja: "ボンプ編集" },
  "01 // 主力核心输出": { en: "01 // Main Carry", ja: "01 // メインアタッカー" },
  "02 // 副C · 击破 · 支援拐": { en: "02 // Sub-DPS · Stun · Support", ja: "02 // サブ火力・撃破・支援" },
  "03 // 副C · 击破 · 支援拐": { en: "03 // Sub-DPS · Stun · Support", ja: "03 // サブ火力・撃破・支援" },
  "当前空置": { en: "Empty Slot", ja: "空きスロット" },
  "选择上阵代理人": { en: "Select Agent", ja: "エージェント選択" },
  "-- 点击选择角色上阵 --": { en: "-- Select Agent to Deploy --", ja: "-- キャラを選択して編成 --" },
  "UID实盘": { en: "UID Live", ja: "UID実装備" },
  "● 额外能力激活": { en: "● Core Passive ON", ja: "● 追加能力発動" },
  "○ 额外能力未满": { en: "○ Core Passive OFF", ja: "○ 追加能力未発動" },
  "展柜实盘": { en: "Use Showcase", ja: "実データ適用" },
  "盘库寻优": { en: "Pool Opt", ja: "プール最適" },
  "工坊": { en: "Edit", ja: "工房" },
  "局内贯穿": { en: "Combat Sheer", ja: "戦闘中貫通力" },
  "局内防御": { en: "Combat DEF", ja: "戦闘中防御力" },
  "局内攻击": { en: "Combat ATK", ja: "戦闘中攻撃力" },
  "精通 / 掌控": { en: "AP / AM", ja: "精通 / 掌握" },
  "局内双暴": { en: "Combat CRIT", ja: "戦闘中会心" },
  "期望贡献": { en: "Weighted Out", ja: "期待貢献値" },
  "全队占比": { en: "Squad Share", ja: "チーム比率" },
  "更换角色": { en: "Switch Agent", ja: "キャラ変更" },
  "影画阶数 (M0~M6)": { en: "Mindscape (M0–M6)", ja: "心象映画 (M0〜M6)" },
  "装备音擎": { en: "W-Engine", ja: "装備音動機" },
  "精改音擎": { en: "Edit W-Engine", ja: "音動機編集" },
  "音擎精炼": { en: "Overclock", ja: "音動機凸数" },
  "4件套驱动盘": { en: "4-Piece Drive Set", ja: "4セットディスク" },
  "2件套驱动盘": { en: "2-Piece Drive Set", ja: "2セットディスク" },
  "自动毕业寻优": { en: "Auto Roll BiS", ja: "自動最適配分" },
  "1-6号逐盘精调": { en: "Slot 1–6 Discs", ja: "1〜6番個別編集" },
  "局外面板直填": { en: "Direct Stats", ja: "ステ直接入力" },
  "自动寻优[4][5][6]主词条": { en: "Auto-Optimize [4][5][6] Mains", ja: "[4][5][6]メイン自動最適" },
  "自动配平": { en: "Auto Substats", ja: "サブ自動配分" },
  "重置6盘": { en: "Reset 6", ja: "6枚初期化" },
  "同步自动初值": { en: "Sync Auto Stats", ja: "自動値を同期" },
  "展开高阶调参 (等级/核心技/动作占比/覆盖率/额外Buff注入)": {
    en: "Advanced Tuning (Levels / Core / Action Shares / Uptime / Extra Buffs)",
    ja: "詳細パラメータ調整 (Lv/コア/技比率/稼働率/追加バフ)"
  },
  "点击上阵 ↗": { en: "Deploy ↗", ja: "編成する ↗" },

  // Studio Navigation Tabs
  "编队与配装": { en: "Squad & Builds", ja: "編成・ビルド" },
  "UID 展柜": { en: "UID Showcase", ja: "UIDショーケース" },
  "合轴与排轴器": { en: "Swap & Timeline", ja: "合軸・タイムライン" },
  "乘区与体检": { en: "Multipliers & Audit", ja: "乗算区・ビルド診断" },
  "专武 · 影画 · ROI": { en: "W-Engine · Mindscape · ROI", ja: "音動機・心象映画・ROI" },
  "首领环境": { en: "Boss & Stage Env", ja: "ボス耐性・ステージ環境" },
  "全景展开": { en: "Show All Panels", ja: "全パネル展開" },
  "收起选人台 ▲": { en: "Collapse Picker ▲", ja: "キャラ選択を折りたたむ ▲" },
  "展开选人台 ▼": { en: "Expand Picker ▼", ja: "キャラ選択を展開 ▼" },

  // Workflow Navigation (v3.3 refresh)
  "配队配装": { en: "Squad & Builds", ja: "編成・装備" },
  "合轴排轴": { en: "Swap & Timeline", ja: "合軸・タイムライン" },
  "伤害分析": { en: "Damage Analysis", ja: "ダメージ分析" },
  "养成收益": { en: "Upgrade Value", ja: "育成リターン" },
  "敌人环境": { en: "Enemy & Stage", ja: "敵・ステージ" },
  "敌人与环境": { en: "Enemy & Stage", ja: "敵とステージ環境" },
  "全部展开": { en: "Show All", ja: "すべて表示" },
  "选择队伍": { en: "Choose Squad", ja: "編成を選ぶ" },
  "代理人配装": { en: "Agent Builds", ja: "エージェント装備" },
  "合轴与排轴": { en: "Swap & Timeline", ja: "合軸とタイムライン" },
  "输入 UID 读取游戏内展柜的角色与驱动盘，自动套用到当前队伍": {
    en: "Enter a UID to import showcase agents & Drive Discs and apply them to your squad",
    ja: "UIDを入力してショーケースのキャラとディスクを読み込み、編成に適用します"
  },
  "一键套用热门配队，或自由挑选代理人、按自己的 Box 智能搜队": {
    en: "Apply a meta team in one click, pick agents freely, or search teams from your own Box",
    ja: "定番編成をワンクリック適用、または自由選択・所持Boxから編成検索"
  },
  "为每位代理人选择音擎、影画与驱动盘；可自动寻优，也可逐盘精调": {
    en: "Pick W-Engine, Mindscape and Drive Discs per agent — auto-optimize or fine-tune each disc",
    ja: "各エージェントの音動機・心象映画・ディスクを設定（自動最適化／個別調整）"
  },
  "选择切人手法、拖动出招顺序，实时计算一轮循环耗时与增益覆盖": {
    en: "Choose a swap style and arrange actions to see rotation length and buff uptime live",
    ja: "交代手法と行動順を調整し、1ローテの所要時間とバフ稼働率をリアルタイム計算"
  },
  "输出构成、乘区拆解与配装体检，找出伤害短板": {
    en: "Output breakdown, multiplier zones and build checks to find your weak spots",
    ja: "火力構成・乗算区内訳・ビルド診断で弱点を見つける"
  },
  "对比每把音擎、每层影画与驱动盘套装的提升幅度，帮你决定下一抽": {
    en: "Compare the gain from each W-Engine, Mindscape and Drive Set to plan your next pull",
    ja: "各音動機・心象映画・ディスクセットの上昇幅を比較し、次のガチャを決める"
  },
  "设置首领的属性抗性、弱点、失衡与关卡增益": {
    en: "Set boss resistances, weaknesses, daze and stage buffs",
    ja: "ボスの属性耐性・弱点・ブレイク・ステージバフを設定"
  },
  "队伍总输出": { en: "Squad Output", ja: "チーム総火力" },
  "合轴后每秒伤害 (DPS)": { en: "Damage per second after swaps (DPS)", ja: "合軸後の秒間ダメージ (DPS)" },
  "一轮爆发总伤害 (DPR)": { en: "Total damage per rotation (DPR)", ja: "1ローテ総ダメージ (DPR)" },
  "一轮循环耗时": { en: "Rotation Length", ja: "1ローテ所要時間" },
  "输出占比": { en: "Damage Share", ja: "火力比率" },
  "当前编队": { en: "Current Squad", ja: "現在の編成" },
  "方案对比": { en: "Compare Builds", ja: "ビルド比較" },
  "存档当前配置，修改后即可看到伤害涨跌": {
    en: "Save the current setup, then tweak to see the damage delta",
    ja: "現在の構成を保存し、変更後のダメージ増減を比較"
  },
  "+ 存档": { en: "+ Save", ja: "+ 保存" },
  "/ 秒": { en: "/ sec", ja: "/ 秒" },
  "/ 轮": { en: "/ rot", ja: "/ ローテ" },
  "/秒": { en: "/s", ja: "/秒" },
  "/轮": { en: "/rot", ja: "/周" },
  "危局": { en: "DA", ja: "危局" },
  "式舆": { en: "Shiyu", ja: "式輿" },
  "展开总览": { en: "Expand Output", ja: "詳細を展開" },
  "固定": { en: "Pin", ja: "固定" },
  "取消固定": { en: "Unpin", ja: "固定解除" },
  "固定到右侧常驻显示": { en: "Pin to right side", ja: "右側に常時固定表示" },
  "取消右侧固定，收起为顶部精简栏": {
    en: "Unpin and collapse to compact top bar",
    ja: "右側固定を解除し上部コンパクトバーへ収納"
  },
  "收起为顶部精简栏": { en: "Collapse to compact top bar", ja: "上部コンパクトバーへ収納" },
  "收起队伍总输出面板": { en: "Close team output panel", ja: "チーム総火力パネルを閉じる" },
  "展开完整队伍总输出面板": {
    en: "Expand full team output panel",
    ja: "チーム総火力パネルをすべて展開"
  },
  "展开队伍总输出面板": { en: "Open team output panel", ja: "チーム総火力パネルを開く" },
  "队伍实时总输出精简栏": { en: "Compact live team output bar", ja: "チーム総火力コンパクトバー" },
  "收起，仅看前 8 名 ▲": { en: "Collapse to Top 8 ▲", ja: "上位8件のみ表示 ▲" },
  "当前编队为空，请先在「1 配队配装」中选择一支队伍或上阵代理人。": {
    en: "Your squad is empty — pick a squad or deploy agents in “1 Squad & Builds” first.",
    ja: "編成が空です。まず「1 編成・装備」で編成を選ぶかエージェントを配置してください。"
  },

  // Section Headers & Descriptions
  "展柜练度同步 & 本地驱动盘库寻优": {
    en: "UID Showcase Sync & Local Drive Disc Optimizer",
    ja: "UIDショーケース同期＆ローカルディスク最適化"
  },
  "拉取游戏个人名片公开展柜的 6 名角色与 1–6 号驱动盘（增量合并缓存），或在后台线程一键算出当前配队最优实盘组合": {
    en: "Fetch all 6 showcase agents & Slot 1–6 Drive Discs from Enka.Network (incremental local merge) and run Web Worker disc optimization",
    ja: "ゲーム内名刺ショーケースの6名と1〜6番ディスクを取得（差分マージ保存）し、Web Workerで最適装備を自動探索します"
  },
  "编队选人台": { en: "Squad Selector & Box Finder", ja: "編成セレクター＆所持Box検索" },
  "24 套热门公式配队、全图鉴点选、万能二人底盘与 Web Worker 智能 Box 搜队": {
    en: "24 meta team presets, full roster picker, universal 2-support shells, and Web Worker Box team finder",
    ja: "24種の定番編成プリセット、全キャラ自由選択、汎用サポ2名コア、Web Worker最適編成検索"
  },
  "代理人配装与词条工作台": { en: "Agent Loadout & Substat Workbench", ja: "エージェント装備・サブステ調整台" },
  "支持「自动毕业寻优 / 1–6 号逐盘精调 / 局外面板直填」三模式切换，以及 4 号位邦布协同": {
    en: "Switch freely between Auto Roll Optimizer, Slot 1–6 Disc Editor, and Direct Stat Sheet Override, plus Bangboo synergy",
    ja: "「自動最適配分 / 1〜6番個別ディスク編集 / ステータス直接入力」の3モード切替とボンプ連携"
  },
  "八维合轴物理控制台 & 多轨排轴器": {
    en: "8D Swap-Cancel Physics & Multi-Track Gantt Sequencer",
    ja: "8次元スワップ物理演算＆マルチトラック排軸シーケンサー"
  },
  "实时推演脱手帧并行压缩、无敌帧安全合轴、手动双连携、支援点循环与短轴拐覆盖率": {
    en: "Simulate off-field frame overlap, i-frame safe swaps, manual double chain attacks, assist point economy & short-buff uptime",
    ja: "控え並列フレーム圧縮、無敵フレーム安全スワップ、手動ダブル連携、支援ポイント循環、短時間バフ稼働率をリアルタイム推演"
  },
  "双口径输出看板 · 乘区透视与防呆体检": {
    en: "Dual-Metric Output · 6-Multiplier Breakdown & Build Audit",
    ja: "DPS/DPR出力ボード・6大乗算区解析＆ビルド診断"
  },
  "每秒真实 DPS、单轮总伤 DPR、危局 3 分钟预估、六大独立乘区拆解与面板转模达标检测": {
    en: "True DPS, single-rotation DPR, 3-min Deadly Assault projection, 6-zone multiplier audit & stat conversion threshold checks",
    ja: "実質DPS、1ローテ総ダメージDPR、危局強襲戦3分予測、6大乗算区内訳、ステータス変換閾値チェック"
  },
  "专武 · 影画 · 下一金 ROI 评测中心": {
    en: "W-Engine · Mindscape · Next-Gold ROI Center",
    ja: "モチーフ音動機・心象映画・1凸/餅ROI評価センター"
  },
  "基于当前真实阵容、合轴手法与首领抗性，实时测算每把音擎、每颗影画与驱动盘套装的边际收益": {
    en: "Live marginal gain rankings for every W-Engine, Mindscape tier, next limited pull, and Drive Set under your exact squad & boss",
    ja: "現在の編成・合軸操作・ボス耐性に基づき、全音動機・心象映画・次ガチャ1金の限界利益をリアルタイム算出"
  },
  "式舆 / 危局天气词条 & 首领抗性环境": {
    en: "Shiyu / Deadly Assault Stage Buffs & Boss Resistances",
    ja: "式輿防衛戦 / 危局強襲戦バフ＆ボス属性耐性環境"
  },
  "七属性独立弱点与抗性矩阵、破韧失衡条上限、秽盾系数及高压受击打断校验": {
    en: "7-element weakness/resistance matrix, daze bar threshold, miasma shield factor & high-aggro interruption simulation",
    ja: "7属性別の弱点・耐性マトリクス、ブレイク値上限、穢れシールド係数、高圧被弾中断チェック"
  },

  // Common labels & Swap Presets
  "我的Box智能搜队器": { en: "Smart Box Team Finder", ja: "所持Box自動編成検索" },
  "四大体系与八维合轴百科": { en: "Combat Archetypes & 8D Swap Guide", ja: "4大編成体系＆8次元合軸ガイド" },
  "全部流派": { en: "All Archetypes", ja: "全アーキタイプ" },
  "+ 将当前编队存为自定义公式队": { en: "+ Save Current Squad as Custom Preset", ja: "+ 現在の編成をカスタム保存" },
  "站场轮切 (顺序出招)": { en: "Sequential Rotation (No Cancel)", ja: "順番ローテ (キャンセルなし)" },
  "安全合轴 (高塔无伤)": { en: "Safe i-Frame Swap (Tower Zero-Hit)", ja: "安全合軸 (無敵フレーム限定)" },
  "主流合轴 (快支乒乓)": { en: "Standard Swap (Quick Assist Ping-Pong)", ja: "標準合軸 (クイック支援ループ)" },
  "进阶合轴 (双连携+闪A振刀)": { en: "Advanced Swap (Double Chain + Parry)", ja: "上級合軸 (2連携＋パリィ支援)" },
  "极限竞速 (零帧贪刀压条)": { en: "Speedrun Max (0-Frame Dual On-Field)", ja: "極限TA (0フレーム同時攻撃)" },
  "新手保底": { en: "Casual", ja: "初心者向け" },
  "高压爬塔": { en: "Safe Tower", ja: "高難度塔" },
  "实战标准": { en: "Standard", ja: "実戦標準" },
  "深度手法": { en: "Advanced", ja: "上級操作" },
  "竞速上限": { en: "Speedrun", ja: "TA上限" },
  "按当前手法重排标准轴": { en: "Rebuild Standard Rotation", ja: "現在の手法で標準軸を再生成" },
  "+ 追加招式块": { en: "+ Add Action Block", ja: "+ アクション追加" },
  "前移顺序": { en: "Move Left", ja: "前へ移動" },
  "后移顺序": { en: "Move Right", ja: "後ろへ移動" },
  "复制此块": { en: "Duplicate", ja: "複製" },
  "删除此块": { en: "Delete", ja: "削除" },
  "如 100123456 或 1300123456": {
    en: "e.g. 100123456 or 1300123456",
    ja: "例: 100123456 / 1300123456"
  },
  "无需联网，立即载入内置 6 名满级角色与 36 张驱动盘示例体验完整工坊与寻优流程": {
    en: "Offline-ready: load 6 Lv.60 demo agents & 36 Drive Discs to test the full optimizer workflow",
    ja: "通信不要：内蔵のLv.60キャラ6名＆ディスク36枚のサンプルを即座に読み込みます"
  },

  // Showcase Cards, Radar & Substat Priority Additions
  "点击选择上阵代理人": { en: "Click to Deploy Agent", ja: "クリックしてキャラ編成" },
  "更换 ▾": { en: "Switch ▾", ja: "変更 ▾" },
  "精改": { en: "Tune", ja: "調整" },
  "+1 词条边际收益优先级": { en: "+1 Substat Roll Gain Priority", ja: "+1 サブステ限界上昇率優先度" },
  "全队实轴口径": { en: "Squad DPS Basis", ja: "チームDPS基準" },
  "个人伤害口径": { en: "Personal DMG Basis", ja: "個人火力基準" },
  "基础区": { en: "Base", ja: "基礎区" },
  "双暴区": { en: "CRIT", ja: "会心区" },
  "精通区": { en: "AP", ja: "精通区" },
  "增伤区": { en: "DMG%", ja: "ダメバフ" },
  "防御穿透": { en: "DEF/PEN", ja: "防御貫通" },
  "抗性削减": { en: "RES", ja: "耐性ダウン" },
  "失衡易伤": { en: "Stun", ja: "ブレイク" },
  "大攻%": { en: "ATK%", ja: "攻撃%" },

  // Real-time Dilution, Disc [5] & Cross-Env/Boss Audit Panel
  "标准外拐边际收益对比（个人增幅 / 队内净增幅）": {
    en: "Standard Buff Marginal Gains (Personal / Team DPS)",
    ja: "標準バフ限界上昇率（個人火力 / チームDPS）"
  },
  "5号盘三强精算裁定 & 减防×穿透临界点": {
    en: "Disc [5] Main-Stat Showdown & DEF Shred × PEN Break-Even",
    ja: "5番ディスク最適判定 ＆ 防御ダウン×貫通率の臨界点"
  },
  "跨深渊天气 & 8类首领 Boss 抗压实测矩阵": {
    en: "Cross-Stage Weather & 8-Boss Archetype Stress Matrix",
    ja: "6大ステージ環境 ＆ 8種ボス耐性・耐久テストマトリクス"
  },
  "基于当前三人阵容实时重算各环境下的伤害保持率与 5 号盘变阵，点击右侧按钮可直接套用测试": {
    en: "Re-simulates this squad across all stages and boss archetypes with live Disc [5] shifts — click right to apply",
    ja: "現在の3人編成で全環境・全ボスの火力維持率と5番ディスク変化を即時再計算（右ボタンで即適用）"
  },
  "6大深渊天气": { en: "6 Stage Weathers", ja: "6大ステージ環境" },
  "8类首领Boss": { en: "8 Boss Archetypes", ja: "8種ボス類型" },
  "深渊 / 危局 / 高塔天气": { en: "Shiyu / Deadly Assault / Tower", ja: "式輿 / 危局 / 激戦試練" },
  "实测全队 DPS": { en: "Squad DPS", ja: "チームDPS" },
  "相对无Buff增幅": { en: "vs No-Buff", ja: "無バフ比" },
  "推荐5号盘": { en: "Best Disc [5]", ja: "推奨5番" },
  "快捷切换": { en: "Quick Switch", ja: "切替" },
  "首领 Boss 类型": { en: "Boss Archetype", ja: "ボス類型" },
  "相对标准Boss保持率": { en: "Retention vs Std", ja: "標準ボス維持率" },
  "失衡覆盖率": { en: "Stun Share", ja: "ブレイク率" },
  "快捷模拟": { en: "Simulate", ja: "適用" },
  "套用天气": { en: "Apply Stage", ja: "環境適用" },
  "已启用": { en: "Active", ja: "適用中" },
  "模拟首领": { en: "Test Boss", ja: "ボス適用" },
  "最优解": { en: "BiS", ja: "最適" },
  "当前方案": { en: "Current", ja: "現在" },
  "基准最优": { en: "BiS Baseline", ja: "最適基準" },
  "反稀释红利": { en: "Anti-Dilution", ja: "逆希釈ボーナス" },
  "穿透反稀释": { en: "PEN Scaling", ja: "貫通加速" },
  "逆抗放大": { en: "RES Amplified", ja: "耐性逆転増" },
  "高收益": { en: "High Value", ja: "高効率" },
  "中度稀释": { en: "Mod. Diluted", ja: "中度希釈" },
  "严重稀释": { en: "Saturated", ja: "高希釈" },
  "减防互稀释": { en: "Shred Conflict", ja: "防御低下と競合" },
  "穿透互稀释": { en: "PEN Conflict", ja: "貫通と競合" },
  "常规收益": { en: "Standard", ja: "標準効率" },
  "温和收益": { en: "Moderate", ja: "中効率" },
  "温和稀释": { en: "Mildly Diluted", ja: "軽度希釈" },
  "爆发放大": { en: "Burst Boost", ja: "爆発強化" },
  "窗口压缩": { en: "Short Window", ja: "ブレイク圧縮" },
  "精通高饱和": { en: "AP Saturated", ja: "精通飽和" },
  "攻击池膨胀": { en: "ATK Saturated", ja: "攻撃過多" },
  "贯穿池稀释": { en: "Sheer Diluted", ja: "貫通力希釈" },
  "稳健收益": { en: "Steady", ja: "安定効率" },
  "0收益机制": { en: "0% Benefit", ja: "効果なし" },
  "无天气基准": { en: "No-Buff Base", ja: "無バフ基準" },
  "式舆一期": { en: "Shiyu Phase 1", ja: "式輿1期" },
  "式舆二期": { en: "Shiyu Phase 2", ja: "式輿2期" },
  "式舆三期": { en: "Shiyu Phase 3", ja: "式輿3期" },
  "危局帷幕": { en: "Deadly Assault", ja: "危局強襲" },
  "鏖战高塔": { en: "Battle Tower", ja: "激戦試練" },
  "B1 标准首领": { en: "B1 Standard Boss", ja: "B1 標準ボス" },
  "B2 顺弱点首领": { en: "B2 Elemental Weak", ja: "B2 弱点ボス" },
  "B3 逆属性高压": { en: "B3 Resistant Boss", ja: "B3 耐性ボス" },
  "B4 重甲超高防": { en: "B4 Heavy Armor", ja: "B4 高防御重装" },
  "B5 脆皮高易伤": { en: "B5 Fragile/High Stun", ja: "B5 低防御・高脆弱" },
  "B6 疯狗短失衡": { en: "B6 High-Aggro Short Stun", ja: "B6 高靭性・短ブレイク" },
  "B7 秽盾减伤首领": { en: "B7 Miasma Shield", ja: "B7 穢盾ダメージ軽減" },
  "B8 防异常首领": { en: "B8 Anomaly-Resistant", ja: "B8 異常耐性ボス" },

  // v3.3.2 New Modules: Gold Matrix, 1-Roll Optimizer, Block Inspector, Ledger, Endgame Benchmarks, Wiki & Share
  "机制百科": { en: "Mechanics Wiki", ja: "仕様・百科" },
  "机制百科与速查": { en: "Mechanics Wiki & Codex", ja: "メカニズム百科＆図鑑" },
  "复制分享链接": { en: "Copy Share Link", ja: "共有リンクをコピー" },
  "生成分享链接": { en: "Copy Share Link", ja: "共有リンク作成" },
  "复制当前配置分享链接": { en: "Copy Current Build Share Link", ja: "現在の編成共有リンクをコピー" },
  "更新日志 / 计划 / 勘误": { en: "Changelog / Roadmap / Feedback", ja: "更新履歴 / 計画 / フィードバック" },
  "更新日志与开发计划": { en: "Changelog & Roadmap", ja: "更新履歴と開発計画" },
  "强制清缓存刷新": { en: "Force Cache Reload", ja: "キャッシュ無視で再読込" },
  "强制刷新缓存 ↻": { en: "Force Reload ↻", ja: "キャッシュ強制更新 ↻" },
  "更新日志": { en: "Changelog", ja: "更新履歴" },
  "开发计划": { en: "Roadmap", ja: "開発計画" },
  "口径说明 & 缓存": { en: "Methodology & Cache", ja: "計算方針とキャッシュ" },
  "已上线": { en: "Shipped", ja: "実装済" },
  "开发中": { en: "In Progress", ja: "開発中" },
  "规划中": { en: "Planned", ja: "予定" },
  "提交 Bug / 数值勘误 (GitHub)": { en: "Report Bug / Formula Issue (GitHub)", ja: "不具合・数値修正を報告 (GitHub)" },
  "关闭 ×": { en: "Close ×", ja: "閉じる ×" },
  "为每位代理人选择音擎、影画与驱动盘；支持 1 词条精准寻优与逐盘精调": {
    en: "Pick W-Engine, Mindscape & Drive Discs per agent — 1-roll precision optimizer or per-disc tuning",
    ja: "各エージェントの音動機・心象映画・ディスクを設定（1スコア精密最適／個別調整対応）"
  },
  "选择切人手法、拖动出招顺序，实时查看每招伤害乘区、循环耗时与增益覆盖": {
    en: "Arrange swaps and actions to inspect per-move damage multipliers, rotation length & buff uptime live",
    ja: "交代手法と行動順を調整し、技別ダメージ乗算区・所要時間・バフ稼働率をリアルタイム確認"
  },
  "输出构成、全槽位乘区来源账本与配装稀释体检，精准定位伤害短板": {
    en: "Output breakdown, full 3-slot multiplier source ledger & dilution audit to pinpoint weak zones",
    ja: "火力構成・全枠の乗算区ソース台帳・希釈診断で弱点を特定"
  },
  "音擎天梯、影画曲线、下一金 ROI、驱动盘横评与二维金数矩阵 DPS 热力图": {
    en: "W-Engine ladder, Mindscape curve, Next-Gold ROI, Drive Sets & 2D Gold-Cost Matrix DPS heatmap",
    ja: "音動機比較・心象映画曲線・次1金ROI・ディスク比較＆2次元金数マトリクスDPS"
  },
  "一键套用当期危局强袭战 / 式舆剧变首领档案，或自由调整防御、抗性与失衡机制": {
    en: "One-click Deadly Assault & Shiyu Node 7 boss archives, or fine-tune DEF, RES & daze mechanics",
    ja: "今期の危局強襲戦・式輿防衛戦7ボスをワンクリック適用、または防御・耐性・ブレイクを個別設定"
  },
  "一键套用当期危局强袭战 / 式舆第五防线首领档案，或自由调整防御、抗性与失衡机制": {
    en: "One-click Deadly Assault & Shiyu 5th Frontier boss archives, or fine-tune DEF, RES & daze mechanics",
    ja: "今期の危局強襲戦・式輿第5防衛線ボスをワンクリック適用、または防御・耐性・ブレイクを個別設定"
  },
  "四大输出体系公式、全代理人脱手帧与异常条底层表、独立回能/喧响阈值计算器与全装备图鉴": {
    en: "4 combat formulas, 62-agent frame & anomaly table, standalone Energy/Decibel calculator & full gear codex",
    ja: "4大火力計算式・全キャラフレーム＆異常表・独立エネルギー/デシベル計算機・全装備図鑑"
  },
  "本页为数值与合轴物理推演模拟，结果仅供参考，一切请以游戏内实战为准。": {
    en: "All numbers come from local numerical & swap-physics simulation for reference only — in-game combat takes precedence.",
    ja: "本ページの数値はシミュレーションによる参考値です。最終的な挙動はゲーム内実戦を基準としてください。"
  },
  "极限最优": { en: "Exact Opt", ja: "極限最適" },
  "快速均衡": { en: "Fast Grid", ja: "高速配分" },
  "自定义": { en: "Custom", ja: "手動" },
  "金数矩阵 DPS": { en: "Gold Matrix DPS", ja: "金数マトリクス DPS" },
  "危局参考线": { en: "DA Benchmark", ja: "危局目安スコア" },
  "危局绝境": { en: "DA Adversity", ja: "危局絶境" },
  "绝境": { en: "Adversity", ja: "絶境" },
  "式舆7单路": { en: "Shiyu 7 Side", ja: "式輿7片面" },
  "式舆5单间": { en: "Shiyu 5th Room", ja: "式輿第5防衛線" },
  "式舆5": { en: "Shiyu 5", ja: "式輿5" },
  "式舆第五防线": { en: "Shiyu 5th Frontier", ja: "式輿第5防衛線" },
  "常驻木桩": { en: "Neutral Dummy", ja: "常設ダミー" },
  "进行中": { en: "Active Cycle", ja: "開催中" },
  "下期预告": { en: "Upcoming", ja: "次回予告" },
  "往期档案": { en: "Archive", ja: "過去記録" },
  "套用木桩": { en: "Apply Dummy", ja: "ダミー適用" },
  "套用首领": { en: "Apply Boss", ja: "ボス適用" },
  "已套用": { en: "Applied", ja: "適用中" },
  "重置标准木桩": { en: "Reset to Dummy", ja: "標準ダミーに戻す" },
  "零弱点基准": { en: "0-Weakness Ref", ja: "無弱点基準" },
  "全版本常驻": { en: "Always Available", ja: "常設" },
  "全属性 0% 无弱点/无抗性": { en: "All Elements 0% RES (No Weakness)", ja: "全属性 0% 耐性（弱点・耐性なし）" },
  "伤害公式与异常系数": { en: "Formulas & Anomaly Specs", ja: "ダメージ公式＆異常係数" },
  "回能与喧响阈值计算器": { en: "Energy & Decibel Calculator", ja: "エネルギー＆デシベル計算機" },
  "音擎 & 驱动盘图鉴速查": { en: "W-Engine & Disc Codex", ja: "音動機＆ディスク図鑑" },
  "全稀有度": { en: "All Ranks", ja: "全レア度" },
  "全职业": { en: "All Specialties", ja: "全特性" },
  "全属性": { en: "All Elements", ja: "全属性" },
  "核心": { en: "Core", ja: "軸" },
  "指定核心角色:": { en: "Anchor Agent:", ja: "軸キャラ指定:" },
  "指定核心角色": { en: "Anchor Agent", ja: "軸キャラ指定" },
  "核心角色列表": { en: "Anchor agent list", ja: "軸キャラ一覧" },
  "不限主C · 全局搜最强队": { en: "Any Main DPS · Best Overall", ja: "メイン指定なし・最強探索" },
  "不限主C": { en: "Any Main DPS", ja: "メイン指定なし" },
  "搜索姓名 / 阵营 / 职业…": { en: "Search name / faction / specialty…", ja: "名前・陣営・特性で検索…" },
  "没有匹配的角色，试试清空搜索或切换筛选。": { en: "No agents match. Clear the search or change the filters.", ja: "該当なし。検索をクリアするかフィルタを変更してください。" },
  "关闭": { en: "Close", ja: "閉じる" },
  "超时风险": { en: "Overtime Risk", ja: "時間超過リスク" },

  // Standalone single-char agents & elements (removed from unsafe substring RAW_TOKENS)
  "雅": { en: "Miyabi", ja: "雅" },
  "柳": { en: "Yanagi", ja: "柳" },
  "简": { en: "Jane", ja: "ジェーン" },
  "照": { en: "Zhao", ja: "照" },
  "本": { en: "Ben", ja: "ベン" },
  "火": { en: "Fire", ja: "炎" },
  "冰": { en: "Ice", ja: "氷" },
  "电": { en: "Electric", ja: "電気" },
  "风": { en: "Wind", ja: "風" },

  // Newly added & unified UX copy
  "强制重新加载页面": { en: "Force Reload Page", ja: "ページを強制再読込" },
  "显示新手引导": { en: "Show Quick Start Guide", ja: "クイックガイドを表示" },
  "撤销上一步": { en: "Undo Last Action", ja: "直前の操作を元に戻す" },
  "撤销": { en: "Undo", ja: "元に戻す" },
  "界面语言": { en: "Language", ja: "表示言語" },
  "快速上手 · 3 步开始配队精算": {
    en: "Quick Start · 3 Steps to Calculate Your Squad",
    ja: "クイックスタート · 3ステップで編成精算"
  },
  "不再提示": { en: "Dismiss", ja: "今後表示しない" },
  "第一步：挑队伍或同步 UID": { en: "Step 1: Pick Squad or Sync UID", ja: "Step 1：編成選択／UID同期" },
  "第二步：微调影画、音擎与驱动盘": { en: "Step 2: Tune Mindscapes, W-Engines & Discs", ja: "Step 2：心象映画・音動機・ディスク調整" },
  "第三步：对比方案与查看诊断": { en: "Step 3: Compare Snapshots & Diagnostics", ja: "Step 3：スナップ比較・ビルド診断" },
  "配装明细": { en: "Build Details", ja: "装備詳細" },
  "驱动盘 · 词条配分 · 边际收益": {
    en: "Drive Discs · Substats · Marginal Gains",
    ja: "ディスク・サブステ配分・限界効率"
  },
  "高级微调（等级 / 技能 / 覆盖率 / 手动占比）": {
    en: "Advanced Tuning (Levels / Skills / Uptime / Move Shares)",
    ja: "詳細調整（Lv・スキル・稼働率・技比率）"
  },
  "归一化为 100%": { en: "Normalize to 100%", ja: "100%に正規化" },
  "新手术语速查表": { en: "Beginner Glossary", ja: "初心者用語集" },
  "查看新手教学与术语词典 ↗": { en: "Open Beginner Glossary ↗", ja: "初心者用語集を見る ↗" },
  "存档当前配置，支持覆盖/改名/一键回档（可撤销）": {
    en: "Save current build — overwrite, rename, or restore with Undo",
    ja: "現在の編成を保存（上書き・名前変更・元に戻す対応）"
  },
  "+ 存方案": { en: "+ Save Snap", ja: "+ 案を保存" },
  "覆盖": { en: "Save", ja: "上書" },
  "改名": { en: "Rename", ja: "改名" },
  "删除": { en: "Delete", ja: "削除" },
  "取消": { en: "Cancel", ja: "キャンセル" },
  "确认": { en: "Confirm", ja: "確認" },
  "确认重置": { en: "Confirm Reset", ja: "リセット実行" },
  "取消同步": { en: "Cancel Sync", ja: "同期キャンセル" },
  "合并至我的Box": { en: "Merge into My Box", ja: "所持Boxにマージ" },
  "已保留本地配置": { en: "Kept your local workspace", ja: "ローカル設定を保持しました" },
  "当前没有可撤销的操作": { en: "Nothing to undo", ja: "元に戻せる操作がありません" },
  "● 未保存修改": { en: "● Unsaved changes", ja: "● 未保存の変更あり" },
  "保存并离开": { en: "Save & Leave", ja: "保存して移動" },
  "放弃修改": { en: "Discard Changes", ja: "変更を破棄" },
  "继续编辑": { en: "Keep Editing", ja: "編集を続ける" },
  "离开自定义工坊？": { en: "Leave Data Workshop?", ja: "カスタム工房を閉じますか？" },
  "放弃未保存修改？": { en: "Discard Unsaved Changes?", ja: "未保存の変更を破棄しますか？" },
  "当前条目存在尚未保存的修改，是否先保存再离开？": {
    en: "You have unsaved changes in the current item. Save before leaving?",
    ja: "現在の項目に未保存の変更があります。保存してから移動しますか？"
  },
  "载入分享配队？": { en: "Load Shared Squad?", ja: "共有編成を読み込みますか？" },
  "检测到分享链接，载入后将替换当前配队、环境与轴参数（支持一键撤销）。": {
    en: "A shared build link was detected. Loading it will replace your current squad, enemy, and rotation settings (undoable).",
    ja: "共有リンクを検出しました。読み込むと現在の編成・敵環境・ローテ設定が置き換わります（元に戻す可能）。"
  },
  "直接载入（可撤销）": { en: "Load Directly (Undoable)", ja: "そのまま読込（取消可）" },
  "先存快照并载入": { en: "Save Snapshot & Load", ja: "先にスナップ保存して読込" },
  "保留我的配置": { en: "Keep My Workspace", ja: "自分の設定を保持" },
  "确认导入 JSON 配置？": { en: "Import JSON Configuration?", ja: "JSON設定をインポートしますか？" },
  "请选择将文件中的工坊/练度柜数据与本地「合并」还是「完全覆盖」（当前配队支持一键撤销）。": {
    en: "Choose whether to merge Workshop/Vault items with your local data or replace them completely (current squad is undoable).",
    ja: "工房・保管庫データをローカルと「マージ」するか「完全上書き」するか選んでください（編成は元に戻す可能）。"
  },
  "合并导入（推荐）": { en: "Merge Import (Recommended)", ja: "マージ読込（推奨）" },
  "完全覆盖导入": { en: "Replace All", ja: "完全上書き" },
  "重置全部默认参数？": { en: "Reset All to Defaults?", ja: "すべて初期値にリセットしますか？" },
  "这将清空当前配队调整、环境设置与 A/B/C/D 方案快照，恢复到出厂默认配队（可通过撤销恢复）。": {
    en: "This resets your current squad, enemy environment, and A/B/C/D snapshots to factory defaults (undoable).",
    ja: "現在の編成・敵環境・A/B/C/Dスナップショットを初期状態に戻します（元に戻す可能）。"
  },
  "覆盖手工排轴？": { en: "Overwrite Manual Timeline?", ja: "手動タイムラインを上書きしますか？" },
  "按新阵容重新生成": { en: "Regenerate for New Squad", ja: "新編成で再生成" },
  "忽略提示": { en: "Dismiss Notice", ja: "通知を閉じる" },
  "恢复自动跟随": { en: "Resume Auto-Sync", ja: "自動同期に戻す" },
  "✓ 已从分享链接载入配队与环境配置": {
    en: "✓ Loaded shared squad & environment from link",
    ja: "✓ 共有リンクから編成と環境を読み込みました"
  },
  "✓ 已导出全盘配置 JSON 文件": {
    en: "✓ Exported workspace JSON file",
    ja: "✓ 全設定JSONをエクスポートしました"
  },
  "✓ 已合并导入全盘配置 JSON": {
    en: "✓ Merged imported workspace JSON",
    ja: "✓ 設定JSONをマージ読込しました"
  },
  "✓ 已覆盖导入全盘配置 JSON": {
    en: "✓ Replaced workspace with imported JSON",
    ja: "✓ 設定JSONを上書き読込しました"
  },
  "✓ 已重置全部默认参数": {
    en: "✓ Reset workspace to defaults",
    ja: "✓ すべて初期値にリセットしました"
  },
  "✓ 已切换全队至 0+1 基准（A级自动 6+5）": {
    en: "✓ Set squad to M0W1 baseline (A-Rank M6W5)",
    ja: "✓ 全員を0+1基準に設定（A級は6+5）"
  },
  "✓ 已切换全队至 6+5 满配": {
    en: "✓ Set squad to M6W5 max investment",
    ja: "✓ 全員を6+5完凸に設定"
  },
  "✓ 已清空 2/3 号位进入 1 号位单人测试": {
    en: "✓ Cleared Slots 2–3 for Slot 1 solo test",
    ja: "✓ 2・3番枠を外して1番枠ソロ計測にしました"
  },
  "✓ 已将 2/3 号位直伤权重设为 0%（纯测主C拐后直伤）": {
    en: "✓ Set Slots 2–3 direct DMG weight to 0% (hypercarry only)",
    ja: "✓ 2・3番枠の直撃比重を0%に設定（メイン火力のみ計測）"
  },
  "分享链接无效或已损坏": {
    en: "Share link is invalid or corrupted",
    ja: "共有リンクが無効または破損しています"
  },
  "导入失败：文件不是有效的 JSON 格式": {
    en: "Import failed: invalid JSON file",
    ja: "インポート失敗：有効なJSONではありません"
  },
  "清空练度柜？": { en: "Clear Showcase Vault?", ja: "保管庫を空にしますか？" },
  "清空全部自定义数据？": { en: "Clear All Custom Workshop Data?", ja: "全カスタムデータを削除しますか？" },
  "重命名方案快照": { en: "Rename Snapshot", ja: "スナップショット名を変更" },
  "强度排行": { en: "DPS Ranking", ja: "DPSランキング" },
  "参考强度研究院横评视图：按限定金数与「是否限定S」选项实时排名，支持每主C最强队 / 全配队展开与一键套用": {
    en: "Gensri-inspired live DPS leaderboard: filter by Limited Gold tier & Limited-S option, toggle Best-per-Carry or All Squads, and apply with 1 click",
    ja: "限定金数・限定S有無フィルタ対応のリアルタイムDPSランキング。アタッカー別最強編成／全編成展開・ワンクリック適用に対応"
  },
  "切换首领/环境 ↗": { en: "Boss / Env ↗", ja: "ボス/環境切替 ↗" },
  "重算": { en: "Recalc", ja: "再計算" },
  "计金与免算口径": { en: "Gold Cost & Free Rules", ja: "金数・免除ルール" },
  "金数挡位": { en: "Gold Budget", ja: "金数枠" },
  "金数范围": { en: "Gold Range", ja: "金数範囲" },
  "全金数": { en: "All Gold", ja: "全金数" },
  "同金 =": { en: "Exact =", ja: "同金 =" },
  "预算内 ≤": { en: "Up to ≤", ja: "予算内 ≤" },
  "是否限定S": { en: "Limited S", ja: "限定S有無" },
  "全部队伍": { en: "All Squads", ja: "全編成" },
  "仅含限定S": { en: "With Limited S", ja: "限定Sあり" },
  "不含限定S (零限平民)": { en: "No Limited S (F2P)", ja: "限定Sなし (無課金)" },
  "展示视角": { en: "View Mode", ja: "表示形式" },
  "每主C最强队": { en: "Best / Carry", ja: "主C別最強" },
  "全部配队展开": { en: "All Squads", ja: "全編成展開" },
  "排序指标": { en: "Sort By", ja: "並び替え" },
  "按 DPS": { en: "By DPS", ja: "DPS順" },
  "按单轮 DPR": { en: "By DPR", ja: "DPR順" },
  "单金效率": { en: "DPS / Gold", ja: "1金効率" },
  "全特性": { en: "All Roles", ja: "全特性" },
  "当前工作台配队": { en: "Active Squad", ja: "現在の編成" },
  "套用": { en: "Apply", ja: "適用" },
  "零限S": { en: "0 Lim-S", ja: "限定S無" },
  "重置筛选条件": { en: "Reset Filters", ja: "フィルタ解除" },
  "当前筛选条件下暂无匹配配队": { en: "No matching squads under current filters", ja: "現在の条件に一致する編成がありません" },

  // Multi-Team Endgame Planner (F1)
  "多队排班": { en: "Multi-Team", ja: "複数編成" },
  "多队全局排班": { en: "Multi-Team Endgame Planner", ja: "エンドコンテンツ複数編成ソルバー" },
  "终局场景": { en: "Endgame Preset", ja: "エンドコンテンツ" },
  "当期危局 3 试炼": { en: "Live DA 3 Trials", ja: "現行危局 3試練" },
  "当期危局 3+1 绝境": { en: "Live DA 3+1 Adversity", ja: "現行危局 3+1絶境" },
  "当期式舆 3.4.1 三间": { en: "Live Shiyu 3.4.1 (3 Rooms)", ja: "現行式輿 3.4.1 (3間)" },
  "12/18 危局二期预告": { en: "12/18 DA Phase 2 Preview", ja: "12/18 危局第2期予告" },
  "排班目标": { en: "Objective", ja: "最適化目標" },
  "总分最大化": { en: "Max Total Score", ja: "合計スコア最大" },
  "木桶保底满星": { en: "Max Weakest Room", ja: "最低ライン底上げ" },
  "达标省金稳过": { en: "Clear Target & Save Gold", ja: "目標達成・低金優先" },
  "全员亮额外能力": { en: "All Core Passives ON", ja: "全員追加能力発動" },
  "A级满精替武": { en: "F2P A-Rank W-Engines", ja: "A級完凸音動機" },
  "开始多队全局排班求解": { en: "Solve Multi-Team Roster", ja: "複数編成を最適化" },
  "正在全局排班求解...": { en: "Solving multi-team roster...", ja: "複数編成を計算中..." },
  "取消求解": { en: "Cancel", ja: "中止" },
  "清空锁定/禁用": { en: "Clear Locks / Bans", ja: "固定・禁止をリセット" },
  "一键存入快照 A/B/C": { en: "Save to Snapshots A/B/C", ja: "スナップショットA/B/Cへ保存" },
  "载入主工作台 ↗": { en: "Load into Workbench ↗", ja: "作業台へ読込 ↗" },
  "角色与邦布 0 撞车": { en: "Zero Agent / Bangboo Conflicts", ja: "キャラ・ボンプ重複なし" },
  "二阶多队互斥借盘结果": { en: "Phase-3 Non-Overlapping Disc Allocation", ja: "第2段階 重複なしディスク配分結果" },

  // Drive Disc Warehouse, Roll-Up EV & Farming ROI (F2)
  "UID 展柜 · 驱动盘仓管与刷本 ROI": { en: "UID Showcase · Disc Warehouse & Farming ROI", ja: "UIDショーケース・ディスク倉庫・周回ROI" },
  "刷本 & 调律 ROI": { en: "Farming & Calibrator ROI", ja: "周回・調律ROI" },
  "评估目标槽位：": { en: "Target Slot:", ja: "評価対象枠：" },
  "副词条出率口径：": { en: "Substat Weighting:", ja: "サブステ排出率：" },
  "实测权重": { en: "Empirical", ja: "実測加重" },
  "理论等权": { en: "Uniform", ja: "理論均等" },
  "直接换装": { en: "Equip Now", ja: "即交換" },
  "锁定强化": { en: "Lock & Roll", ja: "ロック強化" },
  "留作备件": { en: "Keep Backup", ja: "予備保管" },
  "建议分解": { en: "Fodder", ja: "分解推奨" },
  "全槽位 (1–6)": { en: "All Slots (1–6)", ja: "全スロット (1–6)" },
  "全部套装": { en: "All Sets", ja: "全セット" },
  "全部分拣建议": { en: "All Actions", ja: "全判定" },
  "全部标记": { en: "All Flags", ja: "全フラグ" },
  "已锁定": { en: "Locked", ja: "ロック済" },
  "已标垃圾": { en: "Trashed", ja: "ゴミ指定" },
  "未标记": { en: "Unflagged", ja: "未指定" },
  "超越现盘概率": { en: "P(Beat Equipped)", ja: "現装備超え確率" },
  "期望净提升 E[max(0,Δ)]": { en: "Expected Upgrade E[max(0,Δ)]", ja: "期待純上昇 E[max(0,Δ)]" },
  "大提升 (≥+1%) 概率": { en: "P(Gain ≥ +1%)", ja: "+1%以上上昇確率" },
  "满级 SSS+ (≥5.5词)": { en: "P(SSS+ ≥ 5.5 Rolls)", ja: "SSS+到達確率" },
  "有效词条期望": { en: "Expected Eff. Rolls", ja: "有効サブ期待値" },
  "全队 3 人共享收益": { en: "Full 3-Agent Squad Value", ja: "チーム3人合算効率" },
  "仅当前槽位单人": { en: "Target Agent Only", ja: "対象キャラ単体" },
  "载入 36 盘示例立即体验": { en: "Load 36-Disc Demo Pool", ja: "36枚サンプル盤を読込" },
  "效率凸包": { en: "Convex Hull", ja: "効率凸包" },
  "Worker 后台更新中…": { en: "Updating in Worker…", ja: "Worker更新中…" },
  "Worker 更新中…": { en: "Worker updating…", ja: "Worker更新中…" },

  // QUICK START Onboarding & Updated Section Descriptions
  "新手 3 步快速上手指南": { en: "3-Step Quick Start Guide", ja: "3ステップ クイックガイド" },
  "3 步上手绝区零精算台": { en: "3 Steps to Master the ZZZ Workbench", ja: "3ステップで始めるゼンレス精算台" },
  "新手术语速查表 →": { en: "Beginner Glossary →", ja: "初心者用語集 →" },
  "知道了，不再显示 ×": { en: "Got it, hide ×", ja: "今後表示しない ×" },
  "选队伍 / 同步展柜": { en: "Pick Squad / Sync UID", ja: "編成選択 / UID同期" },
  "点下方「热门速切编队」一键体验，或点左侧「UID 展柜」同步游戏内真实角色与驱动盘。": {
    en: "Click a preset in Quick Meta Squads below, or open UID Showcase on the left to sync your in-game Agents & Drive Discs.",
    ja: "下の「定番クイック編成」で即体験、または左の「UIDショーケース」からゲーム内のキャラとディスクを同期できます。"
  },
  "看评分与伤害短板": { en: "Review Score & Bottlenecks", ja: "スコアと火力短所を確認" },
  "顶部实时显示 DPS 与危局评分；切到「02 合轴」「03 伤害分析」「05 强度排行」「06 多队排班」「07 敌人环境」核对乘区、横评金数排名与多路首领。": {
    en: "Live DPS & Deadly Assault score appear at the top; switch to 02 Swap, 03 Damage Analysis, 05 DPS Ranking, 06 Multi-Team, or 07 Enemy & Stage to audit multipliers, compare gold tiers, and plan multi-room bosses.",
    ja: "上部にリアルタイムDPSと危局スコアを表示。「02 合軸」「03 ダメージ分析」「05 DPSランキング」「06 複数編成」「07 敵・ステージ」で乗算区や金数順位、複数部屋の攻略を確認できます。"
  },
  "同步游戏内展柜与扫描器驱动盘池，提供 1–6 号位毕业短板雷达、胚子解析强化期望与 60 电量刷本/调律 ROI": {
    en: "Sync your in-game Showcase & scanner disc pool for Slot 1–6 upgrade radars, roll-up EV analysis, and 60-Battery farming / tuning ROI",
    ja: "ゲーム内ショーケースとスキャナ盤庫を同期し、1〜6番枠の育成短所レーダー、強化期待値、60バッテリー周回・調律ROIを算出"
  },
  "危局 3 试炼 / 3+1 绝境与式舆第五防线 3 间全局互斥排班：不撞角色、不撞邦布、自动择优 3 选 1 增益，支持 Enka 实盘库互斥借盘": {
    en: "Global conflict-free roster solver for Deadly Assault (3 Trials / 3+1 Adversity) & Shiyu Defense 5 (3 Rooms): zero Agent/Bangboo overlap, optimal 1-of-3 stage buff selection, and non-overlapping Enka disc allocation",
    ja: "危局強襲戦（3試練 / 3+1絶境）・式輿第5防衛線（3間）の重複なし全体編成ソルバー：キャラ・ボンプ重複なし、3択バフ自動最適化、Enka実盤庫の重複なし借用に対応"
  },
  "正在按需加载多队排班模块…": { en: "Loading Multi-Team Planner module…", ja: "複数編成ソルバーを読み込み中…" },
  "正在按需加载驱动盘精算模块…": { en: "Loading Disc Warehouse module…", ja: "ディスク倉庫モジュールを読み込み中…" },
  "多队排班模块加载失败": { en: "Failed to load Multi-Team Planner module", ja: "複数編成ソルバーの読み込みに失敗しました" },
  "驱动盘精算模块加载失败": { en: "Failed to load Disc Warehouse module", ja: "ディスク倉庫モジュールの読み込みに失敗しました" },
  "重新加载模块": { en: "Retry Module Load", ja: "モジュールを再読込" },
  "刷新页面": { en: "Reload Page", ja: "ページを再読込" },

  // v3.4.2 Ceiling/Sensitivity, Slot Expert Drawer, Provenance & Accessibility Copy
  "当前敌人": { en: "Active Enemy", ja: "現在の敵" },
  "撤销上一步 (Ctrl+Z)": { en: "Undo Last Action (Ctrl+Z)", ja: "直前の操作を元に戻す (Ctrl+Z)" },
  "词条寻优与边际收益": { en: "Substats & Marginal Gains", ja: "サブステ最適＆限界効率" },
  "自动最优": { en: "Auto BiS", ja: "自動最適" },
  "稳态合轴": { en: "Steady Swap", ja: "定常合軸" },
  "实轴驱动": { en: "Live Timeline", ja: "実軸駆動" },
  "排轴待同步": { en: "Timeline Stale", ja: "排軸未同期" },
  "恢复自动主词条": { en: "Auto Mains", ja: "メイン自動" },
  "收起详表": { en: "Hide Sheet", ja: "詳細を閉じる" },
  "展开面板": { en: "Full Stats", ja: "詳細パネル" },
  "恢复高阶默认": { en: "Reset Overrides", ja: "詳細を初期化" },
  "跳转到主工作区": { en: "Skip to main workspace", ja: "メイン作業領域へスキップ" },
  "理论极限上限": { en: "Theoretical Ceiling", ja: "理論上限" },
  "理论极限上限 vs 实战断轴容错": { en: "Theoretical Ceiling vs Execution Tolerance", ja: "理論上限 vs 実戦ズレ耐性" },
  ".blk实帧": { en: ".blk Exact", ja: ".blk実測" },
  ".blk 实测帧表": { en: ".blk Exact Frames", ja: ".blk 実測フレーム" },
  "60fps校准": { en: "60fps Cal.", ja: "60fps校正" },
  "60 FPS 校准帧表": { en: "60 FPS Calibrated", ja: "60 FPS 校正フレーム" },
  "按当前配置重新生成标准轴": { en: "Rebuild Standard Rotation", ja: "現在の構成で標準軸を再生成" },
  "保持手动（关闭提示）": { en: "Keep Manual (Dismiss)", ja: "手動を維持（閉じる）" },
  "⚠ 队伍或合轴参数已变更，已为你保留手动编辑的排轴，不会静默覆盖。": {
    en: "⚠ Squad or swap settings changed — your manual timeline is preserved and not overwritten.",
    ja: "⚠ 編成や合軸設定が変更されましたが、手動タイムラインは保護されています。"
  },
  "✎ 已开启手动排轴保护：更换队伍或微调参数时不会静默覆盖你的排轴（如需重排请点击「按当前手法重排标准轴」）。": {
    en: "✎ Manual timeline lock is active: squad/setting edits won't overwrite your blocks (click Rebuild Standard Rotation to regenerate).",
    ja: "✎ 手動タイムライン保護中：編成・設定変更で上書きされません（再生成する場合は「現在の手法で標準軸を再生成」をクリック）。"
  },
  "本招窗口吃拐状态:": { en: "Active Buff Windows:", ja: "この技の有効バフ窓:" },
  "角色等级(1~60)": { en: "Agent Lv (1–60)", ja: "キャラLv (1–60)" },
  "技能基础Lv(1~12)": { en: "Skill Base Lv (1–12)", ja: "スキル基礎Lv (1–12)" },
  "核心技(0~F)": { en: "Core Skill (0–F)", ja: "コアスキル (0–F)" },
  "音擎等级(1~60)": { en: "W-Engine Lv (1–60)", ja: "音動機Lv (1–60)" },
  "拐力覆盖率%": { en: "Buff Uptime %", ja: "バフ稼働率%" },
  "4件套覆盖率%": { en: "4pc Uptime %", ja: "4セット稼働率%" },
  "音擎特效覆盖%": { en: "W-Engine Uptime %", ja: "音動機稼働率%" },
  "额外能力状态": { en: "Core Passive", ja: "追加能力" },
  "自动组队判定": { en: "Auto Squad Check", ja: "編成自動判定" },
  "强制点亮": { en: "Force ON", ja: "強制発動" },
  "强制关闭": { en: "Force OFF", ja: "強制無効" },
  "轮换动作权重": { en: "Rotation Weight", ja: "ローテ行動比重" },
  "个人总倍率乘算": { en: "Personal MV Mult", ja: "個人総倍率補正" },
  "单属性词条上限": { en: "Max Rolls / Stat", ja: "単一サブ上限" },
  "跨职业解锁音擎": { en: "Cross-Role W-Engine", ja: "別特性音動機解放" },
  "遵循职业限制": { en: "Match Specialty", ja: "特性制限に従う" },
  "强开特效测试": { en: "Force Passive ON", ja: "効果強制有効" },
  "手动覆写本槽位招式倍率占比% (普攻/闪反/强化E/连携/终结技)": {
    en: "Override Move MV Shares % (Basic / Dash / EX / Chain / Ult)",
    ja: "技倍率比率を手動上書き% (通常/回避/強化E/連携/終結)"
  },
  "本槽位额外局内属性补正注入 (测试鸣徽/未实装拐/临时Buff，填0不生效)：": {
    en: "Extra In-Combat Stat Injection (Resonia / Future Buffers / Temp Buffs; 0 = off):",
    ja: "戦闘中追加ステータス補正 (レゾブレム・仮バフ検証用、0で無効)："
  },
  "普攻%": { en: "Basic%", ja: "通常%" },
  "闪反%": { en: "Dash%", ja: "回避%" },
  "强化E%": { en: "EX%", ja: "強化E%" },
  "连携%": { en: "Chain%", ja: "連携%" },
  "大招%": { en: "Ult%", ja: "終結%" },
  "追击%": { en: "Aftershock%", ja: "追撃%" },
  "终乘%": { en: "Final Mult%", ja: "最終乗算%" },
  "正在推演首领表现…": { en: "Simulating boss…", ja: "ボス計算中…" },
  "Worker 后台正在精算榜单…": { en: "Computing rankings in Worker…", ja: "Workerでランキング算出中…" },

  // Verifier #8 EN/JA leak fixes (Eval, Diag, Timeline, Enka, Planner, Env, Wiki)
  "音擎天梯": { en: "W-Engine Ladder", ja: "音動機ランキング" },
  "影画 M0~M6": { en: "Mindscapes M0–M6", ja: "心象映画 M0〜M6" },
  "下一金 ROI": { en: "Next-Gold ROI", ja: "次1金 ROI" },
  "4件套横评": { en: "4-Piece Sets", ja: "4セット比較" },
  "额外能力点亮与支援形态": { en: "Core Passive Status & Assist Type", ja: "追加能力発動＆支援タイプ" },
  "当期式舆 3.4.2 三间": { en: "Live Shiyu 3.4.2 (3 Rooms)", ja: "現行式輿 3.4.2 (3間)" },
  "01/01 危局 S53 预告": { en: "01/01 DA S53 Preview", ja: "01/01 危局 S53 予告" },
  "01/08 式舆 3.4.3 预告": { en: "01/08 Shiyu 3.4.3 Preview", ja: "01/08 式輿 3.4.3 予告" },
  "往期危局 3.4.1": { en: "Archive DA 3.4.1", ja: "過去危局 3.4.1" },
  "评测目标槽位:": { en: "Target Slot:", ja: "評価対象枠:" },
  "标准木桩": { en: "Standard Dummy", ja: "標準ダミー" },
  "无额外场地增益": { en: "No Stage Buff", ja: "追加ステージバフなし" },
  "标准合轴": { en: "Standard Swap", ja: "標準合軸" },
  "等当前角色动作完全收刀后再切人，不打闪A振刀与手动取消连携，零操作压力但轴长偏慢、短轴拐易断档": {
    en: "Wait for each animation to finish before swapping — no dodge-parry or manual chain cancels; zero execution pressure but slower cycle.",
    ja: "行動完了後に交代する順番ローテ。回避パリィや手動連携キャンセルなし。操作難度ゼロだが周期は長め。"
  },
  "仅在强化E无敌帧、快支入场、招架支援与终结技保护帧内合轴，杜绝普攻裸露驻场挨双打，兼顾DPS与零战损": {
    en: "Swap only during EX i-frames, Quick Assists, Defensive Assists & Ult protection — eliminates exposed hits while keeping strong DPS.",
    ja: "強化特殊・クイック支援・パリィ・終結の無敵枠内のみで交代。無防備被弾を防ぎつつ高DPSを両立。"
  },
  "熟练利用主C脱手帧切支援续杯，裸露动作垫步闪避继承0.35s无敌帧离场，失衡期打标准双连携": {
    en: "Swap during carry commit frames to refresh supports, dodge-cancel exposed normals for 0.35s i-frames, and run standard double chains in stun.",
    ja: "メイン火力の控えフレームで支援更新、無防備行動は回避キャンセル(0.35s無敵)で離脱しブレイク中2連携。"
  },
  "黄光积极输入[闪避->普攻->支援]打出闪A振刀双反大幅提速破韧，失衡手动取消双连携，异常队控99%压条瞬爆紊乱": {
    en: "Proactively input Dodge→Basic→Assist double parries to speed up daze, run manual double chains in stun, and 99%-edge anomaly bars for instant Disorder.",
    ja: "黄光で回避→攻撃→支援のダブルパリィを積極活用しブレイク加速、手動2連携＆99%調整で即時混沌。"
  },
  "所有可脱手动作出手瞬间零帧秒切形成同屏双打/三打，锁死短轴减防与多连携，式舆/危局竞速极限上限(高压环境有裸露受击风险)": {
    en: "0-frame instant swaps on every committable move for simultaneous multi-agent hits, maximizing short-buff uptime & speedrun ceiling (high-aggro hit risk).",
    ja: "全控え可能技を0フレーム即交代し同時攻撃を最大化。短期デバフと多連携を詰めたTA上限（高圧環境は被弾注意）。"
  },
  "已开启手动排轴保护：更换队伍或微调参数时不会静默覆盖你的排轴（如需重排请点击「按当前手法重排标准轴」）。": {
    en: "Manual timeline lock is active: squad/setting edits won't overwrite your blocks (click Rebuild Standard Rotation to regenerate).",
    ja: "手動タイムライン保護中：編成・設定変更で上書きされません（再生成する場合は「現在の手法で標準軸を再生成」をクリック）。"
  }
};

// Ordered phrase/entity replacements (sorted longest-first at module init)
const RAW_TOKENS: Array<[string, string, string]> = [
  // Multi-word UI & Mechanics Phrases
  ["主口径: 每秒真实DPS (计入合轴缩轴)", "Metric: True DPS (Swap-Compressed)", "基準: 実質DPS (合軸短縮込み)"],
  ["主口径: 单轮总伤DPR (固定单轮)", "Metric: Rotation DPR (Per Cycle)", "基準: 1ローテ総傷DPR"],
  ["口径: 每秒 DPS", "Mode: True DPS", "基準: 秒間DPS"],
  ["口径: 单轮 DPR", "Mode: Cycle DPR", "基準: 総傷DPR"],
  ["方案快照横评 (点击空位记录当前配装与合轴，点击已存方案一键回档对比)：", "Build Snapshots (Click empty slot to save, click saved slot to restore & compare):", "編成スナップショット比較 (空き枠で保存、保存済み枠クリックで復元比較)："],
  ["可视化多轨合轴排轴工作台 (Interactive Gantt Action Sequencer)", "Interactive Multi-Track Gantt Action Sequencer", "マルチトラック合軸タイムライン (Interactive Gantt Sequencer)"],
  ["实心条=前台操作帧，斜纹尾段=切人后后台脱手并行帧，红框尾段=裸露危险帧或早切截断警告。", "Solid = Active on-field frames · Hatched = Off-field parallel frames · Rose = Exposed/truncated warning.", "実線＝表操作フレーム・斜線＝交代後の控え並列フレーム・赤枠＝無防備/早切り警告"],
  ["八维合轴底层物理参数精调矩阵", "8D Swap-Cancel Physics Fine-Tuning Matrix", "8次元合軸物理パラメータ微調整マトリクス"],
  ["调切人点自动顺延后续动作", "Auto-ripple subsequent blocks", "交代点変更時に後続を自動シフト"],
  ["[已开启] 实轴直接驱动主计算器", "[ON] Timeline Drives Main Sim", "[ON] タイムラインで本体演算を駆動"],
  ["[点击开启] 用此实轴驱动主计算器", "[Click] Drive Sim from Timeline", "[切替] このタイムラインで本体駆動"],
  ["失衡爆发窗口", "Stun Burst Window", "ブレイク爆発ウィンドウ"],
  ["失衡外破韧期", "Out-of-Stun Daze Phase", "非ブレイク削りフェーズ"],
  ["失衡爆发期内", "In-Stun Burst Phase", "ブレイク中バースト"],
  ["短轴拐覆盖窗", "Short-Buff Uptime", "短期バフ稼働窓"],
  ["选中动作块精调：", "Selected Block Inspector: ", "選択アクション編集："],
  ["完整保留脱手判定", "Full Off-Field Follow-Through", "控え判定を完全維持"],
  ["载入真实展柜示例 (6角色/36盘)", "Load Live Demo Showcase (6 Agents / 36 Discs)", "実データ例を読込 (6名/36枚)"],
  ["一键同步 UID 展柜", "Sync UID Showcase", "UIDショーケース同期"],
  ["正在拉取展柜...", "Syncing Showcase...", "ショーケース取得中..."],
  ["粘贴 Enka / 导入扫描器 JSON", "Paste Enka / Scanner JSON", "Enka / スキャナーJSON貼付"],
  ["前3名整队上阵", "Deploy Top 3 Agents", "上位3名を編成へ"],
  ["设为我的Box", "Sync to My Box", "所持Boxに反映"],
  ["清空练度柜", "Clear Vault", "保管庫をクリア"],
  ["驱动盘库 Web Worker 后台配装寻优", "Web Worker Drive Pool Optimizer", "Web Worker ディスクプール最適化"],
  ["排除当前队友已穿同张盘(防抢盘)", "Exclude discs equipped by teammates", "味方装備中の同一ディスクを除外"],
  ["绝区零 UID (国服/B服/国际服通用)", "ZZZ UID (CN / Bilibili / Global)", "ZZZ UID (全サーバー対応)"],
  ["热门与自定义公式配队", "Meta & Custom Team Presets", "定番＆カスタム編成プリセット"],
  ["自由选人 + 万能双拐底盘", "Free Roster + Dual-Support Shells", "自由選択＋汎用2サポ基盤"],
  ["不携带邦布 (纯3人基准)", "No Bangboo (3-Agent Baseline)", "ボンプなし (3人のみ基準)"],
  ["额外能力全激活", "All Core Passives Active", "追加能力 すべて発動"],
  ["额外能力未满", "Core Passive Inactive", "追加能力 未発動あり"],
  ["有效副词条预算:", "Substat Budget:", "有効サブステ予算:"],
  ["最优解:", "Optimal:", "最適解:"],
  ["分配:", "Substats:", "配分:"],
  ["循环充沛", "Assist OK", "支援Pt十分"],
  ["透支警告", "Assist Deficit", "支援Pt不足"],
  ["无敌帧安全脱手", "i-Frame Safe Swap", "無敵フレーム安全離脱"],
  ["快支/招架保护脱手", "Assist/Parry Protected", "クイック/パリィ保護離脱"],
  ["无保护裸露脱手(危险合轴)", "Unprotected Exposed Swap", "無防備スワップ(被弾注意)"],
  ["长动画脱手爆发", "Long-Commit Burst Swap", "長モーション控え爆発"],
  ["后台驻场协同", "Off-Field Aftershock", "控え追撃・協同"],
  ["速切短轴拐/破韧", "Quick-Swap Buff / Daze", "クイックスワップ支援/撃破"],
  ["站场目押/闪A取消", "On-Field Cancel Carry", "表立ち回り・回避キャンセル"],
  ["持续引导禁早切", "Channeled (No Early Swap)", "継続チャネリング(早切り厳禁)"],

  // 33 Drive Disc Sets (Full Names first, then short keys)
  ["啄木鸟电音", "Woodpecker Electro", "ウッドペッカー・エレクトロ"],
  ["河豚电音", "Puffer Electro", "パファー・エレクトロ"],
  ["激素朋克", "Hormone Punk", "ホルモン・パンク"],
  ["沧浪行歌", "White Water Ballad", "滄浪の詩"],
  ["折枝剑歌", "Branch & Blade Song", "折枝の刀歌"],
  ["如影相随", "Shadow Harmony", "シャドウ・ハーモニー"],
  ["拂晓生花", "Dawn's Bloom", "暁に咲く花"],
  ["拂晓行纪", "Dawn's Chronicle", "暁のクロニクル"],
  ["云岿如我", "Yunkui Tales", "雲巋が如く"],
  ["荆棘玫瑰", "Thorned Rose", "荊棘のローズ"],
  ["星之碑", "Monument of the Star", "星の碑"],
  ["赤翼夜曲", "Bloodwing Nocturne", "紅き翼の夜想曲"],
  ["炎狱重金属", "Inferno Metal", "インフェルノ・メタル"],
  ["雷暴重金属", "Thunder Metal", "サンダー・メタル"],
  ["极地重金属", "Polar Metal", "ポーラー・メタル"],
  ["獠牙重金属", "Fanged Metal", "ファング・メタル"],
  ["混沌重金属", "Chaos Metal", "カオス・メタル"],
  ["谶羽之誓", "Oath of Feather", "預言の羽の誓い"],
  ["呼啸沙龙", "Howling Salon", "ハウリング・サロン"],
  ["囚徒手记", "Prisoner's Note", "囚人の手記"],
  ["流光咏叹", "Shining Aria", "流光のアリア"],
  ["法厄同之歌", "Phaethon's Melody", "パエトーンの歌"],
  ["混沌爵士", "Chaos Jazz", "カオス・ジャズ"],
  ["自由蓝调", "Freedom Blues", "フリーダム・ブルース"],
  ["月光骑士颂", "Moonlight Lullaby", "月光騎士の讃歌"],
  ["静听嘉音", "Astral Voice", "静寂のアストラ"],
  ["雪兔梦游仙境", "Snow Rabbit Wonderland", "雪兎ワンダーランド"],
  ["原始朋克", "Proto Punk", "プロト・パンク"],
  ["摇摆爵士", "Swing Jazz", "スイング・ジャズ"],
  ["震星迪斯科", "Shockstar Disco", "ショックスター・ディスコ"],
  ["灵魂摇滚", "Soul Rock", "ソウル・ロック"],
  ["2+2+2散搭", "2+2+2 Rainbow", "2+2+2 キメラ"],
  ["山大王", "King of the Summit", "山の王"],

  // v3.4 Official Live Signature W-Engines, Factions, Bosses & Terms
  ["蜃炎梦火", "Dragonfire Mirage", "夢幻の黒炎"],
  ["蛛蜕遗歌", "Requiem Araneae", "蜘蛛の遺せる楽章"],
  ["星韵流彩", "Iridescent Starsong", "流麗なる星々の歌"],
  ["异构·库萨里库", "Hetero-Kusarikku", "異構・クサリク"],
  ["异构·基塔布鲁·滞变畸兽", "Hetero-Girtablilu", "異構・ギルタブリル"],
  ["新生之结·？？？", "Newborn Knot ???", "新生の結び目・？？？"],
  ["焚昼余火·法厄同", "Ashes of Daybreak: Phaethon", "昼焚の余燼・パエトーン"],
  ["以太异体·特里薇亚", "Ether Variant: Trivia", "エーテル異体・トリヴィア"],
  ["魇缚者·叶释渊", "Nightmare-Bound Ye Shiyuan", "魘縛者・葉釈淵"],
  ["罗斯凯利法", "Roscalifa", "ロスカリファ"],
  ["未知之域", "Unknown Realm", "未知の領域"],
  ["燎源(火)", "Genesis Flare (Fire)", "燎源(炎)"],
  ["燎源", "Genesis Flare", "燎源"],
  ["基础防 ", "Base DEF ", "基礎防御 "],
  ["基防", "Base DEF ", "基礎防"],
  ["锐化伤", "Sharp DMG", "鋭化ダメ"],
  ["锐暴伤", "Laceration DMG", "鋭暴ダメ"],
  ["局外面板", "Out-of-Combat", "局外ステ"],
  ["展开/收起游戏内角色详情页「局外面板」全12项属性", "Expand/collapse full 12-stat in-game Agent Detail Sheet (Out-of-Combat)", "ゲーム内キャラ詳細の「局外ステータス」全12項目を展開／折畳"],
  ["口径：Lv.+核心(含暴伤×0.35转暴击)+音擎副词条+2件套+1~6号盘（不含音擎被动/进战特效与队友拐）", "Scope: Lv + Core (incl. CD×0.35→CR) + W-Engine Substat + 2pc + Discs 1–6 (excludes W-Engine/in-combat passives & squad buffs)", "基準：Lv＋コア（会心ダメ×0.35→会心率込）＋音動機サブ＋2セット＋ディスク1〜6（音動機/戦闘中パッシブ・味方バフ除く）"],
  ["口径：Lv.+核心+音擎副词条+2件套+1~6号盘（不含进战转模/被动与队友拐）", "Scope: Lv + Core + W-Engine Substat + 2pc + Discs 1–6 (excludes in-combat conversions, passives & squad buffs)", "基準：Lv＋コア＋音動機サブ＋2セット＋ディスク1〜6（戦闘中変換・パッシブ・味方バフ除く）"],
  ["当前未套用首领预设（卡片为实时预览，点击「套用首领」同步顶部输出）", "No boss preset applied (cards show live preview; click Apply Boss to sync top output)", "ボス未適用（カードはリアルタイム予測。「ボス適用」で上部出力と同期）"],
  ["当前已套用：", "Applied Boss: ", "適用中ボス："],
  ["标准木桩(", "Neutral Dummy (", "標準ダミー("],
  ["标准木桩", "Neutral Dummy", "標準ダミー"],
  ["自定义环境(", "Custom Env (", "カスタム環境("],
  ["锋御满暴参考（局外需 ", "Armorer 200% CR Target (Sheet ", "鋒御200%会心目安（局外 "],
  [" → 局内 200% 二次撕裂）", " → 200% In-Combat Double Lacerate)", " → 局内200%二重鋭暴）"],
  ["满暴参考（局外需 ", "Full-CRIT Target (Sheet ", "会心上限目安（局外 "],
  ["满暴词条参考：", "Full-CRIT Roll Target: ", "会心上限サブ目安："],
  ["满暴词条", "CRIT Rolls", "会心サブ"],
  ["0词即满", "0 rolls", "0サブ達成"],
  ["已达标", "Reached", "達成済"],
  ["已满暴", "Capped", "上限達成"],
  ["暴击词条", " CR rolls", "会心サブ"],
  ["能量自动回复", "Energy Regen", "エネルギー自動回復"],
  ["异常掌控", "Anomaly Mastery", "異常掌握"],
  ["异常精通", "Anomaly Prof.", "異常マスタリー"],
  ["穿透值", "Flat PEN", "貫通値"],
  ["穿透率", "PEN Ratio", "貫通率"],
  ["暴击伤害", "CRIT DMG", "会心ダメージ"],
  ["暴击率", "CRIT Rate", "会心率"],
  ["冲击力", "Impact", "衝撃力"],
  ["贯穿力", "Sheer Force", "貫通力"],
  ["生命值", "HP", "HP"],
  ["攻击力", "ATK", "攻撃力"],
  ["防御力", "DEF", "防御力"],
  ["伤加成", " DMG", "ダメ"],

  // 65 Agents (Longest strings first to avoid partial collisions like 星徽·比利 vs 比利, 零号·安比 vs 安比)
  ["奥菲丝&「鬼火」", "Orphie & Magus", "オルフィス＆「鬼火」"],
  ["零号·安比", "Soldier 0 - Anby", "0号・アンビー"],
  ["星徽·比利", "Starlight Billy", "スターライト・ビリー"],
  ["「11号」", "Soldier 11", "「11号」"],
  ["「扳机」", "Trigger", "「トリガー」"],
  ["「席德」", "Seed", "「シード」"],
  ["伊德海莉", "Yidhari", "イドハイリ"],
  ["普罗米娅", "Promia", "プロミア"],
  ["蕾米埃尔", "Remiel", "レミエル"],
  ["赛维里安", "Severian", "セヴェリアン"],
  ["希格莉德", "Sigrid", "シグリッド"],
  ["佩洛伊斯", "Pelois", "ペロイス"],
  ["叶瞬光", "Ye Shunguang", "葉瞬光"],
  ["耀嘉音", "Astra Yao", "アストラ・ヤオ"],
  ["伊芙琳", "Evelyn", "イヴリン"],
  ["薇薇安", "Vivian", "ビビアン"],
  ["爱丽丝", "Alice", "アリス"],
  ["柏妮思", "Burnice", "バーニス"],
  ["格莉丝", "Grace", "グレース"],
  ["珂蕾妲", "Koleda", "クレタ"],
  ["莱卡恩", "Lycaon", "ライカン"],
  ["橘福福", "Ju Fufu", "橘福福"],
  ["潘引壶", "Pan Yinhu", "潘引壺"],
  ["南宫羽", "Nangong Yu", "南宮羽"],
  ["卢西娅", "Lucia", "ルシア"],
  ["希希芙", "Sissif", "シシフ"],
  ["维琳娜", "Verina", "ヴェリーナ"],
  ["菲欧妮", "Fione", "フィオネ"],
  ["克拉蕾", "Claret", "クラレット"],
  ["洛克茜", "Roxy", "ロキシー"],
  ["波可娜", "Pulchra", "プルクラ"],
  ["卡芙卡", "Kafka", "カフカ"],
  ["知更鸟", "Robin", "ロビン"],
  ["挽昼", "Sunbringer", "サンブリンガー"],
  ["猫又", "Nekomata", "猫又"],
  ["艾莲", "Ellen", "エレン"],
  ["悠真", "Harumasa", "悠真"],
  ["朱鸢", "Zhu Yuan", "朱鳶"],
  ["雨果", "Hugo", "ヒューゴ"],
  ["可琳", "Corin", "カリン"],
  ["比利", "Billy", "ビリー"],
  ["安东", "Anton", "アンドー"],
  ["派派", "Piper", "パイパー"],
  ["仪玄", "Yixuan", "儀玄"],
  ["般岳", "Banyue", "般岳"],
  ["真斗", "Manato", "真斗"],
  ["莱特", "Lighter", "ライト"],
  ["青衣", "Qingyi", "青衣"],
  ["琉音", "Dialyn", "ダイアリン"],
  ["诺姆", "Norm", "ノーム"],
  ["安比", "Anby", "アンビー"],
  ["丽娜", "Rina", "リナ"],
  ["柚叶", "Yuzuha", "柚葉"],
  ["千夏", "Chinatsu", "千夏"],
  ["妮可", "Nicole", "ニコ"],
  ["苍角", "Soukaku", "蒼角"],
  ["露西", "Lucy", "ルーシー"],
  ["凯撒", "Caesar", "シーザー"],
  ["赛斯", "Seth", "セス"],
  ["爱芮", "Airi", "愛芮"],
  ["本·比格", "Ben Bigger", "ベン・ビガー"],

  // 22 Bangboos
  ["格列佛探员", "Agent Gulliver", "ガリバー隊員"],
  ["艾米莉安", "Amillion", "アミリオン"],
  ["阿崔巡查", "Officer Cui", "ツェイ巡査"],
  ["梦游布", "Sleepwalkerboo", "スリープボンプ"],
  ["咔嚓仔", "Snap", "カチャコ"],
  ["巴特勒", "Butler", "バトラー"],
  ["共鸣布", "Resonaboo", "レゾナンボンプ"],
  ["鲨牙布", "Sharkboo", "ガブットボンプ"],
  ["插头布", "Plugboo", "プラグボンプ"],
  ["飚速布", "Rocketboo", "ロケットボンプ"],
  ["左轮布", "Revolverboo", "リボルバーボンプ"],
  ["骑士布", "Knightboo", "ナイトボンプ"],
  ["扑击布", "Sumoboo", "ズモウボンプ"],
  ["果核布", "Avocaboo", "アボカボンプ"],
  ["墨丘利", "Mercury", "マーキュリー"],
  ["罗宾", "Robin (Boo)", "ロビン(ボンプ)"],
  ["狮耶", "Belion", "シシヤ"],
  ["赤赤", "Red Moccus", "モックス"],
  ["帕姆", "Pom-Pom", "パム"],

  // Action Sequencer Move Labels & Combat Terms
  ["手动取消重击点连携", "Manual Cancel Chain", "手動重撃キャンセル連携"],
  ["完美格挡反击", "Defensive Assist Parry", "パリィ支援突撃"],
  ["闪A振刀双反", "Dodge-Counter Double Parry", "回避反撃ダブルパリィ"],
  ["落霜六段拔刀", "Shimotsuki Lv.3 Slash", "霜月六段抜刀"],
  ["聚宝黑洞", "Ether Energy Field", "エネルギー場"],
  ["强化特殊技", "EX Special", "強化特殊スキル"],
  ["快速支援", "Quick Assist", "クイック支援"],
  ["凯旋归来", "Encore Chain", "アンコール連携"],
  ["连携技", "Chain Attack", "連携スキル"],
  ["终结技", "Ultimate", "終結スキル"],
  ["强化E", "EX Special", "強化特殊"],
  ["闪反/振刀", "Dodge / Parry", "回避反撃/パリィ"],
  ["普攻/蓄力", "Basic / Charge", "通常/チャージ"],

  // Stats, Elements & Specialties
  ["暴击伤害", "CRIT DMG", "会心ダメージ"],
  ["暴击率", "CRIT Rate", "会心率"],
  ["异常精通", "Anomaly Prof.", "異常マスタリー"],
  ["异常掌控", "Anomaly Mastery", "異常掌握"],
  ["能量回复%", "Energy Regen%", "エネルギー自動回復%"],
  ["属性伤害%", "Elemental DMG%", "属性ダメージ%"],
  ["穿透率", "PEN Ratio", "貫通率"],
  ["穿透值", "FLAT PEN", "貫通値"],
  ["冲击力%", "Impact%", "衝撃力%"],
  ["大攻击%", "ATK%", "攻撃力%"],
  ["大生命%", "HP%", "HP%"],
  ["大防御%", "DEF%", "防御力%"],
  ["固定攻击", "Flat ATK", "固定攻撃"],
  ["固定生命", "Flat HP", "固定HP"],
  ["固定防御", "Flat DEF", "固定防御"],
  ["直伤双暴", "Direct CRIT", "直撃会心"],
  ["属性异常", "Anomaly DMG", "属性異常"],
  ["紊乱结算", "Disorder DMG", "混沌ダメージ"],
  ["命破贯穿", "Sheer DMG", "命破貫通"],
  ["锋御撕裂", "Armorer Lacerate", "鋒御裂傷"],
  ["异放协同", "Abloom DMG", "異放追撃"],
  ["流明耀化", "Lumiflux DMG", "流明耀化"],
  ["风化涡流", "Wind Vortex", "風化渦流"],
  // Safe compound element labels (replaces dangerous 1-char 火/冰/电/风 tokens)
  ["物理抗性%", "Physical RES%", "物理耐性%"],
  ["以太抗性%", "Ether RES%", "エーテル耐性%"],
  ["流明抗性%", "Lumiflux RES%", "流明耐性%"],
  ["火抗性%", "Fire RES%", "炎耐性%"],
  ["冰抗性%", "Ice RES%", "氷耐性%"],
  ["电抗性%", "Electric RES%", "電気耐性%"],
  ["风抗性%", "Wind RES%", "風耐性%"],
  ["弱物理", "Weak Phys", "物理弱点"],
  ["弱以太", "Weak Ether", "エーテル弱点"],
  ["弱流明", "Weak Lumi", "流明弱点"],
  ["弱火", "Weak Fire", "炎弱点"],
  ["弱冰", "Weak Ice", "氷弱点"],
  ["弱电", "Weak Elec", "電気弱点"],
  ["弱风", "Weak Wind", "風弱点"],
  ["抗物理", "Res Phys", "物理耐性"],
  ["抗以太", "Res Ether", "エーテル耐性"],
  ["抗流明", "Res Lumi", "流明耐性"],
  ["抗火", "Res Fire", "炎耐性"],
  ["抗冰", "Res Ice", "氷耐性"],
  ["抗电", "Res Elec", "電気耐性"],
  ["抗风", "Res Wind", "風耐性"],
  ["火属性", "Fire ", "炎属性"],
  ["冰属性", "Ice ", "氷属性"],
  ["电属性", "Electric ", "電気属性"],
  ["风属性", "Wind ", "風属性"],
  ["火伤害", "Fire DMG", "炎ダメ"],
  ["冰伤害", "Ice DMG", "氷ダメ"],
  ["电伤害", "Electric DMG", "電気ダメ"],
  ["风伤害", "Wind DMG", "風ダメ"],
  ["火伤", "Fire DMG", "炎ダメ"],
  ["冰伤", "Ice DMG", "氷ダメ"],
  ["电伤", "Electric DMG", "電気ダメ"],
  ["风伤", "Wind DMG", "風ダメ"],
  ["火系", "Fire", "炎"],
  ["冰系", "Ice", "氷"],
  ["电系", "Electric", "電気"],
  ["风系", "Wind", "風"],
  ["以太", "Ether", "エーテル"],
  ["物理", "Physical", "物理"],
  ["流明", "Lumiflux", "流明"],
  ["强攻", "Attack", "強攻"],
  ["异常", "Anomaly", "異常"],
  ["命破", "Rupture", "命破"],
  ["锋御", "Armorer", "鋒御"],
  ["击破", "Stun", "撃破"],
  ["支援", "Support", "支援"],
  ["防护", "Defense", "防護"],

  // High-frequency Workbench UI tokens
  ["真实DPS", "True DPS", "実質DPS"],
  ["单轮DPR", "Cycle DPR", "1ローテDPR"],
  ["危局3分钟", "3m Deadly Assault", "危局3分間総傷"],
  ["总动作块", "Blocks", "総ブロック"],
  ["顺序总耗时", "Sequential", "順列合計"],
  ["合轴压缩后实轴", "Compressed Cycle", "合軸圧縮後"],
  ["并行省帧", "Saved Overlap", "並列短縮"],
  ["安全合轴", "Safe Swaps", "安全合軸"],
  ["裸露合轴", "Exposed Swaps", "無防備合軸"],
  ["破韧期", "Daze Phase", "ブレイク前"],
  ["失衡期", "Stun Phase", "ブレイク中"],
  ["实轴", "Cycle", "実ローテ"],
  ["轴长", "Cycle", "周期"],
  ["练度柜角色", "Vault Agents", "保管キャラ"],
  ["驱动盘池", "Disc Pool", "ディスクプール"],
  ["自动毕业", "Auto BiS", "自動最適"],
  ["逐盘精调", "6-Disc Edit", "個別ディスク"],
  ["面板直填", "Direct Stats", "ステ直入力"],
  ["音擎", "W-Engine", "音動機"],
  ["影画", "Mindscape", "心象映画"],
  ["驱动盘", "Drive Disc", "ディスク"],
  ["邦布", "Bangboo", "ボンプ"],
  ["攻击力%", "ATK%", "攻撃力%"],
  ["生命值%", "HP%", "HP%"],
  ["防御力%", "DEF%", "防御力%"],
  ["小攻击", "Flat ATK", "実数攻撃"],
  ["小生命", "Flat HP", "実数HP"],
  ["小防御", "Flat DEF", "実数防御"],
  ["属伤加成%", "ELEM DMG%", "属性ダメ%"],
  ["局外生命", "Sheet HP", "ステータスHP"],
  ["局外攻击", "Sheet ATK", "ステータス攻撃"],
  ["局外防御", "Sheet DEF", "ステータス防御"],
  ["属伤%", "ELEM%", "属性%"],
  ["攻击%", "ATK%", "攻撃%"],
  ["生命%", "HP%", "HP%"],
  ["防御%", "DEF%", "防御%"],
  ["穿透%", "PEN%", "貫通%"],
  ["掌控%", "AM%", "掌握%"],
  ["回能%", "ER%", "回復%"],
  ["暴击%", "CR%", "会心%"],
  ["暴伤%", "CD%", "会心ダメ%"],
  ["暴击", "CRIT", "会心率"],
  ["暴伤", "CDMG", "会心ダメ"],
  ["精通", "AP", "精通"],
  ["穿透", "PEN", "貫通"],
  ["冲击", "IMP", "衝撃力"],
  ["回能", "ER", "回復"],
  ["生命", "HP", "HP"],
  ["攻击", "ATK", "攻撃"],
  ["防御", "DEF", "防御"],

  // Live Timeline Physics State Machine & Authentic Anomaly/Disorder Telemetry
  ["首领失衡与异常", "Boss Daze & Anomaly", "ボスブレイク＆異常"],
  ["实轴失衡爆发期", "Live Stun Burst", "実ローテブレイク爆発"],
  ["预期爆发阶段", "Burst Window", "爆発フェーズ"],
  ["妮可减防覆盖", "Nicole Shred Cov ", "ニコ防デバフカバー"],
  ["丽娜穿透覆盖", "Rina PEN Cov ", "リナ貫通カバー"],
  ["激素朋克覆盖", "Hormone Cov ", "ホルモンカバー"],
  ["实轴失衡覆盖", "Live Stun Cov", "実ブレイクカバー"],
  ["实轴吃拐积分", "Buff Integral", "バフ被覆積分"],
  ["积蓄快照纯度", "Buildup Purity", "蓄積スナップ純度"],
  ["异常底倍率", "Anomaly Base MV", "異常基礎倍率"],
  ["消耗能量 Cost", "Energy Cost", "消費エネルギー"],
  ["短轴拐覆盖窗", "Buff Windows", "短時間バフ窓"],
  ["紊乱底色", "Disorder Underlay", "混沌下地"],
  ["覆盖折损", "Overwrite Loss", "上書き損失"],
  ["首领失衡", "Boss Stun", "ボスブレイク"],
  ["决算瞬结", "Totalize", "決算即終了"],
  ["单轮破韧", "Cycle Daze", "1ローテブレイク"],
  ["3sCD吞没", "3s ICD Blocked", "3秒CT消失"],
  ["3sCD撞车", "3s ICD Hit ", "3秒CT衝突"],
  ["能量断档", "Energy Deficit", "エネルギー不足"],
  ["喧响不足", "Decibel Deficit", "デシベル不足"],
  ["出手能量", "Cast Energy", "発動エネルギー"],
  ["动作量", "MV Vol", "モーション量"],
  ["霜寒", "Frostbite", "霜寒"],
  ["畏缩", "Flinch", "畏縮"],
  ["冰焰", "Icefire", "氷焔"],
  ["烈霜", "Frost", "烈霜"],
  ["灼烧", "Burn", "熱傷"],
  ["强击", "Assault", "強撃"],
  ["碎冰", "Shatter", "砕氷"],
  ["感电", "Shock", "感電"],
  ["侵蚀", "Corruption", "侵蝕"],
  ["风化", "Erosion", "風化"],
  ["耀化", "Radiance", "耀化"],
  ["紊乱", "Disorder", "混沌"],
  ["决算", "Totalize", "決算"],
  ["能量", "Energy", "エネルギー"],
  ["喧响", "Decibels", "デシベル"],
  ["破韧", "Daze", "ブレイク"],
  ["染色", "Diluted", "希釈"],
  ["赠大", "Free Ult", "無料終結"],
  ["断档", "Deficit ", "枯渇"],
  ["缺口", "Short ", "不足"],
  ["实时乘区稀释与反稀释配装体检", "Live Multiplier Dilution & Anti-Dilution Audit", "リアルタイム乗算区希釈・逆希釈ビルド診断"],
  ["防御区临界精算：在当前", "DEF Break-Even: At ", "防御区臨界精算：現在"],
  ["队内减防", "Team DEF Shred", "チーム防御低下"],
  ["条件下，局内总增伤需超过", "total combat DMG% must exceed", "の条件で、戦闘中総ダメバフが"],
  ["（当前总增伤", "(current total DMG%", "（現在の総ダメバフ"],
  ["才会反超", "for PEN to beat ", "を超えると貫通が上回る："],
  ["5号盘 ·", "Disc [5] ·", "5番ディスク ·"],
  ["(变阵)", "(Shift)", "(切替)"],
  ["基准 0.0%", "Base 0.0%", "基準 0.0%"],
  ["+30% 全/属伤", "+30% DMG%", "+30% ダメバフ"],
  ["+40% 暴击伤害", "+40% CRIT DMG", "+40% 会心ダメ"],
  ["+24% 穿透率", "+24% PEN Ratio", "+24% 貫通率"],
  ["+20% 无视/减防", "+20% DEF Shred", "+20% 防御無視/低下"],
  ["+15% 减抗", "+15% RES Shred", "+15% 耐性ダウン"],
  ["+30% 失衡易伤", "+30% Stun Vuln", "+30% ブレイク弱体"],
  ["+300 固定攻击", "+300 Flat ATK", "+300 固定攻撃"],
  ["+200 贯穿力", "+200 Sheer", "+200 貫通力"],
  ["+15% 局内防御", "+15% Combat DEF", "+15% 戦闘防御"],
  ["+80 异常精通", "+80 AP", "+80 異常精通"],
  ["暴伤区", "CRIT DMG", "会心ダメ区"],
  ["穿透区", "PEN Ratio", "貫通率区"],
  ["减防区", "DEF Shred", "防御低下区"],
  ["抗性区", "RES Multiplier", "耐性係数"],
  ["攻击基础", "Base ATK", "基礎攻撃"],
  ["贯穿基础", "Base Sheer", "基礎貫通力"],
  ["防御基础", "Base DEF", "基礎防御"],

  // v3.3.2 & v3.4 Dynamic Tokens
  ["二维金数矩阵 DPS", "2D Gold-Cost Matrix DPS", "2次元金数マトリクス DPS"],
  ["同金最高效率前沿", "Pareto Efficiency Frontier", "同金数最高効率フロンティア"],
  ["最优加金路径", "Optimal Upgrade Path", "最適凸・餅ルート"],
  ["当前招式伤害与瞬时乘区拆解", "Selected Move Damage & Live Multiplier Breakdown", "選択技ダメージ＆リアルタイム乗算区内訳"],
  ["招式理论直伤", "Move Direct DMG", "技理論直撃ダメージ"],
  ["占本人轮伤", "of Agent DPR", "本人DPR比"],
  ["占全队轮伤", "of Squad DPR", "チームDPR比"],
  ["命中失衡窗口", "Inside Stun Window", "ブレイク中命中"],
  ["失衡外阶段", "Out-of-Stun", "非ブレイク時"],
  ["短轴拐覆盖状态", "Short-Buff Window Status", "短時間バフ窓ステータス"],
  ["全乘区来源明细账本", "Full Multiplier Source Ledger", "全乗算区ソース明細台帳"],
  ["基础面板区", "Base Stat Zone", "基礎ステータス区"],
  ["双暴/撕裂区", "CRIT / Lacerate Zone", "会心/撕裂区"],
  ["总增伤区", "Total DMG% Zone", "総ダメバフ区"],
  ["防御/穿透区", "DEF / PEN Zone", "防御/貫通区"],
  ["属性抗性区", "Elemental RES Zone", "属性耐性区"],
  ["失衡与独立区", "Stun & Extra Mult", "ブレイク＆独立乗算"],
  ["核心技能占比", "Core Skill Shares", "主要スキル比率"],
  ["危局操作分", "DA Ops Score", "危局操作スコア"],
  ["危局强袭战", "Deadly Assault", "危局強襲戦"],
  ["当期/木桩", "Active / Dummy", "開催中・ダミー"],
  ["当期全部", "Active All", "開催中すべて"],
  ["当期危局", "Active DA", "今期危局"],
  ["当期式舆", "Active Shiyu", "今期式輿"],
  ["预告/往期", "Upcoming / Archive", "次回・過去"],
  ["标准木桩（全属性0%无弱点）", "Standard Dummy (0% All RES · No Weakness)", "標準ダミー（全属性0%・弱点なし）"],
  ["常驻通用基准 · 零弱点木桩", "Permanent Neutral Benchmark · Zero-Weakness Dummy", "常設汎用基準・無弱点ダミー"],
  ["通用基准 · 953防 · 150%易伤 · 无弱点/无抗性/无场地Buff", "Neutral · 953 DEF · 150% Stun · No Weakness / RES / Stage Buff", "汎用基準・953防・150%ブレイク・弱点/耐性/バフなし"],
  ["全 7 属性 0% 无弱点/无抗性 · 无场地 Buff · 无秽盾/紫盾等特殊机制", "All 7 Elements 0% RES (No Weakness/RES) · No Stage Buff · No Special Mechanics", "全7属性0%耐性（弱点・耐性なし）・ステージバフなし・特殊ギミックなし"],
  ["纯中性 Lv.70 标准木桩：全 7 属性 0% 抗性（不设任何弱点或抗性）、953 基础防御、150% 失衡易伤、4200 失衡条/12s 失衡、无场地 Buff、无秽盾或特殊房间机制，适合跨属性公平对比所有队伍裸伤与 DPS。", "Pure neutral Lv.70 training dummy: 0% RES across all 7 elements (no weaknesses or resistances), 953 base DEF, 150% Stun DMG Mult, 4200 Daze / 12s Stun, no Stage Buff, no Miasma or room mechanics — ideal for fair cross-element team DPS comparisons.", "完全ニュートラルなLv.70標準ダミー：全7属性0%耐性（弱点・耐性なし）、基礎防御953、ブレイク弱体倍率150%、ブレイク値4200／12秒、ステージバフ・穢れシールド・特殊ギミックなし。属性を跨いだ公平な編成DPS比較に最適。"],
  ["防·无弱点", " DEF · 0-Weak", "防・無弱点"],
  ["无弱点 · DEF ", "0-Weak · DEF ", "無弱点・DEF "],
  ["无场地Buff", "No Stage Buff", "ステージバフなし"],
  ["失衡易伤 ", "Stun Mult ", "ブレイク倍率 "],
  ["式舆第五防线", "Shiyu 5th Frontier", "式輿第5防衛線"],
  ["式舆剧变7", "Shiyu Node 7", "式輿防衛戦7"],
  ["推荐增益：", "Best Buff: ", "推奨バフ："],
  ["当前增益：", "Active Buff: ", "現在バフ："],
  ["打血 ", "HP ", "削り "],
  ["操作上限", "Ops Cap ", "操作上限"],
  ["含操作", "Ops ", "操作"],
  ["约可击杀", "Est. Kill", "撃破見込"],
  ["三星线", "3★ Clear", "星3達成"],
  ["未满星", "Below 3★", "星3未満"],
  ["全音擎图鉴", "All W-Engines", "全音動機図鑑"],
  ["全驱动盘套装", "All Drive Sets", "全ディスクセット"],
  ["代理人帧数与底层表", "Agent Frames & Core Table", "キャラフレーム＆基礎表"],
  ["能量充裕", "Energy Surplus", "エネルギー充足"],
  ["能量不足", "Energy Shortfall", "エネルギー不足"],
  ["单轮大招可循环", "1-Cycle Ult Ready", "1ローテ終結可能"],
  ["双轮一大", "2-Cycle Ult", "2ローテ1終結"],
  ["1词精准最优", "1-Roll Exact Opt", "1スコア極限最適"],
  ["快速网格配平", "Fast Coarse Grid", "高速グリッド配分"],
  ["手动自定义", "Manual Custom", "手動カスタム"],
  ["✓ 已撤销：", "✓ Undone: ", "✓ 元に戻しました："],
  ["✓ 已套用木桩环境：", "✓ Applied Dummy: ", "✓ ダミー環境を適用："],
  ["✓ 已套用首领环境：", "✓ Applied Boss: ", "✓ ボス環境を適用："],
  ["✓ 已套用金数配置：", "✓ Applied Gold Config: ", "✓ 金数構成を適用："],
  ["✓ 已套用加金方案：", "✓ Applied Upgrade: ", "✓ 強化案を適用："],
  ["当前环境：", "Active Enemy: ", "現在の敵環境："],
  ["场地：", "Stage: ", "ステージ："],
  ["分享队伍：", "Shared Squad: ", "共有編成："],
  ["有效范围为", "valid range is", "の有効範囲は"],
  ["已自动修正为", "clamped to", "に自動補正されました："],
  ["当前总和", "Current total", "現在の合計"],
  ["已锁定手工排轴", "Manual timeline locked", "手動タイムライン保護中"],
  ["阵容已变更，当前仍保留你的手工排轴动作块", "Squad changed; your manual timeline blocks are preserved", "編成が変更されましたが手動タイムラインを保持しています"],
  // Global One-Click Build / Weapon + Disc Optimizer
  ["全队3人联合全局寻优：同时匹配最高伤音擎 + 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）", "Joint 3-agent global optimizer: finds max-DMG W-Engine + 4pc + 2pc + [4][5][6] mains + exact substats (zero aura clashes)", "3人同時グローバル最適化：最高火力の音動機+4セット+2セット+[4][5][6]メイン+1スコア精密配分を自動探索（バフ重複回避）"],
  ["全队3人联合全局寻优：仅在四星(A级)满精音擎中匹配最高伤音擎 + 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）", "Joint 3-agent global optimizer: finds max-DMG 4★ (A-rank R5) W-Engine + 4pc + 2pc + [4][5][6] mains + exact substats (zero aura clashes)", "3人同時グローバル最適化：A級(★4)完凸音動機のみから最高火力の音動機+4セット+2セット+[4][5][6]メイン+1スコア精密配分を自動探索"],
  ["全队3人联合全局寻优：在全部音擎(S级R1 / A级R5)中匹配最高伤音擎 + 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）", "Joint 3-agent global optimizer: finds max-DMG W-Engine (S-rank R1 / A-rank R5) + 4pc + 2pc + [4][5][6] mains + exact substats (zero aura clashes)", "3人同時グローバル最適化：全音動機(S級R1/A級R5)から最高火力の音動機+4セット+2セット+[4][5][6]メイン+1スコア精密配分を自動探索"],
  ["全队3人联合全局寻优：保持当前音擎不变，仅匹配最高伤 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）", "Joint 3-agent global optimizer: keeps current W-Engines and finds max-DMG 4pc + 2pc + [4][5][6] mains + exact substats (zero aura clashes)", "3人同時グローバル最適化：現在の音動機を維持し、最高火力の4セット+2セット+[4][5][6]メイン+1スコア精密配分を自動探索"],
  ["全队3人联合全局寻优：匹配最高伤 4件套 + 2件套 + [4][5][6]主词条 + 精确副词条（光环不撞车）", "Joint 3-agent global optimizer: finds max-DMG 4pc + 2pc + [4][5][6] mains + exact substats (zero aura clashes)", "3人同時グローバル最適化：最高火力の4セット+2セット+[4][5][6]メイン+1スコア精密配分を自動探索（バフ重複回避）"],
  ["开启后，一键寻优会同时为全队挑选最高伤音擎与驱动盘；取消勾选则仅优化驱动盘", "When checked, Auto Optimize selects both best W-Engines and Drive Discs; uncheck to optimize Drive Discs only", "オンにすると音動機とドライバディスクを同時に最適化、オフでディスクのみ最適化します"],
  ["勾选后仅在四星(A级)满精音擎中寻优；不勾选则在全部音擎(S+A)中寻优", "Check to optimize within 4★ (A-rank R5) W-Engines only; uncheck to optimize across all W-Engines (S+A)", "オンにするとA級(★4)完凸音動機のみから探索、オフにすると全音動機(S+A)から探索します"],
  ["仅在四星(A级)满精音擎中为本角色自动挑选最高伤音擎", "Auto-pick the highest-DMG 4★ (A-rank R5) W-Engine for this Agent", "このエージェントに最適なA級(★4)完凸音動機を自動選択します"],
  ["在全部同职业音擎(S级R1 / A级R5)中为本角色自动挑选最高伤音擎", "Auto-pick the highest-DMG matching-role W-Engine (S-rank R1 / A-rank R5) for this Agent", "同特性の全音動機(S級R1/A級R5)から最高火力の音動機を自動選択します"],
  ["切换影画 M0~M6、音擎与套装；点击顶部黄色栏「一键寻优」自动匹配全队最高伤音擎与驱动盘（可勾选仅四星音擎）。", "Adjust Mindscapes M0–M6, W-Engines & sets; click Auto Optimize on the top bar for team BiS W-Engines & Discs (optional 4★-only filter).", "心象映画M0〜M6・音動機・セットを調整し、上部バーの「一括最適」で全隊の最適音動機＋ディスクを自動探索（A級のみ切替可）。"],
  ["全局寻优中...", "Optimizing...", "最適探索中..."],
  ["一键全局寻优完成 · 仅四星", "Global Optimization Done · 4★ Only", "グローバル最適化完了 · A級のみ"],
  ["一键全局寻优完成", "Global Optimization Done", "グローバル最適化完了"],
  ["一键全局优盘完成", "Global Disc Optimization Done", "グローバル最適ディスク完了"],
  ["当前已是四星全局最优", "Already Optimal (4★ Pool)", "既にA級(★4)最適です"],
  ["当前已是全局最优", "Already Globally Optimal", "既にグローバル最適です"],
  ["已是最高伤", "Max DMG", "最大火力"],
  ["已联合检索", "Evaluated", "探索済"],
  ["套组合", "combos", "通り"],
  ["四星(A级)音擎+4件套+2件套+主词条+1词精算", "4★ W-Engine + 4pc + 2pc + Mains + 1-Roll Opt", "A級音動機+4セット+2セット+メイン+1スコア精算"],
  ["全音擎(S+A)+4件套+2件套+主词条+1词精算", "All W-Engines (S+A) + 4pc + 2pc + Mains + 1-Roll Opt", "全音動機(S+A)+4セット+2セット+メイン+1スコア精算"],
  ["4件套+2件套+主词条+1词精算", "4pc + 2pc + Mains + 1-Roll Opt", "4セット+2セット+メイン+1スコア精算"],
  ["已按「仅四星(A级)音擎」限制切换为四星最高伤方案，点下方「撤销还原」可恢复原配装", "Switched to the highest-DMG 4★ (A-rank) W-Engine build per your filter. Click Undo below to restore.", "「A級(★4)のみ」制限に基づきA級最高火力構成に切替えました。下の「元に戻す」で復元できます。"],
  ["已从「逐盘精调」切换为「自动最优」测算理论最高伤，点下方「撤销还原」可恢复真盘", "Switched from Pieces to Auto BiS for max theoretical DMG. Click Undo below to restore your discs.", "「逐盤」から「自動最適」へ切替済みです。下の「元に戻す」で元のディスクに復元できます。"],
  ["逐盘→最优", "Pieces→BiS", "逐盤→最適"],
  ["已优化", "Optimized", "最適化済"],
  ["保持不变", "Unchanged", "変更なし"],
  ["音擎:", "W-Engine:", "音動機:"],
  ["主词条:", "Mains:", "メイン:"],
  ["撤销还原", "Undo", "元に戻す"],
  ["确认收起", "Done", "閉じる"],
  ["关闭优盘结果", "Close optimization summary", "最適化結果を閉じる"],
  ["团队光环无撞车", "Zero squad aura clashes", "チームバフ重複なし"],
  ["[音擎撞车] 队伍存在重复【", "[W-Engine Clash] Duplicate squad aura【", "[音動機重複] 同名チームバフ重複【"],
  ["】（同名团队被动不叠加，仅生效最高一席：", "】(same-name squad passives do not stack; only strongest holder applies: ", "】（同名チームパッシブは重複不可、最高値1名のみ有効："],
  ["），建议点击顶部「一键寻优」自动分流", ") — click Auto Optimize above to split automatically", "）。上部の「一括最適」で自動振り分け推奨"],
  ["⚠ 跨职业 · 特效未生效", "⚠ Off-Specialty · Passive OFF", "⚠ 特性不一致・効果無効"],
  ["⚠ 光环撞车 · 仅", "⚠ Aura Clash · Only ", "⚠ バフ重複・"],
  ["生效", " Active", "のみ有効"],
  ["⚠ 光环撞车 · 未叠加", "⚠ Aura Clash · Suppressed", "⚠ バフ重複・無効"],
  ["⚠ 光环撞车·", "⚠ Clash · ", "⚠ 重複・"],
  ["已带", " owns", "装備中"],
  ["⚠ 光环撞车", "⚠ Aura Clash", "⚠ バフ重複"],
  ["双生均 ", "Gemini Avg ", "双生平均 "],
  ["异常覆盖 ", "Anom Uptime ", "異常維持 "],
  ["覆盖率 ", "Uptime ", "稼働率 "],
  ["无属性弱点 · 暴击未触发", "No Weakness · CRIT OFF", "弱点なし・会心無効"],
  ["无以太帷幕 · 增暴未触发", "No Ether Veil · Buff OFF", "エーテルヴェール無・無効"],
  ["无冰/火队友 · 暴伤未触发", "No Ice/Fire Mate · CD OFF", "氷/炎味方なし・会心ダメ無"],
  ["仅对比当前特性的四星(A级)音擎", "Compare 4★ (A-rank) W-Engines for this specialty only", "この特性のA級(★4)音動機のみを比較"],
  ["当前职业暂无四星(A级)音擎可对比", "No 4★ (A-rank) W-Engines available for this specialty", "この特性のA級(★4)音動機はありません"],
  ["✓ 已撤销本次一键寻优，还原至优化前配装", "✓ Reverted optimization to previous build", "✓ 最適化を取り消し、前の装備に戻しました"],
  ["✓ 已撤销本次一键优盘，还原至优化前配装", "✓ Reverted disc optimization to previous build", "✓ ディスク最適化を取り消し、前の装備に戻しました"],
  ["请先至少上阵 1 名代理人再执行一键寻优", "Assign at least 1 Agent before running Auto Optimize", "先に1名以上のエージェントを編成してください"],
  ["请先至少上阵 1 名代理人再执行一键优盘", "Assign at least 1 Agent before running Auto Discs", "先に1名以上のエージェントを編成してください"],
  ["一键寻优失败：", "Auto Optimize failed: ", "一括最適に失敗："],
  ["音擎寻优失败：", "W-Engine optimization failed: ", "音動機最適に失敗："],
  ["音擎寻优：", "W-Engine Opt: ", "音動機最適："],
  ["仅四星 · ", "4★ Only · ", "A級のみ · "],
  ["当前已是四星(A级)音擎最优解", "already equips the BiS 4★ (A-rank) W-Engine", "は既にA級(★4)最適音動機を装備中です"],
  ["当前已是全部音擎最优解", "already equips the BiS W-Engine", "は既に全音動機中の最適解を装備中です"],
  ["当前职业暂无可选四星(A级)音擎", "has no eligible 4★ (A-rank) W-Engines for this specialty", "はこの特性のA級(★4)音動機がありません"],
  ["当前职业暂无可选音擎", "has no eligible W-Engines for this specialty", "はこの特性の候補音動機がありません"],
  ["伤害构成与结算拆项（含烬灭 / 毁伤 / 决算 / 耀化 / 涡流 / 异放 / 紊乱 / 感电结算）", "Damage & Settlement Breakdown (Jinmie / Maim / Totalize / Luminize / Vortex / Abloom / Disorder / Shock)", "ダメージ構成・特殊精算内訳（燼滅 / 毀傷 / 決算 / 耀化 / 渦流 / 異放 / 混沌 / 感電追加）"],
  ["伤害构成与结算拆项（含烬灭 / 毁伤 / 决算 / 异放 / 紊乱 / 感电结算）", "Damage & Settlement Breakdown (Jinmie / Maim / Totalize / Abloom / Disorder / Shock)", "ダメージ構成・特殊精算内訳（燼滅 / 毀傷 / 決算 / 異放 / 混沌 / 感電追加）"],
  ["锋御·锐利撕裂+烬灭扣血", "Armorer · Lacerate + Jinmie HP-Loss", "鋒御・裂傷＋燼滅HP減少"],
  ["锋御·锐利撕裂+核心痛击", "Armorer · Lacerate + Core Maim", "鋒御・裂傷＋コア痛撃"],
  ["强攻·失衡决算瞬结", "Attack · Stun Totalize Burst", "強攻・ブレイク決算瞬発"],
  ["直伤+45%感电额外结算", "Direct + 45% Shock Proc Settlement", "直撃＋45%感電追加精算"],
  ["锋御锐化直伤", "Armorer Sharp Direct", "鋒御鋭化直撃"],
  ["锋御毁伤/痛击", "Armorer Maim", "鋒御毀傷／痛撃"],
  ["挽昼烬灭结算", "Sunbringer Jinmie", "挽昼・燼滅精算"],
  ["感电额外结算", "Shock Extra Proc", "感電追加精算"],
  ["决算瞬结", "Totalize Burst", "決算瞬発"],
  ["毁伤/痛击", "Maim", "毀傷／痛撃"],
  ["烬灭结算", "Jinmie", "燼滅精算"],
  ["烬灭扣血结算", "Jinmie HP-Loss", "燼滅精算"],
  ["挽昼烬灭扣血占比", "Jinmie HP-Loss Share", "挽昼燼滅比率"],
  ["烬痕录伤率", "Jinhen Record Rate", "燼痕記録率"],
  ["跨人录伤", "Cross-Mate Record", "味方記録"],
  ["锋御核心痛击占比", "Core Maim Share", "コア痛撃比率"],
  ["痛击影画放大", "Maim Mindscape Mult", "痛撃心象倍率"],
  ["雨果决算剩余失衡", "Hugo Totalize t_rem", "ヒューゴ決算残時間"],
  ["决算动态倍率", "Totalize MV Bonus", "決算動的倍率"],
  ["失衡返还", "Daze Refund", "ブレイク返還"],
  ["感电额外结算(45%)", "45% Shock Proc", "感電追加精算(45%)"],
  ["异放底色", "Abloom Underlay", "異放下地"],
  ["继承简强击暴击", "Inherits Jane Crit", "ジェーン会心継承"],
  ["愿核二段大", "Wish Core 2nd Ult", "願核2段目終結"],
  ["愿核未就绪", "Wish Core Not Ready", "願核未準備"],
  ["机制结算", "Settlements", "特殊精算"],
  ["极性紊乱", "Polarity Disorder", "極性混沌"],
  ["含极性", "incl. Polarity ", "極性"],
  ["搜索角色姓名 / 英文名 / 阵营 / 职业 / 属性...", "Search name / faction / specialty / attribute...", "キャラ名 / 陣営 / 特性 / 属性で検索..."],
  ["搜索我拥有的角色（姓名 / 阵营 / 职业 / 属性）...", "Search owned agents (name / faction / role / elem)...", "所持キャラを検索（名前 / 陣営 / 特性 / 属性）..."],
  ["支持头像速选 · 关键词/职业/属性搜索", "Avatar picker · Search by name / role / elem", "アイコン選択・名前/特性/属性検索"],
  ["仅看展柜实盘", "Showcase Only", "ショーケースのみ"],
  ["没有匹配的代理人，试试清空搜索词或切换职业/属性筛选。", "No matching agents. Try clearing search or changing filters.", "一致するエージェントがいません。検索語やフィルタを変更してください。"],
  ["回车选首个 · ESC 关闭", "Enter picks first · ESC to close", "Enterで先頭選択・ESCで閉じる"],
  ["选择目标代理人（回能 / 喧响测算）", "Select Target Agent (Energy / Decibel Calc)", "対象エージェント選択（エネ/デシベル計算）"],
  ["清空此槽位", "Clear Slot", "枠を空にする"],
  ["点击搜索并更换本槽位代理人", "Click to search & switch agent", "クリックして検索・キャラ変更"],
  ["点击搜索并切换目标代理人", "Click to search & switch target agent", "クリックして検索・対象キャラ切替"],
  ["上阵代理人", "Deploy Agent", "編成キャラ"],
  ["清空搜索", "Clear search", "検索をクリア"],
  ["与当前一致", "Same as current", "現在と同じ"],
  ["较当前", "vs cur", "現在比"],
  ["自定义工坊", "Data Workshop", "カスタム工房"],
  ["理论极限上限", "Theoretical Ceiling", "理論上限"],
  ["实战区间", "Practical Band", "実戦レンジ"],
  ["断轴悬崖：", "Cliff Warning: ", "ズレ崖警告："],
  ["拦截CD冲突", "CD Clashes Blocked", "CT衝突回避"],
  ["有效动作", "Actions", "有効行動"],
  ["失衡窗", "Stun Windows", "ブレイク窓"],
  ["紊乱/异放", "Disorder/Abloom", "混沌/異放"],
  ["本招预估伤害", "Est. Move DMG", "技予想ダメージ"],
  ["占个人", "of Agent", "個人比"],
  ["占全队 DPR", "of Team DPR", "チームDPR比"],
  ["有效倍率", "Eff. MV", "有効倍率"],
  ["资源折算", "Resource Scale", "資源補正"],
  ["本地驱动盘仓管分拣", "Local Disc Warehouse Triage", "ローカルディスク倉庫仕分け"],
  ["1–6 号位真伤毕业度短板雷达", "Slot 1–6 True-DMG Graduation Radar", "1〜6番枠 育成短所レーダー"],
  ["当前未套用首领预设", "No boss preset applied", "ボスプリセット未適用"],
  ["浏览器本地存储空间已满", "Browser localStorage quota full", "ブラウザ保存容量が上限です"],
  ["基础攻击", "Base ATK", "基礎攻撃"],
  ["基础生命", "Base HP", "基礎HP"],
  ["基础防御", "Base DEF", "基礎防御"],
  ["✓ 已切换配队：", "✓ Switched Squad: ", "✓ 編成を切替："],
  ["✓ 已上阵配队：", "✓ Deployed Squad: ", "✓ 編成を配置："],
  ["✓ 已上阵搜队方案：", "✓ Deployed Found Squad: ", "✓ 検索編成を配置："],
  ["✓ 已套用双拐底盘：", "✓ Applied Dual-Support Shell: ", "✓ 汎用2サポ基盤を適用："],
  ["✓ 已回档方案", "✓ Restored Snap", "✓ スナップを復元"],
  ["✓ 已存档当前配置至方案", "✓ Saved current build to Snap", "✓ 現在の構成を保存：案"],
  ["已清除方案", "Cleared Snap", "スナップを削除：案"],
  ["最高", "Top", "最高"]
];

const BOUNDARY_SINGLE_CHAR: Record<string, LangPair> = {
  雅: { en: "Miyabi", ja: "雅" },
  柳: { en: "Yanagi", ja: "柳" },
  简: { en: "Jane", ja: "ジェーン" },
  照: { en: "Zhao", ja: "照" },
  本: { en: "Ben", ja: "ベン" },
  火: { en: "Fire", ja: "炎" },
  冰: { en: "Ice", ja: "氷" },
  电: { en: "Electric", ja: "電気" },
  风: { en: "Wind", ja: "風" }
};

const SORTED_TOKENS = [...RAW_TOKENS].sort((a, b) => b[0].length - a[0].length);

// Compile single-pass longest-first RegExp + lookup maps for O(n) token replacement (20x faster & zero cascading corruption)
function escapeRegExpLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TOKEN_EN_MAP = new Map<string, string>();
const TOKEN_JA_MAP = new Map<string, string>();
const UNIQUE_TOKEN_KEYS: string[] = [];
for (let i = 0; i < SORTED_TOKENS.length; i++) {
  const [zh, en, ja] = SORTED_TOKENS[i];
  if (!TOKEN_EN_MAP.has(zh)) {
    TOKEN_EN_MAP.set(zh, en);
    TOKEN_JA_MAP.set(zh, ja);
    UNIQUE_TOKEN_KEYS.push(zh);
  }
}
const TOKEN_REGEX = new RegExp(UNIQUE_TOKEN_KEYS.map(escapeRegExpLiteral).join("|"), "g");

const TRANSLATE_CACHE_LIMIT = 4096;
const TRANSLATE_CACHE_EN = new Map<string, string>();
const TRANSLATE_CACHE_JA = new Map<string, string>();
const CJK_TEST_RE = /[\u4e00-\u9fff]/;

// Short Drive Set codes when followed by 4 / 2 (e.g. "静听4 + 折枝2")
const SHORT_SET_MAP: Record<string, LangPair> = {
  啄木: { en: "Woodpecker ", ja: "ウッドペッカー" },
  河豚: { en: "Puffer ", ja: "パファー" },
  激素: { en: "Hormone ", ja: "ホルモン" },
  沧浪: { en: "WhiteWater ", ja: "滄浪" },
  折枝: { en: "Branch ", ja: "折枝" },
  如影: { en: "Shadow ", ja: "シャドウ" },
  拂晓: { en: "Dawn ", ja: "暁" },
  云岿: { en: "Yunkui ", ja: "雲巋" },
  荆棘: { en: "Thorn ", ja: "荊棘" },
  星碑: { en: "Monument ", ja: "星碑" },
  炎狱: { en: "Inferno ", ja: "インフェルノ" },
  雷暴: { en: "Thunder ", ja: "サンダー" },
  极地: { en: "Polar ", ja: "ポーラー" },
  獠牙: { en: "Fanged ", ja: "ファング" },
  混沌重: { en: "ChaosMetal ", ja: "カオスメタル" },
  谶羽: { en: "Feather ", ja: "預言羽" },
  呼啸: { en: "Salon ", ja: "サロン" },
  囚徒: { en: "Prisoner ", ja: "囚人" },
  流光: { en: "Aria ", ja: "流光" },
  法厄同: { en: "Phaethon ", ja: "パエトーン" },
  混沌爵士: { en: "ChaosJazz ", ja: "カオスジャズ" },
  自由: { en: "Freedom ", ja: "フリーダム" },
  月光: { en: "Moonlight ", ja: "月光" },
  山大王: { en: "Summit ", ja: "山の王" },
  赤翼: { en: "Bloodwing ", ja: "赤翼" },
  静听: { en: "Astral ", ja: "アストラ" },
  雪兔: { en: "SnowRabbit ", ja: "雪兎" },
  原始: { en: "Proto ", ja: "プロト" },
  摇摆: { en: "Swing ", ja: "スイング" },
  震星: { en: "Shockstar ", ja: "ショックスター" },
  灵魂: { en: "SoulRock ", ja: "ソウル" }
};

let currentLang: LangCode = "zh";

export function getLang(): LangCode {
  return currentLang;
}

export function setLang(lang: LangCode): void {
  currentLang = lang;
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang === "en" ? "en" : lang === "ja" ? "ja" : "zh-CN";
  }
}

export function localizeDocumentTitle(prefixZh?: string, lang: LangCode = currentLang): void {
  if (typeof document === "undefined") return;
  const baseZh = "绝区零 v3.4 战术配队 · 合轴排轴 · UID 展柜精算台";
  const base = lang === "zh" ? baseZh : translateText(baseZh, lang);
  if (!prefixZh) {
    document.title = base;
    return;
  }
  const pref = lang === "zh" ? prefixZh : translateText(prefixZh, lang);
  document.title = `${pref} | ${base}`;
}

export function translateText(raw: string, lang: LangCode = currentLang): string {
  if (lang === "zh" || !raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  // Fast skip if purely ASCII numbers/punctuation/symbols
  if (!CJK_TEST_RE.test(trimmed)) return raw;

  const cache = lang === "en" ? TRANSLATE_CACHE_EN : TRANSLATE_CACHE_JA;
  const cached = cache.get(raw);
  if (cached !== undefined) return cached;

  const exact = EXACT_PHRASES[trimmed];
  if (exact) {
    const out = raw.replace(trimmed, lang === "en" ? exact.en : exact.ja);
    if (cache.size >= TRANSLATE_CACHE_LIMIT) cache.clear();
    cache.set(raw, out);
    return out;
  }

  let s = raw;

  // Structural parameterized patterns (run BEFORE generic token substitution so Chinese keywords stay intact)
  s = s.replace(/TS精算:\s*([\d.]+)\s*ms/g, (_m, t) =>
    lang === "en" ? `TS Sim: ${t} ms` : `TS演算: ${t} ms`
  );
  s = s.replace(/展开全部配队与选人\s*\((\d+)队\s*\/\s*(\d+)人\)\s*▼/g, (_m, pCount, cCount) =>
    lang === "en"
      ? `Expand Presets & Roster (${pCount} Teams / ${cCount} Agents) ▼`
      : `全プリセット・キャラ展開 (${pCount}編成 / ${cCount}名) ▼`
  );
  s = s.replace(/展开全部\s*(\d+)\s*把音擎/g, (_m, n) =>
    lang === "en" ? `Show all ${n} W-Engines` : `全${n}件の音動機を表示`
  );
  s = s.replace(/全\s*(\d+)\s*代理人帧数与底层表/g, (_m, n) =>
    lang === "en" ? `All ${n} Agent Frames & Core Table` : `全${n}名キャラフレーム＆基礎表`
  );
  s = s.replace(/角色展柜同步\s*\((\d+)人\)/g, (_m, n) =>
    lang === "en" ? `Showcase Sync (${n})` : `ショーケース同期 (${n}名)`
  );
  s = s.replace(/驱动盘仓管\s*&\s*胚子评估\s*\((\d+)盘\)/g, (_m, n) =>
    lang === "en" ? `Disc Warehouse & Roll-Up EV (${n})` : `ディスク倉庫＆強化期待値 (${n}枚)`
  );
  s = s.replace(/UID\s*展柜\s*\((\d+)人\/(\d+)盘\)/g, (_m, a, b) =>
    lang === "en" ? `UID Vault (${a}/${b})` : `UID保管庫 (${a}名/${b}枚)`
  );
  s = s.replace(/共\s*(\d+)\s*\/\s*(\d+)\s*名/g, (_m, a, b) =>
    lang === "en" ? `${a} / ${b} agents` : `計 ${a} / ${b} 名`
  );
  s = s.replace(/合轴省\s*([\d.]+)s/g, (_m, t) =>
    lang === "en" ? `Swap saves ${t}s` : `合軸で${t}s短縮`
  );
  s = s.replace(/时停省\s*([\d.]+)s/g, (_m, t) =>
    lang === "en" ? `Freeze saves ${t}s` : `時停で${t}s短縮`
  );
  s = s.replace(/（波动\s*([\d.]+)%）/g, (_m, p) =>
    lang === "en" ? ` (spread ${p}%)` : `（振れ幅 ${p}%）`
  );
  s = s.replace(/（耗时\s*([\d.]+)\s*ms）/g, (_m, t) =>
    lang === "en" ? ` (${t} ms)` : `（${t} ms）`
  );
  s = s.replace(/已覆写\s*(\d+)\s*项/g, (_m, n) =>
    lang === "en" ? `${n} overrides` : `${n}項目上書き`
  );
  s = s.replace(/撤销：/g, () => (lang === "en" ? "Undo: " : "戻す："));
  s = s.replace(/更换\s+(?=[1-4]号位|Slot)/g, () => (lang === "en" ? "Switch " : "変更 "));
  s = s.replace(/([\d,.]+)\s*分(?![钟解析配])/g, (_m, n) =>
    lang === "en" ? `${n} pts` : `${n}点`
  );
  s = s.replace(/较([A-D])\s*([=+-]?[\d.]+%)/g, (_m, lb, pct) =>
    lang === "en" ? `vs ${lb} ${pct}` : `案${lb}比 ${pct}`
  );
  s = s.replace(/较当前\s*([+-]?[\d.]+%)/g, (_m, pct) =>
    lang === "en" ? `${pct} vs cur` : `現在比 ${pct}`
  );
  s = s.replace(/(\d+)\s*限定金/g, (_m, g) =>
    lang === "en" ? `${g} Lim. Gold` : `限定${g}金`
  );
  s = s.replace(/额外能力\s*(\d+)\/(\d+)\s*激活/g, (_m, a, b) =>
    lang === "en" ? `Core Passive ${a}/${b} ON` : `追加能力 ${a}/${b} 発動`
  );
  s = s.replace(/额外能力\s*(\d+)\/(\d+)\s*未满/g, (_m, a, b) =>
    lang === "en" ? `Core Passive ${a}/${b} Warn` : `追加能力 ${a}/${b} 未満`
  );
  s = s.replace(/较单人放大\s*([\d.]+)×/g, (_m, p) =>
    lang === "en" ? `Team Mult ${p}×` : `ソロ比 ${p}×`
  );
  s = s.replace(/省帧\s*-([\d.]+)s/g, (_m, t) =>
    lang === "en" ? `Saved -${t}s` : `短縮 -${t}s`
  );
  s = s.replace(/约\s*([\d.]+)\s*轮循环/g, (_m, n) =>
    lang === "en" ? `~${n} Rotations` : `約 ${n} ローテ`
  );
  s = s.replace(/计入直伤\s*\(\+([^)]+)\)/g, (_m, dmg) =>
    lang === "en" ? `Include DMG (+${dmg})` : `直撃加算 (+${dmg})`
  );
  s = s.replace(/盘池寻优\((\d+)\)/g, (_m, cnt) =>
    lang === "en" ? `Pool Opt (${cnt})` : `プール最適(${cnt})`
  );
  s = s.replace(/影画\s*M0\s*\(本体\)/g, () =>
    lang === "en" ? `M0 (Base)` : `M0 (無凸)`
  );
  s = s.replace(/影画\s*M([1-6])/g, (_m, m) =>
    lang === "en" ? `Mindscape M${m}` : `心象映画 M${m}`
  );
  s = s.replace(/R([1-5])星/g, (_m, r) =>
    lang === "en" ? `W${r}` : `R${r}`
  );
  s = s.replace(/剩([\d.]+)s/g, (_m, t) =>
    lang === "en" ? `${t}s left` : `残${t}s`
  );
  s = s.replace(/→低(\d+)→终(\d+)/g, (_m, mn, ed) =>
    lang === "en" ? `→min ${mn}→end ${ed}` : `→低${mn}→終${ed}`
  );
  s = s.replace(/峰(\d+)/g, (_m, pk) =>
    lang === "en" ? `peak ${pk}` : `最大${pk}`
  );
  s = s.replace(/([\d.]+)s\s*打满/g, (_m, t) =>
    lang === "en" ? `${t}s Stun` : `${t}s 到達`
  );
  s = s.replace(/\[\+\s*记录至方案\s*([A-D])\]/g, (_m, lb) =>
    lang === "en" ? `[+ Save Slot ${lb}]` : `[+ 案${lb}に保存]`
  );
  s = s.replace(/方案([A-D]):/g, (_m, lb) =>
    lang === "en" ? `Snap ${lb}:` : `案${lb}:`
  );
  s = s.replace(/(?<!较)当前高?\s*\+([\d.]+)%/g, (_m, p) =>
    lang === "en" ? `+${p}% vs Snap` : `現在 +${p}%`
  );
  s = s.replace(/(?<!较)当前低?\s*(-[\d.]+)%/g, (_m, p) =>
    lang === "en" ? `${p}% vs Snap` : `現在 ${p}%`
  );
  s = s.replace(/\(已改(\d+)项\)/g, (_m, n) =>
    lang === "en" ? `(${n} edited)` : `(${n}件変更)`
  );

  // Pattern: Short Drive Set + 4/2 (e.g. 静听4, 折枝2)
  s = s.replace(
    /(啄木|河豚|激素|沧浪|折枝|如影|拂晓|云岿|荆棘|星碑|炎狱|雷暴|极地|獠牙|混沌重|谶羽|呼啸|囚徒|流光|法厄同|混沌爵士|自由|月光|山大王|赤翼|静听|雪兔|原始|摇摆|震星|灵魂)([24])/g,
    (_m, key, num) => {
      const pair = SHORT_SET_MAP[key];
      if (!pair) return `${key}${num}`;
      return lang === "en" ? `${pair.en}${num}pc` : `${pair.ja}${num}セット`;
    }
  );

  // Pattern: 1号位 / 1号 ·
  s = s.replace(/([1-4])号位/g, (_m, n) => (lang === "en" ? `Slot ${n}` : `${n}番枠`));
  s = s.replace(/([1-4])号\s*·/g, (_m, n) => (lang === "en" ? `#${n} ·` : `${n}番 ·`));

  // Pattern: 有效 31.5 词 / 31.0词
  s = s.replace(/有效\s*([\d.]+)\s*词/g, (_m, n) =>
    lang === "en" ? `${n} Eff. Rolls` : `有効 ${n} スコア`
  );
  s = s.replace(/([\d.]+)词(?![条])/g, (_m, n) =>
    lang === "en" ? `${n}r` : `${n}点`
  );
  s = s.replace(/基础(\d+)/g, (_m, n) =>
    lang === "en" ? `Base ${n}` : `基礎${n}`
  );
  s = s.replace(/六维乘区雷达透视\s*&\s*队友转模达标表/g, () =>
    lang === "en" ? "6-Axis Multiplier Radar & Stat Thresholds" : "6軸乗算区レーダー＆変換閾値チェック"
  );

  // Pattern: 13.9万 -> 139.0k / 1.39M in English (keep 万 in Japanese!)
  if (lang === "en") {
    s = s.replace(/(-?\d+(?:\.\d+)?)万/g, (_m, numStr) => {
      const val = parseFloat(numStr) * 10000;
      if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
      return `${(val / 1_000).toFixed(1)}k`;
    });
  }

  // Single-pass longest-first token replacement (prevents cascading corruption & ~20x faster than 600-pass loop)
  const tokMap = lang === "en" ? TOKEN_EN_MAP : TOKEN_JA_MAP;
  s = s.replace(TOKEN_REGEX, (match) => tokMap.get(match) ?? match);

  // Boundary-safe single-char agents & elements (never corrupts multi-char words)
  if (CJK_TEST_RE.test(s)) {
    s = s.replace(/(?<![\u4e00-\u9fff])([雅柳简照本火冰电风])(?![\u4e00-\u9fff])/g, (_m, ch) => {
      const pair = BOUNDARY_SINGLE_CHAR[ch];
      if (!pair) return ch;
      return lang === "en" ? pair.en : pair.ja;
    });
  }

  // Remaining micro units (run AFTER compound token phrases so "满暴词条" / "主词条" stay intact!)
  if (CJK_TEST_RE.test(s)) {
    if (lang === "en") {
      s = s
        .replace(/(\d+)\s*名角色/g, "$1 Agents")
        .replace(/(\d+)\s*张/g, "$1 pcs")
        .replace(/(\d+)\s*次/g, "$1x")
        .replace(/共\s*(\d+)\s*pcs/g, "Total $1 pcs")
        .replace(/词条/g, "rolls")
        .replace(/散搭/g, "Mixed")
        .replace(/散件/g, "Rainbow")
        .replace(/当前/g, "Current ");
    } else {
      s = s
        .replace(/(\d+)\s*名角色/g, "$1名")
        .replace(/(\d+)\s*张/g, "$1枚")
        .replace(/(\d+)\s*次/g, "$1回")
        .replace(/共\s*(\d+)\s*枚/g, "計 $1枚")
        .replace(/词条/g, "スコア")
        .replace(/散搭/g, "キメラ")
        .replace(/散件/g, "自由枠")
        .replace(/当前/g, "現在");
    }
  }

  if (cache.size >= TRANSLATE_CACHE_LIMIT) cache.clear();
  cache.set(raw, s);
  return s;
}

interface CachedNodeRecord {
  orig: string;
  lastOut: string;
  lastLang: LangCode;
}

const TEXT_NODE_CACHE = new WeakMap<Node, CachedNodeRecord>();
const ATTR_NODE_CACHE = new WeakMap<Element, Record<string, CachedNodeRecord>>();
const ROOT_LAST_LANG = new WeakMap<ParentNode, LangCode>();
const TRANSLATABLE_ATTRS = ["title", "placeholder", "aria-label"] as const;
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA"]);

/**
 * Copy i18n source-text metadata between DOM nodes during in-place morphing so
 * switching back to "zh" always restores exact original Chinese text.
 */
export function copyI18nNodeMeta(fromNode: Node, toNode: Node): void {
  const txtRec = TEXT_NODE_CACHE.get(fromNode);
  if (txtRec) {
    TEXT_NODE_CACHE.set(toNode, { ...txtRec });
  }
  if (fromNode.nodeType === 1 && toNode.nodeType === 1) {
    const attrRec = ATTR_NODE_CACHE.get(fromNode as Element);
    if (attrRec) {
      const cloned: Record<string, CachedNodeRecord> = {};
      for (const k of Object.keys(attrRec)) {
        cloned[k] = { ...attrRec[k] };
      }
      ATTR_NODE_CACHE.set(toNode as Element, cloned);
    }
  }
}

function localizeElementAttrs(el: Element, lang: LangCode): void {
  let attrMap = ATTR_NODE_CACHE.get(el);
  for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
    const attr = TRANSLATABLE_ATTRS[i];
    const cur = el.getAttribute(attr);
    if (!cur) continue;
    const rec = attrMap?.[attr];
    if (rec && cur === rec.lastOut && rec.lastLang === lang) continue;
    const zhSource = !rec || cur !== rec.lastOut ? cur : rec.orig;
    const nextOut = lang === "zh" ? zhSource : translateText(zhSource, lang);
    if (!attrMap) {
      attrMap = {};
      ATTR_NODE_CACHE.set(el, attrMap);
    }
    attrMap[attr] = { orig: zhSource, lastOut: nextOut, lastLang: lang };
    if (cur !== nextOut) {
      el.setAttribute(attr, nextOut);
    }
  }
}

export function localizeDOM(root: ParentNode = document.body, lang: LangCode = currentLang): void {
  if (typeof document === "undefined" || !root) return;
  setLang(lang);

  // Localize document title when running against full document body
  if (root === document.body) {
    localizeDocumentTitle(undefined, lang);
  }

  // Fast-path: default source DOM is already zh; skip TreeWalker if root hasn't been localized to en/ja
  const prevRootLang = ROOT_LAST_LANG.get(root) ?? "zh";
  if (lang === "zh" && prevRootLang === "zh") {
    return;
  }
  ROOT_LAST_LANG.set(root, lang);

  // Also localize root's own attributes if root is an Element without data-no-i18n
  if (root instanceof Element) {
    if (SKIP_TAGS.has(root.tagName) || root.hasAttribute("data-no-i18n")) {
      return;
    }
    localizeElementAttrs(root, lang);
  }

  // Single-pass TreeWalker with subtree rejection for SKIP_TAGS and [data-no-i18n]
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node: Node): number {
        if (node.nodeType === 1) {
          const el = node as Element;
          if (SKIP_TAGS.has(el.tagName) || el.hasAttribute("data-no-i18n")) {
            return NodeFilter.FILTER_REJECT;
          }
          if (el.hasAttribute("title") || el.hasAttribute("placeholder") || el.hasAttribute("aria-label")) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_SKIP;
        }
        const val = node.nodeValue;
        return val && val.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    }
  );

  let node: Node | null = walker.nextNode();
  while (node) {
    if (node.nodeType === 1) {
      localizeElementAttrs(node as Element, lang);
    } else {
      const val = node.nodeValue || "";
      const rec = TEXT_NODE_CACHE.get(node);
      if (rec && val === rec.lastOut && rec.lastLang === lang) {
        node = walker.nextNode();
        continue;
      }
      const zhSource = !rec || val !== rec.lastOut ? val : rec.orig;
      const nextOut = lang === "zh" ? zhSource : translateText(zhSource, lang);
      TEXT_NODE_CACHE.set(node, { orig: zhSource, lastOut: nextOut, lastLang: lang });
      if (val !== nextOut) {
        node.nodeValue = nextOut;
      }
    }
    node = walker.nextNode();
  }
}

