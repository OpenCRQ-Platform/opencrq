import { EventEmitter } from 'node:events';
import type { Client } from 'pg';
import { Pool } from 'pg';

export interface FakeClientState {
  failBegin: boolean,
  statements: Array<string>,
}

export const HANG = Symbol('hang');

export const endsWithin = (pool: Pool, ms: number) => Promise.race([
  pool.end(),
  new Promise<symbol>((resolve) => setTimeout(() => resolve(HANG), ms)),
]);

// A real Pool over a stand-in for the socket-bound pg client, which is all a test needs the pool to lend.
export const fakePgPool = (state: FakeClientState) => {
  class FakeClient extends EventEmitter {
    connect(callback?: (error?: Error) => void) {
      if (callback) {
        callback();
        return undefined;
      }
      return Promise.resolve();
    }
    query(query: string | { text: string }) {
      const text = typeof query === 'string' ? query : query.text;
      state.statements.push(text);
      return text.startsWith('begin') && state.failBegin
        ? Promise.reject(new Error('Connection terminated'))
        : Promise.resolve({ rows: [], rowCount: 0, fields: [] });
    }
    end() {
      this.emit('end');
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  return new Pool({ Client: FakeClient as unknown as typeof Client });
};
