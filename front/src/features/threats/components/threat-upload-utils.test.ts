import { describe, expect, it } from 'vitest';
import { isSupportedThreatUploadName, isUnsupportedFileTypeBody } from './threat-upload-utils';

describe('isSupportedThreatUploadName', () => {
  it('should accept a .json name whatever its case', () => {
    expect(isSupportedThreatUploadName('bundle.json')).toBe(true);
    expect(isSupportedThreatUploadName('BUNDLE.JSON')).toBe(true);
  });

  it('should refuse any other extension, or a name that only mentions .json', () => {
    expect(isSupportedThreatUploadName('notes.txt')).toBe(false);
    expect(isSupportedThreatUploadName('bundle.json.txt')).toBe(false);
    expect(isSupportedThreatUploadName('json')).toBe(false);
  });
});

describe('isUnsupportedFileTypeBody', () => {
  it('should recognise the reason the upload route answers with', () => {
    expect(isUnsupportedFileTypeBody({ error: 'Unsupported file type: expected .json', reason: 'UNSUPPORTED_FILE_TYPE' })).toBe(true);
  });

  it('should not recognise another answer', () => {
    expect(isUnsupportedFileTypeBody({ error: 'No file uploaded' })).toBe(false);
    expect(isUnsupportedFileTypeBody({ reason: 'OTHER' })).toBe(false);
    expect(isUnsupportedFileTypeBody(null)).toBe(false);
    expect(isUnsupportedFileTypeBody('UNSUPPORTED_FILE_TYPE')).toBe(false);
  });
});
