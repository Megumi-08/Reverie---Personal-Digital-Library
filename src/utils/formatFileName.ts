/**
 * Truncates long filenames in the middle so both the leading identifier
 * and the trailing version/file extension remain visible.
 *
 * Example:
 *   formatMiddleTruncate('reverie-backup-2026-12-21T07-40-47.json', 30)
 *   -> 'reverie-backup-…07-40-47.json'
 */
export function formatMiddleTruncate(value: string, maxLength = 34): string {
  const clean = value.trim();
  if (!clean || clean.length <= maxLength) return clean;

  const dotIndex = clean.lastIndexOf('.');
  const hasExtension =
    dotIndex > 0 && dotIndex < clean.length - 1 && clean.length - dotIndex <= 8;

  if (hasExtension) {
    const ext = clean.slice(dotIndex); // includes '.'
    const stem = clean.slice(0, dotIndex);
    const available = maxLength - ext.length - 1; // 1 for ellipsis
    if (available <= 6) {
      return `${stem.slice(0, Math.max(3, maxLength - ext.length - 1))}…${ext}`;
    }
    const headLen = Math.ceil(available * 0.58);
    const tailLen = Math.max(2, available - headLen);
    return `${stem.slice(0, headLen)}…${stem.slice(-tailLen)}${ext}`;
  }

  const available = Math.max(6, maxLength - 1);
  const headLen = Math.ceil(available * 0.55);
  const tailLen = Math.max(2, available - headLen);
  return `${clean.slice(0, headLen)}…${clean.slice(-tailLen)}`;
}
