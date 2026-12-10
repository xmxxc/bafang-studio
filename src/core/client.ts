export type CoreMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface CoreOptions {
  method?: CoreMethod;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  idempotencyKey?: string;
}

export interface StudioAccount {
  id: string;
  nickname?: string | null;
}

export class CoreError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(`${message}（${code}，状态 ${status}）`);
    this.name = 'CoreError';
  }
}

function checkedPath(path: string): string {
  if (!/^\/v1(?:\/[A-Za-z0-9_~.!$&'()*+,;=:@%-]+)*\/?$/.test(path)) {
    throw new CoreError(0, 'invalid_path', '接口路径无效');
  }
  try {
    const parts = path.split('/').map(decodeURIComponent);
    if (
      parts.some(
        (part) =>
          part === '.' ||
          part === '..' ||
          /[\\/?#]/.test(part) ||
          [...part].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
      )
    ) {
      throw new Error();
    }
  } catch {
    throw new CoreError(0, 'invalid_path', '接口路径无效');
  }
  return path;
}

function origin(): string {
  const configured = import.meta.env.VITE_CORE_ORIGIN as string | undefined;
  if (!configured) return '';
  try {
    const url = new URL(configured);
    if (
      (url.protocol !== 'https:' &&
        !(
          url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        )) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error();
    return url.origin;
  } catch {
    throw new CoreError(0, 'invalid_origin', '接口地址配置无效');
  }
}

export function mcpHref(): string {
  return `${origin() || window.location.origin}/mcp`;
}

export function coreHref(path: string): string {
  return `${origin()}${checkedPath(path)}`;
}

export async function core<T>(path: string, opts: CoreOptions = {}): Promise<T> {
  const url = coreHref(path);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(opts.query ?? {})) {
    if (value !== undefined) query.set(key, String(value));
  }
  const headers = new Headers();
  if (opts.body !== undefined) headers.set('Content-Type', 'application/json');
  if (opts.idempotencyKey !== undefined) headers.set('Idempotency-Key', opts.idempotencyKey);
  let response: Response;
  try {
    response = await fetch(`${url}${query.size ? `?${query}` : ''}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      redirect: 'error',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (error) {
    if (opts.signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
      throw error;
    throw new CoreError(0, 'network_error', '网络请求失败，请检查网络后重试');
  }
  if (!response.ok) {
    let code = 'http_error';
    try {
      const data: unknown = await response.json();
      if (typeof data === 'object' && data !== null && 'error' in data) {
        const detail = data.error;
        if (
          typeof detail === 'object' &&
          detail !== null &&
          'code' in detail &&
          typeof detail.code === 'string' &&
          /^[a-z0-9_]{1,80}$/.test(detail.code)
        )
          code = detail.code;
      }
    } catch {
      // 错误响应不是 JSON 时使用通用提示。
    }
    if (
      response.status === 401 &&
      !path.startsWith('/v1/auth/') &&
      !(path === '/v1/me' && (opts.method ?? 'GET') === 'GET')
    ) {
      window.dispatchEvent(new Event('core:unauthorized'));
    }
    const message = response.status === 401 ? '登录已失效，请重新登录' : '请求失败，请稍后重试';
    throw new CoreError(response.status, code, message);
  }
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch (error) {
    if (opts.signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
      throw error;
    throw new CoreError(response.status, 'invalid_response', '服务器返回的数据格式无效');
  }
}
