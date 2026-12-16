import { create } from 'content-disposition';

const DEFAULT_DOWNLOAD_NAME = 'download';

// A name stored before upload sanitisation may hold a lone surrogate, which cannot be encoded.
export const attachmentContentDisposition = (name: string): string =>
  create(name.toWellFormed() || DEFAULT_DOWNLOAD_NAME);
