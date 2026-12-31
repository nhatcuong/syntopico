import { fetchBookMetadata, GoogleBooksError } from '../googleBooks';
import { fetchOpenLibraryMetadata } from '../openLibrary';

jest.mock('../openLibrary', () => ({ fetchOpenLibraryMetadata: jest.fn() }));
const fallback = fetchOpenLibraryMetadata as jest.Mock;
const complete = {
  externalId: 'google-id', metadataSource: 'google-books', coverSource: 'google-books',
  authors: ['Jane Author'], publisher: null,
  googleBooksId: 'google-id', title: 'Example Book', author: 'Jane Author',
  isbn: '9781234567890', coverUrl: 'https://cover', description: 'Description', pageCount: 200,
};
function response(items: any[] = [], status = 200): Response {
  return { ok: status === 200, status, json: async () => ({ items }) } as Response;
}
function volume(book = complete): any {
  return { id: book.googleBooksId, volumeInfo: {
    title: book.title, authors: [book.author], imageLinks: book.coverUrl ? { thumbnail: book.coverUrl } : {},
    industryIdentifiers: book.isbn ? [{ type: 'ISBN_13', identifier: book.isbn }] : [],
    description: book.description, pageCount: book.pageCount,
  } };
}
beforeEach(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn();
  fallback.mockReset().mockResolvedValue(null);
});
afterEach(() => jest.useRealTimers());

test('complete Google result avoids fallback', async () => {
  (fetch as jest.Mock).mockResolvedValue(response([volume()]));
  expect(await fetchBookMetadata('Example Book', 'Jane Author')).toEqual(complete);
  expect(fallback).not.toHaveBeenCalled();
});
test('503 exhausts retries then uses Open Library', async () => {
  (fetch as jest.Mock).mockResolvedValue(response([], 503));
  fallback.mockResolvedValue({ ...complete, googleBooksId: null });
  const pending = fetchBookMetadata('Example Book', 'Jane Author');
  await jest.runAllTimersAsync();
  expect(await pending).toEqual({ ...complete, googleBooksId: null });
  expect(fetch).toHaveBeenCalledTimes(4);
});
test('network failure uses fallback', async () => {
  (fetch as jest.Mock).mockRejectedValue(new TypeError('Network failed'));
  fallback.mockResolvedValue({ ...complete, googleBooksId: null });
  expect((await fetchBookMetadata('Example Book', null))?.googleBooksId).toBeNull();
});
test('empty Google queries use fallback', async () => {
  (fetch as jest.Mock).mockResolvedValue(response());
  fallback.mockResolvedValue({ ...complete, googleBooksId: null });
  expect(await fetchBookMetadata('Example Book', 'Jane Author')).toEqual({ ...complete, googleBooksId: null });
  expect(fetch).toHaveBeenCalledTimes(2);
});
test('same ISBN fills missing fields without losing Google identity', async () => {
  fallback.mockResolvedValue({ ...complete, googleBooksId: null });
  // Google uses null for absent fields.
  (fetch as jest.Mock).mockResolvedValue(response([{ ...volume(), volumeInfo: { ...volume().volumeInfo, description: undefined } }]));
  expect(await fetchBookMetadata('Example Book', 'Jane Author')).toEqual(complete);
  expect(fallback).toHaveBeenCalledWith('Example Book', 'Jane Author', complete.isbn, undefined);
});
test('different editions are not blended', async () => {
  (fetch as jest.Mock).mockResolvedValue(response([{ id: 'google-id', volumeInfo: { title: complete.title, authors: [complete.author] } }]));
  const otherEdition = { ...complete, googleBooksId: null, isbn: '9780987654321' };
  fallback.mockResolvedValue(otherEdition);
  expect(await fetchBookMetadata('Example Book', 'Jane Author')).toEqual(otherEdition);
});
test('fallback outage preserves partial Google metadata', async () => {
  (fetch as jest.Mock).mockResolvedValue(response([{ id: 'google-id', volumeInfo: { title: complete.title } }]));
  fallback.mockRejectedValue(new Error('503'));
  expect((await fetchBookMetadata('Example Book', null))?.googleBooksId).toBe('google-id');
});
test('both providers returning no results returns null', async () => {
  (fetch as jest.Mock).mockResolvedValue(response());
  expect(await fetchBookMetadata('Unknown', null)).toBeNull();
});
test('both providers failing retains a recognized error', async () => {
  (fetch as jest.Mock).mockRejectedValue(new Error('offline'));
  fallback.mockRejectedValue(new Error('offline'));
  await expect(fetchBookMetadata('Example Book', null)).rejects.toBeInstanceOf(GoogleBooksError);
});

test('Vietnamese title prefers a cover over ISBN without blending editions', async () => {
  const covered = { ...complete, title: 'Tư duy nhanh và chậm', author: 'Daniel Kahneman', isbn: null as any };
  const identified = { ...covered, coverUrl: null as any, isbn: '9786047793273' };
  (fetch as jest.Mock).mockResolvedValue(response([volume(identified), volume(covered)]));
  fallback.mockResolvedValue({ ...identified, googleBooksId: null });
  expect(await fetchBookMetadata(covered.title, covered.author)).toMatchObject({ ...covered, authors: [covered.author] });
});
test('cover/popularity cannot make a different book a match', async () => {
  const unrelated = { ...complete, title: 'Một cuốn sách khác' };
  (fetch as jest.Mock).mockResolvedValue(response([volume(unrelated)]));
  expect(await fetchBookMetadata('Tuổi thơ dữ dội', 'Phùng Quán')).toBeNull();
});
test('Vietnamese author order is accepted but conflicting authors are rejected', async () => {
  const correct = { ...complete, title: 'Tuổi thơ dữ dội', author: 'Quán Phùng' };
  const wrong = { ...correct, author: 'Nguyễn Vinh Sơn' };
  (fetch as jest.Mock).mockResolvedValue(response([volume(wrong), volume(correct)]));
  expect((await fetchBookMetadata(correct.title, 'Phùng Quán'))?.author).toBe('Quán Phùng');
});
test('fallback does not replace a Vietnamese record with an English translation', async () => {
  const covered = { ...complete, title: 'Tư duy nhanh và chậm', isbn: null as any };
  (fetch as jest.Mock).mockResolvedValue(response([volume(covered)]));
  fallback.mockResolvedValue({ ...complete, title: 'Thinking, Fast and Slow', language: 'en' });
  expect((await fetchBookMetadata(covered.title, covered.author))?.title).toBe(covered.title);
});

test('explicit edition language constrains Google retrieval and rejects a conflicting edition', async () => {
  const vi = { ...volume(), volumeInfo: { ...volume().volumeInfo, language: 'vi' } };
  const en = { ...volume(), id: 'en-id', volumeInfo: { ...volume().volumeInfo, language: 'en' } };
  (fetch as jest.Mock).mockResolvedValue(response([en, vi]));
  expect(await fetchBookMetadata('Example Book', null, { language: 'vi' })).toMatchObject({ googleBooksId: 'google-id', language: 'vi' });
  expect((fetch as jest.Mock).mock.calls[0][0]).toContain('langRestrict=vi');
});

test('explicit language does not accept a conflicting Open Library edition', async () => {
  (fetch as jest.Mock).mockResolvedValue(response());
  fallback.mockResolvedValue({ ...complete, language: 'en' });
  expect(await fetchBookMetadata('Example Book', null, { language: 'vi' })).toBeNull();
});

test('Google cancellation does not start Open Library or return a late response', async () => {
  const controller = new AbortController();
  (fetch as jest.Mock).mockImplementation(async () => { controller.abort(); return response([volume()]); });
  await expect(fetchBookMetadata('Example Book', null, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(fallback).not.toHaveBeenCalled();
});
