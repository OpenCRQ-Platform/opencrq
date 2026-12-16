const MAX_FILE_NAME_LENGTH = 255;
const MAX_KEPT_EXTENSION_LENGTH = 16;
const DEFAULT_FILE_NAME = 'upload';

// Bidi overrides are format characters, not control ones: left in, they reorder the name shown.
const withoutControlCharacters = (name: string): string => name.replaceAll(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, '').trim();

/**
 * Whether the name ends in one of `acceptedExtensions` (with their dot). Asked of the
 * whole name: a cut one may end inside its extension, or in an inner one.
 */
export const hasAcceptedExtension = (name: string, acceptedExtensions: ReadonlyArray<string>): boolean => {
  const lowerName = withoutControlCharacters(name).toLowerCase();
  return acceptedExtensions.some((extension) => lowerName.endsWith(extension.toLowerCase()));
};

/**
 * Cuts by code point so a surrogate pair is never split, which would leave a lone surrogate
 * that cannot be encoded, and keeps a short extension, so a cut name keeps the one it was accepted on.
 */
export const sanitizeUploadFileName = (name: string): string => {
  const codePoints = Array.from(withoutControlCharacters(name));
  if (codePoints.length === 0) {
    return DEFAULT_FILE_NAME;
  }
  if (codePoints.length <= MAX_FILE_NAME_LENGTH) {
    return codePoints.join('');
  }
  const dot = codePoints.lastIndexOf('.');
  const extension = dot > 0 && codePoints.length - dot <= MAX_KEPT_EXTENSION_LENGTH ? codePoints.slice(dot) : [];
  return [...codePoints.slice(0, MAX_FILE_NAME_LENGTH - extension.length), ...extension].join('');
};
