import { describe, expect, it } from 'vitest';
import { isLostConnection } from './lost-connection';

const terminated = () => Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });

describe('a database connection lost under the process', () => {
  it('is a connection the server terminated, directly or behind the query error that wraps it', () => {
    expect(isLostConnection(terminated())).toBe(true);
    expect(isLostConnection(new Error('Failed query: select 1', { cause: terminated() }))).toBe(true);
  });

  it('is a connection that dropped, and a statement sent on it afterwards', () => {
    expect(isLostConnection(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isLostConnection(new Error('Failed query: commit', { cause: new Error('Client has encountered a connection error and is not queryable') }))).toBe(true);
  });

  it('is not a database that cannot be reached, nor a connection this process ended', () => {
    expect(isLostConnection(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }))).toBe(false);
    expect(isLostConnection(new Error('Connection terminated'))).toBe(false);
    expect(isLostConnection(Object.assign(new Error('the database system is starting up'), { code: '57P03' }))).toBe(false);
    expect(isLostConnection('Connection terminated unexpectedly')).toBe(false);
  });
});
