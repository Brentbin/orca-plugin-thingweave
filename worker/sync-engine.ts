import {
  blank,
  afterWrite,
  agents,
  type AgentKind,
  type Binding,
  type Dispatch,
  type GitRepo,
  type LaunchEvent,
  type Requests,
  type WorkspaceInfo,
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
import { Failure, type mcp, type Send } from './http-client.ts'
import {
  bomCsv,
  taskBrief,
  type Part,
  input,
  summarize,
  partAdvice,
  type ImpactPart,
  type Result,
} from './estimate.ts'
import type { authentication } from './auth.ts'
import { lstat, mkdir, readFile, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'

const preferredKey = 'studio.preferredAgent.v1'
const csvPath = 'hardware/bom.csv'
const infoPath = '.thingweave/project.json'
function local(ws: WorkspaceInfo) {
  return (ws.hostId === null || ws.hostId === 'local') && isAbsolute(ws.path)
}

async function stat(path: string) {
  return lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
}

async function workspaceFile(
  ws: WorkspaceInfo | undefined,
  path: typeof csvPath | typeof infoPath,
  action: { write: string } | { remove: string },
) {
  if (!ws || !local(ws) || ws.path.split(/[\\/]/).includes('..')) return false
  if (!(await lstat(ws.path)).isDirectory()) return false
  const root = await realpath(ws.path)
  const [folder, name] = path.split('/')
  const dir = join(root, folder),
    file = join(dir, name)
  const rel = relative(root, file)
  if (isAbsolute(rel) || rel.startsWith('..')) return false
  if (!(await stat(dir)) && 'write' in action) await mkdir(dir)
  if (!(await stat(dir))?.isDirectory() || (await realpath(dir)) !== dir) return false
  const entry = await stat(file)
  if (entry && !entry.isFile()) return false
  if ('remove' in action) {
    if (!entry || JSON.parse(await readFile(file, 'utf8')).project_id !== action.remove) return false
    await unlink(file)
    await rmdir(dir).catch(() => {})
  } else {
    const temp = join(dir, '.' + crypto.randomUUID())
    await writeFile(temp, action.write, { flag: 'wx', mode: 0o600 })
    try {
      if ((await realpath(dir)) !== dir) return false
      await rename(temp, file)
    } finally {
      await unlink(temp).catch(() => {})
    }
  }
  return true
}

export function injectProject(bindings: Map<string, Binding>, event: LaunchEvent) {
  const bound = event.workspaceId && bindings.get(event.workspaceId)
  if (!bound) return event
  return {
    ...event,
    env: { ...event.env, THINGWEAVE_PROJECT_ID: bound.projectId, THINGWEAVE_PROJECT_TITLE: bound.title },
  }
}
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
type Saved = {
  input?: { pasted_bom?: string; items?: Part[]; enclosure_constraints?: Record<string, unknown> }
  result?: Result
}
function partsText(items?: { name: string; quantity?: number }[]) {
  if (!items?.length) return undefined
  return [
    'name,quantity',
    ...items.map(
      ({ name, quantity }) =>
        '"' + name.replace(/[\r\n]+/g, ' ').replaceAll('"', '""') + '",' + (quantity ?? 1),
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
export function engine(
  api: Host,
  auth: ReturnType<typeof authentication>,
  call: ReturnType<typeof mcp>,
  send?: Send,
) {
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
      gitProjects,
      preferredAgent,
      focusedWorkspaceId,
      focusedLinkedProjectId: focusedWorkspaceId
        ? (bindings.get(focusedWorkspaceId)?.projectId ?? null)
        : null,
      capabilities: {
        canCreateWorkspace: api.host.has('workspace.create') && api.host.has('project.list'),
        canLaunchAgent: api.host.has('agent.launch'),
        canSendTerminal: api.host.has('terminal.sendText'),
        canOpenEditor: api.host.has('editor.open'),
      },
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
  const bindings = new Map<string, Binding>()
  const workspaceInfo = new Map<string, WorkspaceInfo>()
  let gitProjects: GitRepo[] = []
  let preferredAgent: AgentKind = 'codex'
  let focusedWorkspaceId: string | null = null
  async function work(eventFocus?: string) {
    const host = api.host
    if (host.has('project.list')) {
      const repos = await host.call('project.list').catch(() => null)
      gitProjects = (repos?.projects ?? [])
        .filter((p) => p.kind === 'git' && !p.hidden)
        .map(({ id, name, hostId }) => ({ id, name, hostId }))
    }
    if (!host.has('workspace.list')) return
    const context = host.has('workspace.readContext')
      ? await host.call('workspace.readContext').catch(() => null)
      : null
    const { workspaces: all } = await host.call('workspace.list')
    focusedWorkspaceId =
      eventFocus ??
      context?.workspaceId ??
      (all.some((w) => w.id === focusedWorkspaceId) ? focusedWorkspaceId : null)
    const newlyListed = all.some((w) => !workspaceInfo.has(w.id) && bindings.has(w.id))
    workspaceInfo.clear()
    for (const w of all) workspaceInfo.set(w.id, w)
    workspaces = all
      .map((w) => ({
        id: w.id,
        name: w.name,
        branch: w.branch,
        isLocal: local(w),
        isFocused: w.id === focusedWorkspaceId,
      }))
      .sort((a, b) => Number(b.isFocused) - Number(a.isFocused))
    if (newlyListed) await reconcile(true)
  }
  async function reconcile(force = false) {
    const previous = new Map(bindings)
    bindings.clear()
    let changed = false
    for (const [id, ws] of Object.entries(links)) {
      const p = projects.find((p) => p.id === id)
      if (p?.deleted_at || bindings.has(ws)) {
        delete links[id]
        changed = true
      } else if (p && auth.view().session)
        bindings.set(ws, { projectId: id, title: p.title, snapshotSeq: p.latest_snapshot_seq })
    }
    if (changed) await storage.set(linksKey, links)
    for (const [ws, old] of previous) {
      if (bindings.get(ws)?.projectId !== old.projectId)
        await workspaceFile(workspaceInfo.get(ws), infoPath, { remove: old.projectId }).catch(() => false)
    }
    for (const [ws, bound] of bindings) {
      const old = previous.get(ws)
      if (
        !force &&
        old?.projectId === bound.projectId &&
        old.title === bound.title &&
        old.snapshotSeq === bound.snapshotSeq
      )
        continue
      const write =
        JSON.stringify(
          {
            schema_version: 1,
            project_id: bound.projectId,
            title: bound.title,
            snapshot_seq: bound.snapshotSeq ?? null,
            updated_at: new Date().toISOString(),
          },
          null,
          2,
        ) + '\n'
      await workspaceFile(workspaceInfo.get(ws), infoPath, { write }).catch(() => false)
    }
  }
  async function workspaceChanged(removedId?: string, eventFocus?: string) {
    if (removedId) {
      const bound = bindings.get(removedId)
      if (bound) await link(bound.projectId, null)
    }
    await work(eventFocus)
  }
  async function storageChanged(key: string) {
    if (key !== linksKey && key !== cacheKey) return
    const cached = (await storage.get(cacheKey)) as Cache | null
    projects = cached && cached.session === auth.view().session ? cached.projects : []
    connections = projects.length ? cached!.connections : {}
    links = ((await storage.get(linksKey)) as typeof links) ?? {}
    await reconcile()
  }
  async function init() {
    const agent = (await storage.get(preferredKey)) as AgentKind
    if (agents.includes(agent)) preferredAgent = agent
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
      if (
        key === 'thingweave.studio.state.v1' &&
        !savedLocale &&
        (old.locale === 'zh' || old.locale === 'en')
      )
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
    await reconcile()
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
    await reconcile()
    await storage.delete(cacheKey)
  }
  const cache = () =>
    storage.set(cacheKey, { session: auth.view().session, projects, connections, fetchedAt: Date.now() })
  async function list() {
    let rows: Project[]
    try {
      rows = (
        await call<{ projects: Project[] }>('projects_list', {
          include_archived: true,
          include_trashed: true,
        })
      ).projects
    } catch (e) {
      if (!(e instanceof Failure && e.status === 400)) throw e
      rows = (await call<{ projects: Project[] }>('projects_list')).projects
    }
    projects = rows.map((row) => ({
      ...row,
      keywords: projects.find((p) => p.id === row.id)?.keywords ?? '',
    }))
    for (const id of Object.keys(connections))
      if (!projects.some((p) => p.id === id && !p.deleted_at)) delete connections[id]
    let removed = false
    for (const [ws, bound] of bindings) {
      if (!projects.some((p) => p.id === bound.projectId) && links[bound.projectId] === ws) {
        delete links[bound.projectId]
        removed = true
      }
    }
    if (removed) await storage.set(linksKey, links)
    await reconcile()
    if (!auth.view().canWrite) {
      const data = await call<{ connections: { project_id: string; connection_id: string }[] }>(
        'connections_list',
      )
      for (const item of data.connections) connections[item.project_id] = item.connection_id
    }
    await cache()
  }
  function requireWrite() {
    if (!auth.view().canWrite) throw new Failure(403)
  }
  async function connected<T>(id: string, name: string, params: object = {}, retry = true): Promise<T> {
    if (!projects.some((row) => row.id === id && !row.deleted_at)) throw new Failure(404)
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
        ['connection_invalid', 'connection_expired_during_read', 'summary_write_forbidden'].includes(
          e.message,
        )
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
    const items = saved?.input?.items
    const materials = saved?.input?.pasted_bom ?? (items?.length ? bomCsv(items) : (req.materials ?? ''))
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
      enclosure: saved?.input?.enclosure_constraints
        ? JSON.stringify(saved.input.enclosure_constraints)
        : undefined,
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
      sync = {
        kind: 'offline',
        pendingCount: queue.filter((m) => projects.some((p) => p.id === m.id)).length,
      }
    else sync = { kind: 'error' }
  }
  async function flush() {
    if (!auth.view().canWrite || sync.kind === 'conflict') return snapshot()
    const pending = queue.filter((m) => projects.some((p) => p.id === m.id && !p.deleted_at))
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
    if (!projects.some((row) => row.id === m.id && !row.deleted_at)) throw new Failure(404)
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
  async function link(id: string, workspace: string | null, created = false) {
    if (!projects.some((p) => p.id === id && !p.deleted_at)) throw new Failure(404)
    if (workspace) {
      if (!created && !workspaceInfo.has(workspace)) throw new Failure(404)
      for (const [other, ws] of Object.entries(links)) if (ws === workspace) delete links[other]
      links[id] = workspace
    } else delete links[id]
    await reconcile()
    await storage.set(linksKey, links)
    return snapshot()
  }
  async function renameProject({ id, title, previousTitle }: Requests['project.rename'][0]) {
    requireWrite()
    await connected(id, 'project_rename', { title, expected_title: previousTitle })
    await list()
    return snapshot()
  }
  async function moveToTrash({ id }: Requests['project.moveToTrash'][0]) {
    requireWrite()
    if (queue.some((m) => m.id === id)) throw new Failure(409)
    const unboundWorkspaceId = links[id] ?? null
    const result = await call<{ deleted_at: string; purge_after: string }>('project_delete', {
      project_id: id,
    })
    delete connections[id]
    const row = projects.find((p) => p.id === id)
    if (row)
      Object.assign(row, {
        deleted_at: result.deleted_at,
        purge_after: result.purge_after,
        days_remaining: Math.max(0, Math.ceil((Date.parse(result.purge_after) - Date.now()) / 86400000)),
      })
    delete links[id]
    await reconcile()
    await storage.set(linksKey, links)
    await cache()
    return { snapshot: snapshot(), unboundWorkspaceId }
  }
  async function restore({ id, relinkWorkspaceId }: Requests['project.restore'][0]) {
    requireWrite()
    await call('project_restore', { project_id: id })
    delete connections[id]
    await list()
    await work().catch(() => {})
    if (
      relinkWorkspaceId &&
      workspaceInfo.has(relinkWorkspaceId) &&
      !Object.values(links).includes(relinkWorkspaceId)
    )
      return link(id, relinkWorkspaceId)
    return snapshot()
  }
  async function purge({ id, confirm }: Requests['project.purge'][0]) {
    requireWrite()
    if (confirm !== true || typeof id !== 'string' || !send) throw new Failure(400)
    await auth.authorize((token) => send('/api/studio/trash/purge', { project_id: id, confirm }, token))
    await list()
    return snapshot()
  }
  async function emptyTrash({ confirm }: Requests['projects.emptyTrash'][0]) {
    requireWrite()
    if (confirm !== true || !send) throw new Failure(400)
    let purgedCount = 0,
      failedCount = 0,
      remainingCount = 0
    for (let page = 0; page < 10; page++) {
      const r = await auth.authorize((token) =>
        send<{ purged_count: number; failed_count: number; remaining_count: number }>(
          '/api/studio/trash/empty',
          { confirm },
          token,
        ),
      )
      purgedCount += r.purged_count
      failedCount += r.failed_count
      remainingCount = r.remaining_count
      if (!remainingCount || failedCount) break
    }
    await list()
    return { snapshot: snapshot(), purgedCount, failedCount, remainingCount }
  }
  async function remember(agent: AgentKind) {
    preferredAgent = agent
    await Promise.resolve(storage.set(preferredKey, agent)).catch(() => {})
  }
  async function createAndLink(v: Requests['workspace.createAndLink'][0]) {
    const repo = gitProjects.find((p) => p.id === v.gitProjectId)
    if (
      !repo ||
      !agents.includes(v.agent) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}$/.test(v.name) ||
      /\.\.|\/\.|\/\/|\.lock(?:\/|$)|[./]$/.test(v.name)
    )
      throw new Failure(400)
    const prompt = taskBrief(await detail(v.projectId, v.locale), v)
    const host = api.host
    const created =
      host.has('workspace.create') &&
      (await host
        .call('workspace.create', {
          projectId: repo.id,
          hostId: repo.hostId ?? undefined,
          name: v.name,
          agent: v.agent,
          prompt,
          open: true,
        })
        .catch(() => null))
    if (!created || !created.workspaceId) return { fallbackPrompt: prompt, degradedReason: 'unavailable' }
    await remember(v.agent)
    await work().catch(() => {})
    return {
      workspaceId: created.workspaceId,
      terminalId: created.terminalId,
      snapshot: await link(v.projectId, created.workspaceId, true),
    }
  }
  async function listTerminals({ projectId }: Requests['workspace.listTerminals'][0]) {
    const workspaceId = links[projectId],
      host = api.host
    if (!workspaceId || bindings.get(workspaceId)?.projectId !== projectId) return { terminals: [] }
    const result =
      host.has('terminal.list') && (await host.call('terminal.list', { workspaceId }).catch(() => null))
    if (result && result.terminals)
      return { terminals: result.terminals.map(({ id, title }) => ({ id, title })) }
    const ctx =
      host.has('workspace.readContext') && (await host.call('workspace.readContext').catch(() => null))
    return { terminals: ctx && ctx.workspaceId === workspaceId ? (ctx.terminals ?? []) : [] }
  }
  async function dispatch(v: Dispatch): Promise<Requests['agent.dispatch'][1]> {
    const d = await detail(v.projectId, v.locale)
    const prompt = taskBrief(d, v)
    const workspaceId = links[v.projectId],
      host = api.host
    const fallback = { ok: true, mode: 'copy' as const, prompt }
    if (v.mode === 'copy') return fallback
    try {
      if (!workspaceId || bindings.get(workspaceId)?.projectId !== v.projectId) throw new Failure(404)
      let terminalId: string
      if (v.mode === 'launch') {
        const agent = v.agent ?? preferredAgent
        if (!agents.includes(agent) || !host.has('agent.launch')) throw new Failure(403)
        terminalId = (await host.call('agent.launch', { workspaceId, agent, prompt })).terminalId
        await remember(agent)
        if (host.has('workspace.open')) await host.call('workspace.open', { workspaceId }).catch(() => {})
      } else {
        if (
          !v.terminalId ||
          !host.has('terminal.sendText') ||
          !(await listTerminals(v)).terminals.some((t) => t.id === v.terminalId)
        )
          throw new Failure(403)
        terminalId = v.terminalId
        const sent = await host.call('terminal.sendText', {
          terminalId,
          text: taskBrief(d, v, true),
          enter: true,
        })
        if (!sent.accepted) throw new Failure(403)
      }
      if (host.has('terminal.focus')) await host.call('terminal.focus', { terminalId }).catch(() => {})
      return { ok: true, mode: v.mode, prompt, terminalId }
    } catch {
      return { ...fallback, degradedReason: 'unavailable' }
    }
  }
  async function syncToRepo({
    projectId,
    locale,
  }: Requests['bom.syncToRepo'][0]): Promise<Requests['bom.syncToRepo'][1]> {
    const { fields } = await detail(projectId, locale)
    if (!fields.materials.trim()) throw new Failure(400)
    const csv = bomCsv(fields.materials),
      workspaceId = links[projectId]
    const written = await workspaceFile(workspaceInfo.get(workspaceId), csvPath, { write: csv }).catch(
      () => false,
    )
    const opened =
      written &&
      api.host.has('editor.open') &&
      !!(await api.host.call('editor.open', { workspaceId, path: csvPath }).catch(() => null))?.opened
    return { mode: written ? 'written' : 'fallback', opened, path: csvPath, csv }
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
    bindings,
    storageChanged,
    workspaceChanged,
    createAndLink,
    dispatch,
    syncToRepo,
    listTerminals,
    moveToTrash,
    restore,
    purge,
    emptyTrash,
    rename: renameProject,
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
