import { createServer, type Server } from 'node:http'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Host, Snapshot } from '../shared/protocol.ts'
import { Failure, origin, type Send } from './http-client.ts'
const clientKey = 'studio.oauth.client.v1',
  secretKey = 'thingweave.oauth.tokens.v1'
const redirectUri = 'http://127.0.0.1/callback',
  resource = origin + '/mcp'
type Client = { clientId: string; registeredAt: number; redirectUri: string }
type Tokens = {
  accessToken: string
  refreshToken: string
  expiresAtMs: number
  clientId: string
  grantedScopes: string[]
  session: string
}
type Flow = {
  server: Server
  state: string
  flowId: string
  verifier: string
  redirect: string
  clientId: string
  timer: ReturnType<typeof setTimeout>
}
const random = () => randomBytes(32).toString('base64url')
export function authentication(
  api: Host,
  send: Send,
  changed: (action: 'login' | 'expired' | 'cancel') => Promise<void>,
  now = Date.now,
  schedule: (action: () => Promise<boolean>) => Promise<boolean> = (action) => action(),
) {
  let client: Client | undefined, registering: Promise<Client> | undefined, refreshing: Promise<void> | undefined
  let tokens: Tokens | undefined,
    flow: Flow | undefined,
    epoch = 0,
    secure = false,
    expired = false,
    email = ''
  let saving = Promise.resolve()
  const persist = () => {
    const next = tokens
    saving = saving
      .catch(() => {})
      .then(async () => {
        if (!next) {
          // Protection may have been lost since the last successful keyring write.
          await api.secrets.delete(secretKey).catch(() => {})
        } else if (secure) await api.secrets.set(secretKey, JSON.stringify(next))
      })
    return saving
  }
  async function register() {
    const saved = (await api.storage.get(clientKey)) as Client | null
    if (saved?.redirectUri === redirectUri && now() - saved.registeredAt < 179 * 86400000) return saved
    const data = await send<{ client_id: string }>('/oauth/register', {
      client_name: 'ThingWeave Studio (Orca)',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    })
    const entry = { clientId: data.client_id, registeredAt: now(), redirectUri }
    await api.storage.set(clientKey, entry)
    return entry
  }
  const warm = () =>
    (registering ??= register()
      .then((value) => (client = value))
      .finally(() => {
        registering = undefined
      }))
  async function init() {
    try {
      secure =
        api.host.has('secrets.protection') && (await api.host.call('secrets.protection')).status === 'os-keyring'
      const raw = secure && (await api.secrets.get(secretKey))
      if (raw) tokens = JSON.parse(raw)
    } catch {
      secure = false
    }
    void warm().catch(() => {})
  }
  function view(): Snapshot['auth'] {
    return {
      status: flow ? 'signing_in' : tokens ? 'authenticated' : expired ? 'expired' : 'signed_out',
      email,
      temporary: !secure,
      canWrite: !!tokens?.grantedScopes.includes('project:write'),
      session: tokens?.session ?? '',
    }
  }
  function close() {
    if (flow) {
      clearTimeout(flow.timer)
      flow.server.close()
      flow.server.closeAllConnections?.()
      flow = undefined
    }
  }
  async function logout() {
    epoch++
    close()
    tokens = undefined
    refreshing = undefined
    expired = false
    email = ''
    await persist()
  }
  async function exchange(clientId: string, values: Record<string, string>, generation: number, prior?: Tokens) {
    const data = await send<{ access_token: string; refresh_token?: string; expires_in: number; scope?: string }>(
      '/oauth/token',
      new URLSearchParams({ ...values, client_id: clientId, resource }),
    )
    if (epoch !== generation || !data.access_token) throw new Failure(401)
    tokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? prior?.refreshToken ?? '',
      expiresAtMs: now() + data.expires_in * 1000,
      clientId,
      grantedScopes: data.scope?.split(' ') ?? prior?.grantedScopes ?? [],
      session: prior?.session ?? randomUUID(),
    }
    expired = false
    try {
      await persist()
    } catch {
      secure = false
    }
  }
  function refresh(prior: Tokens) {
    if (prior !== tokens) return Promise.resolve()
    if (refreshing) return refreshing
    const generation = epoch
    refreshing = exchange(
      prior.clientId,
      { grant_type: 'refresh_token', refresh_token: prior.refreshToken },
      generation,
      prior,
    )
      .catch(async (error) => {
        if (epoch === generation && error.message === 'invalid_grant') {
          try {
            await logout()
          } finally {
            expired = true
            await changed('expired')
          }
        }
        throw error
      })
      .finally(() => {
        if (epoch === generation) refreshing = undefined
      })
    return refreshing
  }
  async function authorize<T>(request: (access: string) => Promise<T>): Promise<T> {
    if (!tokens) throw new Failure(401)
    const generation = epoch
    if (tokens.expiresAtMs - now() <= 45000) await refresh(tokens)
    const current = tokens
    if (!current || generation !== epoch) throw new Failure(401)
    try {
      return await request(current.accessToken)
    } catch (error) {
      if (!(error instanceof Failure) || error.status !== 401 || generation !== epoch) throw error
      await refresh(current)
      if (!tokens || generation !== epoch) throw new Failure(401)
      return request(tokens.accessToken)
    }
  }
  async function identify() {
    const current = tokens
    try {
      const data = await authorize((access) =>
        send<{ email?: string; scopes?: string[] }>('/mcp/whoami', undefined, access),
      )
      if (tokens && current?.session === tokens.session) {
        email = data.email ?? ''
        if (data.scopes) tokens.grantedScopes = data.scopes
      }
    } catch (error) {
      if (!(error instanceof Failure && [404, 405].includes(error.status))) throw error
    }
  }
  function callbackParams(active: Flow, callbackUrl: string) {
    if (callbackUrl.length > 8192) return null
    try {
      const url = new URL(callbackUrl)
      decodeURIComponent(url.search)
      if (
        url.origin + url.pathname !== active.redirect ||
        url.hash ||
        url.searchParams.get('state') !== active.state
      )
        return null
      return url.searchParams
    } catch {
      return null
    }
  }
  async function complete(flowId: string, callbackUrl: string) {
    const active = flow
    if (!active || active.flowId !== flowId) return false
    const code = callbackParams(active, callbackUrl)?.get('code')
    if (!code) return false
    close()
    const generation = ++epoch
    try {
      await exchange(
        active.clientId,
        { grant_type: 'authorization_code', code, redirect_uri: active.redirect, code_verifier: active.verifier },
        generation,
      )
      email = ''
      refreshing = undefined
      await changed('login')
      return true
    } catch {
      if (generation === epoch) await changed('cancel')
      return false
    }
  }
  async function begin() {
    const generation = epoch
    const { clientId } = client && now() - client.registeredAt < 179 * 86400000 ? client : await warm()
    close()
    const verifier = random(),
      state = random(),
      flowId = randomUUID()
    const server = createServer((req, res) => {
      res.setHeader('Connection', 'close')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      if (req.method !== 'GET' || !req.url?.startsWith('/callback?') || flow?.flowId !== flowId) {
        res.writeHead(400).end()
        return
      }
      const callback = flow.redirect + req.url.slice('/callback'.length)
      const params = callbackParams(flow, callback)
      if (!params || (!params.get('code') && !params.has('error'))) {
        res.writeHead(400).end()
        return
      }
      if (params.has('error')) {
        res.end('Return to Orca. 请返回 Orca。', () => {
          if (flow?.flowId === flowId) {
            close()
            void changed('cancel')
          }
        })
        return
      }
      res.end('Return to Orca to finish signing in. 可关闭此页并返回 Orca。', () => {
        void schedule(() => complete(flowId, callback)).catch(() => {})
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    server.unref()
    const address = server.address()
    if (!address || typeof address === 'string') throw new Failure(500)
    if (generation !== epoch) {
      server.close()
      throw new Failure(401)
    }
    close()
    const redirect = 'http://127.0.0.1:' + address.port + '/callback'
    const timer = setTimeout(() => {
      close()
      void changed('cancel')
    }, 300000)
    timer.unref()
    flow = { server, state, flowId, verifier, redirect, clientId, timer }
    const args = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirect,
      state,
      resource,
      scope: 'read project:write offline_access',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    })
    return { authorizeUrl: origin + '/authorize?' + args, flowId }
  }
  return { init, view, identify, authorize, begin, complete, logout, close, warm }
}
