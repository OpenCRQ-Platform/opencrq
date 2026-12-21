/**
 * Environment variables whose empty string is a value of its own, in the lowercase form
 * nconf gives them.
 * An empty dataset URL turns the Default Threats connector off for every tenant.
 * An empty Postgres password is the password of a server that trusts its clients.
 */
export const EMPTY_STRING_ENV_KEYS: ReadonlySet<string> = new Set([
  'connectors__default_threats__dataset_url',
  'postgres__password',
]);

/**
 * The `transform` option of the nconf environment store.
 * An environment variable set to an empty string is dropped, so that it behaves like an absent one:
 * an optional value stays undefined and a default value applies.
 * The store calls it with the lowercase name of each variable.
 */
export const dropEmptyEnvValue = (entry: { key: string, value: string | undefined }) => {
  if (entry.value === '' && !EMPTY_STRING_ENV_KEYS.has(entry.key)) {
    return null;
  }
  return entry;
};

/** The options of the nconf environment store, shared by the loader and its tests. */
export const envStoreOptions = {
  separator: '__',
  lowerCase: true,
  parseValues: true,
  transform: dropEmptyEnvValue,
};
