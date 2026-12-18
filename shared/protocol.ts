export type Locale = 'zh' | 'en'
export type Workspace = { id: string; name: string; branch: string | null; isFocused: boolean }
export type Budget = { amount: number; currency: string }
export type Fields = {
  title: string
  purpose: string
  country: string
  budget: Budget | null
  qty: number | null
  solderless: boolean
  materials: string
}
export const blank: Fields = {
  title: '',
  purpose: '',
  country: '',
  budget: null,
  qty: null,
  solderless: false,
  materials: '',
}
export type Project = {
  id: string
  title: string
  archived_at: string | null
  updated_at: string
  record_revision: number
  shipping_country: string | null
  budget: Budget | null
  quantity: number | null
  solderless_hint: boolean
  latest_snapshot_seq: number | null
  keywords?: string
  workspace?: string
  pending?: boolean
}
export type Check = {
  electrical: string[]
  checked: boolean
  solderless: number
  solderlessChecked: boolean
  missing: string[]
  covered: number
  total: number
  unpriced: number
  landed: boolean
  subtotal: boolean
  usd: number | null
  savings: number | null
  sample: boolean
  lines: {
    name: string
    quantity: number
    sku: string
    price: number | 'estimated' | null
    advice: string
    match: boolean
  }[]
}
export type Detail = {
  id: string
  revision: number
  seq: number | null
  fields: Fields
  check?: Check
  impact: string[]
  history: { snapshot_seq: number; created_at: string }[]
}
export type Mutation = {
  id: string
  revision: number
  seq: number | null
  previousTitle: string
  patch: Partial<Fields>
  requestKey: string
  locale: Locale
}
// Titles, requirements and saved estimates have independent concurrency checks.
export function afterWrite(m: Mutation) {
  const bom = m.patch.materials !== undefined
  const requirements = !bom && Object.keys(m.patch).some((k) => k !== 'title')
  return {
    revision: m.revision + Number(requirements),
    seq: bom ? (m.seq ?? 0) + 1 : m.seq,
    previousTitle: m.patch.title?.trim() ?? m.previousTitle,
  }
}
export type Draft = { fields: Fields; locale: Locale; requestKey: string; result?: Check }
export type Sync =
  | { kind: 'idle' | 'syncing' | 'error' | 'revoked' }
  | { kind: 'offline'; pendingCount: number }
  | { kind: 'conflict'; id: string }
export type Snapshot = {
  runId: string
  seq: number
  auth: {
    status: 'authenticated' | 'signed_out' | 'expired' | 'signing_in'
    email: string
    canWrite: boolean
    temporary: boolean
    session: string
  }
  projects: Project[]
  workspaces: Workspace[]
  sync: Sync
  savedLocale?: Locale
  guest?: Draft
  openId?: string
}
export type Requests = {
  'studio.snapshot': [{ refresh?: boolean; locale?: Locale }, Snapshot]
  'locale.set': [{ locale: Locale | null }, Snapshot]
  'projects.refresh': [undefined, Snapshot]
  'auth.begin': [undefined, { authorizeUrl: string; flowId: string }]
  'auth.completeManual': [{ flowId: string; callbackUrl: string }, boolean]
  'auth.signOut': [undefined, Snapshot]
  'project.create': [Draft, Detail]
  'project.get': [{ id: string; locale: Locale; snapshot?: number }, Detail]
  'project.patch': [Mutation, Snapshot]
  'project.estimateBom': [Mutation, Snapshot]
  'project.setArchived': [{ id: string; archived: boolean }, Snapshot]
  'project.resolveConflict': [{ id: string; keep: boolean }, Snapshot]
  'estimate.runQuick': [Draft, Check]
  'estimate.claimDraft': [undefined, Detail]
  'workspace.link': [{ id: string; workspace: string | null }, Snapshot]
  'workspace.openLinked': [string, boolean]
  'sync.flushQueue': [undefined, Snapshot]
}
export type Contract = { [K in keyof Requests]: { input: Requests[K][0]; output: Requests[K][1] } }
declare module 'orca' {
  interface PluginRequests extends Omit<Contract, 'studio.snapshot'> {
    'studio.snapshot': Contract['studio.snapshot']
  }
  interface PluginPanelEvents {
    'studio.updated': { runId: string; seq: number; resync: boolean }
  }
}
export interface Host {
  storage: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<unknown>
    delete(key: string): Promise<unknown>
  }
  secrets: {
    get(key: string): Promise<string | null>
    set(key: string, value: string): Promise<unknown>
    delete(key: string): Promise<unknown>
  }
  host: {
    has(name: string): boolean
    call(name: 'secrets.protection'): Promise<{ status: string }>
    call(name: 'workspace.list'): Promise<{ workspaces: Omit<Workspace, 'isFocused'>[] }>
    call(name: 'workspace.readContext'): Promise<{ workspaceId?: string } | null>
    call(name: 'workspace.open', arg: { workspaceId: string }): Promise<{ opened: boolean }>
  }
  panels: {
    handle<K extends keyof Requests>(name: K, fn: (input: Requests[K][0]) => Promise<Requests[K][1]>): unknown
    post(name: 'studio.updated', data: { runId: string; seq: number; resync: boolean }): void
  }
  events: {
    on(name: 'workspace.created' | 'workspace.removed' | 'workspace.changed', fn: () => Promise<void>): unknown
  }
}
export function visibleProjects(state: Snapshot, linked: boolean, query: string) {
  return state.projects.filter(
    (p) =>
      (!linked || (p.workspace && state.workspaces.some((w) => w.id === p.workspace))) &&
      [p.title, p.shipping_country, p.keywords].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
}
