import type { FastifyInstance } from 'fastify';
import { fastify } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerApiNoStore } from './cache-control';

let server: FastifyInstance;

beforeAll(async () => {
  server = fastify();
  registerApiNoStore(server);
  server.get('/trpc/getMe', () => ({ ok: true }));
  server.get('/api/things', () => ({ ok: true }));
  server.get('/api/maps/world', (_req, reply) => {
    reply.header('Cache-Control', 'private, max-age=86400');
    return { ok: true };
  });
  server.get('/robots.txt', (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=86400');
    return 'x';
  });
  server.get('/api', () => ({ ok: true }));
  server.get('/trpc/stream', () => new Response('x', { headers: { 'Cache-Control': 'no-cache, no-transform' } }));
  server.get('/assets/app.js', () => 'x');
  server.get('/apiary', () => 'x');
  await server.ready();
});

afterAll(async () => {
  await server.close();
});

const cacheControl = async (url: string) => (await server.inject({ method: 'GET', url })).headers['cache-control'];

describe('registerApiNoStore', () => {
  it('marks a tRPC response as not to be stored', async () => {
    expect(await cacheControl('/trpc/getMe')).toBe('no-store');
  });

  it('marks an API response as not to be stored', async () => {
    expect(await cacheControl('/api/things')).toBe('no-store');
  });

  it('marks a response whose URL carries a query string', async () => {
    expect(await cacheControl('/trpc/getMe?input=%7B%7D')).toBe('no-store');
    expect(await cacheControl('/api/things?page=2')).toBe('no-store');
  });

  it('marks a bare /api like a bare /trpc', async () => {
    expect(await cacheControl('/api')).toBe('no-store');
  });

  it('lets the headers of a web Response win, as a subscription stream relies on', async () => {
    expect(await cacheControl('/trpc/stream')).toBe('no-cache, no-transform');
  });

  it('keeps the value an API route sets itself', async () => {
    expect(await cacheControl('/api/maps/world')).toBe('private, max-age=86400');
  });

  it('leaves a path outside /trpc and /api alone', async () => {
    expect(await cacheControl('/robots.txt')).toBe('public, max-age=86400');
    expect(await cacheControl('/assets/app.js')).toBeUndefined();
    expect(await cacheControl('/apiary')).toBeUndefined();
  });
});
