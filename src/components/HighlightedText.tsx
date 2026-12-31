import { Fragment } from 'react';
import { getHighlightSegments } from '../utils/arabicSearch';

interface HighlightedTextProps {
  text: string;
  query?: string;
}

export function HighlightedText({ text, query }: HighlightedTextProps) {
  if (!query || !query.trim()) {
    return <>{text}</>;
  }

  const segments = getHighlightSegments(text, query);

  return (
    <>
      {segments.map((segment, index) =>
        segment.highlight ? (
          <mark key={index} className="highlight-mark">
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
