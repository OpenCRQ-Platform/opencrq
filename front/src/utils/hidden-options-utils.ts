export type ShownChoice<T extends string> =
  | { kind: 'all' }
  | { kind: 'one', id: T }
  | { kind: 'several' };

/**
 * The ids an address hides, each mapped onto the option it names (compared by `key`) so a link
 * outliving an option or a spelling opens with it ignored. While `options` load the ids pass through.
 * `legacyChoice` is the one option an older address kept alone: it stands in, as every other option
 * hidden, while no id is hidden.
 */
export const resolveHidden = <T extends string>(
  hidden: ReadonlyArray<T>,
  legacyChoice: string | undefined,
  options: ReadonlyArray<T> | undefined,
  key: (id: string) => string = (id) => id,
): Array<T> => {
  if (options === undefined) {
    return [...hidden];
  }
  const byKey = new Map(options.map((option) => [key(option), option]));
  const known = [...new Set(hidden.flatMap((id) => byKey.get(key(id)) ?? []))];
  if (known.length > 0 || legacyChoice === undefined) {
    return known;
  }
  const kept = byKey.get(key(legacyChoice));
  return kept === undefined ? [] : options.filter((option) => option !== kept);
};

/** `options` in their own order, `id` flipped between hidden and shown. */
export const toggleHidden = <T extends string>(hidden: ReadonlyArray<T>, options: ReadonlyArray<T>, id: T): Array<T> =>
  options.filter((option) => (option === id) !== hidden.includes(option));

/** Every option but `chosen`, which is how a single pick is stored. */
export const hiddenExcept = <T extends string>(options: ReadonlyArray<T>, chosen: T): Array<T> =>
  options.filter((option) => option !== chosen);

export const shownChoice = <T extends string>(options: ReadonlyArray<T>, hidden: ReadonlyArray<T>): ShownChoice<T> => {
  const shown = options.filter((option) => !hidden.includes(option));
  if (shown.length === options.length) {
    return { kind: 'all' };
  }
  const [only] = shown;
  return shown.length === 1 && only !== undefined ? { kind: 'one', id: only } : { kind: 'several' };
};
