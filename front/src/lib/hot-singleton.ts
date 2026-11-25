/**
 * Creates the value once per page and hands every later copy of the calling module the same one,
 * when `hot` is that module's `import.meta.hot`. Vite keys `hot.data` by module path, so it outlives
 * a re-evaluation of the module under a new `?t=` address. Without `hot` (a build, a test), it
 * creates the value every time.
 */
export const hotSingleton = <T>(hot: { data: Partial<Record<string, T>> } | undefined, key: string, create: () => T): T => {
  const existing = hot?.data[key];
  if (existing !== undefined) {
    return existing;
  }
  const created = create();
  if (hot !== undefined) {
    hot.data[key] = created;
  }
  return created;
};
