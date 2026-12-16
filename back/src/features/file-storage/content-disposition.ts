const DEFAULT_DOWNLOAD_NAME = 'download';

// RFC 5987 `attr-char`: what encodeURIComponent leaves alone, minus the characters it keeps but
// the grammar does not allow.
const encodeRfc5987 = (value: string): string =>
  encodeURIComponent(value).replaceAll(/['()*!]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * RFC 6266 attachment header: an ASCII `filename` for clients that ignore `filename*`, and the
 * real name in `filename*`. Node refuses a header value outside Latin-1 or holding a control
 * character, so the name is never written to the header as is.
 */
export const attachmentContentDisposition = (name: string): string => {
  // A name stored before upload sanitisation may hold a lone surrogate, which encodeURIComponent rejects.
  const wellFormed = name.toWellFormed();
  const fallback = wellFormed.replaceAll(/[^\x20-\x7E]|["\\]/gu, '_').trim() || DEFAULT_DOWNLOAD_NAME;
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(wellFormed || DEFAULT_DOWNLOAD_NAME)}`;
};
