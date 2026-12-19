import { normalizeBookText, foldBookText, bookTextSimilarity } from '../bookText';
import { findMatchingBook } from '../matchBook';
import type { BookRow } from '../../db/database';

const book = (id: number, title: string, author = 'Phùng Quán') => ({ id, title, author } as BookRow);

test('preserves Vietnamese letters and canonical Unicode composition', () => {
  const title = 'Tuổi thơ dữ dội';
  expect(normalizeBookText(title.normalize('NFD'))).toBe(title.toLowerCase());
  expect(foldBookText(title)).toBe('tuoi tho du doi');
  expect(normalizeBookText('Đan xen')).toBe('đan xen');
  expect(bookTextSimilarity(title, 'Tuoi tho du doi')).toBe(1);
  expect(bookTextSimilarity('Phùng Quán', 'Quán Phùng')).toBe(1);
});
test('matches Vietnamese accents and missing accents without losing title identity', () => {
  const books = [book(1, 'Tuổi thơ dữ dội'), book(2, 'Tư duy nhanh và chậm', 'Daniel Kahneman')];
  expect(findMatchingBook('Tuoi tho du doi', books)?.id).toBe(1);
  expect(findMatchingBook('Tư duy nhanh và chậm'.normalize('NFD'), books)?.id).toBe(2);
  expect(findMatchingBook('Thinking, Fast and Slow', books)).toBeNull();
});
test('does not match empty punctuation, partial words, or conflicting authors', () => {
  const books = [book(1, 'Tuổi thơ dữ dội')];
  expect(findMatchingBook('!!!', books)).toBeNull();
  expect(findMatchingBook('Tu', books)).toBeNull();
  expect(findMatchingBook('Tuổi thơ dữ dội', books, 'Another Writer')).toBeNull();
});
test('keeps English subtitles working and refuses an ambiguous edition match', () => {
  expect(findMatchingBook('The Design of Everyday Things', [book(1, 'Design of Everyday Things: Revised Edition')])?.id).toBe(1);
  expect(findMatchingBook('Tuổi thơ dữ dội', [book(1, 'Tuổi thơ dữ dội: Tập một'), book(2, 'Tuổi thơ dữ dội: Tập hai')])).toBeNull();
});
