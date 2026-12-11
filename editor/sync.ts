import { applyConflict, editBrief, parseBrief, rebaseJournal, textPatch } from '../shared/brief-markdown.ts'
import type { Conflict, Edit, JournalEntry } from '../shared/brief-markdown.ts'
import { host } from '../shared/orca-types.ts'
import type { DocumentApi } from '../shared/orca-types.ts'

type State = { text: string; journal: readonly JournalEntry[] }

export async function startBriefEditorSession(api: DocumentApi | undefined = host?.document) {
  if (!api) throw new Error('The Orca document API is unavailable.')
  const conflicts: Conflict[] = []
  const doc = await api.session<State>({
    debounceMs: 250,
    decode: content => {
      if (content.kind !== 'text') throw new Error('Hardware Brief expects a text document.')
      return { text: content.text, journal: [] }
    },
    encode: state => ({ kind: 'text', text: state.text }),
    merge: (base, outside, mine) => {
      if (mine.text === base.text) return outside
      if (outside.text === base.text) return mine
      const acceptedThrough = mine.journal.map(entry => entry.before).lastIndexOf(base.text)
      const journal = acceptedThrough >= 0 ? mine.journal.slice(acceptedThrough) : mine.journal
      const result = rebaseJournal(outside.text, journal)
      for (const conflict of result.conflicts) {
        if (!conflicts.some(existing => existing.entry === conflict.entry)) conflicts.push(conflict)
      }
      return { text: result.text, journal: result.applied }
    },
  })
  const listeners = new Set<() => void>()
  const undo: State[] = []
  const redo: State[] = []
  const replacement = doc.onReplace(() => {
    undo.length = 0
    redo.length = 0
    listeners.forEach(listener => listener())
  })
  const remember = () => {
    undo.push(doc.value)
    if (undo.length > 50) undo.shift()
    redo.length = 0
  }
  function applyEdits(edits: readonly Edit[]) {
    if (doc.readOnly) return false
    let text = doc.value.text
    const journal = [...doc.value.journal]
    for (const edit of edits) {
      const next = editBrief(parseBrief(text), edit)
      if (next !== text) journal.push({ before: text, edit })
      text = next
    }
    if (text === doc.value.text) return false
    remember()
    doc.change({ text, journal })
    return true
  }
  return {
    get text() { return doc.value.text },
    get readOnly() { return doc.readOnly },
    get conflicts(): readonly Conflict[] { return conflicts },
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener) },
    applyEdits,
    resolve(conflict: Conflict, keepMine: boolean) {
      const index = conflicts.indexOf(conflict)
      if (index < 0 || doc.readOnly) return false
      if (keepMine) {
        const next = applyConflict(doc.value.text, conflict)
        if (next === undefined || !conflict.force) return false
        if (next !== doc.value.text) {
          remember()
          doc.change({ text: next, journal: [...doc.value.journal, { before: doc.value.text, edit: { kind: 'patch', change: textPatch(doc.value.text, next) } }] })
        }
      }
      conflicts.splice(index, 1)
      return true
    },
    history(backward: boolean) {
      if (doc.readOnly) return false
      const from = backward ? undo : redo
      const to = backward ? redo : undo
      const previous = from.pop()
      if (!previous) return false
      to.push(doc.value)
      doc.change({ text: previous.text, journal: [...doc.value.journal,
        { before: doc.value.text, edit: { kind: 'patch', change: textPatch(doc.value.text, previous.text) } }] })
      return true
    },
    flush: () => doc.flush(),
    dispose() { replacement.dispose(); listeners.clear(); doc.dispose() },
  }
}
