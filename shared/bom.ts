export { parseRowQuantity } from './localizer-runtime.ts'
import { encodeCell } from './brief-markdown.ts'
import { defaultFcc } from './fcc.ts'
import type { FccInput } from './fcc.ts'
import { publicHttps } from './orca-types.ts'

export const storageKey = 'thingweave.studio.state.v1'
export const stages = ['idea', 'proof_of_concept', 'works_like', 'looks_like', 'engineering_prototype', 'first_100_units', 'restart_stalled_project'] as const
export const categories = ['mcu', 'sensor', 'cloud', 'power', 'mechanical', 'other'] as const
export const shippingCountries = ['US', 'DE', 'SG', 'JP', 'CN', 'AU', 'GB', 'AE', 'SA'] as const
export type ShippingCountry = typeof shippingCountries[number]
export type Item = { id: string; name: string; category: typeof categories[number]; quantity: number; reason: string; source: string; check: string }
export type StudioState = {
  schemaVersion: 1
  locale: 'auto' | 'en' | 'zh'
  tab: 'workbench' | 'bom' | 'fcc' | 'workspace'
  name: string
  goal: string
  stage: typeof stages[number]
  boardId: string
  sensorIds: string[]
  bom: Item[]
  fcc: FccInput
  fccRadioOverridden?: boolean
  risks: string[]
  shippingCountry?: ShippingCountry | ''
}
export const initialState: StudioState = {
  schemaVersion: 1, locale: 'auto', tab: 'workbench', name: '', goal: '', stage: 'idea', boardId: '', sensorIds: [], bom: [], fcc: defaultFcc, risks: [],
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
const text = (value: unknown) => typeof value === 'string' ? value : ''
const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
function oneOf<const T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return choices.find(choice => value === choice) ?? fallback
}
export function officialSource(raw: string): string {
  const candidate = raw.trim()
  // A citation is prose unless it attempts to supply an address or an explicit URL scheme.
  const address = /:\/\/|(?:^|[\s(])(?:https?|javascript|data|file|ftp|mailto|blob):|^\/?\/|^\\\\|^[a-z][a-z\d+.-]*:(?=\S)|^(?:[^\s/@]+@)?(?:localhost|\[[a-f\d:]+\]|(?:[a-z\d-]+\.)+[a-z\d-]+)(?=[:/?#]|$)/i
  const bareIPv6 = /^(?:[a-f\d]*:){2,}[a-f\d:.]*(?:%[a-z\d._-]+)?$/i
  if (!address.test(candidate) && !bareIPv6.test(candidate)) return raw
  if (/\s/.test(candidate)) return ''
  const url = publicHttps(candidate)
  if (!url) return ''
  const parsed = new URL(url)
  const hostName = parsed.hostname.replace(/\.$/, '')
  let path: string
  try {
    path = decodeURIComponent(parsed.pathname)
  } catch {
    return ''
  }
  if ((hostName === 'thingweave.com' || hostName.endsWith('.thingweave.com')) && /^\/go(?:\/|$)/i.test(path)) return ''
  const tracking = /^(?:tracking|affiliate|aff_id|affiliate_id|ref|referring_service|sensecap_affiliate|fpr|gclid|fbclid|utm_.+)$/i
  if ([...parsed.searchParams.keys()].some(name => tracking.test(name))) return ''
  return parsed.href
}

export function restoreState(value: unknown): StudioState {
  const data = record(value)
  if (data.schemaVersion !== 1) return { ...initialState }
  const fcc = record(data.fcc)
  const bom = (Array.isArray(data.bom) ? data.bom : []).flatMap((entry, index): Item[] => {
    const item = record(entry)
    if (typeof item.name !== 'string') return []
    return [{ id: text(item.id) || 'recovered-' + index, name: item.name, category: oneOf(item.category, categories, 'other'),
      quantity: Number.isSafeInteger(item.quantity) && Number(item.quantity) > 0 ? Number(item.quantity) : 1,
      reason: text(item.reason), source: text(item.source), check: text(item.check) }]
  })
  return { ...initialState, name: text(data.name), goal: text(data.goal), stage: oneOf(data.stage, stages, 'idea'),
    boardId: text(data.boardId), sensorIds: list(data.sensorIds), bom, risks: list(data.risks),
    shippingCountry: oneOf(text(data.shippingCountry).trim().toUpperCase(), [...shippingCountries, ''], ''),
    fccRadioOverridden: data.fccRadioOverridden === true,
    tab: oneOf(data.tab, ['workbench', 'bom', 'fcc', 'workspace'], 'workbench'),
    locale: oneOf(data.locale, ['auto', 'en', 'zh'], 'auto'),
    fcc: {
      radio: oneOf(fcc.radio, ['none', 'wifi', 'bluetooth', 'thread_zigbee', 'other_radio'], 'none'),
      radioSource: oneOf(fcc.radioSource, ['certified_module', 'own_radio_design', 'undecided'], 'undecided'),
      moduleGrant: oneOf(fcc.moduleGrant, ['full_modular', 'limited_modular', 'unknown'], 'unknown'),
      modifiedAntenna: fcc.modifiedAntenna === true, colocatedTransmitters: fcc.colocatedTransmitters === true,
      nearBodyUnder20cm: fcc.nearBodyUnder20cm === true, metalOrShieldedEnclosure: fcc.metalOrShieldedEnclosure === true,
      completed: (['supplier_ip', 'alternates', 'manufacturability', 'golden_sample'] as const).filter(task => list(fcc.completed).includes(task)),
      targetMarkets: (['US', 'EU', 'OTHER'] as const).filter(market => list(fcc.targetMarkets).includes(market)),
    },
  }
}

export function addItem(state: StudioState, item: Item): StudioState {
  return { ...state, bom: state.bom.some(row => row.id === item.id)
    ? state.bom.map(row => row.id === item.id ? { ...row, quantity: row.quantity + 1 } : row)
    : [...state.bom, item] }
}

export function csvCell(value: string | number): string {
  const raw = String(value)
  const numeric = raw === raw.trim() && /^[+-]?\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw))
  const safe = typeof value === 'string' && !numeric && /^(?:[\t\r\n]|\s*[=+\-@])/.test(raw) ? "'" + raw : raw
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe
}

export function serializeBomCsv(items: readonly Item[]): string {
  const data = items.map(item => [item.name, item.category, item.quantity, item.reason, officialSource(item.source), item.check])
  return [['Part', 'Category', 'Quantity', 'Reason', 'Manufacturer source', 'Open check'], ...data]
    .map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
export function itemCells(item: Item) {
  return [item.name, [`Qty: ${item.quantity}`, item.reason].filter(Boolean).join(' · '), officialSource(item.source), item.check]
}

const oneLine = (value: string) => value.replace(/\r\n|\r|\n/g, ' ').trim()
export function buildBrief(state: StudioState): string {
  const rows = state.bom.map(item => '| ' + itemCells(item).map(encodeCell).join(' | ') + ' |')
  return [
    '# ' + (oneLine(state.name) || 'Hardware feasibility brief'), '',
    '## Goal and prototype stage', '', '- ' + (oneLine(state.goal) || 'User and use case'), '- Stage: ' + state.stage,
    ...(state.shippingCountry ? ['- Shipping country: ' + state.shippingCountry] : []), '',
    '## Candidate design and bill of materials', '',
    '| Part or development board | Reason to consider it | Manufacturer source | Check still needed |',
    '| --- | --- | --- | --- |', ...(rows.length ? rows : ['| | | | |']), '',
    '## Pre-order PCB review', '', '- [ ] Check schematic, footprints, clearances and datasheets.',
    '- [ ] Run DRC and review Gerber and drill outputs.', '- [ ] Record test points and first-board checks.', '',
    '## Wireless and manufacturing readiness', '', '- [ ] Verify the module grant, antenna and target markets.',
    ...state.risks.map(risk => '- [ ] ' + oneLine(risk)), '', '## Evidence and next decision', '',
    '- Link sources and record the decision this evidence supports.', '',
  ].join('\n')
}

export function fileStem(input: string): string {
  return input.normalize('NFKC').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 72) || 'hardware'
}
