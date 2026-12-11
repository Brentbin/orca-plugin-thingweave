export type Disposal = { dispose(): void }
export type Content = { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer }
export type Session<T> = {
  readonly value: T
  readonly readOnly: boolean
  change(value: T): void
  flush(): Promise<void>
  onReplace(listener: (value: T) => void): Disposal
  dispose(): void
}
export type DocumentApi = { session<T>(options: {
  debounceMs?: number
  decode(content: Content): T
  encode(value: T): Content
  merge(base: T, outside: T, mine: T): T
}): Promise<Session<T>> }
export type Orca = {
  locale: string
  document?: DocumentApi
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }
  shell?: { openExternal(url: string): Promise<{ opened: boolean }> }
  files?: { saveAs(options: { suggestedName: string; mimeType: string; data: string }): Promise<{ status: 'saved' | 'cancelled' }> }
}
export const host = (globalThis as typeof globalThis & { orca?: Orca }).orca

export function publicHttps(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    const name = url.hostname.replace(/\.$/, '')
    if (url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443') &&
      /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]+$/i.test(name) &&
      !/\.(?:localhost|local|localdomain|internal|lan|test|invalid|example|home|corp|onion)$/i.test(name) &&
      !/^\d+(?:\.\d+){3}$/.test(name)) return url.href
  } catch {
    return undefined
  }
}

export function create<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function action(label: string, onClick: () => void) {
  const button = create('button', label)
  button.type = 'button'
  button.addEventListener('click', onClick)
  return button
}

export function control(label: string, input: HTMLElement) {
  const wrapper = create('label', undefined, 'control')
  wrapper.append(create('span', label), input)
  return wrapper
}

export function saveText(filename: string, mimeType: string, data: string, notify: (status: 'saved' | 'cancelled' | 'unavailable') => void) {
  const request = host?.files?.saveAs({ suggestedName: filename, mimeType, data })
  if (request) void request.then(({ status }) => notify(status), () => notify('unavailable'))
  else notify('unavailable')
}

export function externalLink(raw: string, label: string, unavailable: () => void) {
  const url = publicHttps(raw)
  const button = action(label, () => {
    const request = url ? host?.shell?.openExternal(url) : undefined
    if (request) void request.then(({ opened }) => { if (!opened) unavailable() }, unavailable)
    else unavailable()
  })
  button.disabled = !url
  return button
}
