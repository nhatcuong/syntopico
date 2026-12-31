import { fetchBookMetadata, enrichBookCover } from '../bookDiscovery';
import { fetchGoogleBooksMetadata } from '../googleBooksCatalogue';
import { fetchTikiMetadata } from '../tiki';
import { BookMetadata, discoveryLanguage, withEditionCover } from '../bookProvider';

jest.mock('../googleBooksCatalogue', () => ({ fetchGoogleBooksMetadata: jest.fn() }));
jest.mock('../tiki', () => ({ fetchTikiMetadata: jest.fn(), tikiEnabled: () => process.env.EXPO_PUBLIC_TIKI_ENABLED === 'true' }));
const google = fetchGoogleBooksMetadata as jest.Mock;
const tiki = fetchTikiMetadata as jest.Mock;
const book: BookMetadata = { googleBooksId: 'g1', title: 'Dám bị ghét', author: null,
  isbn: '9786041234567', coverUrl: null, description: null, pageCount: null, metadataSource: 'google-books' };
beforeEach(() => {
  jest.resetAllMocks();
  process.env.EXPO_PUBLIC_TIKI_ENABLED = 'true';
  google.mockResolvedValue(book);
  tiki.mockResolvedValue({ ...book, googleBooksId: null, metadataSource: 'tiki' });
});
afterEach(() => { delete process.env.EXPO_PUBLIC_TIKI_ENABLED; });

test.each(['Dám bị ghét', 'Bức tranh kỳ quái', 'Cho tôi xin một vé đi tuổi thơ', 'Tư duy nhanh và chậm',
  'Hoàng tử bé', 'Nhà giả kim', 'Cây cam ngọt của tôi', 'Rừng Na Uy', 'Không gia đình', 'Đắc nhân tâm'])('routes accented and unaccented %s to Vietnamese', title => {
  const folded = title.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd');
  expect(discoveryLanguage(title)).toBe('vi');
  expect(discoveryLanguage(folded)).toBe('vi');
});
test('explicit edition language wins and context handles English-word titles', () => {
  expect(discoveryLanguage('Ikigai', { language: 'vi-VN' })).toBe('vi');
  expect(discoveryLanguage('Mindset', { preferredLanguage: 'vi' })).toBe('vi');
  expect(discoveryLanguage('Nhà giả kim', { language: 'en' })).toBe('en');
  expect(discoveryLanguage('Dune')).toBeUndefined();
  expect(discoveryLanguage('L’étranger', { language: 'fr' })).toBe('fr');
});
test('Vietnamese resolves via Tiki without Google calls', async () => {
  expect((await fetchBookMetadata(book.title, null))?.metadataSource).toBe('tiki');
  expect(google).not.toHaveBeenCalled();
});
test.each([null, new Error('403')])('Tiki empty/failure uses existing catalogue', async value => {
  if (value instanceof Error) tiki.mockRejectedValue(value); else tiki.mockResolvedValue(value);
  expect(await fetchBookMetadata('Dam bi ghet', null)).toBe(book);
  expect(google).toHaveBeenCalledTimes(1);
});
test('flag disables every Tiki path including explicit requests and cover enrichment', async () => {
  process.env.EXPO_PUBLIC_TIKI_ENABLED = 'false';
  await fetchBookMetadata(book.title, null, { provider: 'tiki' });
  await enrichBookCover(book);
  expect(tiki).not.toHaveBeenCalled();
});
test('English and other explicit languages preserve Google behavior', async () => {
  await fetchBookMetadata('Dune', null, { language: 'en' });
  await fetchBookMetadata('Le Petit Prince', null, { language: 'fr' });
  expect(tiki).not.toHaveBeenCalled();
});
test('ambiguous title can fall back to Tiki or request it explicitly', async () => {
  google.mockResolvedValue(null);
  await fetchBookMetadata('Ikigai', null);
  expect(tiki).toHaveBeenCalledTimes(1);
  await fetchBookMetadata('Ikigai', null, { provider: 'tiki' });
  expect(google).toHaveBeenCalledTimes(1);
});
test('both catalogues empty returns null, failures propagate from existing flow', async () => {
  google.mockResolvedValue(null); tiki.mockResolvedValue(null);
  expect(await fetchBookMetadata(book.title, null)).toBeNull();
  google.mockRejectedValue(new Error('offline'));
  await expect(fetchBookMetadata(book.title, null)).rejects.toThrow('offline');
});
test('late cancelled response never returns metadata or starts fallback', async () => {
  const controller = new AbortController();
  tiki.mockImplementation(async () => { controller.abort(); return book; });
  await expect(fetchBookMetadata(book.title, null, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(google).not.toHaveBeenCalled();
});
test('cross-provider cover preserves Google identity only for the same ISBN/edition', async () => {
  const candidate = { ...book, googleBooksId: null, coverUrl: 'https://cover', coverSource: 'tiki' as const };
  tiki.mockResolvedValue(candidate);
  expect(await enrichBookCover(book)).toEqual({ ...book, coverUrl: candidate.coverUrl, coverSource: 'tiki' });
  expect(withEditionCover(book, { ...candidate, isbn: '9786041234568' })).toBe(book);
  expect(withEditionCover({ ...book, language: 'en' }, { ...candidate, language: 'vi' })).toEqual({ ...book, language: 'en' });
});
