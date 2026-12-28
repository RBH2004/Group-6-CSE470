import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { businessRules } from '../common/rules.config.js';

/** The parts of a Multer file we use (keeps this service easy to test). */
export interface UploadedEvidenceFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/**
 * Looks at the first bytes of the file ("magic numbers") to learn its real type.
 * The browser-supplied MIME type can be faked; the file content cannot.
 */
export function detectFileType(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

/** Saves evidence files to disk (EVIDENCE_DIR, default ./uploads/evidence) after validating them. */
@Injectable()
export class EvidenceStorageService {
  private readonly directory = resolve(process.env.EVIDENCE_DIR ?? join('uploads', 'evidence'));

  /** Throws 400 with a clear message if any file is missing, too big or of the wrong type. */
  validate(files: UploadedEvidenceFile[]): void {
    if (files.length === 0) {
      throw new BadRequestException('Attach at least one photo or receipt as evidence.');
    }
    if (files.length > businessRules.maxEvidenceFiles) {
      throw new BadRequestException(`At most ${businessRules.maxEvidenceFiles} evidence files are allowed.`);
    }

    const allowed: readonly string[] = businessRules.allowedEvidenceMimeTypes;
    for (const file of files) {
      if (file.size > businessRules.maxEvidenceBytes) {
        throw new BadRequestException(`"${file.originalname}" is larger than ${businessRules.maxEvidenceBytes / 1024 / 1024} MB.`);
      }
      const realType = detectFileType(file.buffer);
      if (!realType || !allowed.includes(realType) || realType !== file.mimetype) {
        throw new BadRequestException(`"${file.originalname}" must be a JPEG, PNG, WEBP image or a PDF receipt.`);
      }
    }
  }

  /** Writes the file under a random name and returns that name. */
  async save(file: UploadedEvidenceFile): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const storedName = `${randomUUID()}${EXTENSION_BY_TYPE[file.mimetype] ?? ''}`;
    await writeFile(join(this.directory, storedName), file.buffer);
    return storedName;
  }

  async remove(storedName: string): Promise<void> {
    await unlink(this.pathOf(storedName)).catch(() => undefined);
  }

  pathOf(storedName: string): string {
    return join(this.directory, storedName);
  }
}
