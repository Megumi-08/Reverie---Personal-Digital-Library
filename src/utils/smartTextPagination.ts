export interface SmartTextScreen {
  id: string;
  startPdfPage: number;
  endPdfPage: number;
  partIndex: number;
  totalPartsInPage: number;
  paragraphs: string[];
  wordCount: number;
  isVisualOnly?: boolean;
}

export interface ViewportBudget {
  targetWords: number;
  maxWords: number;
  targetChars: number;
  maxChars: number;
  deviceTier: 'mobile' | 'tablet' | 'desktop';
}

/**
 * Computes an adaptive word and character budget for a single screen in Text / Flow mode
 * based on viewport dimensions and active typography font size so each page fits cleanly
 * inside the visible viewport without vertical crowding or overflow.
 */
export function getSmartViewportBudget(
  viewportWidth: number,
  viewportHeight: number,
  fontSize: number
): ViewportBudget {
  const safeW = Math.max(320, viewportWidth || 1024);
  const safeH = Math.max(460, viewportHeight || 768);
  const safeFont = Math.min(28, Math.max(13, fontSize || 18));

  const deviceTier: 'mobile' | 'tablet' | 'desktop' =
    safeW < 640 ? 'mobile' : safeW < 1024 ? 'tablet' : 'desktop';

  // Inner prose measure (~62ch max on laptop/desktop, full readable column on mobile/tablet)
  const columnW =
    deviceTier === 'mobile'
      ? Math.max(240, safeW - 64)
      : deviceTier === 'tablet'
      ? Math.min(560, safeW - 110)
      : Math.min(580, safeW - 160);

  // Account for Reading Room header, reader controls bar, card header, and Prev/Next footer
  const reservedChromeH = deviceTier === 'mobile' ? 320 : 300;
  const availableH = Math.max(200, safeH - reservedChromeH);

  // Average serif advance ~0.49 * fontSize, comfortable line-height 1.7
  const avgCharWidth = safeFont * 0.49;
  const lineHeightPx = safeFont * 1.7;

  const charsPerLine = Math.max(28, Math.floor(columnW / avgCharWidth));
  const linesPerScreen = Math.max(6, Math.floor(availableH / lineHeightPx));

  // Target ~76% fill to account for inter-paragraph gaps (space-y-4) and preserve airy margins
  const rawChars = Math.round(charsPerLine * linesPerScreen * 0.76);

  const fontScale = 18 / safeFont;
  const minChars = Math.round(
    (deviceTier === 'mobile' ? 420 : deviceTier === 'tablet' ? 680 : 760) *
      Math.min(1.1, fontScale)
  );
  const maxAllowedChars = Math.round(
    (deviceTier === 'mobile' ? 920 : deviceTier === 'tablet' ? 1450 : 1750) *
      Math.max(0.75, fontScale)
  );
  const targetChars = Math.min(maxAllowedChars, Math.max(minChars, rawChars));
  const maxChars = Math.round(targetChars * 1.15);

  const targetWords = Math.max(75, Math.round(targetChars / 5.7));
  const maxWords = Math.max(90, Math.round(maxChars / 5.7));

  return {
    targetWords,
    maxWords,
    targetChars,
    maxChars,
    deviceTier,
  };
}

/**
 * Computes smart character capacity per EPUB page adapting smoothly across mobile, tablet, and desktop.
 */
export function getEpubViewportCapacity(
  fontSize: number,
  viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1024,
  viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 768
): { baseCapacity: number; firstPageCapacity: number } {
  const safeFont = Math.min(28, Math.max(14, fontSize || 18));
  const isMobile = viewportWidth < 640;
  const isTablet = viewportWidth >= 640 && viewportWidth < 1024;

  const heightFactor = Math.min(1.22, Math.max(0.78, viewportHeight / 780));
  const widthFactor = isMobile ? 0.84 : isTablet ? 0.96 : 1.05;

  const baseCapacity = Math.max(
    240,
    Math.round((7800 / safeFont) * heightFactor * widthFactor)
  );
  const firstPageCapacity = Math.max(170, baseCapacity - 105);
  return { baseCapacity, firstPageCapacity };
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hasEOL: boolean;
}

/**
 * Extracts clean, visually ordered paragraphs from a PDF.js `getTextContent()` result.
 * - Sorts runs by visual row (top-to-bottom) and column position (left-to-right).
 * - Deduplicates overlapping faux-bold / double-layer PDF glyphs so text never garbles.
 * - Strips isolated running page numbers at top/bottom edges.
 */
export function extractStructuredPdfPageText(textContent: any, bookTitle?: string): string[] {
  const rawItems: any[] = Array.isArray(textContent?.items) ? textContent.items : [];
  if (rawItems.length === 0) return [];

  const positioned: PositionedTextItem[] = [];
  for (const item of rawItems) {
    const str = typeof item?.str === 'string' ? item.str : '';
    if (!str) continue;
    const transform = Array.isArray(item?.transform) ? item.transform : null;
    const x = transform && typeof transform[4] === 'number' ? transform[4] : 0;
    const y = transform && typeof transform[5] === 'number' ? transform[5] : 0;
    const h =
      typeof item?.height === 'number' && item.height > 0
        ? item.height
        : transform && typeof transform[0] === 'number' && Math.abs(transform[0]) > 1
        ? Math.abs(transform[0])
        : 12;
    const w = typeof item?.width === 'number' && item.width >= 0 ? item.width : str.length * h * 0.45;
    positioned.push({
      str,
      x,
      y,
      width: w,
      height: h,
      hasEOL: Boolean(item?.hasEOL),
    });
  }

  if (positioned.length === 0) return [];

  // Sort strictly top-to-bottom (higher PDF y first), then left-to-right within same baseline band
  positioned.sort((a, b) => {
    const rowTol = Math.max(2.5, Math.min(a.height, b.height) * 0.42);
    if (Math.abs(a.y - b.y) > rowTol) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  // Group into visual baseline rows while deduplicating overlapping faux-bold duplicates
  const lines: { text: string; y: number; height: number }[] = [];
  let rowItems: PositionedTextItem[] = [];
  let rowAnchorY = positioned[0].y;
  let rowAnchorH = positioned[0].height;

  const flushRow = () => {
    if (rowItems.length === 0) return;
    // Sort within the row by X
    rowItems.sort((a, b) => a.x - b.x);
    let lineText = '';
    let prev: PositionedTextItem | null = null;

    for (const item of rowItems) {
      const trimmed = item.str.trim();
      if (!trimmed && !item.str.includes(' ')) continue;

      // Skip faux-bold / double-render duplicate items overlapping at the same X/Y
      if (
        prev &&
        trimmed.length > 0 &&
        prev.str.trim() === trimmed &&
        Math.abs(item.x - prev.x) < 2.5 &&
        Math.abs(item.y - prev.y) < 2.5
      ) {
        continue;
      }

      if (prev && lineText.length > 0) {
        const prevEnd = prev.x + prev.width;
        const gap = item.x - prevEnd;
        const spaceCutoff = Math.max(1.2, item.height * 0.14);
        if (
          gap > spaceCutoff &&
          !lineText.endsWith(' ') &&
          !item.str.startsWith(' ')
        ) {
          lineText += ' ';
        }
      }
      lineText += item.str;
      prev = item;
    }

    const cleaned = lineText.replace(/\s+/g, ' ').trim();
    if (cleaned.length > 0) {
      lines.push({ text: cleaned, y: rowAnchorY, height: rowAnchorH });
    }
    rowItems = [];
  };

  for (const item of positioned) {
    const tol = Math.max(2.8, Math.min(rowAnchorH, item.height) * 0.45);
    if (rowItems.length > 0 && Math.abs(item.y - rowAnchorY) > tol) {
      flushRow();
      rowAnchorY = item.y;
      rowAnchorH = item.height;
    }
    rowItems.push(item);
  }
  flushRow();

  if (lines.length === 0) return [];

  // Strip obvious isolated running page headers / page numbers at top or bottom edges
  const normalizedTitle = (bookTitle || '').trim().toLowerCase();
  const isEdgeNoise = (lineText: string) => {
    const t = lineText.trim();
    if (/^\d{1,4}$/.test(t)) return true;
    if (/^page\s+\d+(\s*(\/|of)\s*\d+)?$/i.test(t)) return true;
    if (normalizedTitle.length >= 6) {
      const low = t.toLowerCase();
      if (low === normalizedTitle || (t === t.toUpperCase() && normalizedTitle.startsWith(low.slice(0, 12)))) {
        return true;
      }
    }
    return false;
  };

  while (lines.length > 2 && isEdgeNoise(lines[0].text)) {
    lines.shift();
  }
  while (lines.length > 2 && isEdgeNoise(lines[lines.length - 1].text)) {
    lines.pop();
  }

  // Reconstruct clean paragraphs from vertical spacing and sentence boundaries
  const paragraphs: string[] = [];
  let activePara = '';
  let prevLine: { text: string; y: number; height: number } | null = null;

  for (const line of lines) {
    const cleanLine = line.text;
    if (!cleanLine) continue;

    if (!prevLine) {
      activePara = cleanLine;
      prevLine = line;
      continue;
    }

    const verticalGap = Math.abs(prevLine.y - line.y);
    const typicalLineStep = Math.max(10, prevLine.height * 1.45);
    const endsSentence = /[.?!:”"')]$/.test(activePara);
    const looksLikeHeading =
      activePara.length < 75 &&
      !/[,;]$/.test(activePara) &&
      (/^[A-Z0-9IVXLC\s:'"–-]+$/.test(activePara) || verticalGap > typicalLineStep * 1.18);

    const isParagraphBreak =
      verticalGap > typicalLineStep * 1.32 ||
      (endsSentence && verticalGap > typicalLineStep * 1.08) ||
      looksLikeHeading;

    if (isParagraphBreak) {
      if (activePara.trim()) paragraphs.push(activePara.trim());
      activePara = cleanLine;
    } else if (activePara.endsWith('-') && !activePara.endsWith(' -')) {
      activePara = activePara.slice(0, -1) + cleanLine;
    } else {
      activePara += ' ' + cleanLine;
    }

    prevLine = line;
  }

  if (activePara.trim()) {
    paragraphs.push(activePara.trim());
  }

  return paragraphs.filter((p) => p.length > 0);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Splits overly long paragraphs along sentence or word boundaries so a single paragraph
 * never overflows the active viewport screen budget.
 */
function splitParagraphToBudget(para: string, maxChars: number): string[] {
  const clean = para.trim();
  if (clean.length <= maxChars) return [clean];

  const sentenceRegex = /([^.?!;]+[.?!;]+[\s\n]*|[^.?!;]+$)/g;
  const sentences = clean.match(sentenceRegex) || [clean];
  const chunks: string[] = [];
  let current = '';

  for (const sent of sentences) {
    if (sent.length > maxChars) {
      if (current.trim()) {
        chunks.push(current.trim());
        current = '';
      }
      const words = sent.trim().split(/\s+/);
      let wordChunk = '';
      for (const w of words) {
        if ((wordChunk + ' ' + w).trim().length > maxChars && wordChunk) {
          chunks.push(wordChunk.trim());
          wordChunk = w;
        } else {
          wordChunk = wordChunk ? `${wordChunk} ${w}` : w;
        }
      }
      if (wordChunk.trim()) {
        current = wordChunk.trim();
      }
    } else if ((current + ' ' + sent).trim().length > maxChars && current.trim()) {
      chunks.push(current.trim());
      current = sent.trim();
    } else {
      current = current ? `${current} ${sent.trim()}` : sent.trim();
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks.length > 0 ? chunks : [clean];
}

/**
 * Deterministically paginates each cached PDF page `[startPage..endPage]` into viewport-fitted
 * SmartTextScreens. Splitting strictly per-PDF-page guarantees that background extraction of
 * earlier or later pages NEVER mutates or shifts the screen currently being read!
 */
export function buildSmartTextScreens(
  pageParagraphsMap: Record<number, string[]>,
  startPage: number,
  endPage: number,
  viewportWidth: number,
  viewportHeight: number,
  fontSize: number
): SmartTextScreen[] {
  const budget = getSmartViewportBudget(viewportWidth, viewportHeight, fontSize);
  const screens: SmartTextScreen[] = [];

  for (let p = startPage; p <= endPage; p++) {
    const rawParagraphs = pageParagraphsMap[p];
    if (rawParagraphs === undefined) continue;

    if (rawParagraphs.length === 0) {
      screens.push({
        id: `txt-visual-${p}`,
        startPdfPage: p,
        endPdfPage: p,
        partIndex: 0,
        totalPartsInPage: 1,
        paragraphs: [],
        wordCount: 0,
        isVisualOnly: true,
      });
      continue;
    }

    const normalizedParas: string[] = [];
    for (const para of rawParagraphs) {
      const pieces = splitParagraphToBudget(para, Math.max(300, Math.round(budget.targetChars * 0.88)));
      normalizedParas.push(...pieces);
    }

    const pageChunks: { paragraphs: string[]; wordCount: number }[] = [];
    let activeParagraphs: string[] = [];
    let activeWords = 0;
    let activeChars = 0;

    const flushPageChunk = () => {
      if (activeParagraphs.length === 0) return;
      pageChunks.push({ paragraphs: activeParagraphs, wordCount: activeWords });
      activeParagraphs = [];
      activeWords = 0;
      activeChars = 0;
    };

    for (const piece of normalizedParas) {
      const wCount = countWords(piece);
      const cCount = piece.length + 40;

      const wouldExceedBudget =
        activeParagraphs.length > 0 &&
        (activeWords + wCount > budget.maxWords || activeChars + cCount > budget.maxChars);

      if (wouldExceedBudget) {
        flushPageChunk();
      }

      activeParagraphs.push(piece);
      activeWords += wCount;
      activeChars += cCount;

      if (activeWords >= budget.targetWords || activeChars >= budget.targetChars) {
        flushPageChunk();
      }
    }
    flushPageChunk();

    const totalParts = Math.max(1, pageChunks.length);
    pageChunks.forEach((chunk, idx) => {
      screens.push({
        id: `txt-${p}-${idx}`,
        startPdfPage: p,
        endPdfPage: p,
        partIndex: idx,
        totalPartsInPage: totalParts,
        paragraphs: chunk.paragraphs,
        wordCount: chunk.wordCount,
      });
    });
  }

  return screens;
}
