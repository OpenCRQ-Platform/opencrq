import type { FastifyInstance } from 'fastify';

const isApiPath = (url: string): boolean => {
  const queryStart = url.indexOf('?');
  const pathname = queryStart === -1 ? url : url.slice(0, queryStart);
  return pathname === '/trpc' || pathname.startsWith('/trpc/') || pathname.startsWith('/api/');
};

/**
 * Responses of /trpc and /api/* are not to be stored by a browser or a proxy. A route that sets
 * its own Cache-Control (map files, streams) keeps it.
 */
export const registerApiNoStore = (server: FastifyInstance): void => {
  server.addHook('onSend', (req, reply, _payload, done) => {
    if (isApiPath(req.url) && !reply.hasHeader('cache-control')) {
      reply.header('Cache-Control', 'no-store');
    }
    done();
  });
};
