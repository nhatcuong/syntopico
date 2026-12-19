import type { BookRow } from '../db/database';
import { normalizeBookText, foldBookText, bookTextSimilarity } from './bookText';

/** Prefer exact Unicode titles, then accent-insensitive titles. Never pick the first ambiguous match. */
export function findMatchingBook(title: string, books: BookRow[], author: string | null = null): BookRow | null {
  if (!normalizeBookText(title)) return null;
  const candidates = books.filter(book => !author || !book.author || bookTextSimilarity(author, book.author) >= 0.5);
  for (const normalize of [normalizeBookText, foldBookText]) {
    const exact = candidates.filter(book => normalize(book.title) === normalize(title));
    if (exact.length) return exact.length === 1 ? exact[0] : null;
  }
  const query = foldBookText(title);
  const matches = candidates.filter(book => {
    const stored = foldBookText(book.title);
    // A subtitle boundary must be a whole word, with at least two identifying words.
    const short = query.length < stored.length ? query : stored;
    return (short.split(' ').length >= 2 && (stored.startsWith(query + ' ') || query.startsWith(stored + ' '))) ||
      bookTextSimilarity(title, book.title) >= 0.7;
  });
  return matches.length === 1 ? matches[0] : null;
}
