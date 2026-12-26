import React from 'react';

interface HighlightTextProps {
  text: string;
  query?: string;
  className?: string;
  highlightClassName?: string;
}

/**
 * Visual highlight renderer that wraps query matches in marked spans.
 * Supports multi-word queries, case-insensitivity, and safe regex escaping.
 */
export const HighlightText: React.FC<HighlightTextProps> = ({
  text,
  query = '',
  className = '',
  highlightClassName = 'search-highlight',
}) => {
  if (!text) return null;
  if (!query || !query.trim()) {
    return <span className={className}>{text}</span>;
  }

  const terms = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .filter((t) => t.length > 0)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) {
    return <span className={className}>{text}</span>;
  }

  try {
    const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
    const parts = text.split(regex);
    const termSet = new Set(terms.map((t) => t.toLowerCase()));

    return (
      <span className={className}>
        {parts.map((part, index) => {
          const isMatch = termSet.has(part.toLowerCase());
          return isMatch ? (
            <mark key={index} className={highlightClassName}>
              {part}
            </mark>
          ) : (
            <React.Fragment key={index}>{part}</React.Fragment>
          );
        })}
      </span>
    );
  } catch {
    return <span className={className}>{text}</span>;
  }
};
