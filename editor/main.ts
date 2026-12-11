import { itemCells, restoreState, serializeBomCsv, storageKey } from '../shared/bom.ts'
import type { Item } from '../shared/bom.ts'
import { displayedCell, parseBrief } from '../shared/brief-markdown.ts'
import { chooseLocale, translation } from '../shared/i18n.ts'
import { action, control, create, host, saveText } from '../shared/orca-types.ts'
import { startBriefEditorSession } from './sync.ts'

const root = document.querySelector<HTMLElement>('#studio')
if (!root) throw new Error('Missing editor root')
const locale = chooseLocale(host?.locale)
const t = translation(locale)
document.documentElement.lang = locale
const status = create('p', '', 'status')
status.setAttribute('role', 'status')

async function start(view: HTMLElement) {
  const doc = await startBriefEditorSession()
  const notify = (message: string) => { status.textContent = message }
  function edit(editAction: Parameters<typeof doc.applyEdits>[0][number]) {
    const applied = doc.applyEdits([editAction])
    if (applied && (editAction.kind === 'add' || editAction.kind === 'delete')) render()
    return applied
  }

  function exportCsv() {
    const table = parseBrief(doc.text).sections.find(section => section.kind === 'bom' && !section.duplicate)?.table
    if (!table || table.ambiguous) { notify(t('Use Source to review this BOM before exporting.', '导出前请在源文件中核对物料表。')); return }
    const data = table.rows.map((row, index): Item => {
      const [part, reason, source, check] = (table?.columns ?? []).map(column => displayedCell(column === null ? '' : row.cells[column]?.value ?? ''))
      return { id: String(index), name: part, category: 'other', quantity: 1, reason, source, check }
    })
    saveText('hardware-brief-bom.csv', 'text/csv;charset=utf-8', serializeBomCsv(data), result => notify(t(
      result === 'saved' ? 'BOM saved.' : result === 'cancelled' ? 'Save cancelled.' : 'Save is unavailable.',
      result === 'saved' ? '已导出物料清单。' : result === 'cancelled' ? '已取消保存。' : '无法保存。',
    )))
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
    const projection = parseBrief(doc.text)
    const header = create('header', undefined, 'page-header')
    header.append(create('h1', t('Hardware Brief', '硬件简报')), status)
    const actions = create('div', undefined, 'actions')
    const importButton = action(t('Import Studio draft BOM', '导入工作台物料草稿'), () => { void importDraft() })
    importButton.disabled = doc.readOnly
    actions.append(importButton, action(t('Export BOM CSV', '导出物料 CSV'), exportCsv))
    header.append(actions)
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
            td.append(input)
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
