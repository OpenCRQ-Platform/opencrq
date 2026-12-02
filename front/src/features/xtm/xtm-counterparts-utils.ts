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
