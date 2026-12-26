import { Book } from '../types';

/**
 * Normalizes a book title or filename for precise, case-insensitive comparison.
 * Strips extensions, punctuation, and multiple spaces.
 */
export function normalizeBookTitle(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/\.(pdf|epub)$/i, '')
    .replace(/_?oceanofpdf\.com_?/gi, ' ')
    .replace(/\[?(z-lib\.org|libgen|zlibrary|pdfdrive)\]?/gi, ' ')
    .replace(/[^a-z0-9]/gi, '')
    .trim();
}

/**
 * Checks if a candidate document matches any existing book in the entire app library.
 * Matches on:
 * 1. Normalized displayTitle
 * 2. Exact or normalized originalFileName
 * 3. File name matching existing display title
 */
export function findDuplicateBook(
  existingBooks: Book[],
  candidate: { title?: string; fileName?: string }
): Book | undefined {
  if (!existingBooks || existingBooks.length === 0) return undefined;

  const candidateTitleNorm = candidate.title ? normalizeBookTitle(candidate.title) : '';
  const candidateFileNorm = candidate.fileName ? normalizeBookTitle(candidate.fileName) : '';
  const candidateFileLower = candidate.fileName ? candidate.fileName.trim().toLowerCase() : '';

  return existingBooks.find((existing) => {
    // 1. Direct original filename match
    if (
      candidateFileLower &&
      existing.originalFileName &&
      existing.originalFileName.trim().toLowerCase() === candidateFileLower
    ) {
      return true;
    }

    // 2. Normalized display title match
    const existingTitleNorm = normalizeBookTitle(existing.displayTitle);
    if (candidateTitleNorm && existingTitleNorm && candidateTitleNorm === existingTitleNorm) {
      return true;
    }

    // 3. Candidate title matches existing filename normalized
    const existingFileNorm = normalizeBookTitle(existing.originalFileName);
    if (candidateTitleNorm && existingFileNorm && candidateTitleNorm === existingFileNorm) {
      return true;
    }

    // 4. Candidate filename matches existing display title
    if (candidateFileNorm && existingTitleNorm && candidateFileNorm === existingTitleNorm) {
      return true;
    }

    // 5. Normalized filename match
    if (candidateFileNorm && existingFileNorm && candidateFileNorm === existingFileNorm) {
      return true;
    }

    return false;
  });
}
