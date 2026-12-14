import type { ReactNode } from "react";
import { queryTokens } from "../flow/search";

/**
 * Wrap the query's literal tokens in `<mark>`, merging overlapping intervals.
 * Matching is per-token (case-insensitive), so `Create Folder` highlights both
 * halves of `CreateFolderCommand` — the same rule the search popover and graph
 * dimming share.
 */
export function highlightText(
  text: string,
  query: string | undefined,
  className?: string,
): ReactNode {
  if (!query) return text;
  const tokens = queryTokens(query);
  if (tokens.length === 0) return text;

  const lower = text.toLowerCase();
  const intervals: Array<[number, number]> = [];
  for (const token of tokens) {
    const needle = token.toLowerCase();
    let from = 0;
    while (from <= lower.length) {
      const index = lower.indexOf(needle, from);
      if (index === -1) break;
      intervals.push([index, index + needle.length]);
      from = index + 1;
    }
  }
  if (intervals.length === 0) return text;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let index = 1; index < intervals.length; index += 1) {
    const previous = merged[merged.length - 1];
    const current = intervals[index];
    if (current[0] <= previous[1]) previous[1] = Math.max(previous[1], current[1]);
    else merged.push(current);
  }

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark key={`${start}-${end}`} className={className}>
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}
