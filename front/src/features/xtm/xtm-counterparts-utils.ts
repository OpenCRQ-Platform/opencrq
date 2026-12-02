/** Below the server's own cap on the keys of one `xtm.counterparts` call. */
const MAX_KEYS_PER_LOOKUP = 100;
/** The share of a GET URL one lookup may take, its keys URL-encoded as tRPC sends them. */
const MAX_ENCODED_KEYS_LENGTH = 2000;

const encodedLength = (key: string) => encodeURIComponent(`${JSON.stringify(key)},`).length;

/** Splits keys into lookups that each fit one GET URL, which the reverse proxy refuses past its limit. */
export const chunkCounterpartKeys = (keys: ReadonlyArray<string>): Array<Array<string>> => {
  const chunks: Array<Array<string>> = [];
  let current: Array<string> = [];
  let length = 0;
  for (const key of keys) {
    const keyLength = encodedLength(key);
    if (current.length > 0 && (current.length >= MAX_KEYS_PER_LOOKUP || length + keyLength > MAX_ENCODED_KEYS_LENGTH)) {
      chunks.push(current);
      current = [];
      length = 0;
    }
    current.push(key);
    length += keyLength;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
};

interface CounterpartLookupResult<TCounterpart, TProduct> {
  data?: { counterparts: Array<TCounterpart>, unavailable: Array<TProduct> },
  isError: boolean,
}

/**
 * The lookups of one key list read as one: `data` only once every lookup has answered, since a
 * reader picking the best counterpart would otherwise act on the first lookup back.
 */
export const combineCounterpartLookups = <TCounterpart, TProduct>(results: ReadonlyArray<CounterpartLookupResult<TCounterpart, TProduct>>) => {
  const answers = results.flatMap((result) => (result.data ? [result.data] : []));
  const isComplete = results.length > 0 && answers.length === results.length;
  return {
    data: isComplete
      ? { counterparts: answers.flatMap((answer) => answer.counterparts), unavailable: [...new Set(answers.flatMap((answer) => answer.unavailable))] }
      : undefined,
    isError: results.some((result) => result.isError),
  };
};
