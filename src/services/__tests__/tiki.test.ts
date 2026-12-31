import { fetchTikiMetadata, normalizeTikiResults, normalizeTikiTitle, tikiProvider } from '../tiki';
const asset = 'https://salt.tikicdn.com/ts/product/aa/cover.jpg';
const product = { id: 1, name: 'Sách: Dám Bị Ghét', primary_category_path: '1/2/8322/316/844',
  thumbnail_url: asset.replace('/ts/', '/cache/280x280/ts/') };
const respond = (data: any, status = 200) => ({ ok: status === 200, status, json: async () => data });
beforeEach(() => { global.fetch = jest.fn(); });
test('normalization removes retail text but retains edition information', () => {
  expect(normalizeTikiTitle('Sách: Dám Bị Ghét (Tái bản 2025) (Tặng kèm sổ tay)')).toBe('Dám Bị Ghét (Tái bản 2025)');
});
test('filters bundles, nonbooks, unrelated titles, duplicate sellers but keeps distinct editions', () => {
  const result = normalizeTikiResults([product, { ...product, id: 2 },
    { ...product, id: 3, name: 'Combo Dám Bị Ghét và Dám Hạnh Phúc' },
    { ...product, id: 4, primary_category_path: '1/2/8322/7741' },
    { ...product, id: 5, name: 'Dám Bị Ghét (Tái bản 2025)' },
    { ...product, id: 6, name: 'Một cuốn sách khác' }], 'Dam bi ghet', null);
  expect(result.map(b => b.externalId)).toEqual(['1', '5']);
  expect(result[0]).toMatchObject({ author: null, isbn: null, publisher: null, metadataSource: 'tiki', language: 'vi' });
});
test('details choose the matching cover asset at high resolution and extract real metadata only', async () => {
  (fetch as jest.Mock).mockResolvedValue(respond({ ...product, authors: [{ name: 'Kishimi Ichiro' }, { name: 'Koga Fumitake' }],
    images: [{ base_url: 'https://salt.tikicdn.com/ts/product/ad.jpg', large_url: 'https://salt.tikicdn.com/ts/product/ad.jpg' },
      { base_url: asset, large_url: asset.replace('/ts/', '/cache/w1200/ts/') }],
    specifications: [{ attributes: [{ code: 'manufacturer', value: 'NXB Lao Động' }, { code: 'isbn', value: '978-604-1234567' }] }] }));
  const detail = await tikiProvider.details!(normalizeTikiResults([product], 'Dam bi ghet', null)[0]);
  expect(detail).toMatchObject({ authors: ['Kishimi Ichiro', 'Koga Fumitake'], isbn: '9786041234567', publisher: 'NXB Lao Động',
    coverUrl: asset.replace('/ts/', '/cache/w1200/ts/'), coverSource: 'tiki' });
  expect(fetch).toHaveBeenCalledTimes(1);
});
test('search does not fan out details and malformed responses fail', async () => {
  (fetch as jest.Mock).mockResolvedValue(respond({ data: [product] }));
  await tikiProvider.search('Dam bi ghet', null);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((fetch as jest.Mock).mock.calls[0][0]).toContain('category=316');
  expect(() => normalizeTikiResults({}, 'Title', null)).toThrow('Invalid Tiki');
});
test('selected author conflict is rejected after one detail request', async () => {
  (fetch as jest.Mock).mockResolvedValueOnce(respond({ data: [product] }))
    .mockResolvedValueOnce(respond({ ...product, authors: [{ name: 'Other Writer' }] }));
  expect(await fetchTikiMetadata('Dam bi ghet', 'Kishimi Ichiro')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
test('optional detail failure retains selection when author verification is unnecessary', async () => {
  (fetch as jest.Mock).mockResolvedValueOnce(respond({ data: [product] })).mockRejectedValue(new Error('offline'));
  expect(await fetchTikiMetadata('Dam bi ghet', null)).toMatchObject({ externalId: '1', author: null });
});
test('403 fails immediately without retries and cancellation starts no requests', async () => {
  (fetch as jest.Mock).mockResolvedValue(respond({}, 403));
  await expect(tikiProvider.search('Title', null)).rejects.toThrow('403');
  expect(fetch).toHaveBeenCalledTimes(1);
  const controller = new AbortController(); controller.abort();
  await expect(tikiProvider.search('Title', null, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
});
test('timeout aborts request without retrying', async () => {
  jest.useFakeTimers();
  (fetch as jest.Mock).mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('timeout')));
  }));
  const pending = expect(tikiProvider.search('Title', null)).rejects.toThrow('timeout');
  await jest.runAllTimersAsync(); await pending;
  expect(fetch).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
test('unsafe/placeholder images do not block valid book results', () => {
  const [book] = normalizeTikiResults([{ ...product, thumbnail_url: 'https://other.test/cover.jpg' }], 'Dam bi ghet', null);
  expect(book.coverUrl).toBeNull();
});

test('legacy catalogue asset URLs are usable and retail gifts lose ties', () => {
  const legacy = 'https://salt.tikicdn.com/cache/280x280/media/catalog/product/product/cover.jpg';
  const results = normalizeTikiResults([{ ...product, id: 2, name: 'Dám Bị Ghét (Tặng sổ tay)' },
    { ...product, thumbnail_url: legacy }], 'Dam bi ghet', null);
  expect(results[0]).toMatchObject({ externalId: '1', coverUrl: legacy });
});

test('explicit clean front cover wins over the main promotional asset', async () => {
  const front = 'https://salt.tikicdn.com/ts/product/front.jpg';
  (fetch as jest.Mock).mockResolvedValue(respond({ ...product, images: [
    { base_url: asset, large_url: asset, label: 'banner' },
    { base_url: front, large_url: front, label: 'front cover' },
  ] }));
  const book = normalizeTikiResults([product], 'Dam bi ghet', null)[0];
  expect((await tikiProvider.details!(book))?.coverUrl).toBe(front);
});
