import {
  blank,
  afterWrite,
  type Draft,
  type Fields,
  type Detail,
  type Host,
  type Locale,
  type Mutation,
  type Project,
  type Snapshot,
  type Sync,
  type Workspace,
} from '../shared/protocol.ts'
import { Failure, type mcp } from './http-client.ts'
import { input, summarize, partAdvice, type ImpactPart, type Result } from './estimate.ts'
import type { authentication } from './auth.ts'
const cacheKey = 'studio.cache.projects.v1',
  queueKey = 'studio.syncQueue.v1',
  linksKey = 'studio.workspaceLinks.v1',
  localeKey = 'studio.locale.v1',
  guestKey = 'studio.guestDraft.v1'
type Remote = {
  project: {
    title: string
    record_revision: number
    requirements: {
      purpose: string | null
      budget: Fields['budget']
      quantity: number | null
      constraints: string
      specifications: string | null
      materials: string
      delivery_date: string | null
    }
  }
  latest_bom_snapshot?: { snapshot_seq: number }
  requirement_impact_review?: {
    affected_parts: ImpactPart[]
    changed_constraints: { shipping_country: string | null; solderless_required: boolean }
  }
}
type Pending = Mutation & { rejected?: boolean }
type Cache = { session: string; projects: Project[]; connections: Record<string, string> }
type Saved = { input?: { pasted_bom?: string; items?: { name: string; quantity: number }[] }; result?: Result }
function partsText(items?: { name: string; quantity?: number }[]) {
  if (!items?.length) return undefined
  return [
    'name,quantity',
    ...items.map(
      ({ name, quantity }) => '"' + name.replace(/[\r\n]+/g, ' ').replaceAll('"', '""') + '",' + (quantity ?? 1),
    ),
  ].join('\n')
}
function setConstraint(source: string | null, key: string, value: string | boolean | null) {
  try {
    const obj = JSON.parse(source || '{}')
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return JSON.stringify({ ...obj, [key]: value })
  } catch {}
  const text = (source ?? '').replace(new RegExp('(?:^|\\n)\\{"' + key + '":[^\\n]*\\}$'), '')
  return [text, JSON.stringify({ [key]: value })].filter(Boolean).join('\n')
}
export function engine(api: Host, auth: ReturnType<typeof authentication>, call: ReturnType<typeof mcp>) {
  const runId = crypto.randomUUID()
  let seq = 0,
    last = 0,
    projects: Project[] = [],
    workspaces: Workspace[] = [],
    queue: Pending[] = [],
    sync: Sync = { kind: 'idle' },
    savedLocale: Locale | undefined,
    guest: Draft | undefined,
    openId: string | undefined
  let links: Record<string, string> = {},
    connections: Record<string, string> = {}
  const storage = api.storage
  function notify() {
    api.panels.post('studio.updated', { runId, seq: ++seq, resync: true })
  }
  function snapshot(consume = false): Snapshot {
    const user = auth.view()
    const value = {
      runId,
      seq: ++seq,
      auth: user,
      sync,
      workspaces,
      guest,
      savedLocale,
      openId,
      projects: user.session
        ? projects.map((p) => ({ ...p, workspace: links[p.id], pending: queue.some((m) => m.id === p.id) }))
        : [],
    }
    if (consume) openId = undefined
    return JSON.parse(JSON.stringify(value))
  }
  async function work() {
    const host = api.host
    if (!host.has('workspace.list')) return
    const context = host.has('workspace.readContext') ? await host.call('workspace.readContext') : null
    workspaces = (await host.call('workspace.list')).workspaces
      .map(({ id, name, branch }) => ({ id, name, branch, isFocused: context?.workspaceId === id }))
      .sort((a, b) => Number(b.isFocused) - Number(a.isFocused))
  }
  async function init() {
    const preference = await storage.get(localeKey)
    savedLocale = preference === 'zh' || preference === 'en' ? preference : undefined
    const cached = (await storage.get(cacheKey)) as Cache | null
    if (cached && cached.session === auth.view().session) {
      projects = cached.projects
      connections = cached.connections
    }
    links = ((await storage.get(linksKey)) as typeof links) ?? {}
    queue = ((await storage.get(queueKey)) as Pending[]) ?? []
    guest = ((await storage.get(guestKey)) as Draft) ?? undefined
    for (const key of ['thingweave.studio.localize.v1', 'thingweave.studio.state.v1']) {
      const old = (await storage.get(key)) as {
        locale?: unknown
        pastedBom?: string
        shippingCountry?: string
        bom?: { name: string; quantity: number }[]
      } | null
      if (!old) continue
      if (key === 'thingweave.studio.state.v1' && !savedLocale && (old.locale === 'zh' || old.locale === 'en'))
        await setLocale(old.locale)
      const materials = old.pastedBom || partsText(old.bom)
      if (materials) {
        const draft = {
          fields: { ...blank, materials, country: old.shippingCountry ?? '' },
          locale: 'en' as const,
          requestKey: crypto.randomUUID(),
        }
        if (!guest) {
          guest = draft
          await storage.set(guestKey, draft)
        } else if (guest.fields.materials !== materials) await storage.set(guestKey + '.' + key, draft)
      }
      await storage.delete(key)
    }
    await work().catch(() => {})
  }
  async function setLocale(next: Locale | null) {
    if (next !== 'zh' && next !== 'en' && next !== null) throw new Failure(400)
    if (next === null) await storage.delete(localeKey)
    else await storage.set(localeKey, next)
    savedLocale = next ?? undefined
    return snapshot()
  }
  async function clear() {
    projects = []
    connections = {}
    last = 0
    sync = { kind: 'idle' }
    openId = undefined
    await storage.delete(cacheKey)
  }
  const cache = () =>
    storage.set(cacheKey, { session: auth.view().session, projects, connections, fetchedAt: Date.now() })
  async function list() {
    let rows: Project[]
    try {
      rows = (await call<{ projects: Project[] }>('projects_list', { include_archived: true })).projects
    } catch (e) {
      if (!(e instanceof Failure && e.status === 400)) throw e
      rows = (await call<{ projects: Project[] }>('projects_list')).projects
    }
    projects = rows.map((row) => ({ ...row, keywords: projects.find((p) => p.id === row.id)?.keywords ?? '' }))
    if (!auth.view().canWrite) {
      const data = await call<{ connections: { project_id: string; connection_id: string }[] }>('connections_list')
      for (const item of data.connections) connections[item.project_id] = item.connection_id
    }
    await cache()
  }
  function requireWrite() {
    if (!auth.view().canWrite) throw new Failure(403)
  }
  async function connected<T>(id: string, name: string, params: object = {}, retry = true): Promise<T> {
    if (!projects.some((row) => row.id === id)) throw new Failure(404)
    if (!connections[id]) {
      requireWrite()
      const bound = await call<{ connection_id: string }>('project_bind', { project_id: id })
      connections[id] = bound.connection_id
      await cache()
    }
    try {
      return await call<T>(name, { ...params, connection_id: connections[id] })
    } catch (e) {
      if (
        retry &&
        e instanceof Failure &&
        ['connection_invalid', 'connection_expired_during_read', 'summary_write_forbidden'].includes(e.message)
      ) {
        delete connections[id]
        return connected(id, name, params, false)
      }
      throw e
    }
  }
  async function detail(id: string, locale: Locale, snapshotSeq?: number): Promise<Detail> {
    const {
      project,
      latest_bom_snapshot,
      requirement_impact_review: review,
    } = await connected<Remote>(id, 'project_get')
    const row = projects.find((p) => p.id === id)!
    const req = project.requirements,
      conditions = review?.changed_constraints
    const seq = snapshotSeq ?? latest_bom_snapshot?.snapshot_seq ?? row.latest_snapshot_seq ?? null
    const history = seq
      ? (
          await connected<{ snapshots: Detail['history'] }>(id, 'project_get', { snapshot_seq: 'list' })
        ).snapshots.map(({ snapshot_seq, created_at }) => ({ snapshot_seq, created_at }))
      : []
    const saved = seq ? await connected<Saved>(id, 'project_get', { snapshot_seq: seq }) : null
    const materials = saved?.input?.pasted_bom ?? partsText(saved?.input?.items) ?? req.materials ?? ''
    const fields = {
      title: project.title,
      purpose: req.purpose ?? '',
      budget: req.budget,
      qty: req.quantity,
      country: conditions?.shipping_country ?? row.shipping_country ?? '',
      solderless: conditions?.solderless_required ?? row.solderless_hint ?? false,
      materials,
    }
    const impact = new Map(review?.affected_parts.map((p) => [p.line_id, partAdvice(p, locale)]))
    const check = saved?.result ? summarize(saved.result, locale, false, impact) : undefined
    row.keywords = materials.slice(0, 1500)
    return {
      id,
      revision: project.record_revision,
      seq,
      fields,
      history,
      impact: [...impact.values()],
      ...(check ? { check } : {}),
    }
  }
  async function calculate(draft: Draft, save = false, id?: string) {
    const guest = !auth.view().session
    if (save) requireWrite()
    const data = await call<Result>(
      'localize_hardware_bom',
      {
        ...input(draft.fields, draft.locale),
        save_mode: save ? 'auto' : 'none',
        ...(save ? { request_key: draft.requestKey, target_project_id: id } : {}),
      },
      guest,
    )
    if (
      save &&
      (!data.saved_project?.project_id || !(data.saved_project.auto_saved || data.saved_project.replayed))
    )
      throw new Failure(409)
    return data
  }
  async function quick(draft: Draft) {
    const publicMode = !auth.view().session
    if (publicMode) {
      guest = { fields: draft.fields, locale: draft.locale, requestKey: draft.requestKey }
      await storage.set(guestKey, guest)
    }
    const result = summarize(await calculate(draft), draft.locale, publicMode)
    if (guest && publicMode) {
      guest.result = result
      await storage.set(guestKey, guest)
    }
    return result
  }
  async function claim() {
    if (!guest) throw new Failure(400)
    const draft = guest
    const id = (await calculate(draft, true)).saved_project!.project_id!
    await list()
    const project = await detail(id, draft.locale)
    await storage.delete(guestKey)
    guest = undefined
    if (draft.fields.purpose && draft.fields.title && project.revision === 1) {
      await patch({
        id,
        locale: draft.locale,
        requestKey: draft.requestKey + '-purpose',
        previousTitle: project.fields.title,
        revision: project.revision,
        seq: project.seq,
        patch: { title: draft.fields.title, purpose: draft.fields.purpose },
      })
      if (sync.kind === 'idle') return detail(id, draft.locale)
    }
    return project
  }
  async function write(m: Mutation) {
    const { id, patch, revision, requestKey, locale } = m
    const remote = await connected<Remote>(id, 'project_get'),
      req = remote.project.requirements
    if (patch.materials !== undefined) {
      const row = projects.find((p) => p.id === id)!
      const conditions = remote.requirement_impact_review?.changed_constraints
      const fields = {
        ...blank,
        country: conditions?.shipping_country ?? row.shipping_country ?? '',
        solderless: conditions?.solderless_required ?? row.solderless_hint ?? false,
        budget: req.budget,
        qty: req.quantity,
        ...patch,
      }
      if (
        remote.project.record_revision !== revision ||
        m.seq !== (remote.latest_bom_snapshot?.snapshot_seq ?? null)
      )
        throw new Failure(409)
      await calculate({ fields, locale, requestKey }, true, id)
      return
    }
    if (
      patch.title !== undefined &&
      remote.project.title !== patch.title &&
      remote.project.title !== m.previousTitle
    )
      throw new Failure(409)
    if (patch.title !== undefined && remote.project.title !== patch.title) {
      try {
        await connected(id, 'project_rename', { title: patch.title, expected_title: m.previousTitle })
      } catch (error) {
        if (!(error instanceof Failure && error.status === 400)) throw error
        // Older Workers reject expected_title. Recheck before the unguarded retry.
        const current = await connected<Remote>(id, 'project_get')
        if (current.project.title !== m.previousTitle) throw new Failure(409)
        await connected(id, 'project_rename', { title: patch.title })
      }
    }
    if (Object.keys(patch).some((key) => key !== 'title')) {
      if (patch.country !== undefined)
        req.specifications = setConstraint(req.specifications, 'studio_country', patch.country || null)
      if (patch.solderless !== undefined)
        req.constraints = setConstraint(req.constraints, 'studio_solderless', patch.solderless)
      if (patch.budget !== undefined) req.budget = patch.budget
      if (patch.purpose !== undefined) req.purpose = patch.purpose || null
      if (patch.qty !== undefined) req.quantity = patch.qty
      await connected(id, 'requirements_submit', {
        requirements: req,
        expected_version: revision,
        request_key: requestKey,
      })
    }
  }
  function fail(e: unknown, id?: string) {
    if (e instanceof Failure && e.message === 'connection_revoked_rebind_blocked') sync = { kind: 'revoked' }
    else if (id && e instanceof Failure && e.status === 409) sync = { kind: 'conflict', id }
    else if (e instanceof Failure && e.status >= 500)
      sync = { kind: 'offline', pendingCount: queue.filter((m) => projects.some((p) => p.id === m.id)).length }
    else sync = { kind: 'error' }
  }
  async function flush() {
    if (!auth.view().canWrite || sync.kind === 'conflict') return snapshot()
    const pending = queue.filter((m) => projects.some((p) => p.id === m.id))
    for (const m of pending) {
      try {
        sync = { kind: 'syncing' }
        await write(m)
        queue = queue.filter((other) => other !== m)
        const baseline = afterWrite(m)
        for (const entry of queue) if (entry.id === m.id) Object.assign(entry, baseline)
        await storage.set(queueKey, queue)
      } catch (e) {
        if (e instanceof Failure && e.status === 400) {
          m.rejected = true
          await storage.set(queueKey, queue)
        }
        fail(e, m.id)
        return snapshot()
      }
    }
    sync = { kind: 'idle' }
    if (pending.length) await list()
    return snapshot()
  }
  async function patch(m: Mutation) {
    requireWrite()
    if (!projects.some((row) => row.id === m.id)) throw new Failure(404)
    if (!queue.some((entry) => entry.requestKey === m.requestKey)) {
      if (m.patch.title !== undefined && (m.patch.title.trim().length < 2 || m.patch.title.length > 100))
        throw new Failure(400)
      if (m.patch.materials !== undefined && (!m.patch.materials.trim() || m.patch.materials.length > 16000))
        throw new Failure(400)
      const projectQueue = queue.filter((entry) => entry.id === m.id)
      const tail = projectQueue.at(-1)
      const first = projectQueue[0]
      // A definitive rejection can be corrected. An uncertain write must keep its original payload and key.
      if (first?.rejected && 'materials' in first.patch === 'materials' in m.patch) {
        Object.assign(first.patch, m.patch)
        first.requestKey = m.requestKey
        delete first.rejected
      } else if (
        projectQueue.length > 1 &&
        tail &&
        tail.patch.materials === undefined &&
        m.patch.materials === undefined
      )
        Object.assign(tail.patch, m.patch)
      else queue.push(structuredClone(m))
      await storage.set(queueKey, queue)
    }
    return flush()
  }
  async function resolve(id: string, keep: boolean) {
    requireWrite()
    if (sync.kind !== 'conflict' || sync.id !== id) throw new Failure(409)
    if (keep) {
      const pending = queue.filter((m) => m.id === id)
      const cloud = await detail(id, pending[0].locale)
      for (const entry of pending)
        Object.assign(entry, {
          revision: cloud.revision,
          seq: cloud.seq,
          previousTitle: cloud.fields.title,
          requestKey: crypto.randomUUID(),
        })
    } else queue = queue.filter((m) => m.id !== id)
    await storage.set(queueKey, queue)
    sync = { kind: 'idle' }
    return flush()
  }
  async function refresh(force = false, login = false) {
    try {
      await work().catch(() => {})
      if (!auth.view().session || (!force && Date.now() - last < 5000)) return snapshot()
      last = Date.now()
      await auth.identify()
      await list()
      if (login && guest?.result && auth.view().canWrite) {
        openId = (await claim()).id
        if (sync.kind !== 'idle') return snapshot()
      }
      return await flush()
    } catch (e) {
      fail(e)
      return snapshot()
    }
  }
  async function create(draft: Draft) {
    requireWrite()
    const { fields, requestKey, locale } = draft
    const { project_id: id, connection_id } = await call<{ project_id: string; connection_id: string }>(
      'project_create',
      { title: fields.title, request_key: requestKey },
    )
    connections[id] = connection_id
    await list()
    const project = await detail(id, locale)
    const m = {
      id,
      revision: project.revision,
      previousTitle: fields.title,
      seq: null,
      locale,
      requestKey: requestKey + '-req',
    }
    await patch({
      ...m,
      patch: {
        purpose: fields.purpose,
        country: fields.country,
        qty: fields.qty,
        budget: fields.budget,
        solderless: fields.solderless,
      },
    })
    if (fields.materials && sync.kind === 'idle') await calculate(draft, true, id)
    return detail(id, locale)
  }
  async function archive(id: string, archived: boolean) {
    requireWrite()
    await connected(id, archived ? 'project_archive' : 'project_unarchive')
    return refresh(true)
  }
  async function link(id: string, workspace: string | null) {
    if (!projects.some((p) => p.id === id)) throw new Failure(404)
    if (workspace && workspaces.some((w) => w.id === workspace)) links[id] = workspace
    else delete links[id]
    await storage.set(linksKey, links)
    return snapshot()
  }
  async function open(id: string) {
    await work()
    const workspaceId = links[id]
    if (
      !projects.some((p) => p.id === id) ||
      !workspaces.some((w) => w.id === workspaceId) ||
      !api.host.has('workspace.open')
    )
      return false
    return (await api.host.call('workspace.open', { workspaceId })).opened
  }
  return {
    init,
    setLocale,
    snapshot,
    notify,
    refresh,
    flush,
    clear,
    patch,
    detail,
    claim,
    quick,
    create,
    resolve,
    archive,
    link,
    open,
    fail,
  }
}
