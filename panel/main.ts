import {
  blank,
  visibleProjects,
  type Fields,
  type Project,
  type Snapshot,
  type Check,
  type Detail,
  type Draft,
  type Mutation,
} from '../shared/protocol.ts'
import { currencyLabels, language, translate, type Key } from '../shared/i18n.ts'
import { COUNTRY_OPTIONS, countryCurrency, referenceUsd } from '../shared/localizer-runtime.ts'
import { examples } from '../shared/examples.ts'
import { frame, external, subscribe, edit, merge, debounce, infer, type Editor } from './binding.ts'
const locale = language(frame.locale)
document.documentElement.lang = locale
const t = (key: Key, args?: Record<string, string | number>) => translate(locale, key, args)
const root = document.querySelector<HTMLElement>('#studio')!
const rpc = frame.plugin.request.bind(frame.plugin)
const editors = new Map<string, Editor>()
let state!: Snapshot,
  tab: 'all' | 'linked' | 'quick' = 'quick',
  active = '',
  query = '',
  searching = false,
  creating = false,
  busy = false,
  problem = false
let quick: Fields = { ...blank },
  fresh: Fields = { ...blank },
  result: Check | undefined
let flow: { authorizeUrl: string; flowId: string } | undefined,
  paste = false,
  waiting = false,
  quickRun = 0
let manual = new Set<keyof Fields>()
const signed = () => !!state.auth.session
const writable = () => signed() && state.auth.canWrite
const current = () => editors.get(active)
const linked = (p: Project) => state.workspaces.find((w) => w.id === p.workspace)
const key = () => crypto.randomUUID()
const draft = (fields: Fields): Draft => ({ fields: { ...fields }, requestKey: key(), locale })
const account = (page = '') => external('https://thingweave.com/account?lang=' + locale + page)
const projectWeb = (id: string, seq?: number | null) =>
  account('&project=' + encodeURIComponent(id) + (seq ? '&snapshot_seq=' + seq : ''))
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
function group(cls: string, ...children: (Node | string)[]) {
  const node = el('div', cls)
  node.append(...children)
  return node
}
const label = (text: string, cls = 'muted') => el('span', cls, text)
function run(action: () => unknown) {
  problem = false
  Promise.resolve()
    .then(action)
    .catch(() => {
      problem = true
      busy = false
      draw()
    })
}
function button(text: string, fn: () => unknown, cls = '', title = text) {
  const b = el('button', cls, text)
  b.title = title
  b.setAttribute('aria-label', title)
  b.onclick = (e) => {
    e.stopPropagation()
    run(fn)
  }
  return b
}
const paths = {
  folder: 'M3 19V5h7l2 3h9v3M3 19h16l3-8H6z',
  link: 'M4 12h15m-6-6 6 6-6 6',
  web: 'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6',
  refresh: 'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M6 18 18 6',
}
function icon(id: keyof typeof paths, title: string, fn: () => unknown, cls = '') {
  const b = button('', fn, 'icon ' + cls, title)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    path = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  path.setAttribute('d', paths[id])
  svg.append(path)
  b.append(svg)
  return b
}
function money(value: number, currency: string, usd = false) {
  const rate = referenceUsd(10000, currency) / 10000
  return new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: usd ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(usd ? value / rate : value)
}
const countries = COUNTRY_OPTIONS as { code: string; name_zh: string; name_en: string }[]
const countryName = (code: string | null) =>
  countries.find((c) => c.code === code)?.[locale === 'zh' ? 'name_zh' : 'name_en'] ?? code ?? ''
function age(date: string) {
  const minutes = Math.floor((Date.now() - Date.parse(date)) / 60000)
  if (minutes < 1) return t('now')
  const day = Math.floor(minutes / 1440)
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    day ? -day : minutes >= 60 ? -Math.floor(minutes / 60) : -minutes,
    day ? 'day' : minutes >= 60 ? 'hour' : 'minute',
  )
}
function popup(title: string) {
  document.querySelector('dialog')?.remove()
  const modal = el('dialog')
  modal.setAttribute('aria-label', title)
  modal.append(
    group(
      'line',
      el('strong', '', title),
      icon('close', t('close'), () => modal.close()),
    ),
  )
  modal.onclose = () => modal.remove()
  modal.onclick = (e) => {
    if (e.target === modal) modal.close()
  }
  document.body.append(modal)
  modal.showModal()
  return modal
}
function picker(p: Project) {
  const modal = popup(t('ws.pickerTitle')),
    search = el('input', 'wide'),
    options = group('options')
  search.placeholder = t('ws.pickerSearch')
  search.setAttribute('aria-label', search.placeholder)
  const bind = async (workspace: string | null) => {
    apply(await rpc('workspace.link', { id: p.id, workspace }))
    modal.close()
  }
  const filter = () => {
    const items = state.workspaces.filter((w) =>
      (w.name + ' ' + (w.branch ?? '')).toLowerCase().includes(search.value.toLowerCase()),
    )
    options.replaceChildren(
      ...items.map((w) => {
        const b = button(w.name, () => bind(w.id), 'option')
        b.append(label(w.branch ?? ''))
        if (w.isFocused) b.append(label(t('ws.currentBadge'), 'success'))
        return b
      }),
    )
    if (!items.length) options.append(label(t('ws.pickerEmpty')))
  }
  search.oninput = filter
  filter()
  modal.append(search, options)
  if (p.workspace) modal.append(button(t('ws.unbind'), () => bind(null)))
  search.focus()
}
function folder(p: Project) {
  const w = linked(p)
  return icon(
    w ? 'folder' : 'link',
    w ? t('ws.open', { name: w.name }) : t(p.workspace ? 'ws.staleBadge' : 'ws.bind'),
    async () => {
      if (!w || !(await rpc('workspace.openLinked', p.id))) picker(p)
    },
    w ? 'filled' : '',
  )
}
function status(p: Project) {
  const archived = !!p.archived_at
  const b = button(
    t(archived ? 'status.archived' : 'status.active') + ' ﹀',
    () => {
      const modal = popup(t('status'))
      modal.append(
        button(
          t(archived ? 'status.active' : 'status.archived'),
          async () => {
            try {
              apply(await rpc('project.setArchived', { id: p.id, archived: !archived }))
              modal.close()
              go(tab)
            } catch {
              modal.append(button(t(archived ? 'auth.restore' : 'row.openWeb'), () => projectWeb(p.id)))
            }
          },
          'option',
        ),
      )
    },
    'status ' + (archived ? 'gray' : ''),
  )
  b.disabled = !writable()
  return b
}
async function signIn() {
  if (waiting) return
  waiting = true
  draw()
  try {
    flow = await rpc('auth.begin', undefined)
    const id = flow.flowId
    await external(flow.authorizeUrl)
    setTimeout(() => {
      if (flow?.flowId === id) {
        paste = true
        draw()
      }
    }, 15000)
  } finally {
    waiting = false
    draw()
  }
}
function loginBar() {
  const box = group('block')
  if (!flow) return box
  box.append(button(t('auth.retry'), () => external(flow!.authorizeUrl), 'outline'))
  if (paste) {
    const input = el('input', 'wide')
    input.type = 'password'
    input.autocomplete = 'off'
    input.placeholder = t('auth.fallbackPaste')
    box.append(
      label(input.placeholder),
      input,
      button(t('auth.finish'), async () => {
        const callbackUrl = input.value
        input.value = ''
        if (!(await rpc('auth.completeManual', { callbackUrl, flowId: flow!.flowId }))) throw new Error()
        await pull(false)
      }),
    )
  }
  return box
}
function menu() {
  const modal = popup(state.auth.email || t('topbar.signedInFallback'))
  modal.append(
    button(t('topbar.accountMenu.openWeb'), () => account(), 'option'),
    button(t('topbar.accountMenu.manageGrants'), () => external('https://thingweave.com/oauth/grants'), 'option'),
    button(
      t('topbar.accountMenu.signOut'),
      async () => {
        apply(await rpc('auth.signOut', undefined))
        modal.close()
      },
      'option',
    ),
  )
}
function syncBadge(d?: Editor) {
  const sync = state.sync
  if (!signed()) return ''
  if (!writable()) return button(t('sync.readOnly'), signIn, 'warn badge')
  if (d?.conflict || sync.kind === 'conflict')
    return button(t('sync.conflict'), () => conflict(sync.kind === 'conflict' ? sync.id : active), 'warn badge')
  if (sync.kind === 'revoked') return button(t('auth.revoked'), () => account('&tab=connect'), 'warn badge')
  if (sync.kind === 'offline')
    return button(t('sync.offlinePending', { n: sync.pendingCount }), () => refreshNow(), 'warn badge')
  if (sync.kind === 'error') return button(t('sync.error'), () => refreshNow(), 'warn badge')
  if (sync.kind === 'syncing' || d?.saving) return label(t('sync.saving'), 'badge')
  return d ? label(t(d.dirtyFields.size ? 'pending' : 'detail.saved'), 'muted saved') : ''
}
function top() {
  const p = state.projects.find((v) => v.id === active)
  if (p) {
    const back = icon('back', t('detail.back'), () => go(tab))
    back.append(label(t('detail.back'), 'wideOnly'))
    const bar = group('top', back, status(p), syncBadge(current()), el('i', 'spacer'))
    if (p.workspace)
      bar.append(button(linked(p)?.name ?? t('ws.staleBadge'), () => picker(p), 'truncate wideOnly'))
    bar.append(
      folder(p),
      icon('web', t('row.openWeb'), () => projectWeb(p.id)),
    )
    return bar
  }
  if (!signed())
    return group(
      'top',
      el('strong', 'brand', 'ThingWeave Studio'),
      el('i', 'spacer'),
      button(t(waiting || flow ? 'topbar.signingIn' : 'topbar.signIn'), signIn, 'outline'),
    )
  const head = group(
    'top',
    button((state.auth.email || t('topbar.signedInFallback')) + ' ▾', menu, 'account truncate'),
    syncBadge(),
    el('i', 'spacer'),
    icon('refresh', t('topbar.refresh'), () => refreshNow()),
  )
  if (writable() && !creating) {
    const add = icon(
      'plus',
      t('add'),
      () => {
        active = ''
        creating = true
        manual = new Set()
        draw()
      },
      tab === 'quick' ? '' : 'filled',
    )
    add.append(label(t('topbar.newProject'), 'wideOnly'))
    head.append(add)
  }
  return head
}
function go(next: typeof tab) {
  openRun++
  active = ''
  creating = false
  tab = next
  query = ''
  searching = false
  draw()
  root.scrollTop = 0
}
function toolbar() {
  const nav = group('nav')
  for (const [id, k] of [
    ['all', 'nav.all'],
    ['linked', 'nav.hasWorkspace'],
    ['quick', 'nav.quickEstimate'],
  ] as const) {
    const b = button(t(k), () => go(id), tab === id ? 'selected' : '')
    if (id !== 'quick' && signed())
      b.append(label(String(visibleProjects(state, id === 'linked', '').length), 'count'))
    b.setAttribute('aria-pressed', String(tab === id))
    nav.append(b)
  }
  const bar = group('toolbar', nav)
  if (signed() && tab !== 'quick') {
    const input = el('input')
    input.placeholder = t('search.placeholder')
    input.id = 'search'
    input.value = query
    input.oninput = () => {
      query = input.value
      root.querySelector('.list')?.replaceWith(list())
    }
    input.onblur = () => {
      if (!input.value && searching) {
        searching = false
        draw()
      }
    }
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        query = ''
        searching = false
        draw()
      }
    }
    bar.append(
      icon('search', t('search'), focusSearch, 'narrow'),
      group(
        'search ' + (searching ? 'expanded' : ''),
        input,
        icon('close', t('search.clear'), () => {
          query = ''
          searching = false
          draw()
        }),
        label('⌘F', 'hint'),
      ),
    )
  }
  return bar
}
function focusSearch() {
  searching = true
  draw()
  const input = document.querySelector<HTMLInputElement>('#search')
  input?.focus()
  input?.select()
}
function projectRow(p: Project) {
  const w = linked(p)
  const meta = [
    countryName(p.shipping_country),
    p.budget ? money(p.budget.amount, p.budget.currency) : '',
    p.solderless_hint ? t('kit') : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const info = group('meta', status(p), label(meta, 'truncate'))
  if (w || p.workspace) info.append(button(w ? w.name : t('ws.staleBadge'), () => picker(p), 'workspace truncate'))
  const row = group(
    'row',
    el('strong', 'truncate', p.title),
    info,
    label(age(p.updated_at), 'muted time'),
    group(
      'actions',
      folder(p),
      icon('web', t('row.openWeb'), () => projectWeb(p.id)),
    ),
  )
  row.tabIndex = 0
  row.setAttribute('role', 'button')
  row.setAttribute('aria-label', p.title)
  row.onclick = () => run(() => open(p.id))
  row.onkeydown = (e) => {
    if (e.target === row && [' ', 'Enter'].includes(e.key)) {
      e.preventDefault()
      row.click()
    }
  }
  return row
}
function list() {
  const body = group('list')
  if (!signed())
    return group('empty', label(t('empty.signedOutTitle')), button(t('topbar.signIn'), signIn, 'filled'))
  const rows = visibleProjects(state, tab === 'linked', '').filter((p) =>
    [p.title, p.keywords, p.shipping_country, countryName(p.shipping_country)]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  )
  for (const p of rows.filter((p) => !p.archived_at)) body.append(projectRow(p))
  const archived = rows.filter((p) => p.archived_at)
  if (archived.length) {
    const details = el('details')
    details.open = !!query || tab === 'linked'
    details.append(
      el('summary', '', t('status.groupArchived', { n: archived.length })),
      ...archived.map(projectRow),
    )
    body.append(details)
  }
  if (!rows.length) {
    const linked = tab === 'linked'
    body.append(
      group(
        'empty',
        el(
          'strong',
          '',
          query
            ? t('empty.noMatch', { q: query })
            : t(linked ? 'empty.noWorkspaceTitle' : 'empty.noProjectsTitle'),
        ),
        label(query ? '' : t(linked ? 'empty.noWorkspaceDesc' : 'empty.noProjectsDesc')),
      ),
    )
    if (!linked && !query && writable()) body.append(exampleBar(true))
  }
  return body
}
function exampleBar(create: boolean) {
  const chips = group('chips')
  examples.forEach((ex) =>
    chips.append(
      button(
        ex.title[locale],
        () => {
          const fields = {
            title: ex.title[locale],
            purpose: ex.purpose[locale],
            country: ex.country,
            budget: ex.budget,
            qty: 1,
            solderless: ex.solderless,
            materials: locale === 'zh' ? ex.materials.replace(/^Name, Qty\n/, '名称, 数量\n') : ex.materials,
          }
          if (create) {
            fresh = fields
            manual = new Set()
            creating = true
            draw()
          } else {
            quick = fields
            return estimate()
          }
        },
        'outline',
      ),
    ),
  )
  return group('block', label(t(create ? 'new.examplesHeading' : 'guest.examples')), chips)
}
function select(values: [string, string][], value: string, key: Key, fn: (s: string) => void) {
  const node = el('select')
  node.setAttribute('aria-label', t(key))
  for (const [v, text] of values) node.add(new Option(text, v))
  node.value = value
  node.onchange = () => fn(node.value)
  return node
}
function conditions(f: Fields, d?: Editor) {
  const area = el('fieldset', 'chips')
  area.disabled = !!d && !writable()
  const currency = f.budget?.currency ?? countryCurrency(f.country)
  function changed(k: keyof Fields) {
    if (d) {
      d.manualOverrides.add(k)
      mark(d, k)
    } else if (creating) manual.add(k)
    else invalidate()
  }
  const ship = select(
    [['', t('detail.countryUnset')], ...countries.map((c) => [c.code, countryName(c.code)] as [string, string])],
    f.country,
    'detail.country',
    (v) => {
      f.country = v
      changed('country')
      area.replaceWith(conditions(f, d))
    },
  )
  const amount = el('input')
  amount.type = 'number'
  amount.min = '0'
  amount.placeholder = t('detail.budget')
  amount.value = f.budget ? String(f.budget.amount) : ''
  amount.setAttribute('aria-label', t('detail.budget'))
  const unit = select(
    Object.keys(currencyLabels).map((c) => [c, locale === 'zh' ? currencyLabels[c] : c]),
    currency,
    'currency',
    (v) => {
      if (amount.value) {
        f.budget = { amount: Number(amount.value), currency: v }
        changed('budget')
      }
    },
  )
  amount.oninput = () => {
    f.budget = amount.value ? { amount: Number(amount.value), currency: unit.value } : null
    changed('budget')
  }
  const qty = el('input')
  qty.type = 'number'
  qty.min = '1'
  qty.max = '1000'
  qty.value = String(f.qty ?? '')
  qty.setAttribute('aria-label', t('detail.qty'))
  qty.oninput = () => {
    f.qty = qty.value ? Number(qty.value) : null
    changed('qty')
  }
  const check = el('input')
  check.type = 'checkbox'
  check.checked = f.solderless
  check.onchange = () => {
    f.solderless = check.checked
    changed('solderless')
  }
  const solder = el('label', 'chip')
  solder.append(check, t('detail.solderless'))
  area.append(
    group('chip', label(t('detail.country')), ship),
    group('chip', amount, unit),
    group('chip', label(t('detail.qty')), qty),
    solder,
  )
  if (d) for (const control of [amount, qty]) control.onblur = () => run(() => save(d))
  return area
}
function textField(f: Fields, k: 'title' | 'purpose' | 'materials', d?: Editor) {
  const input = el('textarea', k)
  input.value = f[k]
  input.readOnly = !!d && !writable()
  input.rows = k === 'title' ? 1 : k === 'purpose' ? 3 : 5
  input.placeholder = t(
    k === 'title'
      ? 'new.titlePlaceholder'
      : k === 'purpose'
        ? creating
          ? 'new.descPlaceholder'
          : 'detail.reqPlaceholder'
        : 'guest.paste',
  )
  input.setAttribute('aria-label', k === 'title' ? t('detail.titleAria') : input.placeholder)
  if (k === 'title') {
    input.maxLength = 100
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        input.blur()
      }
    }
  }
  if (k === 'purpose') input.maxLength = 4000
  input.oninput = (e) => {
    f[k] = input.value
    if ((e as InputEvent).isComposing) {
      if (d) {
        clearTimeout(d.timer)
        d.dirtyFields.add(k)
      }
      return
    }
    if (k === 'purpose') {
      infer(f, d?.manualOverrides ?? manual)
      root.querySelector('fieldset')?.replaceWith(conditions(f, d))
    }
    if (d) {
      mark(d, k)
      if (k === 'materials') root.querySelector('.unchecked')?.removeAttribute('hidden')
    } else if (!creating) invalidate()
  }
  if (d && k !== 'materials') input.onblur = () => run(() => save(d))
  return input
}
function invalidate() {
  quickRun++
  busy = false
  result = undefined
  root.querySelector('.results')?.remove()
  const submit = root.querySelector<HTMLButtonElement>('.estimate')
  if (submit) {
    submit.disabled = false
    submit.textContent = t('guest.runEstimate')
    submit.classList.add('filled')
  }
}
async function estimate() {
  const id = ++quickRun
  busy = true
  result = undefined
  draw()
  try {
    const response = await rpc('estimate.runQuick', draft(quick))
    if (id === quickRun) result = response
  } finally {
    if (id === quickRun) {
      busy = false
      draw()
    }
  }
}
function summary(r: Check, f: Fields) {
  const currency = f.budget?.currency ?? countryCurrency(f.country)
  const box = group('summary')
  const issues = r.electrical.map((code) =>
    t(
      (
        {
          power_supply: 'check.power_supply',
          logic_level: 'check.logic_level',
          bus_and_pins: 'check.bus_and_pins',
          rf_and_special: 'check.rf_and_special',
        } as Record<string, Key>
      )[code] ?? 'check.more',
    ),
  )
  if (r.solderless) issues.push(t('detail.checkSolderlessFail', { n: r.solderless }))
  if (r.missing.length) issues.push(t('check.missing', { list: r.missing.join(locale === 'zh' ? '、' : ', ') }))
  if (r.unpriced) issues.push(t('check.price', { n: r.unpriced }))
  const ok = group('checks')
  if (r.checked) ok.append(label('✓ ' + t('detail.checkElectricalOk'), 'success'))
  if (r.solderlessChecked) ok.append(label('✓ ' + t('detail.checkSolderlessOk'), 'success'))
  if (r.total) ok.append(label(t('detail.checkKitSlots', { covered: r.covered, total: r.total })))
  box.append(ok)
  if (issues.length) {
    const ul = el('ul')
    for (const issue of issues) ul.append(el('li', '', issue))
    box.append(el('strong', 'warn', t('guest.issues', { n: ul.children.length })), ul)
  }
  if (r.usd == null) {
    box.append(group('price', el('strong', '', t('check.noPrice')), label(t('check.none'))))
  } else {
    const scope =
      (r.subtotal ? t('check.subtotal') + ' · ' : '') +
      t(r.landed ? 'detail.priceVerified' : 'detail.priceReferenceOnly')
    box.append(group('price', el('strong', '', money(r.usd, currency, true)), label(scope)))
    if (r.savings != null && r.savings > 0) {
      box.append(label(t('detail.savingsProof', { amount: money(r.savings, currency, true) }), 'success'))
      if (r.sample)
        box.append(group('sample', el('strong', '', t('guest.samplePreview')), label(t('guest.sample'))))
    }
  }
  for (const line of r.lines) {
    const name = group('partName', label(line.name, 'name'))
    if (line.sku && !line.name.includes(line.sku)) name.append(label(line.sku))
    const part = group(
      'part',
      name,
      label('×' + line.quantity),
      typeof line.price === 'number'
        ? label(money(line.price, currency, true), 'amount')
        : label(
            t(line.price === 'estimated' ? 'check.priced' : 'check.pending'),
            line.price === 'estimated' ? 'muted amount' : 'warn amount',
          ),
    )
    if (line.advice) name.append(label(line.advice, 'warn'))
    else if (line.match) name.append(label(t('detail.match'), 'success'))
    box.append(part)
  }
  return box
}
function calculator() {
  const submit = button(
    t(busy ? 'refresh' : 'guest.runEstimate'),
    estimate,
    'estimate ' + (result ? 'outline' : 'filled'),
  )
  submit.disabled = busy
  const page = group(
    'content',
    exampleBar(false),
    group('block', el('strong', '', t('guest.paste')), textField(quick, 'materials'), conditions(quick), submit),
  )
  if (result) {
    const results = group('block results', summary(result, quick))
    if (!signed()) results.append(label(t('guest.unlockHint')), button(t('guest.unlockBtn'), signIn, 'filled'))
    else if (writable())
      results.append(
        button(
          t('saveQuick'),
          async () => {
            const detail =
              state.guest && JSON.stringify(state.guest.fields) === JSON.stringify(quick)
                ? await rpc('estimate.claimDraft', undefined)
                : await rpc(
                    'project.create',
                    draft({ ...quick, title: quick.title || quick.materials.split('\n')[0].slice(0, 100) }),
                  )
            await pull(true)
            show(detail)
          },
          'filled',
        ),
      )
    page.append(results)
  }
  return page
}
function newProject() {
  const body = group(
    'content',
    button('‹ ' + t('detail.back'), () => go('all')),
    exampleBar(true),
  )
  const create = button(
    t('new.createSubmit'),
    async () => {
      create.disabled = true
      try {
        const detail = await rpc('project.create', draft(fresh))
        fresh = { ...blank }
        await pull(true)
        show(detail)
      } finally {
        create.disabled = false
      }
    },
    'filled',
  )
  body.append(group('block', textField(fresh, 'title'), textField(fresh, 'purpose'), conditions(fresh), create))
  return body
}
function mark(d: Editor, k: keyof Fields) {
  if (k === 'materials') {
    d.dirtyFields.add(k)
    return
  }
  for (const field of Object.keys(d.fields) as (keyof Fields)[]) {
    if (field === 'materials') continue
    if (JSON.stringify(d.fields[field]) !== JSON.stringify(d.base.fields[field])) d.dirtyFields.add(field)
    else if (!d.saving) d.dirtyFields.delete(field)
  }
  debounce(d, () => run(() => save(d)))
}
function mutation(d: Editor, patch: Partial<Fields>): Mutation {
  return {
    id: d.base.id,
    revision: d.base.revision,
    seq: d.base.seq,
    previousTitle: d.base.fields.title,
    patch,
    locale,
    requestKey: key(),
  }
}
async function save(d: Editor, recalculate = false) {
  clearTimeout(d.timer)
  if (d.saving) {
    if (recalculate) debounce(d, () => run(() => save(d, true)))
    return
  }
  if (!writable() || editors.get(d.base.id) !== d || d.conflict || state.sync.kind === 'conflict') return
  if (d.dirtyFields.has('title') && d.fields.title.trim().length < 2) {
    problem = true
    draw()
    return
  }
  const patch = Object.fromEntries(
    [...d.dirtyFields].filter((k) => k !== 'materials').map((k) => [k, d.fields[k]]),
  )
  if (!Object.keys(patch).length && !recalculate) return
  const session = state.auth.session
  let synced = false
  d.saving = true
  const indicator = root.querySelector('.saved')
  if (indicator && active === d.base.id) indicator.textContent = t('sync.saving')
  const applyPatch = async (bom: boolean) => {
    const payload = mutation(d, bom ? { materials: d.fields.materials } : patch)
    const response = await rpc(bom ? 'project.estimateBom' : 'project.patch', payload)
    if (session !== state.auth.session) return false
    apply(response, false)
    if (response.sync.kind !== 'idle') return false
    const cloud = await rpc('project.get', { id: d.base.id, locale })
    for (const k of Object.keys(payload.patch) as (keyof Fields)[])
      if (JSON.stringify(payload.patch[k]) === JSON.stringify(d.fields[k])) d.dirtyFields.delete(k)
    merge(d, cloud, payload)
    if (d.conflict) return false
    if (bom && !d.dirtyFields.has('materials')) d.editing = false
    return true
  }
  try {
    if (Object.keys(patch).length && !(await applyPatch(false))) return
    if (recalculate && !(await applyPatch(true))) return
    synced = true
  } finally {
    d.saving = false
    if (active === d.base.id) draw()
    if (synced && state.sync.kind === 'idle' && [...d.dirtyFields].some((k) => k !== 'materials') && !d.conflict)
      debounce(d, () => run(() => save(d)))
  }
}
async function conflict(id: string) {
  const modal = popup(t('conflict.title'))
  modal.append(label(t('conflict.desc')))
  async function decide(keep: boolean) {
    const d = editors.get(id)
    const queued = state.sync.kind === 'conflict'
    if (queued) apply(await rpc('project.resolveConflict', { id, keep }), false)
    const cloud = await rpc('project.get', { id, locale })
    modal.close()
    if (d && keep) {
      d.base = cloud
      d.conflict = false
      merge(d, cloud)
      for (const k of d.dirtyFields)
        if (JSON.stringify(d.fields[k]) === JSON.stringify(cloud.fields[k])) d.dirtyFields.delete(k)
      if (!queued || state.sync.kind === 'idle') await save(d)
    } else editors.set(id, edit(cloud))
    draw()
  }
  modal.append(
    button(t('conflict.keepMine'), () => decide(true), 'filled'),
    button(t('conflict.takeCloud'), () => decide(false), 'outline'),
  )
}
function workbench(d: Editor) {
  const fields = d.fields,
    detail = d.base
  const box = group(
    'content',
    group('block', textField(fields, 'title', d), textField(fields, 'purpose', d), conditions(fields, d)),
  )
  const bom = group('block bom')
  const heading = group(
    'line',
    el('strong', '', t('detail.bomHeading') + (detail.check ? ' · ' + detail.check.lines.length : '')),
  )
  if (!d.editing && writable())
    heading.append(
      button(
        t('detail.editBom'),
        () => {
          d.editing = true
          draw()
          root.querySelector<HTMLTextAreaElement>('.materials')?.focus()
        },
        'outline',
      ),
    )
  if (!d.editing && writable() && !detail.impact.length && fields.materials)
    heading.append(icon('refresh', t('detail.recalculate'), () => save(d, true)))
  if (detail.impact.length) {
    const banner = group('impact', label(t('detail.impactBanner', { n: detail.impact.length }), 'warn'))
    if (!d.editing && writable()) banner.append(button(t('detail.recalculate'), () => save(d, true), 'outline'))
    box.append(banner)
  }
  bom.append(heading)
  if (d.editing) {
    const hint = label(t('detail.unchecked'), 'warn unchecked')
    hint.hidden = !d.dirtyFields.has('materials')
    bom.append(
      hint,
      textField(fields, 'materials', d),
      button(t('detail.save'), () => save(d, true), 'filled'),
    )
  } else if (detail.check) bom.append(summary(detail.check, detail.fields))
  else bom.append(fields.materials ? el('pre', '', fields.materials) : label(t('empty')))
  if (detail.seq) {
    bom.append(button(t('detail.storeCartsWeb'), () => projectWeb(detail.id, detail.seq), 'outline'))
    const past = el('details')
    past.append(el('summary', '', t('detail.historyTitle', { n: detail.history.length })))
    for (const item of detail.history)
      past.append(
        button(
          new Date(item.created_at).toLocaleString(locale),
          () => projectWeb(detail.id, item.snapshot_seq),
          'option',
        ),
      )
    bom.append(past)
  }
  box.append(bom)
  return box
}
function show(detail: Detail) {
  const existing = editors.get(detail.id)
  if (existing) merge(existing, detail)
  else editors.set(detail.id, edit(detail))
  creating = false
  active = detail.id
  draw()
  root.scrollTop = 0
}
let openRun = 0
async function open(id: string) {
  const ticket = ++openRun
  if (editors.has(id) && state.sync.kind === 'offline') {
    active = id
    draw()
    return
  }
  const detail = await rpc('project.get', { id, locale })
  if (ticket === openRun && state.projects.some((p) => p.id === id)) show(detail)
}
function apply(next: Snapshot, render = true) {
  if (state && next.runId === state.runId && next.seq <= state.seq) return
  if (!state || state.auth.session !== next.auth.session) {
    document.querySelector('dialog')?.remove()
    quickRun++
    busy = false
    for (const d of editors.values()) clearTimeout(d.timer)
    editors.clear()
    active = ''
    creating = false
    query = ''
    searching = false
    fresh = { ...blank }
    quick = next.guest?.fields ?? { ...blank }
    result = next.guest?.result
    tab = next.auth.session ? 'all' : 'quick'
  }
  state = next
  if (state.auth.status !== 'signing_in') {
    flow = undefined
    paste = false
  }
  if (next.openId) run(() => open(next.openId!))
  if (render) draw()
}
async function pull(force: boolean) {
  const data = await rpc('studio.snapshot', { refresh: force, locale })
  apply(data)
  const d = current()
  if (d && !d.saving && state.projects.some((p) => p.id === active) && state.sync.kind === 'idle') {
    const cloud = await rpc('project.get', { id: d.base.id, locale })
    if (!d.saving && d === current()) {
      for (const k of d.dirtyFields)
        if (JSON.stringify(d.fields[k]) === JSON.stringify(cloud.fields[k])) d.dirtyFields.delete(k)
      merge(d, cloud)
      draw()
    }
  }
}
function draw() {
  if (!state) {
    if (problem) root.replaceChildren(button(t('sync.error'), () => pull(false), 'outline'))
    return
  }
  const focus = document.activeElement
  const restore =
    focus instanceof HTMLTextAreaElement || focus instanceof HTMLInputElement
      ? {
          key: focus.getAttribute('aria-label'),
          start: focus.selectionStart,
          end: focus.selectionEnd,
          top: focus.scrollTop,
        }
      : null
  const scroll = root.scrollTop
  const head = group('head', top())
  if (!active && !creating) head.append(toolbar())
  const page = current()
    ? workbench(current()!)
    : creating
      ? newProject()
      : tab === 'quick'
        ? calculator()
        : list()
  root.replaceChildren(head)
  if (flow) root.append(loginBar())
  if (signed() && state.auth.temporary) root.append(el('p', 'notice', t('auth.keyringUnavailable')))
  if (problem) root.append(el('p', 'notice warn', t('error')))
  root.append(page)
  if (restore?.key) {
    const next = [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea,input')].find(
      (v) => v.getAttribute('aria-label') === restore.key,
    )
    if (next) {
      next.focus({ preventScroll: true })
      if (restore.start != null) next.setSelectionRange(restore.start, restore.end)
      next.scrollTop = restore.top
    }
  }
  root.scrollTop = scroll
}
document.addEventListener('keydown', (e) => {
  if (!state || document.querySelector('dialog') || e.isComposing || !(e.metaKey || e.ctrlKey)) return
  if (
    e.key.toLowerCase() === 'f' &&
    signed() &&
    !active &&
    !creating &&
    !(e.target instanceof Element && e.target.closest('input,textarea,select'))
  ) {
    e.preventDefault()
    if (tab === 'quick') tab = 'all'
    focusSearch()
  }
  if (e.key.toLowerCase() === 's' && current()) {
    e.preventDefault()
    run(() => save(current()!))
  }
})
root.replaceChildren(...Array.from({ length: 5 }, () => group('skeleton')))
subscribe(
  () => state,
  (force) => run(() => pull(force)),
)
run(async () => {
  await pull(false)
  if (signed()) await pull(true)
})
async function refreshNow() {
  apply(await rpc('projects.refresh', undefined))
  if (current()) await pull(false)
}
