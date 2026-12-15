import { editorDraft, openEstimate, showGate } from '../shared/localizer-ui.ts'
import { itemCells, restoreState, parseRowQuantity, storageKey } from '../shared/bom.ts'
import { displayedCell, parseBrief } from '../shared/brief-markdown.ts'
import { chooseLocale, translation } from '../shared/i18n.ts'
import { action, control, create, host } from '../shared/orca-types.ts'
import { startBriefEditorSession } from './sync.ts'

const root = document.querySelector<HTMLElement>('#studio')
if (!root) throw new Error('Missing editor root')
let t = translation(chooseLocale(host?.locale))
const status = create('p', '', 'status')
status.setAttribute('role', 'status')

async function start(view: HTMLElement) {
  const doc = await startBriefEditorSession()
  const preference = restoreState(await host?.storage.get(storageKey).catch(() => undefined)).locale
  const notify = (message: string) => { status.textContent = message }
  function edit(editAction: Parameters<typeof doc.applyEdits>[0][number]) {
    const applied = doc.applyEdits([editAction])
    if (editAction.kind === 'add') filter = ''
    if (applied && (editAction.kind === 'add' || editAction.kind === 'delete')) render()
    return applied
  }

  let filter = ''
  const gate = create('div', undefined, 'stack')
  const estimate = create('div', undefined, 'stack')
  view.addEventListener('input', event => {
    if (event.target instanceof HTMLInputElement && event.target.type !== 'search') {
      gate.replaceChildren()
      estimate.replaceChildren()
    }
  })
  function handoff(format?: string) {
    const table = parseBrief(doc.text).sections.find(section => section.kind === 'bom' && !section.duplicate)?.table
    if (!table || table.ambiguous) { notify(t('Review this BOM in Source first.', '请先在源文件中核对物料表。')); return }
    const rows = table.rows.map(row => {
      const [part, reason, source, check] = table.columns.map(column => displayedCell(column === null ? '' : row.cells[column]?.value ?? ''))
      return [part, parseRowQuantity(reason), reason, source, check].join('\t')
    })
    const country = doc.text.match(/^- Shipping country: ([A-Z]{2})/m)?.[1] ?? ''
    const draft = editorDraft(['Part\tQty\tReason\tSource\tCheck', ...rows].join('\n'), country)
    if (!rows.length || rows.some(row => !row.split('\t')[0].trim()) || draft.shippingCountry !== country) {
      notify(t('Check empty parts and the shipping country.', '请核对空白部件和收货地。'))
      return
    }
    if (draft.pastedBom.length > 16000) {
      notify(t('The list exceeds 16,000 characters.', '清单超过 16000 字符。'))
      return
    }
    notify('')
    if (format) void showGate(gate, draft, t, format, { kind: 'document' })
    else openEstimate(draft, estimate, t)
  }

  async function importDraft() {
    if (doc.readOnly) return
    try {
      const state = restoreState(await host?.storage.get(storageKey))
      if (doc.readOnly) return
      const projection = parseBrief(doc.text)
      const section = projection.sections.findIndex(entry => !entry.duplicate && entry.table && !entry.table.ambiguous)
      const table = projection.sections[section]?.table
      if (!table) { notify(t('Open Source to add a BOM table before importing.', '请先在源文件中加入物料表。')); return }
      const seen = new Set(table.rows.map(row => table.columns.map(column => column === null ? '' : displayedCell(row.cells[column]?.value ?? '')).filter((_, index) => index === 0 || index === 2).join('\0')))
      const edits = state.bom.flatMap(item => {
        const cells = itemCells(item)
        const key = [cells[0], cells[2]].join('\0')
        if (seen.has(key)) return []
        seen.add(key)
        const values = table.header.cells.map((_, index) => cells[table.columns.indexOf(index)] ?? '')
        return [{ kind: 'add' as const, section, values }]
      })
      if (doc.applyEdits(edits)) render()
      notify(t(`Imported ${edits.length} new rows.`, `已导入 ${edits.length} 行。`))
    } catch {
      notify(t('Studio draft unavailable.', '工作台草稿不可用。'))
    }
  }

  function render() {
    gate.replaceChildren()
    estimate.replaceChildren()
    const projection = parseBrief(doc.text)
    const heading = projection.sections.find(section => section.kind !== 'unknown' && !/^bom$/i.test(section.label))
    const language = heading ? (/\p{Script=Han}/u.test(heading.label) ? 'zh' : 'en') : host?.locale
    const locale = chooseLocale(language, preference)
    document.documentElement.lang = locale
    t = translation(locale)
    const header = create('header', undefined, 'page-header')
    header.append(create('h1', t('Hardware Brief', '硬件简报')), status)
    const actions = create('div', undefined, 'actions')
    const importButton = action(t('Import Studio draft BOM', '导入工作台物料草稿'), () => { void importDraft() })
    importButton.disabled = doc.readOnly
    const web = action(t('Copy BOM and estimate on the web', '复制清单并在网页试算'), () => handoff())
    web.className = 'primary'
    actions.append(web, importButton,
      action(t('DigiKey MyLists / BOM CSV', 'DigiKey MyLists / 物料 CSV'), () => handoff('digikey_mylists')),
      action('Fast Add TSV', () => handoff('digikey_fastadd')),
      action(t('Store carts','分店清单'), () => handoff('store_carts')))
    header.append(actions, create('small', t('No sign-in needed for estimates. Paste the copied list on the web.',
      '试算无需登录。打开后，请在网页粘贴复制的清单。')), estimate, gate)
    if (doc.readOnly) header.append(create('p', t('Read only', '只读'), 'badge'))
    const page = create('div', undefined, 'editor-stack')
    page.append(header)
    for (const conflict of doc.conflicts) {
      const block = create('section', undefined, 'warning')
      block.setAttribute('role', 'region')
      block.setAttribute('aria-label', t('Unresolved edit conflict', '尚未解决的编辑冲突'))
      block.append(create('h2', conflict.label), create('p', t('Both versions changed this part of the brief.', '双方同时修改了简报的这部分。')),
        create('strong', t('Outside edit', '外部修改')), create('pre', conflict.outside || t('(not present)', '（不存在）')),
        create('strong', t('Your draft', '你的草稿')), create('pre', conflict.mine))
      const keep = action(t('Keep mine', '保留我的修改'), () => {
        if (doc.resolve(conflict, true)) render()
        else notify(t('The target changed again. Copy your draft and resolve it in Source.', '目标再次变化。请复制草稿并在源文件中解决冲突。'))
      })
      keep.disabled = doc.readOnly || !conflict.force
      const theirs = action(t('Keep theirs', '保留外部修改'), () => { if (doc.resolve(conflict, false)) render() })
      theirs.disabled = doc.readOnly
      block.append(keep, theirs)
      page.append(block)
    }
    if (projection.title) {
      const titleLine = doc.text.lastIndexOf('\n', projection.title.start) + 1
      const preamble = doc.text.slice(0, titleLine)
      if (preamble.trim()) page.append(create('pre', preamble, 'raw-text'))
      const title = create('input')
      title.value = projection.title.value
      title.readOnly = doc.readOnly
      title.addEventListener('change', () => edit({ kind: 'title', value: title.value }))
      page.append(control(t('Brief title', '简报标题'), title))
    }
    const firstSection = projection.sections[0]?.heading.start ?? doc.text.length
    const prefix = doc.text.slice(projection.title?.end ?? 0, firstSection)
    if (prefix.trim()) page.append(create('pre', prefix, 'raw-text'))
    if (!projection.sections.length) page.append(create('p', t('Open Source to add headings or create a brief from Orca’s template.', '请在源文件中添加标题，或使用 Orca 模板创建简报。')))
    projection.sections.forEach((section, sectionIndex) => {
      const card = create('section', undefined, 'card')
      card.append(create('h2', section.label))
      const table = section.duplicate ? undefined : section.table
      if (table && !table.ambiguous) {
        const above = doc.text.slice(section.body.start, table.header.line.start)
        const lastLine = table.rows.at(-1)?.line ?? table.separator.line
        const below = doc.text.slice(lastLine.end + lastLine.eol.length, section.body.end)
        if (above.trim()) card.append(create('pre', above, 'raw-text'))
        const scroller = create('div', undefined, 'table-wrap')
        const grid = create('table')
        const th = create('tr')
        table.header.cells.forEach(cell => th.append(create('th', displayedCell(cell.value))))
        const thead = create('thead')
        thead.append(th)
        const tbody = create('tbody')
        table.rows.forEach((row, rowIndex) => {
          const tr = create('tr')
          table.header.cells.forEach((headerCell, column) => {
            const td = create('td')
            const input = create('input')
            let committedValue = displayedCell(row.cells[column]?.value ?? '')
            input.value = committedValue
            input.setAttribute('aria-label', `${displayedCell(headerCell.value)} ${rowIndex + 1}`)
            input.readOnly = doc.readOnly || !table.columns.includes(column)
            input.addEventListener('change', () => {
              const value = input.value
              if (value !== committedValue && edit({ kind: 'cell', section: sectionIndex, row: rowIndex, column, value })) {
                committedValue = value
              }
            })
            td.append(control(displayedCell(headerCell.value), input))
            tr.append(td)
          })
          const extra = row.cells.slice(table.header.cells.length)
          if (extra.length) tr.append(create('td', extra.map(cell => displayedCell(cell.value)).join(' | '), 'raw-text'))
          if (!doc.readOnly) {
            const td = create('td')
            td.append(action(t('Delete row', '删除行'), () => edit({ kind: 'delete', section: sectionIndex, row: rowIndex })))
            tr.append(td)
          }
          tbody.append(tr)
        })
        if (table.rows.length >= 8) {
          const search = create('input')
          search.type = 'search'
          search.value = filter
          const applyFilter = () => {
            filter = search.value
            const term = filter.trim().toLowerCase()
            for (const tr of tbody.rows) {
              tr.hidden = !table.columns.slice(0,3).some(index => index !== null &&
                tr.cells[index]?.querySelector('input')?.value.toLowerCase().includes(term))
            }
          }
          search.addEventListener('input', applyFilter)
          applyFilter()
          card.append(control(t('Filter part, purpose or source', '筛选部件、用途或来源'),search))
        }
        grid.append(thead, tbody)
        scroller.append(grid)
        card.append(scroller)
        if (!doc.readOnly) card.append(action(t('Add BOM row', '新增物料行'), () => edit({ kind: 'add', section: sectionIndex, values: [] })))
        if (below.trim()) card.append(create('pre', below, 'raw-text'))
      } else if (!section.duplicate && section.checks.length) {
        let start = section.body.start
        for (const [itemIndex, item] of section.checks.entries()) {
          const prose = doc.text.slice(start, item.line.start)
          if (prose.trim()) card.append(create('pre', prose, 'raw-text'))
          const box = create('input')
          box.type = 'checkbox'
          box.checked = /\[[xX]\]/.test(item.marker.value)
          box.disabled = doc.readOnly
          box.addEventListener('change', () => edit({ kind: 'check', section: sectionIndex, item: itemIndex, checked: box.checked }))
          card.append(control(item.label, box))
          start = item.line.end + item.line.eol.length
        }
        const end = doc.text.slice(start, section.body.end)
        if (end.trim()) card.append(create('pre', end, 'raw-text'))
      } else {
        if (table?.ambiguous || section.duplicate) card.append(create('p', t('This section is preserved. Use Source to edit it.', '已保留本节，请在源文件中编辑。'), 'status'))
        card.append(create('pre', doc.text.slice(section.body.start, section.body.end), 'raw-text'))
      }
      page.append(card)
    })
    view.replaceChildren(page)
  }

  const events = new AbortController()
  const unsubscribe = doc.subscribe(render)
  window.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    if (doc.history(!event.shiftKey)) { event.preventDefault(); render() }
  }, { signal: events.signal })
  window.addEventListener('pagehide', () => { events.abort(); unsubscribe(); doc.dispose() }, { once: true })
  render()
}

void start(root).catch(() => root.replaceChildren(create('p', t('Visual editor unavailable. Open Source to view the original text.', '可视化编辑器暂不可用。请打开源文件查看原文。'), 'warning')))
