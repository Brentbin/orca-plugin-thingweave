export const origin = 'https://thingweave.com'
export class Failure extends Error {
  status: number
  constructor(status: number, code = 'request_failed') {
    super(code)
    this.status = status
  }
}
export function createThingWeaveClient({
  testOptOut = false,
  transport = fetch,
}: { testOptOut?: boolean; transport?: typeof fetch } = {}) {
  async function send<T>(
    path:
      | '/api/studio/trash/purge'
      | '/api/studio/trash/empty'
      | '/oauth/register'
      | '/oauth/token'
      | '/mcp/whoami'
      | '/mcp/public'
      | '/mcp',
    body?: unknown,
    access?: string,
  ): Promise<T> {
    const headers = new Headers({ Accept: 'application/json, text/event-stream' })
    if (path === '/mcp/whoami') headers.set('Accept', 'application/json')
    if (path.startsWith('/api/studio/')) headers.set('X-ThingWeave-Studio', '1')
    if (testOptOut) for (const name of ['X-ThingWeave-Test-Opt-Out', 'DNT', 'Sec-GPC']) headers.set(name, '1')
    if (access && path !== '/mcp/public') headers.set('Authorization', 'Bearer ' + access)
    const form = body instanceof URLSearchParams
    if (body) headers.set('Content-Type', form ? 'application/x-www-form-urlencoded' : 'application/json')
    let response: Response
    try {
      response = await transport(origin + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: form ? body : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
    } catch {
      throw new Failure(503)
    }
    const data = await response.json().catch(() => null)
    if (!response.ok || !data)
      throw new Failure(
        response.ok ? 502 : response.status,
        data?.error === 'invalid_grant' ? 'invalid_grant' : undefined,
      )
    return data
  }
  return send
}
export type Send = ReturnType<typeof createThingWeaveClient>
export function mcp(send: Send, authorize: <T>(request: (access: string) => Promise<T>) => Promise<T>) {
  return async function call<T>(name: string, args: object = {}, guest = false): Promise<T> {
    const request = {
      jsonrpc: '2.0',
      id: crypto.randomUUID(),
      method: 'tools/call',
      params: { name, arguments: args },
    }
    type Rpc = { result?: { structuredContent: T; isError?: boolean; content: { text: string }[] } }
    const { result } = guest
      ? await send<Rpc>('/mcp/public', request)
      : await authorize((access) => send<Rpc>('/mcp', request, access))
    if (result?.isError) {
      const info = JSON.parse(result.content[0].text)
      throw new Failure(
        Number(info.status) || 400,
        [
          'pilot_capacity_limit',
          'version_conflict',
          'connection_invalid',
          'connection_expired_during_read',
          'connection_revoked_rebind_blocked',
          'summary_write_forbidden',
        ].includes(info.code)
          ? info.code
          : undefined,
      )
    }
    if (!result?.structuredContent) throw new Failure(502)
    return result.structuredContent
  }
}
