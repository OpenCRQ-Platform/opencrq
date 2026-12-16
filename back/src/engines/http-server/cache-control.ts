import type { FastifyInstance } from 'fastify';

const isApiPath = (url: string): boolean => {
  const pathname = url.split('?')[0];
  return pathname === '/trpc' || pathname.startsWith('/trpc/') || pathname === '/api' || pathname.startsWith('/api/');
};

/**
 * Responses of /trpc and /api/* are not to be stored by a browser or a proxy. A route that sets
 * its own Cache-Control keeps it, and the headers of a web Response are applied after this hook, so they win.
 */
export const registerApiNoStore = (server: FastifyInstance): void => {
  server.addHook('onSend', (req, reply, _payload, done) => {
    if (isApiPath(req.url) && !reply.hasHeader('cache-control')) {
      reply.header('Cache-Control', 'no-store');
    }
    done();
  });
};
