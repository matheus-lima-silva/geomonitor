import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../serviceFactory', () => ({ getAuthToken: vi.fn(async () => 'TOKEN') }));

import { fetchWithHateoas, resolveLink, resourceId } from '../apiClient';

describe('resolveLink', () => {
  const resource = {
    id: 'RPH-1',
    _links: { restore: { href: 'http://interno:8080/api/x/RPH-1/restore', method: 'POST' } },
  };

  it('usa o link anunciado e reescreve protocolo, host e porta para a base preferida', () => {
    expect(resolveLink(resource, 'restore', 'nao-usado', 'GET', 'https://geo.exemplo/api'))
      .toEqual({ href: 'https://geo.exemplo/api/x/RPH-1/restore', method: 'POST' });
  });

  it('sem base preferida devolve o href como veio', () => {
    expect(resolveLink(resource, 'restore', 'nao-usado').href).toBe('http://interno:8080/api/x/RPH-1/restore');
  });

  it('cai no fallback quando o recurso e um id, nao tem _links ou nao tem o rel', () => {
    const fallback = { href: 'https://geo.exemplo/api/x/RPH-1/trash', method: 'POST' };
    expect(resolveLink('RPH-1', 'trash', fallback.href, 'POST')).toEqual(fallback);
    expect(resolveLink({ id: 'RPH-1' }, 'trash', fallback.href, 'POST')).toEqual(fallback);
    expect(resolveLink(resource, 'trash', fallback.href, 'POST')).toEqual(fallback);
    expect(resolveLink(null, 'trash', fallback.href, 'POST')).toEqual(fallback);
  });

  it('link sem method assume o metodo do fallback', () => {
    expect(resolveLink({ _links: { self: { href: 'https://h/api/a' } } }, 'self', 'x', 'GET').method).toBe('GET');
  });
});

describe('resourceId', () => {
  it('aceita o recurso ou o proprio id', () => {
    expect(resourceId({ id: 'P1' })).toBe('P1');
    expect(resourceId('P1')).toBe('P1');
    expect(resourceId(null)).toBeNull();
  });
});

describe('fetchWithHateoas', () => {
  afterEach(() => {
    delete globalThis.fetch;
  });

  it('reescreve o href para a base preferida sem vazar a porta do backend interno', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success' }) }));
    await fetchWithHateoas({ href: 'http://interno:8080/api/rules', method: 'GET' }, null, 'https://geo.exemplo/api');
    expect(globalThis.fetch.mock.calls[0][0]).toBe('https://geo.exemplo/api/rules');
    expect(globalThis.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer TOKEN');
  });
});
