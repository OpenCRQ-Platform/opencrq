import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSignOut, isSignedOut, rememberSignOut, signOutCollection } from './sign-out-collection';

const STORAGE_KEY = 'app:sign-out';

describe('sign-out memory', () => {
  beforeEach(async () => {
    await signOutCollection.preload();
    forgetSignOut();
  });

  it('should remember a sign-out in the storage every tab reads, until it is forgotten', () => {
    expect(isSignedOut()).toBe(false);

    rememberSignOut();
    rememberSignOut();
    expect(isSignedOut()).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('signed-out');

    forgetSignOut();
    expect(isSignedOut()).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY) ?? '').not.toContain('signed-out');
  });
});
