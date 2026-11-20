import { highlightSegments } from '@/lib/search/text-match';

/** Text with the query words wrapped in <mark> (no HTML injection: plain React nodes). */
export function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(text, query).map((segment, index) =>
        segment.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and static
          <mark key={index} className="rounded-sm bg-accent-soft px-0.5 text-heading">
            {segment.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and static
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}
