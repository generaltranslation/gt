import GithubSlugger from 'github-slugger';
import type { Heading, Nodes } from 'mdast';
import type { HeadingInfo } from './types.js';

// Fumadocs flattens string-valued leaves, including MDX expressions, without evaluating them.
function flatten(node: Nodes): string {
  if ('children' in node) return node.children.map(flatten).join('');
  return 'value' in node && typeof node.value === 'string' ? node.value : '';
}

export function read(heading: Heading, line: string, column: number) {
  const last = heading.children.at(-1);
  let end = column;
  let marker: string | undefined;
  let id: string | undefined;
  if (last?.type === 'text') {
    // The TOC hook runs before ID extraction. Offsets must count Markdown escapes.
    last.value = last.value.replace(/\s*\[!?toc\]/, '');
    const raw = line.slice(0, column).replace(/\s*\\?\[!?toc\\?\]$/, '');
    end = raw.length;
    const suffix = last.value.match(/\s*\[#([^\]]+)\]\s*$/);
    if (suffix) {
      marker = raw.match(/\\?\[#[^\]]+\]$/)?.[0];
      if (marker) {
        id = suffix[1];
        last.value = last.value.slice(0, suffix.index);
      }
    }
  }
  return {
    text: flatten(heading),
    id,
    marker: marker?.slice(marker.indexOf('[')),
    start: marker ? line.slice(0, end - marker.length).trimEnd().length : end,
    end,
    // Fumadocs would hide everything from the first [# to the final ].
    ambiguous: last?.type === 'text' && last.value.includes('[#'),
  };
}

export function generate(headings: HeadingInfo[]) {
  const slugger = new GithubSlugger();
  for (const heading of headings) {
    // Authored IDs participate in duplicate numbering in document order.
    const slug = slugger.slug(heading.id ?? heading.text);
    heading.id ??= slug;
  }
}

export function write(
  line: string,
  target: HeadingInfo,
  source: HeadingInfo
): string {
  if (!source.id || target.ambiguous) return line;
  const marker = source.marker ?? '[#' + source.id.replaceAll('_', '\\_') + ']';
  return line.slice(0, target.start) + ' ' + marker + line.slice(target.end);
}
