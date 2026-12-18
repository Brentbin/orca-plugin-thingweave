import type { Locale } from './protocol.ts'
export const copy = {
  'lang.switch': ['切换界面语言并自动记住', 'Switch language (saved automatically)'],
  'lang.toZh': ['切换到中文界面', 'Switch to Chinese'],
  'lang.toEn': ['切换到英文界面', 'Switch to English'],
  'topbar.signInShort': ['登录', 'Sign in'],
  'topbar.signIn': ['登录 ThingWeave', 'Sign in'],
  'topbar.signingIn': ['等待浏览器确认…', 'Waiting for browser…'],
  'topbar.signedInFallback': ['已登录账号', 'Signed in'],
  'topbar.accountMenu.manageGrants': ['管理账号授权 ↗', 'Manage account access ↗'],
  'topbar.accountMenu.openWeb': ['打开网页工作区 ↗', 'Open web workspace ↗'],
  'topbar.accountMenu.signOut': ['退出登录', 'Sign out'],
  'topbar.refresh': ['刷新云端项目', 'Refresh projects'],
  'topbar.newProject': ['新建', 'New'],
  'sync.saved': ['已同步', 'Synced'],
  'sync.saving': ['同步中…', 'Syncing…'],
  'sync.offlinePending': ['离线 · 待同步 {{n}} 项', 'Offline · {{n}} pending'],
  'sync.conflict': ['云端有新改动 · 点击合并', 'Cloud updated · Merge'],
  'sync.error': ['同步失败 · 点击重试', 'Sync failed · Retry'],
  'sync.readOnly': ['只读模式 · 去授权编辑', 'Read only · Grant edit access'],
  'nav.all': ['全部项目', 'All Projects'],
  'nav.hasWorkspace': ['已关联工作区', 'Has Workspace'],
  'nav.quickEstimate': ['快速试算', 'Quick Estimate'],
  'search.placeholder': ['搜索项目…', 'Search projects…'],
  'search.clear': ['清除搜索', 'Clear search'],
  'status.active': ['进行中', 'Active'],
  'status.archived': ['已归档', 'Archived'],
  'status.groupArchived': ['已归档 ({{n}})', 'Archived ({{n}})'],
  'ws.openLinkedTip': [
    '打开工作区「{{name}}」（右键可切换或取消关联）',
    'Open workspace "{{name}}" (right-click to switch or unlink)',
  ],
  'ws.manage': ['切换或取消关联工作区', 'Switch or unlink workspace'],
  'ws.bind': ['关联工作区', 'Link workspace'],
  'ws.unbind': ['取消关联', 'Unlink'],
  'ws.currentBadge': ['当前窗口', 'Current'],
  'ws.pickerTitle': ['关联本地 Orca 工作区', 'Link Orca workspace'],
  'ws.pickerSearch': ['搜工作区名称或分支…', 'Search workspace name or branch…'],
  'ws.pickerEmpty': ['未找到可关联的工作区', 'No workspaces found'],
  'ws.stale': ['工作区已移除', 'Workspace removed'],
  'ws.staleTip': ['工作区已移除 · 点击重新关联', 'Workspace removed · Click to relink'],
  'row.openDetail': ['点击编辑详情', 'Click to edit'],
  'row.openAria': ['打开项目「{{title}}」编辑详情', 'Open project "{{title}}" to edit details'],
  'row.openWeb': ['在浏览器打开网页版', 'Open in web browser'],
  'empty.signedOutTitle': ['登录同步你的硬件项目', 'Sign in to sync hardware projects'],
  'empty.signedOutDesc': [
    '在这里直接编辑需求与物料清单，修改自动同步云端，并可关联当前 Orca 工作区。',
    'Edit hardware requirements and BOMs inline with automatic cloud sync and workspace linking.',
  ],
  'empty.noProjectsTitle': ['还没有硬件项目', 'No hardware projects yet'],
  'empty.noProjectsDesc': [
    '点右上角「新建」，或选一个真实案例马上开始。',
    'Click New above or pick a real hardware example to start.',
  ],
  'empty.noWorkspaceTitle': ['暂无已关联工作区的项目', 'No projects linked to a workspace'],
  'empty.noWorkspaceDesc': [
    '在「全部项目」里点项目右侧的文件夹按钮（关联工作区），即可关联本地工作区。',
    'Click the folder button on any project in All Projects to link a local workspace.',
  ],
  'empty.noMatch': ['没有匹配「{{q}}」的项目', 'No projects match "{{q}}"'],
  'new.titlePlaceholder': ['给项目起个名字，例如：桌面温湿度监测器', 'Project name, e.g. Desk temp monitor'],
  'new.descPlaceholder': [
    '用自然语言写清楚要做什么、寄到哪里、预算多少、是否要求免焊…',
    'Describe what you are building, shipping country, budget, and whether it must be solderless…',
  ],
  'new.examplesHeading': ['或者点一下真实硬件例子直接填入', 'Or start from a real hardware example'],
  'new.createSubmit': ['创建并开始编辑', 'Create project'],
  'detail.back': ['全部项目', 'All Projects'],
  'detail.titleAria': ['项目名称', 'Project title'],
  'detail.reqPlaceholder': [
    '写下你要做的硬件：功能、收货地、预算、套数、是否免焊… 改动会自动保存',
    'Describe your hardware goal, shipping country, budget, qty, and solderless needs… Auto-saves',
  ],
  'detail.country': ['收货地', 'Ship to'],
  'detail.countryUnset': ['未选地区', 'Select country'],
  'detail.budget': ['预算', 'Budget'],
  'detail.qty': ['套数', 'Qty'],
  'detail.solderless': ['仅免焊插线', 'Solderless only'],
  'detail.bomHeading': ['物料清单与体检', 'BOM & checks'],
  'detail.editBom': ['编辑清单', 'Edit BOM'],
  'detail.recalculate': ['重新体检与算价', 'Recalculate BOM'],
  'detail.impactBanner': [
    '你刚改了条件，有 {{n}} 个零件不再匹配，建议重算清单',
    'Your updated requirements affect {{n}} parts. Recalculate BOM.',
    'Your updated requirements affect {{n}} part. Recalculate BOM.',
  ],
  'detail.checkElectricalOk': ['电气检查通过', 'Electrical checks passed'],
  'detail.checkElectricalRisk': ['发现 {{n}} 项电气风险', '{{n}} electrical risks', '{{n}} electrical risk'],
  'detail.checkSolderlessOk': ['免焊插线齐套', 'Solderless kit ready'],
  'detail.checkSolderlessFail': ['有 {{n}} 项不满足免焊要求', '{{n}} solderless issues', '{{n}} solderless issue'],
  'detail.checkKitSlots': [
    '整机配件齐全度 {{covered}}/{{total}}',
    'Device kit completeness {{covered}}/{{total}}',
  ],
  'detail.priceVerified': ['含运费预估', 'Est. total incl. shipping'],
  'detail.priceReferenceOnly': [
    '仅商品参考价，不含当地运费与关税',
    'Item reference price only (excl. local shipping & duties)',
  ],
  'detail.savingsProof': ['优化后预计可省 {{amount}}', 'Est. savings {{amount}}'],
  'detail.storeCartsWeb': ['在网页查看分店清单与导出 ↗', 'View store carts & export on web ↗'],
  'detail.historyTitle': ['历史试算 ({{n}})', 'Past estimates ({{n}})'],
  'guest.runEstimate': ['立即体检与算价', 'Check & estimate'],
  'guest.samplePreview': ['省钱示例', 'Savings example'],
  'guest.unlockHint': [
    '登录后查看完整替代料号、接线改动与分店清单，并自动保存为云端项目。',
    'Sign in to unlock full substitute MPNs, wiring notes, store carts, and cloud sync.',
  ],
  'guest.unlockBtn': ['登录并保存此项目', 'Sign in & save project'],
  'guest.claiming': ['正在将试算保存为云端项目…', 'Saving your estimate to the cloud…'],
  'conflict.title': ['云端有更新的内容', 'Newer changes in the cloud'],
  'conflict.desc': [
    '你的改动已被安全保留。选择保留本地改动覆盖云端，或采用云端最新版。',
    'Your edits are safe. Keep your local version or load the cloud version.',
  ],
  'conflict.keepMine': ['保留我的改动并同步', 'Keep mine & sync'],
  'conflict.takeCloud': ['采用云端最新版', 'Use cloud version'],
  'auth.keyringUnavailable': [
    '系统安全存储暂不可用，本次登录仅在关闭 Orca 前有效，下次打开需重新登录。',
    'Secure storage is unavailable. Your sign-in lasts until Orca closes.',
  ],
  'auth.fallbackPaste': [
    '浏览器没自动跳回？把浏览器地址栏的链接粘到这里完成登录',
    "Browser didn't return? Paste the page link from your browser",
  ],
  'detail.match': ['✓ 接口兼容', '✓ Interface match'],
  'detail.save': ['保存并重新体检', 'Save & recalculate'],
  'detail.unchecked': ['清单有未重算改动', 'Unchecked BOM edits'],
  'detail.saved': ['已保存', 'Saved'],
  'guest.paste': [
    '粘贴零件清单（支持从 Excel 复制、CSV 或每行写一个型号）',
    'Paste parts list (from Excel, CSV, or one model per line)',
  ],
  'guest.sample': [
    '同规格零件从同一仓库发货，可少付一笔运费。',
    'Combine compatible parts in one shipment to save on delivery.',
  ],
  'guest.issues': ['发现 {{n}} 项需处理', '{{n}} items to check', '{{n}} item to check'],
  'guest.examples': ['试试真实硬件案例', 'Try a hardware example'],
  'auth.retry': ['在浏览器打开登录页', 'Open sign-in page'],
  'auth.revoked': ['该项目的访问权限已被撤销，点此前往网页重新开启 ↗', 'Access revoked. Restore on web ↗'],
  'auth.finish': ['完成登录', 'Finish sign-in'],
  'auth.restore': ['在网页恢复归档 ↗', 'Restore on web ↗'],
  saveQuick: ['保存为项目', 'Save as project'],
  'check.missing': ['还差：{{list}}', 'Missing {{list}}'],
  'check.price': [
    '{{n}} 行价格或配送待核实',
    'Check price or delivery for {{n}} lines',
    'Check price or delivery for {{n}} line',
  ],
  'check.subtotal': ['已知小计', 'Known subtotal'],
  'check.noPrice': ['价格待核实', 'Price pending'],
  'check.power_supply': ['核对供电电压和电流', 'Check supply voltage and current'],
  'check.logic_level': ['核对信号电平', 'Check signal voltage'],
  'check.bus_and_pins': ['核对接口地址和引脚', 'Check bus addresses and pins'],
  'check.rf_and_special': ['核对无线频段和连接', 'Check radio band and connections'],
  'check.more': ['请核对接线', 'Check wiring'],
  'check.priced': ['已计价', 'Priced'],
  'check.pending': ['待核价', 'Pending'],
  'check.none': ['暂未匹配到报价，补充型号后重算', 'No matched quotes yet'],
  'detail.preSoldered': [
    '主板需要预焊排针，建议换用预焊版 XIAO ESP32-S3（{{sku}}）。',
    'Use the XIAO ESP32-S3 with pre-soldered headers ({{sku}}).',
  ],
  error: ['操作未完成，请检查输入或重试', 'Check your input and try again'],
  search: ['搜索', 'Search'],
  close: ['关闭', 'Close'],
  currency: ['币种', 'Currency'],
  pending: ['等待保存', 'Pending'],
  now: ['刚刚', 'Just now'],
  status: ['项目状态', 'Project status'],
  kit: ['免焊', 'Solderless'],
  add: ['新建项目', 'New project'],
  empty: ['添加零件清单，查看接线、配件和价格。', 'Add your parts to check wiring, accessories and prices.'],
  refresh: ['正在体检…', 'Checking…'],
  more: ['更多操作', 'More options'],
  'detail.history': ['查看试算', 'View estimate'],
} as const
export type Key = keyof typeof copy
export const currencyLabels: Record<string, string> = {
  EUR: '欧元 €',
  CNY: '人民币 ¥',
  USD: '美元 $',
  GBP: '英镑 £',
  JPY: '日元 ¥',
  SGD: '新加坡元 S$',
  AUD: '澳元 A$',
  AED: '迪拉姆 AED',
  SAR: '里亚尔 SAR',
  HKD: '港元 HK$',
}
export type LocaleSignals = {
  savedLocale?: Locale | null
  navigatorLanguages?: readonly string[]
  navigatorLanguage?: string | null
  frameLocale?: string | null
  projectTitles?: readonly string[]
}
export function isZhLocale(tag?: string | null): boolean {
  return typeof tag === 'string' && /^zh(?:[-_]|$)/i.test(tag.trim())
}
export const language = (locale: string): Locale => (isZhLocale(locale) ? 'zh' : 'en')
export function resolveLocale(signals: LocaleSignals): Locale {
  const { savedLocale, navigatorLanguages, navigatorLanguage, frameLocale, projectTitles } = signals
  if (savedLocale === 'zh' || savedLocale === 'en') return savedLocale
  if (navigatorLanguages?.length ? navigatorLanguages.some(isZhLocale) : isZhLocale(navigatorLanguage)) return 'zh'
  if (isZhLocale(frameLocale)) return 'zh'
  return projectTitles?.some((title) => /[\u3400-\u9FFF]/.test(title)) ? 'zh' : 'en'
}
export function translate(locale: Locale, key: Key, args: Record<string, string | number> = {}) {
  const [zh, en, singular] = copy[key]
  const text = locale === 'zh' ? zh : args.n === 1 && singular ? singular : en
  return text.replace(/{{(\w+)}}/g, (_, k) => String(args[k] ?? ''))
}
