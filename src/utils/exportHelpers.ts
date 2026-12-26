import { ReadingSession, BookNote, Book } from '../types';

/**
 * Escapes a single CSV value following RFC 4180 and mitigates CSV formula injection
 * by prefixing leading formula characters (=, +, -, @, tab, CR) with a single quote.
 */
function escapeCSV(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '""';
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Trigger browser file download with proper MIME type and cleanup
 */
export function triggerFileDownload(content: string, fileName: string, mimeType: string) {
  let url: string | null = null;
  let link: HTMLAnchorElement | null = null;
  try {
    const blob = new Blob([content], { type: mimeType });
    url = URL.createObjectURL(blob);
    link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
  } catch (err) {
    throw new Error(
      err instanceof Error ? `Download failed: ${err.message}` : 'Browser blocked file download.'
    );
  } finally {
    if (link && link.parentNode) {
      link.parentNode.removeChild(link);
    }
    if (url) {
      const urlToRevoke = url;
      setTimeout(() => {
        try {
          URL.revokeObjectURL(urlToRevoke);
        } catch {
          // Ignore revoke failure
        }
      }, 1500);
    }
  }
}

/**
 * Generate UTF-8 CSV string for Reading Sessions
 */
export function generateSessionsCSV(sessions: ReadingSession[], books: Book[]): string {
  const bookMap = new Map<string, Book>();
  for (const b of books) {
    bookMap.set(b.id, b);
  }

  const headers = [
    'Session Date',
    'Book Title',
    'Author',
    'Duration (Minutes)',
    'Duration (Seconds)',
    'Pages Read',
    'Start Time',
    'End Time',
    'Session ID',
    'Book ID',
  ];

  const rows = sessions.map((sess) => {
    const bk = bookMap.get(sess.bookId);
    const title = sess.bookTitle || bk?.displayTitle || 'Unknown Book';
    const author = bk?.author || 'Unknown Author';
    const durationMinutes = Math.round((sess.durationSeconds / 60) * 10) / 10;

    return [
      escapeCSV(sess.date),
      escapeCSV(title),
      escapeCSV(author),
      escapeCSV(durationMinutes),
      escapeCSV(sess.durationSeconds),
      escapeCSV(sess.pagesRead),
      escapeCSV(sess.startTime),
      escapeCSV(sess.endTime),
      escapeCSV(sess.id),
      escapeCSV(sess.bookId),
    ].join(',');
  });

  // Prepend UTF-8 BOM (\uFEFF) for seamless display in Excel and Numbers
  return `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
}

/**
 * Generate UTF-8 CSV string for Book Notes (Quick Notes)
 */
export function generateNotesCSV(notes: BookNote[], books: Book[]): string {
  const bookMap = new Map<string, Book>();
  for (const b of books) {
    bookMap.set(b.id, b);
  }

  const headers = [
    'Date Created',
    'Book Title',
    'Author',
    'Page Number',
    'Chapter Title',
    'Note Snippet',
    'Last Updated',
    'Note ID',
    'Book ID',
  ];

  const rows = notes.map((n) => {
    const bk = bookMap.get(n.bookId);
    const title = bk?.displayTitle || 'Unknown Book';
    const author = bk?.author || 'Unknown Author';

    return [
      escapeCSV(n.createdAt),
      escapeCSV(title),
      escapeCSV(author),
      escapeCSV(n.pageNumber),
      escapeCSV(n.chapterTitle || ''),
      escapeCSV(n.content),
      escapeCSV(n.updatedAt || n.createdAt),
      escapeCSV(n.id),
      escapeCSV(n.bookId),
    ].join(',');
  });

  return `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
}

/**
 * Generate UTF-8 Combined CSV containing both Sessions and Notes
 */
export function generateCombinedCSV(
  sessions: ReadingSession[],
  notes: BookNote[],
  books: Book[]
): string {
  const bookMap = new Map<string, Book>();
  for (const b of books) {
    bookMap.set(b.id, b);
  }

  const headers = [
    'Record Type',
    'Date',
    'Book Title',
    'Author',
    'Page / Pages Read',
    'Duration (Mins)',
    'Chapter / Details',
    'Content / Snippet',
    'Record ID',
  ];

  type CombinedItem = {
    sortDate: number;
    row: string;
  };

  const sessionItems: CombinedItem[] = sessions.map((sess) => {
    const bk = bookMap.get(sess.bookId);
    const title = sess.bookTitle || bk?.displayTitle || 'Unknown Book';
    const author = bk?.author || 'Unknown Author';
    const durationMinutes = Math.round((sess.durationSeconds / 60) * 10) / 10;
    const sortDate = new Date(sess.startTime || sess.date).getTime() || 0;

    const row = [
      escapeCSV('Reading Session'),
      escapeCSV(sess.date),
      escapeCSV(title),
      escapeCSV(author),
      escapeCSV(sess.pagesRead),
      escapeCSV(durationMinutes),
      escapeCSV('Logged Reading Session'),
      escapeCSV(`Read ${sess.pagesRead} pages in ${Math.round(sess.durationSeconds / 60)} minutes`),
      escapeCSV(sess.id),
    ].join(',');

    return { sortDate, row };
  });

  const noteItems: CombinedItem[] = notes.map((n) => {
    const bk = bookMap.get(n.bookId);
    const title = bk?.displayTitle || 'Unknown Book';
    const author = bk?.author || 'Unknown Author';
    const sortDate = new Date(n.createdAt).getTime() || 0;

    const row = [
      escapeCSV('Book Note'),
      escapeCSV(n.createdAt.slice(0, 10)),
      escapeCSV(title),
      escapeCSV(author),
      escapeCSV(`Page ${n.pageNumber}`),
      escapeCSV(''),
      escapeCSV(n.chapterTitle || `Page ${n.pageNumber}`),
      escapeCSV(n.content),
      escapeCSV(n.id),
    ].join(',');

    return { sortDate, row };
  });

  // Sort chronologically (most recent first)
  const combined = [...sessionItems, ...noteItems].sort((a, b) => b.sortDate - a.sortDate);
  const rows = combined.map((c) => c.row);

  return `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
}

/**
 * Generate Structured JSON Object containing Sessions, Notes, and Summary Metrics
 */
export function generateStructuredJSON(
  sessions: ReadingSession[],
  notes: BookNote[],
  books: Book[],
  readerName: string = 'Reader'
) {
  const bookMap = new Map<string, Book>();
  for (const b of books) {
    bookMap.set(b.id, b);
  }

  const totalSeconds = sessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
  const totalPages = sessions.reduce((acc, s) => acc + (s.pagesRead || 0), 0);

  const enrichedSessions = sessions.map((s) => {
    const bk = bookMap.get(s.bookId);
    return {
      id: s.id,
      date: s.date,
      bookId: s.bookId,
      bookTitle: s.bookTitle || bk?.displayTitle || 'Unknown Book',
      author: bk?.author || 'Unknown Author',
      durationSeconds: s.durationSeconds,
      durationMinutes: Math.round((s.durationSeconds / 60) * 10) / 10,
      pagesRead: s.pagesRead,
      startTime: s.startTime,
      endTime: s.endTime,
    };
  });

  const enrichedNotes = notes.map((n) => {
    const bk = bookMap.get(n.bookId);
    return {
      id: n.id,
      bookId: n.bookId,
      bookTitle: bk?.displayTitle || 'Unknown Book',
      author: bk?.author || 'Unknown Author',
      pageNumber: n.pageNumber,
      chapterTitle: n.chapterTitle || null,
      content: n.content,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt || n.createdAt,
    };
  });

  return {
    app: 'REVERIE Personal Digital Library',
    exportVersion: '1.0',
    exportedAt: new Date().toISOString(),
    reader: readerName,
    summary: {
      totalReadingSessions: sessions.length,
      totalReadingMinutes: Math.round(totalSeconds / 60),
      totalReadingHours: (totalSeconds / 3600).toFixed(1),
      totalPagesRead: totalPages,
      totalBookNotes: notes.length,
      totalBooksWithNotes: new Set(notes.map((n) => n.bookId)).size,
    },
    readingSessions: enrichedSessions,
    bookNotes: enrichedNotes,
  };
}
