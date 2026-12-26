/**
 * Security & Input Validation Utilities for REVERIE
 * Handles strict file upload validation (extension + magic byte headers + size limits),
 * filename path-traversal sanitization, XML/text escaping, and safe data-URL verification.
 */

export const MAX_BOOK_FILE_SIZE_BYTES = 150 * 1024 * 1024; // 150 MB per book
export const MAX_BATCH_UPLOAD_FILES = 25;
export const MAX_NOTE_LENGTH = 10000;
export const MAX_TITLE_LENGTH = 240;
export const MAX_AUTHOR_LENGTH = 160;

/**
 * Escapes characters unsafe in XML/SVG markup.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips path-traversal sequences, null bytes, and control characters from a filename.
 */
export function sanitizeFileName(rawName: string): string {
  const baseName = rawName
    .replace(/\0/g, '')
    .replace(/^.*[/\\]/, '') // drop directory segments
    .replace(/\.\.+/g, '.')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim();

  return baseName || 'untitled_book';
}

/**
 * Normalizes and clamps user-entered text while removing dangerous control characters.
 */
export function sanitizeText(value: unknown, maxLength: number = 2000): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates that a cover URL uses a safe image scheme (`data:image/*`, `blob:`, or local asset path).
 */
export function sanitizeCoverUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (
    /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);(utf8,|base64,)/i.test(trimmed) ||
    trimmed.startsWith('blob:') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return trimmed;
  }
  return undefined;
}

export interface BookFileValidationResult {
  valid: boolean;
  format?: 'pdf' | 'epub';
  safeFileName: string;
  reason?: string;
}

/**
 * Verifies extension, file size bounds, non-empty payload, and magic-byte header signature
 * by inspecting only the leading 2048 bytes of the file.
 */
export async function validateBookFileForImport(file: File): Promise<BookFileValidationResult> {
  const safeFileName = sanitizeFileName(file.name);
  const lower = safeFileName.toLowerCase();
  const isPdf = lower.endsWith('.pdf');
  const isEpub = lower.endsWith('.epub');

  if (!isPdf && !isEpub) {
    return {
      valid: false,
      safeFileName,
      reason: `"${safeFileName}" is not a supported .pdf or .epub file.`,
    };
  }

  if (file.size < 32) {
    return {
      valid: false,
      safeFileName,
      reason: `"${safeFileName}" is empty or corrupted.`,
    };
  }

  if (file.size > MAX_BOOK_FILE_SIZE_BYTES) {
    return {
      valid: false,
      safeFileName,
      reason: `"${safeFileName}" exceeds the 150 MB browser storage limit.`,
    };
  }

  try {
    const headerSlice = await file.slice(0, Math.min(file.size, 2048)).arrayBuffer();
    const bytes = new Uint8Array(headerSlice);

    if (isPdf) {
      // Allow up to 1024 leading bytes (BOM/whitespace) before %PDF- signature
      let foundPdfMagic = false;
      const limit = Math.min(bytes.length - 5, 1024);
      for (let i = 0; i <= limit; i++) {
        if (
          bytes[i] === 0x25 && // %
          bytes[i + 1] === 0x50 && // P
          bytes[i + 2] === 0x44 && // D
          bytes[i + 3] === 0x46 && // F
          bytes[i + 4] === 0x2d // -
        ) {
          foundPdfMagic = true;
          break;
        }
      }
      if (!foundPdfMagic) {
        return {
          valid: false,
          safeFileName,
          reason: `"${safeFileName}" does not contain a valid PDF (%PDF-) header.`,
        };
      }
      return { valid: true, format: 'pdf', safeFileName };
    }

    // EPUB must be a ZIP container starting with PK\x03\x04 (or PK\x05\x06)
    const hasZipMagic =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));

    if (!hasZipMagic) {
      return {
        valid: false,
        safeFileName,
        reason: `"${safeFileName}" does not contain a valid EPUB ZIP container header.`,
      };
    }

    return { valid: true, format: 'epub', safeFileName };
  } catch {
    return {
      valid: false,
      safeFileName,
      reason: `Could not inspect file header for "${safeFileName}".`,
    };
  }
}
