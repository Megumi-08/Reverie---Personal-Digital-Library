import * as pdfjsLib from 'pdfjs-dist';
import { Book } from '../types';
import {
  cleanBookMetadataFromFilename,
  getSafePdfDocument,
  isValidAuthorName,
  isValidBookTitle,
  isValidPdfBytes,
  isValidZipBytes,
  parseEPUB,
  scanPdfBinaryStructure,
  withTimeout,
} from './bookParser';
import { normalizeBookTitle } from './duplicateChecker';
import { sanitizeFileName, validateBookFileForImport } from './securityValidation';

export interface BookFileMatchResult {
  matches: boolean;
  confidence: 'high' | 'medium' | 'mismatch';
  reason?: string;
  detectedTitle?: string;
  detectedAuthor?: string;
  detectedPageCount?: number;
}

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'of',
  'for',
  'with',
  'by',
  'in',
  'on',
  'at',
  'to',
  'from',
  'as',
  'is',
  'are',
  'was',
  'into',
  'via',
  'pdf',
  'epub',
  'mobi',
  'ebook',
  'book',
  'volume',
  'vol',
  'edition',
  'ed',
  'com',
  'org',
  'net',
  'oceanofpdf',
  'zlib',
  'libgen',
  'pdfdrive',
  'zlibrary',
  'calibre',
]);

function splitCamelAndNoise(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\.(pdf|epub|mobi)$/i, '')
    .replace(/_?oceanofpdf\.com_?/gi, ' ')
    .replace(/\[?(z-lib\.org|libgen(\.\w+)?|zlibrary|pdfdrive(\.com)?|b-ok\.\w+|vdoc\.pub)\]?/gi, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .toLowerCase()
    .trim();
}

function extractTokens(raw: string, includeShortAll: boolean = false): string[] {
  const cleaned = splitCamelAndNoise(raw);
  if (!cleaned) return [];
  const all = cleaned.split(/\s+/).filter(Boolean);
  const filtered = all.filter((w) => !STOPWORDS.has(w) && (includeShortAll || w.length >= 2));
  if (filtered.length > 0) {
    return Array.from(new Set(filtered));
  }
  return Array.from(new Set(all.filter((w) => w.length >= 1)));
}

function tokensCompatible(expectedToken: string, candidateToken: string): boolean {
  if (expectedToken === candidateToken) return true;
  if (expectedToken.length >= 4 && candidateToken.length >= 4) {
    // Handles plural/inflection & minor suffix differences (e.g. idiot/idiots, habit/habits)
    if (candidateToken.startsWith(expectedToken) || expectedToken.startsWith(candidateToken)) {
      const minLen = Math.min(expectedToken.length, candidateToken.length);
      const maxLen = Math.max(expectedToken.length, candidateToken.length);
      if (minLen / maxLen >= 0.72) return true;
    }
  }
  return false;
}

function scoreTokenOverlap(expectedText: string, candidateText: string): number {
  const expTokens = extractTokens(expectedText);
  if (expTokens.length === 0) return 0;

  const candTokens = extractTokens(candidateText, true);
  const candNorm = normalizeBookTitle(candidateText);
  const expNorm = normalizeBookTitle(expectedText);

  // Full contiguous normalized title appears inside candidate text/filename
  if (expNorm.length >= 5 && candNorm.includes(expNorm)) {
    return 1;
  }

  let matched = 0;
  for (const et of expTokens) {
    if (candTokens.some((ct) => tokensCompatible(et, ct))) {
      matched += 1;
    } else if (et.length >= 5 && candNorm.includes(et)) {
      matched += 1;
    }
  }

  return matched / expTokens.length;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function authorMatchesText(expectedAuthor: string, candidateText: string): boolean {
  if (!isValidAuthorName(expectedAuthor) || !candidateText) return false;
  const authorTokens = extractTokens(expectedAuthor);
  if (authorTokens.length === 0) return false;

  const candTokens = extractTokens(candidateText, true);
  const candNorm = normalizeBookTitle(candidateText);
  const surname = authorTokens[authorTokens.length - 1];

  // Exact surname or multi-token match
  if (surname.length >= 4) {
    if (candTokens.some((ct) => ct === surname || (ct.length >= 5 && levenshteinDistance(ct, surname) <= 1))) {
      return true;
    }
    if (candNorm.includes(surname)) {
      return true;
    }
  }

  // Fallback for shorter author names (e.g. "Sun Tzu")
  const matchedCount = authorTokens.filter((at) =>
    candTokens.some((ct) => tokensCompatible(at, ct))
  ).length;
  return matchedCount >= Math.min(2, authorTokens.length) && matchedCount / authorTokens.length >= 0.5;
}

function parseFileSizeToBytes(fileSizeStr?: string): number | null {
  if (!fileSizeStr) return null;
  const match = fileSizeStr.trim().match(/^([\d.]+)\s*(B|KB|MB|GB)$/i);
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (isNaN(value) || value <= 0) return null;
  const unit = match[2].toUpperCase();
  const multiplier =
    unit === 'GB'
      ? 1024 * 1024 * 1024
      : unit === 'MB'
      ? 1024 * 1024
      : unit === 'KB'
      ? 1024
      : 1;
  return Math.round(value * multiplier);
}

/**
 * Inspects a user-selected file (filename, binary structure, internal PDF/EPUB metadata,
 * page count, and opening-page text) and verifies that it actually corresponds to `expectedBook`.
 */
export async function verifyFileMatchesBook(
  file: File,
  expectedBook: Book,
  preloadedBuffer?: ArrayBuffer
): Promise<BookFileMatchResult> {
  const safeName = sanitizeFileName(file.name);

  // 1. Validate format, file bounds, and header signature
  const formatCheck = await validateBookFileForImport(file);
  if (!formatCheck.valid || !formatCheck.format) {
    return {
      matches: false,
      confidence: 'mismatch',
      reason: formatCheck.reason || `"${safeName}" is not a valid PDF or EPUB file.`,
    };
  }

  if (formatCheck.format !== expectedBook.format) {
    const expLabel = expectedBook.format.toUpperCase();
    const gotLabel = formatCheck.format.toUpperCase();
    return {
      matches: false,
      confidence: 'mismatch',
      reason: `"${expectedBook.displayTitle}" expects a ${expLabel} file, but "${safeName}" is a ${gotLabel} document.`,
    };
  }

  let ab: ArrayBuffer;
  try {
    ab = preloadedBuffer || (await file.arrayBuffer());
  } catch {
    return {
      matches: false,
      confidence: 'mismatch',
      reason: `Could not read bytes from "${safeName}".`,
    };
  }

  const bytes = new Uint8Array(ab);
  const candFromName = cleanBookMetadataFromFilename(safeName);

  let internalTitle = '';
  let internalAuthor = '';
  let detectedPageCount = 0;
  let openingText = '';

  if (expectedBook.format === 'pdf') {
    if (!isValidPdfBytes(bytes)) {
      return {
        matches: false,
        confidence: 'mismatch',
        reason: `"${safeName}" is not a valid PDF document (%PDF- header missing).`,
      };
    }

    const struct = scanPdfBinaryStructure(bytes);
    if (struct.authoritativeCount > 0) {
      detectedPageCount = struct.authoritativeCount;
    }

    let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
    try {
      pdfDoc = await withTimeout(getSafePdfDocument(bytes), 5000, 'PDF verification timeout');
      if (pdfDoc.numPages > 0) {
        detectedPageCount = pdfDoc.numPages;
      }

      const meta = await pdfDoc.getMetadata().catch(() => null);
      const info = meta?.info as Record<string, unknown> | undefined;
      if (typeof info?.Title === 'string' && info.Title.trim().length > 1) {
        internalTitle = info.Title.trim();
      }
      if (typeof info?.Author === 'string' && info.Author.trim().length > 1) {
        internalAuthor = info.Author.trim();
      }

      // Extract text from opening pages (covers image-renamed files or blank Info metadata)
      const pagesToProbe = Math.min(pdfDoc.numPages || 0, 3);
      const snippets: string[] = [];
      for (let p = 1; p <= pagesToProbe; p++) {
        let pageProxy: pdfjsLib.PDFPageProxy | null = null;
        try {
          pageProxy = await pdfDoc.getPage(p);
          const tc = await pageProxy.getTextContent();
          const joined = tc.items
            .map((item: unknown) => {
              const maybe = item as { str?: string };
              return typeof maybe?.str === 'string' ? maybe.str : '';
            })
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (joined) snippets.push(joined);
        } catch {
          // Ignore single-page text probe failures
        } finally {
          try {
            pageProxy?.cleanup?.();
          } catch {
            // Ignore cleanup failure
          }
        }
      }
      openingText = snippets.join(' ').slice(0, 4500);
    } catch {
      // Fallback to structural count + filename if PDF.js probe times out
    } finally {
      if (pdfDoc) {
        try {
          await pdfDoc.cleanup(false);
          if (typeof (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy === 'function') {
            await (pdfDoc as unknown as { destroy: () => Promise<void> }).destroy();
          }
        } catch {
          // Ignore PDF cleanup failure
        }
      }
    }
  } else {
    // EPUB validation
    if (!isValidZipBytes(bytes)) {
      return {
        matches: false,
        confidence: 'mismatch',
        reason: `"${safeName}" does not contain a valid EPUB archive header.`,
      };
    }

    try {
      const epubData = await withTimeout(parseEPUB(ab), 5000, 'EPUB verification timeout');
      if (epubData.title) internalTitle = epubData.title;
      if (epubData.author) internalAuthor = epubData.author;
      if (epubData.pageCount) detectedPageCount = epubData.pageCount;
      openingText = epubData.chapters
        .slice(0, 2)
        .flatMap((c) => [c.title, ...c.paragraphs.slice(0, 8)])
        .join(' ')
        .slice(0, 4500);
    } catch {
      return {
        matches: false,
        confidence: 'mismatch',
        reason: `"${safeName}" appears damaged or is not a readable EPUB book.`,
      };
    }
  }

  const validInternalTitle = isValidBookTitle(internalTitle) ? internalTitle.trim() : '';
  const validInternalAuthor = isValidAuthorName(internalAuthor) ? internalAuthor.trim() : '';
  const detectedTitle = validInternalTitle || candFromName.title || safeName;
  const detectedAuthor =
    validInternalAuthor || (isValidAuthorName(candFromName.author) ? candFromName.author : undefined);

  // 2. Gather expected title & author variants
  const expFromOrigName = cleanBookMetadataFromFilename(expectedBook.originalFileName || '');
  const expectedTitleVariants = Array.from(
    new Set(
      [expectedBook.displayTitle, expFromOrigName.title]
        .map((t) => (t || '').trim())
        .filter((t) => t.length > 0 && isValidBookTitle(t))
    )
  );
  // Ensure at least raw displayTitle is present if title filter dropped a short custom title
  if (expectedTitleVariants.length === 0 && expectedBook.displayTitle?.trim()) {
    expectedTitleVariants.push(expectedBook.displayTitle.trim());
  }

  const expectedAuthor = isValidAuthorName(expectedBook.author)
    ? expectedBook.author.trim()
    : isValidAuthorName(expFromOrigName.author)
    ? expFromOrigName.author.trim()
    : '';

  const candFileNorm = normalizeBookTitle(safeName);
  const expFileNorm = normalizeBookTitle(expectedBook.originalFileName || '');
  const exactOriginalFileMatch = Boolean(candFileNorm && expFileNorm && candFileNorm === expFileNorm);

  // Score best title overlap across filename, internal metadata, and opening pages text
  const maxTitleOverlap = (targetText: string): number => {
    if (!targetText) return 0;
    let best = 0;
    for (const variant of expectedTitleVariants) {
      const score = scoreTokenOverlap(variant, targetText);
      if (score > best) best = score;
    }
    return best;
  };

  const titleInFilename = maxTitleOverlap(`${safeName} ${candFromName.title}`);
  const titleInInternalMeta = maxTitleOverlap(validInternalTitle);
  const titleInOpeningText = maxTitleOverlap(openingText);
  const bestTitleScore = Math.max(titleInFilename, titleInInternalMeta, titleInOpeningText);

  const authorInFilename = expectedAuthor ? authorMatchesText(expectedAuthor, safeName) : false;
  const authorInInternalMeta = expectedAuthor ? authorMatchesText(expectedAuthor, validInternalAuthor) : false;
  const authorInOpeningText = expectedAuthor ? authorMatchesText(expectedAuthor, openingText) : false;
  const anyAuthorMatch = authorInFilename || authorInInternalMeta || authorInOpeningText;

  // File size & page count consistency checks
  const expectedSizeBytes = parseFileSizeToBytes(expectedBook.fileSize);
  const sizeCompatible =
    expectedSizeBytes !== null &&
    file.size > 0 &&
    Math.abs(file.size - expectedSizeBytes) <= Math.max(120 * 1024, expectedSizeBytes * 0.25);

  const expPages = expectedBook.pageCount || 0;
  let severePageMismatch = false;
  if (expectedBook.format === 'pdf' && expPages > 0 && detectedPageCount > 0) {
    if (expPages >= 15 && detectedPageCount <= 3) {
      severePageMismatch = true;
    } else if (
      Math.abs(expPages - detectedPageCount) > Math.max(15, expPages * 0.4) &&
      !sizeCompatible
    ) {
      severePageMismatch = true;
    }
  }

  // Check if candidate's own internal title explicitly names a DIFFERENT book
  const internalTitleTokens = extractTokens(validInternalTitle);
  const explicitDifferentInternalTitle =
    Boolean(validInternalTitle) &&
    internalTitleTokens.length >= 2 &&
    titleInInternalMeta === 0 &&
    titleInOpeningText < 0.5 &&
    (!exactOriginalFileMatch || severePageMismatch);

  const buildMismatchReason = (): string => {
    const expectedSummary = expectedAuthor
      ? `"${expectedBook.displayTitle}" by ${expectedAuthor}`
      : `"${expectedBook.displayTitle}"`;
    const expPagesNote = expPages > 1 ? ` (${expPages} pages)` : '';
    const gotPagesNote = detectedPageCount > 0 ? ` (${detectedPageCount} ${detectedPageCount === 1 ? 'page' : 'pages'})` : '';
    const detectedLabel =
      detectedTitle && normalizeBookTitle(detectedTitle) !== normalizeBookTitle(safeName)
        ? `"${detectedTitle}" (${safeName}${gotPagesNote ? `, ${detectedPageCount}p` : ''})`
        : `"${safeName}"${gotPagesNote}`;

    return `This file does not match ${expectedSummary}${expPagesNote}. Selected ${detectedLabel} appears to be a different document.`;
  };

  // Reject explicit contradictions first
  if (explicitDifferentInternalTitle) {
    return {
      matches: false,
      confidence: 'mismatch',
      reason: buildMismatchReason(),
      detectedTitle,
      detectedAuthor,
      detectedPageCount: detectedPageCount || undefined,
    };
  }

  if (severePageMismatch && titleInOpeningText < 0.65 && !(exactOriginalFileMatch && sizeCompatible)) {
    return {
      matches: false,
      confidence: 'mismatch',
      reason: buildMismatchReason(),
      detectedTitle,
      detectedAuthor,
      detectedPageCount: detectedPageCount || undefined,
    };
  }

  // High confidence match: title matches cleanly in filename, internal metadata, or opening pages
  if (bestTitleScore >= 0.65) {
    return {
      matches: true,
      confidence: titleInFilename >= 0.65 || titleInInternalMeta >= 0.65 ? 'high' : 'medium',
      detectedTitle,
      detectedAuthor,
      detectedPageCount: detectedPageCount || undefined,
    };
  }

  // Exact original filename match with compatible pages or scanned-document fallback
  const isImageScannedPdf = openingText.trim().length < 40 && !validInternalTitle;
  if (exactOriginalFileMatch && (!severePageMismatch || sizeCompatible)) {
    if (anyAuthorMatch || bestTitleScore >= 0.5 || isImageScannedPdf || sizeCompatible) {
      return {
        matches: true,
        confidence: 'high',
        detectedTitle,
        detectedAuthor,
        detectedPageCount: detectedPageCount || undefined,
      };
    }
  }

  // Renamed scanned PDF fallback (no extractable text or title metadata, but identical page count + file size)
  if (
    isImageScannedPdf &&
    expPages >= 10 &&
    detectedPageCount === expPages &&
    sizeCompatible
  ) {
    return {
      matches: true,
      confidence: 'medium',
      detectedTitle,
      detectedAuthor,
      detectedPageCount,
    };
  }

  // Partial title + matching author + compatible page count (e.g. subtitle omitted in filename)
  if (bestTitleScore >= 0.45 && anyAuthorMatch && !severePageMismatch) {
    return {
      matches: true,
      confidence: 'medium',
      detectedTitle,
      detectedAuthor,
      detectedPageCount: detectedPageCount || undefined,
    };
  }

  return {
    matches: false,
    confidence: 'mismatch',
    reason: buildMismatchReason(),
    detectedTitle,
    detectedAuthor,
    detectedPageCount: detectedPageCount || undefined,
  };
}
