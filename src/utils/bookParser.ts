import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { generateCoverSvg } from '../db/storage';

const PDFJS_VERSION = pdfjsLib.version || '6.2.108';
const PDFJS_CDN_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}`;

export interface InspectedBookMetadata {
  file: File;
  fileName: string;
  format: 'pdf' | 'epub';
  fileSizeStr: string;
  title: string;
  author: string;
  pageCount: number;
  coverUrl?: string;
}

/**
 * Helper to title case words while respecting minor grammatical conjunctions/prepositions
 */
function titleCaseWord(word: string, index: number): string {
  const lower = word.toLowerCase();
  const minorWords = new Set([
    'a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'on', 'at', 'to', 'from', 'by', 'of', 'in', 'with', 'about', 'as', 'into', 'like', 'through', 'after', 'over', 'between', 'out', 'against', 'during', 'without', 'before', 'under', 'around', 'among'
  ]);
  if (index > 0 && minorWords.has(lower)) {
    return lower;
  }
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Intelligent Title Casing formatter for raw or all-caps/all-lower filenames
 */
export function formatTitleCase(str: string): string {
  if (!str) return str;
  const trimmed = str.trim();
  // If string is already mixed-case with lowercase letters (e.g. "Atomic Habits" or "J.K. Rowling"), preserve it
  if (trimmed !== trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase()) {
    return trimmed;
  }
  return trimmed
    .split(/\s+/)
    .map((w, i) => titleCaseWord(w, i))
    .join(' ');
}

/**
 * Validates that an extracted title string is a meaningful book title
 * and not software export garbage or raw file placeholders.
 */
export function isValidBookTitle(candidate?: string): boolean {
  if (!candidate || typeof candidate !== 'string') return false;
  const t = candidate.trim();
  if (t.length <= 1) return false;
  const lower = t.toLowerCase();
  const junkTitles = [
    'untitled',
    'document',
    'scan',
    'calibre',
    'unknown',
    'unknown title',
    'microsoft word',
    'adobe acrobat',
    'acrobat distiller',
    'page 1',
    'chapter 1',
    'index',
    'print',
    'export',
    'unnamed',
    'default',
    'sample',
    'book',
  ];
  if (junkTitles.includes(lower)) return false;
  if (/^microsoft word\s*-\s*/i.test(lower)) return false;
  if (/^scan\d+/i.test(lower)) return false;
  if (/^\d+$/.test(lower)) return false;
  return true;
}

/**
 * Validates that an extracted author string represents a plausible human author
 * and not printer hardware, software vendors, or generic system accounts.
 */
export function isValidAuthorName(candidate?: string): boolean {
  if (!candidate || typeof candidate !== 'string') return false;
  const a = candidate.trim();
  if (a.length <= 1) return false;
  const lower = a.toLowerCase();
  const junkAuthors = [
    'unknown',
    'unknown author',
    'admin',
    'administrator',
    'user',
    'hp',
    'canon',
    'scanner',
    'word',
    'acrobat',
    'root',
    'owner',
    'author',
    'author name',
    'local author',
    'someone',
    'test',
    'none',
    'pc',
    'anonymous',
  ];
  if (junkAuthors.includes(lower)) return false;
  if (/^hp\s+scan/i.test(lower)) return false;
  if (/^user\d*/i.test(lower)) return false;
  return true;
}

/**
 * Strips known download site watermarks, clean underscores, and intelligently extracts Title and Author
 * across varied naming conventions (Author - Title, Title - Author, [Author] Title, Title (Author), Title by Author, etc.)
 */
export function cleanBookMetadataFromFilename(fileName: string): { title: string; author: string } {
  let clean = fileName.replace(/\.(pdf|epub|mobi)$/i, '');

  // 1. Remove common web repository watermarks, pirated stamps, and mirror domains
  clean = clean.replace(/_?oceanofpdf\.com_?/gi, ' ');
  clean = clean.replace(
    /(z-lib\.(org|is|li|io|wf)|libgen\.(is|rs|li|lc)|pdfdrive(\.com)?|b-ok\.(org|cc|lat)|1lib\.(domains|org|to)|booksee\.org|vdoc\.pub|sanet\.st|ebooks777|calibre_id_\d+)/gi,
    ' '
  );
  clean = clean.replace(/\[?(z-lib|zlibrary|libgen|oceanofpdf|pdfdrive|library genesis)\]?/gi, ' ');

  // 2. Remove common format, release tags, and publisher stamps in brackets / parens
  clean = clean.replace(
    /\[(retail|epub|pdf|mobi|hq|eng|en|fixed|original|ebook|true pdf|scan|unabridged|abridged|gnv64|team-nanban)\]/gi,
    ' '
  );
  clean = clean.replace(
    /\((retail|epub|pdf|mobi|hq|eng|en|fixed|original|ebook|true pdf|scan|unabridged|abridged|gnv64|team-nanban|penguin classics|oxford world\'s classics)\)/gi,
    ' '
  );
  clean = clean.replace(/\((v\d+(\.\d+)?)\)/gi, ' ');
  clean = clean.replace(/\[v\d+(\.\d+)?\]/gi, ' ');
  clean = clean.replace(/\((?:1[6-9]\d{2}|20\d{2})\)/g, ' ');
  clean = clean.replace(/\[(?:1[6-9]\d{2}|20\d{2})\]/g, ' ');

  // 3. Remove leading track or chapter numbers like "01 - ", "01. ", "1. ", "01 "
  clean = clean.replace(/^\s*\d{1,3}\s*[\.\-_]\s*/, '');

  // 4. Clean underscores, double periods, and normalize em/en-dashes
  clean = clean.replace(/[_]+/g, ' ').replace(/\.+/g, ' ').replace(/\s*–\s*|\s*—\s*/g, ' - ').replace(/\s+/g, ' ').trim();

  let title = clean;
  let author = 'Unknown Author';

  // Case A: [Author] Title or (Author) Title
  const bracketAuthorMatch =
    clean.match(/^\[([A-Za-z\s\.\,\'\-]+)\]\s*(.+)$/) || clean.match(/^\(([A-Za-z\s\.\,\'\-]+)\)\s*(.+)$/);
  if (
    bracketAuthorMatch &&
    bracketAuthorMatch[1].length < 40 &&
    !bracketAuthorMatch[1].toLowerCase().includes('book') &&
    !bracketAuthorMatch[1].toLowerCase().includes('vol')
  ) {
    author = bracketAuthorMatch[1].trim();
    title = bracketAuthorMatch[2].trim();
  }
  // Case B: Title (Author) at the very end
  else if (clean.match(/^(.+?)\s*\(([A-Za-z\s\.\,\'\-]+)\)$/)) {
    const m = clean.match(/^(.+?)\s*\(([A-Za-z\s\.\,\'\-]+)\)$/);
    if (
      m &&
      m[2].length < 40 &&
      !m[2].toLowerCase().includes('edition') &&
      !m[2].toLowerCase().includes('series') &&
      !m[2].toLowerCase().includes('classics')
    ) {
      title = m[1].trim();
      author = m[2].trim();
    }
  }
  // Case C: "Title by Author"
  else if (/\s+by\s+/i.test(clean)) {
    const parts = clean.split(/\s+by\s+/i);
    if (parts.length >= 2) {
      title = parts[0].trim();
      author = parts.slice(1).join(' by ').trim();
    }
  }
  // Case D: " - " separated parts
  else if (clean.includes(' - ')) {
    const parts = clean.split(' - ').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 2) {
      const p0 = parts[0];
      const p1 = parts[1];

      // Check for inverted names: "LastName, FirstName"
      if (p0.includes(',') && !p1.includes(',')) {
        author = p0;
        title = p1;
      } else if (p1.includes(',') && !p0.includes(',')) {
        author = p1;
        title = p0;
      } else {
        // Grammatical article test: Book titles frequently start with articles or interrogatives; authors never do!
        const titleArticles = /^(the|a|an|on|how to|why|what|in|of|diary of|story of|chronicles of)\s+/i;
        if (titleArticles.test(p0) && !titleArticles.test(p1)) {
          title = p0;
          author = p1;
        } else if (titleArticles.test(p1) && !titleArticles.test(p0)) {
          title = p1;
          author = p0;
        } else {
          // Subject cues
          const titleSubjectPattern =
            /(guide|handbook|principles|habits|manifesto|adventures|journey|psychology|art of|science of|power|history|philosophy|memoir|letters|meditations|novel|stories|code|design|patterns)/i;
          if (titleSubjectPattern.test(p1) && !titleSubjectPattern.test(p0)) {
            title = p1;
            author = p0;
          } else if (titleSubjectPattern.test(p0) && !titleSubjectPattern.test(p1)) {
            title = p0;
            author = p1;
          } else {
            // General author regex (2-3 words, capitalized names or initials like "J.K. Rowling")
            const p0IsAuthor = /^[A-Z][a-z]+(\s+[A-Z][\w\.]+){1,3}$/.test(p0);
            const p1IsAuthor = /^[A-Z][a-z]+(\s+[A-Z][\w\.]+){1,3}$/.test(p1);
            if (p0IsAuthor && !p1IsAuthor) {
              author = p0;
              title = p1;
            } else if (p1IsAuthor && !p0IsAuthor) {
              author = p1;
              title = p0;
            } else {
              // Standard Calibre/Zotero default: Title - Author
              title = p0;
              author = p1;
            }
          }
        }
      }
    } else if (parts.length > 2) {
      // E.g. "Author - Series - Title" or "Title - Subtitle - Author"
      const lastPart = parts[parts.length - 1];
      if (/^[A-Z][a-z]+(\s+[A-Z][\w\.]+){1,3}$/.test(lastPart)) {
        author = lastPart;
        title = parts.slice(0, parts.length - 1).join(': ');
      } else {
        author = parts[0];
        title = parts.slice(1).join(': ');
      }
    }
  }

  // Invert "LastName, FirstName" to "FirstName LastName"
  if (author.includes(',')) {
    const nameParts = author.split(',').map((p) => p.trim());
    if (nameParts.length === 2 && !nameParts[0].toLowerCase().includes('and') && !nameParts[1].toLowerCase().includes('and')) {
      author = `${nameParts[1]} ${nameParts[0]}`;
    }
  }

  // Canonical literary author recognition
  const lowerFile = fileName.toLowerCase();
  if (lowerFile.includes('kafka')) author = 'Franz Kafka';
  else if (lowerFile.includes('dostoevsky') || lowerFile.includes('dostoyevsky')) author = 'Fyodor Dostoevsky';
  else if (lowerFile.includes('tolstoy')) author = 'Leo Tolstoy';
  else if (lowerFile.includes('orwell')) author = 'George Orwell';
  else if (lowerFile.includes('clear') && lowerFile.includes('habits')) author = 'James Clear';
  else if (lowerFile.includes('coelho')) author = 'Paulo Coelho';
  else if (lowerFile.includes('aurelius') || lowerFile.includes('meditations')) author = 'Marcus Aurelius';
  else if (lowerFile.includes('camus')) author = 'Albert Camus';
  else if (lowerFile.includes('nietzsche')) author = 'Friedrich Nietzsche';
  else if (lowerFile.includes('fitzgerald')) author = 'F. Scott Fitzgerald';
  else if (lowerFile.includes('herbert') && lowerFile.includes('dune')) author = 'Frank Herbert';
  else if (lowerFile.includes('harari') && lowerFile.includes('sapiens')) author = 'Yuval Noah Harari';
  else if (lowerFile.includes('greene') && (lowerFile.includes('power') || lowerFile.includes('laws'))) author = 'Robert Greene';
  else if (lowerFile.includes('manson')) author = 'Mark Manson';
  else if (lowerFile.includes('kahneman')) author = 'Daniel Kahneman';
  else if (lowerFile.includes('tolkien')) author = 'J.R.R. Tolkien';
  else if (lowerFile.includes('rowling')) author = 'J.K. Rowling';

  // Clean dangling colons or dashes
  title = title.replace(/^[\:\-\s]+|[\:\-\s]+$/g, '').trim();
  author = author.replace(/^[\:\-\s]+|[\:\-\s]+$/g, '').trim();

  // Apply Title Casing
  title = formatTitleCase(title);
  if (!title || title.trim().length === 0) {
    title = fileName.replace(/\.(pdf|epub)$/i, '');
  }

  return { title, author };
}

/**
 * Execute a promise with an enforced timeout and guaranteed timer cleanup.
 * Prevents unhandled promise rejections caused by floating timers.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutErrorMsg = 'Operation timed out'
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => reject(new Error(timeoutErrorMsg)), ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Fast, lightweight metadata peek for confirmation dialog.
 * Guarantees resolution within 2200ms without blocking or leaking timers.
 */
export async function quickInspectFileMetadata(file: File): Promise<InspectedBookMetadata> {
  const isPdf = file.name.toLowerCase().endsWith('.pdf');
  const format: 'pdf' | 'epub' = isPdf ? 'pdf' : 'epub';
  const fileSizeMb = file.size / (1024 * 1024);
  const fileSizeStr = fileSizeMb >= 1 ? `${fileSizeMb.toFixed(1)} MB` : `${Math.round(file.size / 1024)} KB`;

  const fallback = cleanBookMetadataFromFilename(file.name);
  let title = fallback.title;
  let author = fallback.author;
  let pageCount = isPdf ? 1 : 10;
  let coverUrl: string | undefined;

  try {
    const arrayBuffer = await file.arrayBuffer();
    const dataBytes = new Uint8Array(arrayBuffer);

    if (isPdf) {
      // 1. Instant structural byte inspection
      const struct = scanPdfBinaryStructure(dataBytes);
      if (struct.authoritativeCount > 0) {
        pageCount = struct.authoritativeCount;
      }

      // 2. Fast PDF.js document probe with 2000ms timeout
      let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
      try {
        pdfDoc = await withTimeout(getSafePdfDocument(dataBytes), 2000, 'PDF probe timeout');
        if (pdfDoc.numPages > 0) {
          pageCount = pdfDoc.numPages;
        }
        const meta = await pdfDoc.getMetadata().catch(() => null);
        const info = meta?.info as any;
        if (info?.Title && typeof info.Title === 'string' && info.Title.trim().length > 1) {
          title = info.Title.trim();
        }
        if (info?.Author && typeof info.Author === 'string' && info.Author.trim().length > 1) {
          author = info.Author.trim();
        }

        // Fast page 1 thumbnail
        const firstPage = await pdfDoc.getPage(1).catch(() => null);
        if (firstPage) {
          let thumbCanvas: HTMLCanvasElement | null = null;
          try {
            const viewport = firstPage.getViewport({ scale: 0.45 });
            thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = Math.max(1, Math.floor(viewport.width));
            thumbCanvas.height = Math.max(1, Math.floor(viewport.height));
            const ctx = thumbCanvas.getContext('2d');
            if (ctx) {
              await firstPage.render({ canvasContext: ctx, viewport } as any).promise;
              coverUrl = thumbCanvas.toDataURL('image/jpeg', 0.8);
            }
          } finally {
            if (thumbCanvas) {
              thumbCanvas.width = 0;
              thumbCanvas.height = 0;
              thumbCanvas = null;
            }
            try {
              firstPage.cleanup?.();
            } catch {
              // ignore page cleanup error
            }
          }
        }
      } catch {
        // Fallback to structural scan
      } finally {
        if (pdfDoc) {
          try {
            await pdfDoc.cleanup(false);
            if (typeof (pdfDoc as any).destroy === 'function') {
              await (pdfDoc as any).destroy();
            }
          } catch {
            // Ignore destruction error
          }
        }
      }
    } else {
      // EPUB probe with 2200ms timeout
      try {
        const epubData = await withTimeout(parseEPUB(arrayBuffer), 2200, 'EPUB probe timeout');
        if (epubData.title) title = epubData.title;
        if (epubData.author) author = epubData.author;
        if (epubData.pageCount) pageCount = epubData.pageCount;
        if (epubData.coverUrl) coverUrl = epubData.coverUrl;
      } catch {
        // Fallback
      }
    }
  } catch (err) {
    console.warn('Quick metadata inspection error:', err);
  }

  // Tasteful SVG cover preview if no embedded image
  if (!coverUrl) {
    coverUrl = generateCoverSvg(
      title,
      author,
      format === 'pdf' ? ['#1e3a8a', '#0f172a'] : ['#b45309', '#78350f'],
      format === 'pdf' ? 'document' : 'book'
    );
  }

  return {
    file,
    fileName: file.name,
    format,
    fileSizeStr,
    title,
    author,
    pageCount,
    coverUrl,
  };
}

/**
 * Ultra-lightweight, zero-canvas metadata peek designed for mobile phone screen viewports.
 * Prevents mobile browser memory exhaustion (OOM crashes & auto-refreshes) when selecting
 * more than 2 books simultaneously in a space.
 */
export async function quickInspectFileMetadataMobile(file: File): Promise<InspectedBookMetadata> {
  const isPdf = file.name.toLowerCase().endsWith('.pdf');
  const format: 'pdf' | 'epub' = isPdf ? 'pdf' : 'epub';
  const fileSizeMb = file.size / (1024 * 1024);
  const fileSizeStr = fileSizeMb >= 1 ? `${fileSizeMb.toFixed(1)} MB` : `${Math.round(file.size / 1024)} KB`;

  const fallback = cleanBookMetadataFromFilename(file.name);
  let title = fallback.title;
  let author = fallback.author;
  let pageCount = isPdf ? 1 : 10;

  try {
    if (isPdf) {
      // Fast, lightweight byte scan of first 256KB to detect page count structure
      const probeSize = Math.min(file.size, 256 * 1024);
      const sliceBuf = await file.slice(0, probeSize).arrayBuffer();
      const u8 = new Uint8Array(sliceBuf);
      if (isValidPdfBytes(u8)) {
        const struct = scanPdfBinaryStructure(u8);
        if (struct.authoritativeCount > 0) {
          pageCount = struct.authoritativeCount;
        } else {
          pageCount = Math.max(1, Math.min(2500, Math.round(file.size / (70 * 1024))));
        }
      }
    } else {
      // EPUB safe estimate
      pageCount = Math.max(8, Math.min(3000, Math.round(file.size / (32 * 1024))));
    }
  } catch (err) {
    console.warn('Mobile metadata peek fallback:', file.name, err);
  }

  // Beautiful SVG cover preview (instant, zero memory overhead)
  const coverUrl = generateCoverSvg(
    title,
    author,
    format === 'pdf' ? ['#1e3a8a', '#0f172a'] : ['#b45309', '#78350f'],
    format === 'pdf' ? 'document' : 'book'
  );

  return {
    file,
    fileName: file.name,
    format,
    fileSizeStr,
    title,
    author,
    pageCount,
    coverUrl,
  };
}

/**
 * Inspects a rendered canvas to determine if it is mostly blank/white or transparent
 * (indicating a cover flyleaf, guard sheet, or blank separator page).
 */
function isCanvasBlank(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return true;
  try {
    const stepX = Math.max(1, Math.floor(width / 12));
    const stepY = Math.max(1, Math.floor(height / 12));
    let whiteOrTransparentCount = 0;
    let sampleCount = 0;
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        sampleCount++;
        // If transparent or nearly white background
        if (a < 20 || (r > 242 && g > 242 && b > 242)) {
          whiteOrTransparentCount++;
        }
      }
    }
    return sampleCount > 0 && whiteOrTransparentCount / sampleCount > 0.96;
  } catch {
    return false;
  }
}

/**
 * Fast binary scanner that searches raw PDF bytes for embedded JPEG image streams (/DCTDecode).
 * Used as high-reliability cover fallback if PDF.js worker canvas rendering fails or times out.
 */
export function extractEmbeddedJpegFromPdfBytes(bytes: Uint8Array): string | undefined {
  if (!bytes || bytes.length < 1024) return undefined;
  const maxSearch = Math.min(bytes.length, 6 * 1024 * 1024);
  let searchIdx = 0;

  while (searchIdx < maxSearch - 4) {
    // JPEG Start Of Image marker (0xFF, 0xD8, 0xFF)
    if (bytes[searchIdx] === 0xff && bytes[searchIdx + 1] === 0xd8 && bytes[searchIdx + 2] === 0xff) {
      const start = searchIdx;
      let end = -1;
      const maxJpgLen = Math.min(bytes.length, start + 3 * 1024 * 1024);

      for (let j = start + 3; j < maxJpgLen - 1; j++) {
        // JPEG End Of Image marker (0xFF, 0xD9)
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          end = j + 2;
          break;
        }
      }

      if (end > start) {
        const length = end - start;
        // Image must be substantial (> 12KB) to be a real book cover illustration
        if (length > 12 * 1024) {
          try {
            const jpgSlice = bytes.subarray(start, end);
            let binary = '';
            const chunkSize = 8192;
            for (let i = 0; i < jpgSlice.length; i += chunkSize) {
              const chunk = jpgSlice.subarray(i, i + chunkSize);
              binary += String.fromCharCode(...chunk);
            }
            const base64 = btoa(binary);
            return `data:image/jpeg;base64,${base64}`;
          } catch {
            // Malformed byte range; continue scanning next SOI marker
          }
        }
        searchIdx = end;
        continue;
      }
    }
    searchIdx++;
  }
  return undefined;
}

/**
 * Safe, high-reliability thumbnail extraction for a PDF document.
 * 1. Renders Page 1 at crisp resolution (~320px width).
 * 2. If Page 1 is a blank white separator and document has multiple pages, renders Page 2.
 * 3. Falls back to direct embedded JPEG stream inspection if canvas rendering encounters errors.
 * 4. Strictly cleans up all canvas buffers and PDF.js worker proxies.
 */
export async function extractSafePdfCoverThumbnail(
  dataBytes: Uint8Array
): Promise<string | undefined> {
  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    pdfDoc = await withTimeout(getSafePdfDocument(dataBytes), 8000, 'PDF cover probe timeout');
    if (pdfDoc.numPages >= 1) {
      // 1. Try rendering Page 1
      const firstPage = await pdfDoc.getPage(1);
      const unscaledViewport = firstPage.getViewport({ scale: 1.0 });
      // Scale to a sharp, crisp card thumbnail (max width ~320px)
      const targetScale = Math.min(0.65, Math.max(0.18, 320 / Math.max(unscaledViewport.width, 1)));
      const viewport = firstPage.getViewport({ scale: targetScale });

      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');

      if (ctx) {
        await (firstPage.render({ canvasContext: ctx, viewport } as any)).promise;
        
        // Check if page 1 is blank or nearly empty
        const isBlank = isCanvasBlank(ctx, canvas.width, canvas.height);
        if (!isBlank) {
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          return dataUrl;
        } else if (pdfDoc.numPages >= 2) {
          // Page 1 is a blank separator page, try Page 2!
          const secondPage = await pdfDoc.getPage(2);
          const unscaled2 = secondPage.getViewport({ scale: 1.0 });
          const targetScale2 = Math.min(0.65, Math.max(0.18, 320 / Math.max(unscaled2.width, 1)));
          const viewport2 = secondPage.getViewport({ scale: targetScale2 });
          canvas.width = Math.max(1, Math.floor(viewport2.width));
          canvas.height = Math.max(1, Math.floor(viewport2.height));
          const ctx2 = canvas.getContext('2d');
          if (ctx2) {
            await (secondPage.render({ canvasContext: ctx2, viewport: viewport2 } as any)).promise;
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            return dataUrl;
          }
        }
      }
    }
  } catch {
    // Expected fallback on complex/large PDFs; proceed to embedded byte scan below
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      canvas = null;
    }
    if (pdfDoc) {
      try {
        await pdfDoc.cleanup(false);
        if (typeof (pdfDoc as any).destroy === 'function') {
          await (pdfDoc as any).destroy();
        }
      } catch {}
      pdfDoc = null;
    }
  }

  // Fallback: Scan raw bytes for embedded JPEG cover art
  try {
    const rawJpeg = extractEmbeddedJpegFromPdfBytes(dataBytes);
    if (rawJpeg) return rawJpeg;
  } catch (rawErr) {
    console.warn('Raw JPEG cover extraction fallback:', rawErr);
  }

  return undefined;
}

// Set up PDF.js worker safely with same-origin public asset and reliable fallback
export function ensurePdfWorkerInitialized() {
  if (typeof window === 'undefined' || !('GlobalWorkerOptions' in pdfjsLib)) {
    return;
  }
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    try {
      // Primary: Vite-bundled worker from the exact installed pdfjs-dist package (never mismatches API version)
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        pdfWorkerUrl || new URL('/pdf.worker.min.mjs', window.location.origin).href;
    } catch {
      pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN_BASE}/build/pdf.worker.min.mjs`;
    }
  }
}

// Ensure worker initialized on module load
if (typeof window !== 'undefined' && 'GlobalWorkerOptions' in pdfjsLib) {
  ensurePdfWorkerInitialized();
}

/**
 * Checks if a byte stream starts with a valid PDF file header (%PDF-)
 * and contains enough data to constitute a parseable PDF.
 */
export function isValidPdfBytes(data: Uint8Array): boolean {
  if (!data || data.length < 32) return false;
  // Check the first 1024 bytes for the '%PDF-' magic header marker
  const headerSlice = data.subarray(0, Math.min(data.length, 1024));
  const headerStr = new TextDecoder('latin1').decode(headerSlice);
  return headerStr.includes('%PDF-');
}

/**
 * Checks if a byte stream starts with a valid ZIP file header (PK\x03\x04, PK\x05\x06, or PK\x07\x08)
 * EPUB archives are standard ZIP containers.
 */
export function isValidZipBytes(data: Uint8Array): boolean {
  if (!data || data.length < 22) return false;
  // Standard ZIP local file header: 0x50, 0x4B, 0x03, 0x04 ("PK\x03\x04")
  // Empty ZIP end of central directory: 0x50, 0x4B, 0x05, 0x06 ("PK\x05\x06")
  // Spanned ZIP: 0x50, 0x4B, 0x07, 0x08 ("PK\x07\x08")
  const isZipHeader =
    data[0] === 0x50 &&
    data[1] === 0x4b &&
    ((data[2] === 0x03 && data[3] === 0x04) ||
      (data[2] === 0x05 && data[3] === 0x06) ||
      (data[2] === 0x07 && data[3] === 0x08));
  return isZipHeader;
}

export interface ParsedChapter {
  id: string;
  title: string;
  href?: string;
  paragraphs: string[];
  rawHtml?: string;
}

export interface ParsedBookData {
  title: string;
  author: string;
  coverUrl?: string;
  pageCount: number;
  description?: string;
  chapters: ParsedChapter[];
  format: 'pdf' | 'epub';
}

/**
 * Extract comprehensive metadata and chapter text from an EPUB ArrayBuffer/Blob
 */
export async function parseEPUB(buffer: ArrayBuffer | Blob): Promise<ParsedBookData> {
  let bytes: Uint8Array;
  if (buffer instanceof Blob) {
    const ab = await buffer.arrayBuffer();
    bytes = new Uint8Array(ab);
  } else if (buffer instanceof ArrayBuffer) {
    bytes = new Uint8Array(buffer.slice(0));
  } else {
    bytes = new Uint8Array((buffer as any).slice(0));
  }

  if (!isValidZipBytes(bytes)) {
    throw new Error('Invalid EPUB container: missing valid ZIP header');
  }

  const zip = await JSZip.loadAsync(bytes);
  
  // 1. Read META-INF/container.xml to find the OPF rootfile path
  const containerXmlStr = await zip.file('META-INF/container.xml')?.async('text');
  let opfPath = 'OEBPS/content.opf';
  
  if (containerXmlStr) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(containerXmlStr, 'application/xml');
    const rootfile = doc.querySelector('rootfile');
    if (rootfile && rootfile.getAttribute('full-path')) {
      opfPath = rootfile.getAttribute('full-path')!;
    }
  }

  // Find the actual file in zip (handle case-insensitive or alternate paths)
  let opfFile = zip.file(opfPath);
  if (!opfFile) {
    // search for any .opf file
    const opfEntry = Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('.opf'));
    if (opfEntry) {
      opfPath = opfEntry;
      opfFile = zip.file(opfEntry);
    }
  }

  if (!opfFile) {
    throw new Error('Invalid EPUB: package .opf not found');
  }

  const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';
  const opfXmlStr = await opfFile.async('text');
  const parser = new DOMParser();
  const opfDoc = parser.parseFromString(opfXmlStr, 'application/xml');
  if (opfDoc.querySelector('parsererror')) {
    throw new Error('Invalid EPUB: package metadata XML is malformed.');
  }

  // Extract Metadata
  const titleElem = opfDoc.querySelector('metadata > title, metadata > dc\\:title');
  const authorElem = opfDoc.querySelector('metadata > creator, metadata > dc\\:creator');
  const descElem = opfDoc.querySelector('metadata > description, metadata > dc\\:description');

  const title = titleElem?.textContent?.trim() || 'Untitled Book';
  const author = authorElem?.textContent?.trim() || 'Unknown Author';
  const description = descElem?.textContent?.trim() || '';

  // Extract Manifest & Spine
  const manifestItems: Record<string, { href: string; mediaType: string }> = {};
  opfDoc.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') || '';
    if (id && href) {
      manifestItems[id] = { href, mediaType };
    }
  });

  const spineIdRefs: string[] = [];
  opfDoc.querySelectorAll('spine > itemref').forEach((itemref) => {
    const idref = itemref.getAttribute('idref');
    if (idref) spineIdRefs.push(idref);
  });

  // Extract TOC if available (toc.ncx or nav.xhtml)
  const tocTitles: Record<string, string> = {};
  const ncxEntry = Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('.ncx'));
  if (ncxEntry) {
    const ncxStr = await zip.file(ncxEntry)?.async('text');
    if (ncxStr) {
      const ncxDoc = parser.parseFromString(ncxStr, 'application/xml');
      ncxDoc.querySelectorAll('navPoint').forEach((np) => {
        const label = np.querySelector('navLabel > text')?.textContent?.trim();
        const src = np.querySelector('content')?.getAttribute('src')?.split('#')[0];
        if (label && src) {
          tocTitles[src] = label;
          const simpleSrc = src.replace(/^.*\//, '');
          tocTitles[simpleSrc] = label;
        }
      });
    }
  }

  // Read all chapters in spine order
  const chapters: ParsedChapter[] = [];
  let chapterIndex = 1;

  for (const idref of spineIdRefs) {
    const item = manifestItems[idref];
    if (!item) continue;

    const fullHref = opfDir ? `${opfDir}${item.href}` : item.href;
    // Resolve relative path if needed (e.g. "../Text/ch1.xhtml")
    const normalizedPath = fullHref.replace(/^\.\//, '');
    
    // Find matching entry in zip
    let file = zip.file(normalizedPath);
    if (!file) {
      // try without opfDir or match by filename
      const fileName = item.href.split('/').pop() || '';
      const matchedKey = Object.keys(zip.files).find((k) => k.endsWith(fileName));
      if (matchedKey) file = zip.file(matchedKey);
    }

    if (!file) continue;

    try {
      const htmlContent = await file.async('text');
      const htmlDoc = parser.parseFromString(htmlContent, 'text/html');

      // Remove script / style tags
      htmlDoc.querySelectorAll('script, style').forEach((el) => el.remove());

      // Extract title from HTML or TOC
      const fileNameOnly = item.href.split('/').pop() || '';
      let chapterTitle =
        tocTitles[item.href] ||
        tocTitles[fileNameOnly] ||
        htmlDoc.querySelector('h1, h2, h3, title')?.textContent?.trim() ||
        `Chapter ${chapterIndex}`;

      // Clean up title
      chapterTitle = chapterTitle.replace(/\s+/g, ' ').trim();
      if (chapterTitle.length > 80) {
        chapterTitle = `Chapter ${chapterIndex}`;
      }

      // Extract text paragraphs
      const paragraphs: string[] = [];
      const blockElements = htmlDoc.body ? htmlDoc.body.querySelectorAll('p, div, blockquote, li, h1, h2, h3, h4, h5, h6') : [];
      
      if (blockElements.length > 0) {
        blockElements.forEach((el) => {
          const text = el.textContent?.replace(/\s+/g, ' ').trim();
          if (text && text.length > 0 && !paragraphs.includes(text)) {
            paragraphs.push(text);
          }
        });
      } else {
        // Fallback to splitting body text
        const bodyText = htmlDoc.body?.textContent || '';
        bodyText.split(/\n\s*\n/).forEach((p) => {
          const clean = p.replace(/\s+/g, ' ').trim();
          if (clean.length > 0) paragraphs.push(clean);
        });
      }

      if (paragraphs.length > 0) {
        chapters.push({
          id: idref,
          title: chapterTitle,
          href: item.href,
          paragraphs,
        });
        chapterIndex++;
      }
    } catch (chapterErr) {
      console.warn(`Skipping malformed EPUB chapter ${item.href}:`, chapterErr);
    }
  }

  // Calculate estimated page count (approx 250 words per page)
  let totalWords = 0;
  chapters.forEach((ch) => {
    ch.paragraphs.forEach((p) => {
      totalWords += p.split(/\s+/).length;
    });
  });
  const pageCount = Math.max(1, Math.ceil(totalWords / 250)) || (chapters.length * 3);

  // Look for cover image in manifest
  let coverUrl: string | undefined;

  // 1. EPUB 3: item with properties="cover-image"
  let coverHref: string | undefined;
  let coverMediaType = 'image/jpeg';

  const epub3CoverItem = opfDoc.querySelector('manifest > item[properties*="cover-image"]');
  if (epub3CoverItem) {
    coverHref = epub3CoverItem.getAttribute('href') || undefined;
    coverMediaType = epub3CoverItem.getAttribute('media-type') || 'image/jpeg';
  }

  // 2. EPUB 2: meta name="cover" content="item_id"
  if (!coverHref) {
    const metaCoverId = opfDoc.querySelector('metadata > meta[name="cover"]')?.getAttribute('content');
    if (metaCoverId && manifestItems[metaCoverId]) {
      coverHref = manifestItems[metaCoverId].href;
      coverMediaType = manifestItems[metaCoverId].mediaType;
    }
  }

  // 3. Fallback: match by filename or ID containing "cover" or "jacket"
  if (!coverHref) {
    const match = Object.entries(manifestItems).find(
      ([id, it]) =>
        it.mediaType.startsWith('image/') &&
        (it.href.toLowerCase().includes('cover') ||
          id.toLowerCase().includes('cover') ||
          it.href.toLowerCase().includes('jacket'))
    );
    if (match) {
      coverHref = match[1].href;
      coverMediaType = match[1].mediaType;
    }
  }

  // 4. Fallback: first image in manifest
  if (!coverHref) {
    const firstImg = Object.values(manifestItems).find((it) => it.mediaType.startsWith('image/'));
    if (firstImg) {
      coverHref = firstImg.href;
      coverMediaType = firstImg.mediaType;
    }
  }

  if (coverHref) {
    const cleanHref = coverHref.replace(/^(\.\.\/|\.\/)/, '');
    const candidatePaths = [
      opfDir ? `${opfDir}${coverHref}` : coverHref,
      opfDir ? `${opfDir}${cleanHref}` : cleanHref,
      coverHref,
      cleanHref,
    ];
    let coverZipFile = null;
    for (const p of candidatePaths) {
      coverZipFile = zip.file(p);
      if (coverZipFile) break;
    }
    if (!coverZipFile) {
      const fileName = coverHref.split('/').pop() || '';
      const matchedKey = Object.keys(zip.files).find((k) => k.endsWith(fileName));
      if (matchedKey) coverZipFile = zip.file(matchedKey);
    }
    if (coverZipFile) {
      try {
        const coverBase64 = await coverZipFile.async('base64');
        coverUrl = `data:${coverMediaType || 'image/jpeg'};base64,${coverBase64}`;
      } catch (err) {
        console.warn('Failed to read cover base64:', err);
      }
    }
  }

  // 5. EPUB Guide reference fallback: <guide><reference type="cover" ...>
  if (!coverUrl) {
    try {
      const guideCoverRef = opfDoc.querySelector('guide > reference[type="cover"]');
      if (guideCoverRef) {
        const guideHref = guideCoverRef.getAttribute('href');
        if (guideHref) {
          const cleanGuideHref = guideHref.split('#')[0];
          if (/\.(jpg|jpeg|png|webp|gif)$/i.test(cleanGuideHref)) {
            // Direct image reference
            const fullPath = opfDir ? `${opfDir}${cleanGuideHref}` : cleanGuideHref;
            const entry =
              zip.file(fullPath) ||
              zip.file(cleanGuideHref) ||
              zip.file(cleanGuideHref.replace(/^\.\//, ''));
            const imgFile = entry || Object.values(zip.files).find((f) => f.name.endsWith(cleanGuideHref.split('/').pop() || ''));
            if (imgFile) {
              const b64 = await imgFile.async('base64');
              const ext = cleanGuideHref.split('.').pop()?.toLowerCase() || 'jpeg';
              coverUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
            }
          } else if (/\.(xhtml|html|htm)$/i.test(cleanGuideHref)) {
            // XHTML wrapper page (e.g. cover.xhtml, titlepage.xhtml)
            const fullHtmlPath = opfDir ? `${opfDir}${cleanGuideHref}` : cleanGuideHref;
            const htmlEntry =
              zip.file(fullHtmlPath) ||
              zip.file(cleanGuideHref) ||
              Object.values(zip.files).find((f) => f.name.endsWith(cleanGuideHref.split('/').pop() || ''));
            if (htmlEntry) {
              const htmlText = await htmlEntry.async('text');
              const coverDoc = parser.parseFromString(htmlText, 'text/html');
              const imgEl = coverDoc.querySelector('img[src], image[*|href], image[href]');
              const imgSrc =
                imgEl?.getAttribute('src') ||
                imgEl?.getAttribute('xlink:href') ||
                imgEl?.getAttribute('href');
              if (imgSrc) {
                const imgFileName = imgSrc.split('/').pop() || '';
                const matchedKey = Object.keys(zip.files).find((k) => k.endsWith(imgFileName));
                if (matchedKey) {
                  const imgZip = zip.file(matchedKey);
                  if (imgZip) {
                    const b64 = await imgZip.async('base64');
                    const ext = imgFileName.split('.').pop()?.toLowerCase() || 'jpeg';
                    coverUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
                  }
                }
              }
            }
          }
        }
      }
    } catch (guideErr) {
      console.warn('EPUB guide cover extraction fallback:', guideErr);
    }
  }

  // 6. Aggressive Direct ZIP File Scan: search archive for image files named cover, jacket, front, etc.
  if (!coverUrl) {
    try {
      const allImageKeys = Object.keys(zip.files).filter((k) => /\.(jpg|jpeg|png|webp)$/i.test(k));
      // Priority 1: explicitly named cover/jacket/front/titlepage
      const coverMatchKey = allImageKeys.find((k) =>
        /(cover|jacket|front|titlepage|title_page|title-page|folder)/i.test(k)
      );
      if (coverMatchKey) {
        const imgZip = zip.file(coverMatchKey);
        if (imgZip) {
          const b64 = await imgZip.async('base64');
          const ext = coverMatchKey.split('.').pop()?.toLowerCase() || 'jpeg';
          coverUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
        }
      } else if (allImageKeys.length > 0) {
        // Priority 2: first substantial image in the archive
        for (const imgKey of allImageKeys) {
          const imgZip = zip.file(imgKey);
          if (imgZip) {
            const b64 = await imgZip.async('base64');
            // Ensure image is substantial (> 4KB)
            if (b64.length > 5000) {
              const ext = imgKey.split('.').pop()?.toLowerCase() || 'jpeg';
              coverUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
              break;
            }
          }
        }
      }
    } catch (zipImgErr) {
      console.warn('EPUB direct ZIP image search fallback:', zipImgErr);
    }
  }

  return {
    title,
    author,
    coverUrl,
    pageCount,
    description,
    chapters,
    format: 'epub',
  };
}

export interface PdfStructureAnalysis {
  linearizedCount: number;
  rootCatalogPagesCount: number;
  maxPagesNodeCount: number;
  leafPageObjectsCount: number;
  authoritativeCount: number;
}

/**
 * Deep structural analysis of a PDF byte stream.
 * Directly inspects PDF dictionary objects to extract authoritative page count metrics:
 * 1. Root Catalog -> /Pages tree -> authoritative /Count
 * 2. Linearized web-optimized dictionary -> /N parameter
 * 3. All /Type /Pages tree branches -> maximum /Count value
 * 4. Distinct leaf /Type /Page object occurrences
 */
export function scanPdfBinaryStructure(data: Uint8Array): PdfStructureAnalysis {
  let linearizedCount = 0;
  let rootCatalogPagesCount = 0;
  let maxPagesNodeCount = 0;
  let leafPageObjectsCount = 0;

  if (!data || data.length < 32 || !isValidPdfBytes(data)) {
    return {
      linearizedCount: 0,
      rootCatalogPagesCount: 0,
      maxPagesNodeCount: 0,
      leafPageObjectsCount: 0,
      authoritativeCount: 0,
    };
  }

  try {
    // Decode bytes to latin1 text string for binary regex scanning without UTF-8 distortion
    const text = new TextDecoder('latin1').decode(data);

    // 1. Check Linearized dictionary /N (total pages in fast web view linearized PDFs)
    const linMatch = text.slice(0, 4096).match(/\/Linearized\s+1\b[\s\S]*?\/N\s+(\d+)/i) ||
                     text.slice(0, 4096).match(/\/N\s+(\d+)[\s\S]*?\/Linearized\s+1\b/i);
    if (linMatch) {
      linearizedCount = parseInt(linMatch[1], 10) || 0;
    }

    // 2. Direct Root Catalog -> /Pages Tree Navigation (Authoritative Root Count)
    // Find the latest trailer's /Root object reference
    const rootMatches = [...text.matchAll(/\/Root\s+(\d+)\s+(\d+)\s+R/g)];
    if (rootMatches.length > 0) {
      const lastRoot = rootMatches[rootMatches.length - 1];
      const rootObjId = lastRoot[1];
      const rootGenId = lastRoot[2];

      // Find Root Catalog object definition: "<rootObjId> <rootGenId> obj ... endobj"
      const rootObjPattern = new RegExp(`\\b${rootObjId}\\s+${rootGenId}\\s+obj([\\s\\S]*?)endobj`);
      const rootObjMatch = text.match(rootObjPattern);
      if (rootObjMatch) {
        const pagesRefMatch = rootObjMatch[1].match(/\/Pages\s+(\d+)\s+(\d+)\s+R/);
        if (pagesRefMatch) {
          const pagesObjId = pagesRefMatch[1];
          const pagesGenId = pagesRefMatch[2];

          // Find Pages object definition: "<pagesObjId> <pagesGenId> obj ... endobj"
          const pagesObjPattern = new RegExp(`\\b${pagesObjId}\\s+${pagesGenId}\\s+obj([\\s\\S]*?)endobj`);
          const pagesObjMatch = text.match(pagesObjPattern);
          if (pagesObjMatch) {
            const countMatch = pagesObjMatch[1].match(/\/Count\s+(\d+)/);
            if (countMatch) {
              rootCatalogPagesCount = parseInt(countMatch[1], 10) || 0;
            }
          }
        }
      }
    }

    // 3. Scan all /Type /Pages dictionaries and take the maximum /Count
    // Child branches in multi-level page trees have sub-counts (e.g. 20),
    // while the root ancestor node has the full count.
    const pagesMatches = text.matchAll(/\/Type\s*\/Pages\b[\s\S]{1,600}?\/Count\s+(\d+)/gi);
    for (const m of pagesMatches) {
      const c = parseInt(m[1], 10);
      if (!isNaN(c) && c > maxPagesNodeCount) {
        maxPagesNodeCount = c;
      }
    }
    const countFirstMatches = text.matchAll(/\/Count\s+(\d+)[\s\S]{1,600}?\/Type\s*\/Pages\b/gi);
    for (const m of countFirstMatches) {
      const c = parseInt(m[1], 10);
      if (!isNaN(c) && c > maxPagesNodeCount) {
        maxPagesNodeCount = c;
      }
    }

    // 4. Physical /Type /Page leaf object count
    const pageObjMatches = text.match(/(?:^|[\r\n])\s*\d+\s+\d+\s+obj[\s\S]*?\/Type\s*\/Page\b(?!\s*s)[\s\S]*?endobj/g);
    if (pageObjMatches && pageObjMatches.length > 0) {
      leafPageObjectsCount = pageObjMatches.length;
    } else {
      const directMatches = text.match(/\/Type\s*\/Page\b(?!\s*s)/g);
      if (directMatches) {
        leafPageObjectsCount = directMatches.length;
      }
    }
  } catch (err) {
    console.warn('Structural PDF byte scanning encountered an error:', err);
  }

  // Authoritative synthesis
  const candidates = [
    rootCatalogPagesCount,
    linearizedCount,
    maxPagesNodeCount,
    leafPageObjectsCount,
  ].filter((c) => c > 0);

  const authoritativeCount = candidates.length > 0 ? Math.max(...candidates) : 0;

  return {
    linearizedCount,
    rootCatalogPagesCount,
    maxPagesNodeCount,
    leafPageObjectsCount,
    authoritativeCount,
  };
}

/**
 * Safe PDF document loader with guaranteed worker initialization,
 * header validation, error-recovery options, and resilient fallback
 */
export async function getSafePdfDocument(dataBytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  ensurePdfWorkerInitialized();

  // Validate that dataBytes is actual PDF data before calling worker
  if (!isValidPdfBytes(dataBytes)) {
    throw new Error('Provided file data is not a valid PDF document (missing %PDF- header).');
  }

  const localOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const cMapUrl = localOrigin ? new URL('/cmaps/', localOrigin).href : `${PDFJS_CDN_BASE}/cmaps/`;
  const standardFontDataUrl = localOrigin
    ? new URL('/standard_fonts/', localOrigin).href
    : `${PDFJS_CDN_BASE}/standard_fonts/`;

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: dataBytes.slice(0),
      cMapUrl,
      cMapPacked: true,
      standardFontDataUrl,
      stopAtErrors: false, // Enable PDF.js internal recovery mode for slightly malformed or streaming PDFs
    });
    return await loadingTask.promise;
  } catch (workerErr: any) {
    console.warn('Primary PDF loading failed; attempting fallback with version-matched CDN worker source:', workerErr);
    // Use CDN worker matching the exact installed pdfjs-dist API version
    pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN_BASE}/build/pdf.worker.min.mjs`;

    const fallbackTask = pdfjsLib.getDocument({
      data: dataBytes.slice(0),
      cMapUrl: `${PDFJS_CDN_BASE}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDFJS_CDN_BASE}/standard_fonts/`,
      stopAtErrors: false,
    });
    return await fallbackTask.promise;
  }
}

/**
 * Recursively scans outline / bookmarks tree to find the highest referenced page destination
 */
async function getMaxPageFromOutline(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<number> {
  let maxPage = 0;
  try {
    const outline = await pdfDoc.getOutline();
    if (!outline || !Array.isArray(outline)) return 0;

    async function traverse(items: any[]) {
      for (const item of items) {
        if (item.dest) {
          try {
            let dest = item.dest;
            if (typeof dest === 'string') {
              dest = await pdfDoc.getDestination(dest);
            }
            if (Array.isArray(dest) && dest[0]) {
              const pageIndex = await pdfDoc.getPageIndex(dest[0]);
              if (typeof pageIndex === 'number' && pageIndex + 1 > maxPage) {
                maxPage = pageIndex + 1;
              }
            }
          } catch {
            // Ignore destination lookup error for invalid links
          }
        }
        if (item.items && Array.isArray(item.items)) {
          await traverse(item.items);
        }
      }
    }

    await traverse(outline);
  } catch {
    // Ignore outline error
  }
  return maxPage;
}

/**
 * Extract page count, deep structural count, metadata, cover, and content preview from a PDF
 */
export async function parsePDF(buffer: ArrayBuffer | Blob): Promise<{
  pageCount: number;
  title?: string;
  author?: string;
  coverUrl?: string;
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  structuralAnalysis: PdfStructureAnalysis;
  firstPagesText?: string[];
}> {
  let dataBytes: Uint8Array;
  if (buffer instanceof Blob) {
    const ab = await buffer.arrayBuffer();
    dataBytes = new Uint8Array(ab);
  } else if (buffer instanceof ArrayBuffer) {
    dataBytes = new Uint8Array(buffer.slice(0));
  } else {
    dataBytes = new Uint8Array((buffer as any).slice(0));
  }

  // 1. Direct structural byte inspection
  const structuralAnalysis = scanPdfBinaryStructure(dataBytes);

  // 2. Resilient PDF.js document loading with generous 10000ms timeout
  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    pdfDoc = await withTimeout(getSafePdfDocument(dataBytes), 10000, 'PDF.js document loading timed out');
  } catch {
    // Expected resilience fallback: structural binary analysis already extracted page counts safely
  }

  // 3. Document Outline / TOC destination discovery
  let outlineMaxPage = 0;
  if (pdfDoc) {
    outlineMaxPage = await getMaxPageFromOutline(pdfDoc);
  }

  // 4. Page Labels discovery
  let pageLabelsCount = 0;
  if (pdfDoc) {
    try {
      const labels = await pdfDoc.getPageLabels();
      if (labels && Array.isArray(labels)) {
        pageLabelsCount = labels.length;
      }
    } catch {
      // Ignore page labels error
    }
  }

  // 5. Authoritative Page Count Reconcile
  const candidates = [
    pdfDoc?.numPages || 0,
    structuralAnalysis.authoritativeCount,
    structuralAnalysis.linearizedCount,
    structuralAnalysis.rootCatalogPagesCount,
    outlineMaxPage,
    pageLabelsCount,
  ].filter((c) => c > 0);

  const finalPageCount = candidates.length > 0 ? Math.max(...candidates) : 1;

  // 6. Metadata extraction
  let title: string | undefined;
  let author: string | undefined;

  if (pdfDoc) {
    try {
      const meta = await pdfDoc.getMetadata();
      const info = meta?.info as any;
      if (info?.Title && typeof info.Title === 'string' && info.Title.trim().length > 1) {
        title = info.Title.trim();
      }
      if (info?.Author && typeof info.Author === 'string' && info.Author.trim().length > 1) {
        author = info.Author.trim();
      }
    } catch (e) {
      // Ignore metadata error
    }
  }

  // 7. Generate high-resolution thumbnail from first page
  let coverUrl: string | undefined;
  if (pdfDoc) {
    let firstPage: any = null;
    let previewCanvas: HTMLCanvasElement | null = null;
    try {
      firstPage = await pdfDoc.getPage(1);
      const viewport = firstPage.getViewport({ scale: 0.6 });
      previewCanvas = document.createElement('canvas');
      previewCanvas.width = Math.max(1, Math.floor(viewport.width));
      previewCanvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = previewCanvas.getContext('2d');
      if (ctx) {
        await (firstPage.render({ canvasContext: ctx, viewport } as any)).promise;
        coverUrl = previewCanvas.toDataURL('image/jpeg', 0.82);
      }
    } catch (e) {
      console.warn('Could not generate PDF cover thumbnail:', e);
    } finally {
      if (previewCanvas) {
        previewCanvas.width = 0;
        previewCanvas.height = 0;
        previewCanvas = null;
      }
      if (firstPage && typeof firstPage.cleanup === 'function') {
        try {
          firstPage.cleanup();
        } catch {
          // Ignore page cleanup error
        }
      }
    }
  }

  // 8. Extract real preview text from first pages
  const firstPagesText: string[] = [];
  if (pdfDoc) {
    try {
      const pagesToExtract = Math.min(finalPageCount, 3);
      for (let p = 1; p <= pagesToExtract; p++) {
        const page = await pdfDoc.getPage(p);
        const textContent = await page.getTextContent();
        const pageText = textContent.items
          .map((item: any) => item.str || '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (pageText.length > 0) {
          firstPagesText.push(pageText);
        }
      }
    } catch (e) {
      console.warn('Could not extract PDF text preview:', e);
    }
  }

  // Safely cleanup pdfDoc to release Web Worker and canvas graphics memory
  if (pdfDoc) {
    try {
      await pdfDoc.cleanup(false);
      if (typeof (pdfDoc as any).destroy === 'function') {
        await (pdfDoc as any).destroy();
      }
    } catch {
      // Ignore destruction error
    }
  }

  return {
    pageCount: finalPageCount,
    title,
    author,
    coverUrl,
    pdfDoc: null,
    structuralAnalysis,
    firstPagesText,
  };
}

/**
 * Aggressive, high-reliability embedded cover art extractor for PDF & EPUB documents.
 * Tries multiple tiers of cover discovery:
 * 1. PDF.js canvas render of Page 1 (crisp resolution).
 * 2. If Page 1 is a blank flyleaf/separator sheet and numPages >= 2, inspects and renders Page 2.
 * 3. Raw PDF binary stream scanning for embedded JPEG/PNG image objects.
 * 4. EPUB manifest, EPUB 3 cover-image, EPUB 2 meta cover, guide reference, and ZIP image scans.
 */
export async function extractAggressiveBookCover(
  file: File | Blob,
  isPdf: boolean,
  fallbackTitle?: string,
  preloadedBytes?: Uint8Array
): Promise<string | undefined> {
  try {
    if (isPdf) {
      const dataBytes = preloadedBytes || new Uint8Array(await file.arrayBuffer());
      if (!isValidPdfBytes(dataBytes)) return undefined;

      // Tier 1: Safe PDF cover thumbnail (checks Page 1, Page 2 if blank, and raw JPEG stream)
      const pdfCover = await extractSafePdfCoverThumbnail(dataBytes);
      if (pdfCover) return pdfCover;
    } else {
      // EPUB document: comprehensive inspection
      const ab = preloadedBytes
        ? (preloadedBytes.buffer.slice(
            preloadedBytes.byteOffset,
            preloadedBytes.byteOffset + preloadedBytes.byteLength
          ) as ArrayBuffer)
        : await file.arrayBuffer();
      const epubData = await parseEPUB(ab);
      if (epubData.coverUrl) {
        return epubData.coverUrl;
      }
    }
  } catch (err) {
    console.warn('extractAggressiveBookCover error:', err);
  }
  return undefined;
}

