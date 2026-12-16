const THREAT_UPLOAD_EXTENSION = '.json';

const UNSUPPORTED_FILE_TYPE_REASON = 'UNSUPPORTED_FILE_TYPE';

export const isSupportedThreatUploadName = (fileName: string): boolean =>
  fileName.toLowerCase().endsWith(THREAT_UPLOAD_EXTENSION);

export const isUnsupportedFileTypeBody = (body: unknown): boolean =>
  typeof body === 'object' && body !== null && 'reason' in body && body.reason === UNSUPPORTED_FILE_TYPE_REASON;
