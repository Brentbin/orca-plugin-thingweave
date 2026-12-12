export type Span = { start: number; end: number }
export type Patch = Span & { text: string }
type Line = Span & { text: string; eol: string }
type Cell = Span & { value: string }
type Row = { line: Line; cells: Cell[] }
type Check = { line: Line; marker: Cell; label: string }
type SectionKind = 'goal' | 'bom' | 'pcb' | 'wireless' | 'evidence' | 'unknown'
export type Table = { header: Row; separator: Row; rows: Row[]; ambiguous: boolean; columns: (number | null)[] }
export type Section = { heading: Line; label: string; kind: SectionKind; duplicate: boolean; body: Span; table?: Table; checks: Check[] }
export type Brief = { rawText: string; eol: string; title?: Cell; sections: Section[] }
export type Edit =
  | { kind: 'title'; value: string }
  | { kind: 'patch'; change: Patch }
  | { kind: 'cell'; section: number; row: number; column: number; value: string }
  | { kind: 'check'; section: number; item: number; checked: boolean }
  | { kind: 'add'; section: number; values: readonly string[] }
  | { kind: 'delete'; section: number; row: number }
export type JournalEntry = { before: string; edit: Edit }
export type Conflict = { entry: JournalEntry; label: string; outside: string; mine: string; section?: number; force?: Edit; expected?: string }

const sectionKinds: [SectionKind, RegExp][] = [
  ['goal', /goal.*stage|目标.*阶段/i],
  ['bom', /bill of materials|\bbom\b|物料清单/i],
  ['pcb', /pcb.*review|pcb.*审查/i],
  ['wireless', /wireless.*manufacturing|fcc.*manufacturing|无线.*制造/i],
  ['evidence', /evidence.*decision|证据.*决策/i],
]
const columnNames = [
  /^(?:part(?: or development board)?|component|部件|物料|器件|元件)$/i,
  /^(?:reason(?: to consider it)?|purpose|理由|用途|原因)$/i,
  /^(?:manufacturer source|source(?: url)?|datasheet|厂商来源|规格书|来源)$/i,
  /^(?:check(?: still needed)?|open check|待核查|待验证|待确认)$/i,
]

function lines(raw: string): Line[] {
  return [...raw.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)].filter(match => match[0]).map(match => ({
    text: match[1], eol: match[2], start: match.index, end: match.index + match[1].length,
  }))
}

function visibleLines(all: Line[]): boolean[] {
  let fence: { symbol: string; length: number } | undefined
  let comment = false
  let frontmatter = /^\uFEFF?---\s*$/.test(all[0]?.text ?? '')
  return all.map((line, index) => {
    const text = index === 0 ? line.text.replace(/^\uFEFF/, '') : line.text
    if (frontmatter) {
      if (index > 0 && /^(?:---|\.\.\.)\s*$/.test(text)) frontmatter = false
      return false
    }
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text)
    if (fence) {
      if (mark && mark[1][0] === fence.symbol && mark[1].length >= fence.length && !mark[2].trim()) fence = undefined
      return false
    }
    if (comment || /^\s*<!--/.test(text)) {
      const after = comment ? text : text.slice(text.indexOf('<!--') + 4)
      comment = !after.includes('-->')
      return false
    }
    const commentStart = text.indexOf('<!--')
    if (commentStart >= 0 && !text.includes('-->', commentStart + 4) && !text.slice(0, commentStart).includes('`')) comment = true
    if (mark) {
      fence = { symbol: mark[1][0], length: mark[1].length }
      return false
    }
    return !/^(?: {4}|\t)/.test(text)
  })
}

function isEscaped(text: string, at: number) {
  let first = at
  while (first > 0 && text[first - 1] === '\\') first--
  return (at - first) % 2 === 1
}

function tableRow(line: Line): { row: Row; ambiguous: boolean; hasUnescapedCodePipe: boolean } | undefined {
  const cuts: number[] = []
  let unclosed = false
  let hasUnescapedCodePipe = false
  for (let i = 0; i < line.text.length; i++) {
    const char = line.text[i]
    if (char === '<' && line.text.startsWith('<!--', i)) {
      const end = line.text.indexOf('-->', i + 4)
      if (end < 0) { unclosed = true; break }
      i = end + 2
    } else if (char === '`' && !isEscaped(line.text, i)) {
      const width = /^`+/.exec(line.text.slice(i))?.[0].length ?? 1
      const end = [...line.text.slice(i + width).matchAll(/`+/g)].find(run => run[0].length === width)
      if (end) {
        const codeEnd = i + width + end.index
        for (let j = i + width; j < codeEnd; j++) {
          if (line.text[j] === '|' && !isEscaped(line.text, j)) hasUnescapedCodePipe = true
        }
        i = codeEnd + width - 1
      } else { unclosed = true; i += width - 1 }
    } else if (char === '|' && !isEscaped(line.text, i)) cuts.push(i)
  }
  if (!cuts.length) return undefined
  const start = line.text.search(/\S/)
  const end = line.text.trimEnd().length - 1
  const borders = [cuts[0] === start ? cuts.shift() ?? -1 : -1, ...cuts]
  if (borders.at(-1) !== end || line.text[end] !== '|') borders.push(line.text.length)
  const cells = borders.slice(1).map((right, i) => {
    const left = borders[i] + 1
    const raw = line.text.slice(left, right)
    const leading = raw.length - raw.trimStart().length
    const trimmed = raw.trim()
    return { start: line.start + left + leading, end: line.start + left + leading + trimmed.length, value: trimmed }
  })
  return { row: { line, cells }, ambiguous: unclosed, hasUnescapedCodePipe }
}

function findTable(all: Line[], visible: boolean[], first: number, last: number): Table | undefined {
  for (let i = first; i + 1 < last; i++) {
    if (!visible[i] || !visible[i + 1]) continue
    const header = tableRow(all[i])
    const separator = tableRow(all[i + 1])
    if (!header?.row.cells.length || !separator?.row.cells.length ||
      !separator.row.cells.every(cell => /^:?-{1,}:?$/.test(cell.value))) continue
    const columns = columnNames.map(pattern => {
      const matches = header.row.cells.flatMap((cell, index) => pattern.test(cell.value) ? [index] : [])
      return matches.length === 1 ? matches[0] : null
    })
    let ambiguous = header.ambiguous || separator.ambiguous || header.row.cells.length !== separator.row.cells.length || columns[0] === null
    const rows: Row[] = []
    for (let j = i + 2; j < last && visible[j]; j++) {
      if (!all[j].text.trim() || /^\s*(?:>|#{1,6}\s|[-*+]\s|<!--)/.test(all[j].text)) break
      const parsed = tableRow(all[j])
      if (!parsed) break
      ambiguous ||= parsed.ambiguous || (parsed.hasUnescapedCodePipe && parsed.row.cells.length !== header.row.cells.length)
      rows.push(parsed.row)
    }
    return { header: header.row, separator: separator.row, rows, columns, ambiguous }
  }
}

export function parseBrief(rawText: string): Brief {
  const all = lines(rawText)
  const visible = visibleLines(all)
  const headings = all.flatMap((line, i) => {
    if (!visible[i]) return []
    const match = /^(?:\uFEFF)? {0,3}(#{1,2})[ \t]+(.+?)\s*$/.exec(line.text)
    if (!match) return []
    const label = match[2].replace(/[ \t]+#+$/, '')
    const start = line.start + line.text.indexOf(match[2], match[1].length + (line.text.startsWith('\uFEFF') ? 1 : 0))
    return [{ line, i, label, level: match[1].length, start }]
  })
  const top = headings.find(heading => heading.level === 1)
  const sectionHeadings = headings.filter(heading => heading.level === 2)
  const seen = new Set<SectionKind>()
  const sections = sectionHeadings.map((heading, index): Section => {
    const kind = sectionKinds.find(([, pattern]) => pattern.test(heading.label))?.[0] ?? 'unknown'
    const duplicate = kind !== 'unknown' && seen.has(kind)
    seen.add(kind)
    const end = sectionHeadings[index + 1]?.i ?? all.length
    const first = heading.i + 1
    const checks: Check[] = []
    const explicit = kind === 'evidence' || kind === 'goal'
    if (explicit || kind === 'pcb' || kind === 'wireless') {
      for (let i = first; i < end; i++) {
        if (!visible[i]) continue
        const line = all[i]
        const match = /^( {0,3})([-+*][ \t]+(?:\[[ xX]\][ \t]+)?)(.+)$/.exec(line.text)
        if (match && (!explicit || /\[[ xX]\]/.test(match[2]))) checks.push({ line, label: match[3], marker: {
          start: line.start + match[1].length, end: line.start + match[1].length + match[2].length, value: match[2],
        } })
      }
    }
    return { heading: heading.line, label: heading.label, kind, duplicate,
      body: { start: heading.line.end + heading.line.eol.length, end: all[end]?.start ?? rawText.length },
      table: kind === 'bom' ? findTable(all, visible, first, end) : undefined, checks }
  })
  return { rawText, eol: all.find(line => line.eol)?.eol ?? '\n',
    title: top ? { start: top.start, end: top.start + top.label.length, value: top.label } : undefined, sections }
}

export function applySpanPatches(raw: string, patches: readonly Patch[]): string {
  let position = 0
  let text = ''
  for (const patch of [...patches].sort((first, second) => first.start - second.start || first.end - second.end)) {
    if (patch.start < position || patch.end < patch.start || patch.end > raw.length || patch.start < 0) throw new Error('Overlapping or invalid Markdown span')
    text += raw.slice(position, patch.start) + patch.text
    position = patch.end
  }
  return text + raw.slice(position)
}

export function displayedCell(value: string): string {
  return value.replace(/\\\|/g, '|')
}

export function encodeCell(value: string): string {
  const singleLine = value.replace(/\r\n|\r|\n/g, ' ').replace(/<!--/g, '&lt;!--')
  return singleLine.replace(/\|/g, (pipe, index) => isEscaped(singleLine, index) ? pipe : '\\|')
}

function patch(raw: string, span: Span, text: string) { return applySpanPatches(raw, [{ ...span, text }]) }

export function editBrief(doc: Brief, edit: Edit): string {
  const raw = doc.rawText
  if (edit.kind === 'patch') return applySpanPatches(raw, [edit.change])
  if (edit.kind === 'title') return doc.title ? patch(raw, doc.title, edit.value.replace(/\r\n|\r|\n/g, ' ')) : raw
  const section = doc.sections[edit.section]
  if (!section || section.duplicate) return raw
  if (edit.kind === 'check') {
    const item = section.checks[edit.item]
    if (!item) return raw
    if (section.kind === 'goal' || section.kind === 'evidence') {
      const offset = item.marker.start + item.marker.value.indexOf('[') + 1
      if (edit.checked === /[xX]/.test(raw[offset])) return raw
      return patch(raw, { start: offset, end: offset + 1 }, edit.checked ? 'x' : ' ')
    }
    const plain = item.marker.value.match(/^[-+*][ \t]+/)?.[0] ?? '- '
    return patch(raw, item.marker, plain + (edit.checked ? '[x] ' : '[ ] '))
  }
  const table = section.table
  if (!table || table.ambiguous) return raw
  if (edit.kind === 'add') {
    const eol = table.rows.at(-1)?.line.eol || table.separator.line.eol || doc.eol
    const last = table.rows.at(-1)?.line ?? table.separator.line
    const cells = table.header.cells.map((_, index) => encodeCell(edit.values[index] ?? ''))
    return patch(raw, { start: last.end, end: last.end }, eol + '| ' + cells.join(' | ') + ' |')
  }
  const row = table.rows[edit.row]
  if (!row) return raw
  if (edit.kind === 'delete') return patch(raw, { start: row.line.start, end: row.line.end + row.line.eol.length }, '')
  const cell = row.cells[edit.column]
  if (cell) {
    const value = encodeCell(edit.value)
    const protectClosingPipe = value && raw[cell.end] === '|' &&
      (cell.start === cell.end || isEscaped(value, value.length))
    return patch(raw, cell, protectClosingPipe ? value + ' ' : value)
  }
  if (edit.column >= table.header.cells.length) return raw
  const closingPipe = row.line.text.trimEnd().endsWith('|')
  const at = closingPipe ? row.line.start + row.line.text.trimEnd().length : row.line.end
  const extra = (closingPipe ? '' : ' |') + ' |'.repeat(edit.column - row.cells.length) + ' ' + encodeCell(edit.value) + ' |'
  return patch(raw, { start: at, end: at }, extra)
}

function uniqueIndex<T>(items: readonly T[], match: (item: T) => boolean) {
  const indexes = items.flatMap((item, index) => match(item) ? [index] : [])
  return indexes.length === 1 ? indexes[0] : -1
}

function correspondingColumn(first: Table, next: Table, column: number) {
  const canonical = first.columns.indexOf(column)
  const name = first.header.cells[column]?.value.toLowerCase()
  return canonical >= 0 ? next.columns[canonical] ?? -1 : uniqueIndex(next.header.cells, cell => cell.value.toLowerCase() === name)
}

function locateRow(first: Table, next: Table, index: number) {
  const original = first.rows[index]
  if (!original || uniqueIndex(first.rows, row => row.line.text === original.line.text) < 0) return -1
  const exact = uniqueIndex(next.rows, row => row.line.text === original.line.text)
  if (exact >= 0) return exact
  const anchors = original.cells.flatMap((cell, column) => {
    const mapped = correspondingColumn(first, next, column)
    return cell.value && mapped >= 0 ? [{ column, mapped, value: cell.value }] : []
  })
  const strongColumns = [first.columns[0], first.columns[2]]
  const candidates = next.rows.map((row, nextIndex) => {
    const matched = anchors.filter(anchor => row.cells[anchor.mapped]?.value === anchor.value)
    return { nextIndex, matched, stable: matched.some(anchor => strongColumns.includes(anchor.column)) }
  })
  const ranked = candidates.filter(candidate => candidate.stable && candidate.matched.length >= 2)
    .sort((a, b) => b.matched.length - a.matched.length)
  if (ranked.length) return ranked[0].matched.length > (ranked[1]?.matched.length ?? 0) ? ranked[0].nextIndex : -1
  const hits = candidates.filter(candidate => candidate.matched.length)
  if (hits.length !== 1 || !hits[0].stable) return -1
  const [{ column, value }] = hits[0].matched
  return uniqueIndex(first.rows, row => row.cells[column]?.value === value) === index ? hits[0].nextIndex : -1
}

export function textPatch(before: string, after: string): Patch {
  let start = 0
  const limit = Math.min(before.length, after.length)
  while (start < limit && before[start] === after[start]) start++
  let tail = 0
  while (tail < limit - start && before[before.length - tail - 1] === after[after.length - tail - 1]) tail++
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) }
}

function replay(entry: JournalEntry, outside: string): { text: string; conflict?: Conflict } {
  const { edit } = entry
  const base = parseBrief(entry.before)
  const other = parseBrief(outside)
  const conflict = (label: string, theirs: string, mine: string, section?: number, force?: Edit, expected?: string) => ({
    text: outside, conflict: { entry, label, outside: theirs, mine, section, force, expected },
  })
  const changed = (mapped: Edit) => ({ text: editBrief(other, mapped) })
  if (outside === entry.before) return changed(edit)
  if (edit.kind === 'patch') {
    const { start, end, text } = edit.change
    const left = Math.max(0, start - 16)
    const right = Math.min(entry.before.length, end + 16)
    const context = entry.before.slice(left, right)
    const position = outside.indexOf(context)
    if (context && position >= 0 && position === outside.lastIndexOf(context)) {
      return changed({ kind: 'patch', change: { start: position + start - left, end: position + end - left, text } })
    }
    return conflict('Markdown edit', outside.slice(start, Math.min(outside.length, end + 16)), text)
  }
  if (edit.kind === 'title') {
    if (base.title?.value === other.title?.value) return changed(edit)
    return other.title?.value === edit.value ? { text: outside }
      : conflict('Title', other.title?.value ?? '', edit.value, undefined, other.title ? edit : undefined, other.title?.value)
  }
  const oldSection = base.sections[edit.section]
  if (!oldSection) return { text: outside }
  const compatible = (section: Section) => section.label === oldSection.label &&
    (edit.kind === 'check' ? section.checks.length > 0 : Boolean(section.table))
  const anchored = uniqueIndex(other.sections, section => compatible(section) && !section.duplicate)
  const count = (sections: Section[]) => sections.filter(compatible).length
  const target = count(base.sections) === count(other.sections) && count(other.sections) === 1 ? anchored : -1
  const nextSection = other.sections[target]
  if (!nextSection) return conflict(oldSection.label, '', edit.kind === 'cell' ? edit.value : editBrief(base, edit))
  if (edit.kind === 'check') {
    const old = oldSection.checks[edit.item]
    if (!old) return { text: outside }
    const item = uniqueIndex(nextSection.checks, check => check.label === old.label)
    const next = nextSection.checks[item]
    if (!next) return conflict(old.label, '', edit.checked ? '[x]' : '[ ]', target)
    const mapped = { ...edit, section: target, item }
    if (old.marker.value === next.marker.value) return changed(mapped)
    if (/\[[xX]\]/.test(next.marker.value) === edit.checked) return { text: outside }
    return conflict(old.label, next.line.text, edit.checked ? '[x]' : '[ ]', target, mapped, next.line.text)
  }
  const table = oldSection.table
  const next = nextSection.table
  if (!table || !next || next.ambiguous) return conflict(oldSection.label, '', editBrief(base, edit), target)
  const mapValues = (values: readonly string[]) => {
    const mapped = next.header.cells.map(() => '')
    values.forEach((value, column) => {
      const at = correspondingColumn(table, next, column)
      if (at >= 0) mapped[at] = value
    })
    return mapped
  }
  if (edit.kind === 'add') {
    const values = mapValues(edit.values)
    if (edit.values.some((value, index) => value && correspondingColumn(table, next, index) < 0)) {
      return conflict(oldSection.label, next.header.line.text, edit.values.join(' | '), target)
    }
    return changed({ ...edit, section: target, values })
  }
  const old = table.rows[edit.row]
  if (!old) return { text: outside }
  const row = locateRow(table, next, edit.row)
  const nextRow = next.rows[row]
  if (!nextRow) {
    const originalOthers = table.rows.filter((_, index) => index !== edit.row)
    const uniqueSurvivors = originalOthers.length === next.rows.length &&
      originalOthers.every(item => uniqueIndex(next.rows, candidate => candidate.line.text === item.line.text) >= 0)
    if (edit.kind === 'delete' && uniqueSurvivors &&
      uniqueIndex(table.rows, item => item.line.text === old.line.text) === edit.row &&
      !next.rows.some(item => item.line.text === old.line.text)) return { text: outside }
    const values = old.cells.map(cell => displayedCell(cell.value))
    if (edit.kind === 'cell') values[edit.column] = edit.value
    const force: Edit | undefined = edit.kind === 'cell' && correspondingColumn(table, next, edit.column) >= 0
      ? { kind: 'add', section: target, values: mapValues(values) } : undefined
    return conflict('BOM row', '', edit.kind === 'cell' ? edit.value : old.line.text, target, force, next.header.line.text)
  }
  if (edit.kind === 'delete') {
    const mapped = { ...edit, section: target, row }
    return old.line.text === nextRow.line.text ? changed(mapped)
      : conflict('Delete BOM row', nextRow.line.text, '(delete row)', target, mapped, nextRow.line.text)
  }
  const column = correspondingColumn(table, next, edit.column)
  if (column < 0) return conflict('BOM column', nextRow.line.text, edit.value, target)
  const mapped = { ...edit, section: target, row, column }
  const nextValue = nextRow.cells[column]?.value ?? ''
  if (nextValue === encodeCell(edit.value)) return { text: outside }
  return nextValue === (old.cells[edit.column]?.value ?? '') ? changed(mapped)
    : conflict(next.header.cells[column]?.value ?? 'BOM cell', nextValue, edit.value, target, mapped, nextRow.line.text)
}

export function rebaseJournal(raw: string, journal: readonly JournalEntry[]) {
  const applied: JournalEntry[] = []
  const conflicts: Conflict[] = []
  let text = raw
  for (const entry of journal) {
    const result = replay(entry, text)
    if (result.conflict) conflicts.push(result.conflict)
    if (result.text !== text) applied.push({ before: text, edit: { kind: 'patch', change: textPatch(text, result.text) } })
    text = result.text
  }
  return { text, conflicts, applied }
}

export function applyConflict(raw: string, conflict: Conflict): string | undefined {
  const doc = parseBrief(raw)
  const edit = conflict.force
  if (!edit) return undefined
  if (edit.kind === 'patch') return applySpanPatches(raw, [edit.change])
  if (edit.kind === 'title') return doc.title?.value === conflict.expected ? editBrief(doc, edit) : undefined
  const section = doc.sections[edit.section]
  if (!section) return undefined
  if (edit.kind === 'add') return section.table?.header.line.text === conflict.expected ? editBrief(doc, edit) : undefined
  if (edit.kind === 'check') {
    const item = uniqueIndex(section.checks, check => check.line.text === conflict.expected)
    return item >= 0 ? editBrief(doc, { ...edit, item }) : undefined
  }
  const row = uniqueIndex(section.table?.rows ?? [], candidate => candidate.line.text === conflict.expected)
  return row >= 0 ? editBrief(doc, { ...edit, row }) : undefined
}
