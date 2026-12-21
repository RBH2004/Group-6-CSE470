import { describe, expect, it } from 'vitest';
import { detectFileType, EvidenceStorageService } from './evidence-storage.service.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const pdf = Buffer.from('%PDF-1.7 receipt');
const exe = Buffer.from('MZ fake program');

describe('C4 evidence validation', () => {
  it('detects real file types from their first bytes', () => {
    expect(detectFileType(png)).toBe('image/png');
    expect(detectFileType(jpeg)).toBe('image/jpeg');
    expect(detectFileType(pdf)).toBe('application/pdf');
    expect(detectFileType(exe)).toBeNull();
  });

  const storage = new EvidenceStorageService();
  const file = (buffer: Buffer, mimetype: string, size = buffer.length) => ({ originalname: 'proof', mimetype, size, buffer });

  it('accepts a matching image and requires at least one file', () => {
    expect(() => storage.validate([file(png, 'image/png')])).not.toThrow();
    expect(() => storage.validate([])).toThrow(/at least one/);
  });

  it('rejects a renamed program pretending to be an image', () => {
    expect(() => storage.validate([file(exe, 'image/png')])).toThrow(/JPEG, PNG/);
  });

  it('rejects files over 5 MB', () => {
    expect(() => storage.validate([file(png, 'image/png', 6 * 1024 * 1024)])).toThrow(/larger than/);
  });
});
