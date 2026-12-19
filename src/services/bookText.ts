/** Preserve Vietnamese letters; folding is only for comparison, never display. */
export function normalizeBookText(value: string): string {
  return value.normalize('NFC').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(word => word && !['a', 'an', 'the'].includes(word)).join(' ');
}

export function foldBookText(value: string): string {
  return normalizeBookText(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function bookTextSimilarity(a: string, b: string): number {
  const left = new Set(foldBookText(a).split(' ').filter(Boolean));
  const right = new Set(foldBookText(b).split(' ').filter(Boolean));
  if (!left.size || !right.size) return 0;
  return [...left].filter(word => right.has(word)).length / Math.max(left.size, right.size);
}
