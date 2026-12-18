/** A pushed source may send any text as its link: only a web address is rendered as one. */
export const sourceLinkOf = (link: string | null | undefined): string | null => {
  if (!link) {
    return null;
  }
  try {
    const { protocol } = new URL(link);
    return protocol === 'http:' || protocol === 'https:' ? link : null;
  } catch {
    return null;
  }
};
