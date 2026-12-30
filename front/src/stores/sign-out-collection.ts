import { createCollection, localStorageCollectionOptions } from '@tanstack/react-db';
import { z } from 'zod';

const signOutSchema = z.object({
  id: z.string(),
});

/**
 * Set from a sign-out until XTM One's session has ended too, or someone signs in again. Shared by
 * every tab of the browser: another tab, which notices the sign-out on its own, would otherwise go
 * through XTM One while its session still runs, and sign the person straight back in. Per browser,
 * not a user preference, so it has no tRPC side. Preloaded before the first render (`main.tsx`): an
 * idle collection answers `has()` with `false` whatever its storage holds.
 */
export const signOutCollection = createCollection(
  localStorageCollectionOptions({
    id: 'sign-out',
    storageKey: 'app:sign-out',
    getKey: (item) => item.id,
    schema: signOutSchema,
  }),
);

const SIGNED_OUT = 'signed-out';

export const isSignedOut = (): boolean => {
  try {
    return signOutCollection.has(SIGNED_OUT);
  } catch {
    return false;
  }
};

export const rememberSignOut = (): void => {
  try {
    if (!signOutCollection.has(SIGNED_OUT)) {
      signOutCollection.insert({ id: SIGNED_OUT });
    }
  } catch {
    // Storage blocked: nothing to remember it in.
  }
};

export const forgetSignOut = (): void => {
  try {
    if (signOutCollection.has(SIGNED_OUT)) {
      signOutCollection.delete(SIGNED_OUT);
    }
  } catch {
    // Nothing to forget.
  }
};
