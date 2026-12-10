import { afterEach, describe, expect, it, vi } from 'vitest';
import { core, coreHref, CoreError } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('core', () => {
  it('发送 Cookie、JSON、查询参数与幂等键并读取响应', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: '1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    expect(
      await core('/v1/positions', {
        method: 'POST',
        body: { name: '测试' },
        query: { page: 2, active: false },
        signal,
        idempotencyKey: 'key-1',
      }),
    ).toEqual({ id: '1' });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/v1/positions?page=2&active=false');
    expect(options).toMatchObject({
      method: 'POST',
      credentials: 'include',
      redirect: 'error',
      signal,
      body: '{"name":"测试"}',
    });
    expect(options.headers.get('Idempotency-Key')).toBe('key-1');
    expect(options.headers.get('Content-Type')).toBe('application/json');
  });

  it('处理空响应和安全的中文错误', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: 'validation_error', message: 'secret' } }), {
            status: 400,
          }),
        ),
    );
    expect(await core('/v1/me')).toBeUndefined();
    const error = await core('/v1/me').catch((value: unknown) => value);
    expect(error).toBeInstanceOf(CoreError);
    expect(error).toMatchObject({ status: 400, code: 'validation_error' });
    expect(error.message).toContain('请求失败');
    expect(error.message).not.toContain('secret');
  });

  it('受保护请求 401 通知会话失效，初始用户查询不会循环通知', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const listener = vi.fn();
    window.addEventListener('core:unauthorized', listener);
    await expect(core('/v1/me')).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
    await expect(core('/v1/positions')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener('core:unauthorized', listener);
  });

  it('拒绝越界路径并验证外部地址', () => {
    for (const path of [
      'https://evil.test/v1/a',
      '//evil.test/v1/a',
      '/v1/../secret',
      '/v1/%2e%2e/secret',
      '/v1/%2f%2fevil',
      '/v1/a?token=x',
      '/v1/%zz',
    ]) {
      expect(() => coreHref(path)).toThrow(CoreError);
    }
    vi.stubEnv('VITE_CORE_ORIGIN', 'https://test.example');
    expect(coreHref('/v1/me')).toBe('https://test.example/v1/me');
    vi.stubEnv('VITE_CORE_ORIGIN', 'https://user:secret@test.example/path');
    expect(() => coreHref('/v1/me')).toThrow(CoreError);
  });

  it('保留取消错误并统一网络错误', async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = new DOMException('已取消', 'AbortError');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValueOnce(aborted).mockRejectedValueOnce(new TypeError('failed')),
    );
    await expect(core('/v1/me', { signal: controller.signal })).rejects.toBe(aborted);
    await expect(core('/v1/me')).rejects.toMatchObject({ status: 0, code: 'network_error' });
  });
});
