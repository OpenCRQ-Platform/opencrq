export const toggleFindingTag = (chosen: ReadonlyArray<string>, tag: string): Array<string> =>
  (chosen.includes(tag) ? chosen.filter((candidate) => candidate !== tag) : [...chosen, tag]);
