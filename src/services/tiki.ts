import { bookTextSimilarity, foldBookText } from './bookText';
import { BookMetadata, BookProvider, DiscoveryOptions, throwIfAborted } from './bookProvider';

// Opt-in while the undocumented API and external image-use terms are evaluated.
export function tikiEnabled(): boolean {
  return process.env.EXPO_PUBLIC_TIKI_ENABLED === 'true';
}

export function normalizeTikiTitle(title: string): string {
  return title.normalize('NFC').replace(/^sách\s*[:–-]?\s*/iu, '')
    .replace(/\s*\([^)]*(?:tặng|giảm giá|khuyến mãi|freeship)[^)]*\)/giu, '')
    .replace(/\s*[-–|]\s*(?:tặng|giảm giá|khuyến mãi|freeship).*$/iu, '')
    .replace(/\s+/g, ' ').trim();
}
const matchingTitle = (title: string) => normalizeTikiTitle(title)
  .replace(/\([^)]*(?:tái bản|bìa|ấn bản|phiên bản)[^)]*\)/giu, '').trim();

function bundled(title: string): boolean {
  return /\b(combo|boxset|box set|tron bo|bo sach|bo \d+|set \d+)\b/.test(foldBookText(title));
}
function vietnameseBook(item: any): boolean {
  return item.primary_category_path?.split('/').includes('316') ||
    item.categories?.id === 316 || item.breadcrumbs?.some((b: any) => b.category_id === 316);
}
function coverUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    // Use only supplied product assets, never badges, seller logos or tracking URLs.
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.tikicdn.com') ||
      !/(?:\/ts\/product\/|\/media\/catalog\/product\/)/.test(url.pathname) || /placeholder|no[_-]?(?:cover|image)/i.test(url.pathname)) return null;
    return url.toString();
  } catch { return null; }
}
function cover(item: any): string | null {
  const thumbnail = coverUrl(item.thumbnail_url);
  const asset = (url: string) => url.replace(/^https:\/\/[^/]+(?:\/cache\/[^/]+)?/, '');
  const images = Array.isArray(item.images) ? item.images : [];
  // Higher resolution of the listed cover, not an arbitrary gallery/advertising image.
  const usable = (image: any) => !/quảng cáo|khuyến mãi|tặng|banner|mockup/i.test(image.label ?? '');
  const front = images.find((image: any) => usable(image) && /bìa trước|front cover|cover only|bìa sách/i.test(image.label ?? '') && coverUrl(image.base_url));
  const image = front ?? images.find((image: any) => {
    const base = coverUrl(image.base_url);
    return base && thumbnail && asset(base) === asset(thumbnail) &&
      usable(image);
  });
  if (!image && images.some((image: any) => image.base_url && thumbnail && asset(image.base_url) === asset(thumbnail) && !usable(image))) return null;
  return image ? coverUrl(image.large_url) ?? coverUrl(image.base_url) ?? thumbnail : thumbnail;
}
function normalize(item: any): BookMetadata | null {
  if (!item || !Number.isSafeInteger(item.id) || typeof item.name !== 'string' ||
    bundled(item.name) || !vietnameseBook(item)) return null;
  const authors = Array.isArray(item.authors) ? item.authors
    .map((a: any) => a?.name).filter((a: unknown): a is string => typeof a === 'string' && !!a.trim()) : [];
  const attributes = (Array.isArray(item.specifications) ? item.specifications : [])
    .flatMap((group: any) => Array.isArray(group.attributes) ? group.attributes : []);
  const attribute = (code: string): string | null => {
    const value = attributes.find((a: any) => a.code === code)?.value;
    return typeof value === 'string' && value.trim() && !/<[^>]+>/.test(value) ? value.trim() : null;
  };
  const rawIsbn = attribute('isbn13') ?? attribute('isbn');
  const isbn = rawIsbn?.replace(/[\s-]/g, '') ?? null;
  const pages = Number(attribute('number_of_page'));
  const image = cover(item);
  return {
    googleBooksId: null, externalId: String(item.id), metadataSource: 'tiki',
    title: normalizeTikiTitle(item.name), author: authors[0] ?? null, authors,
    language: 'vi', publisher: attribute('manufacturer'),
    isbn: isbn && /^(?:\d{13}|\d{9}[\dXx])$/.test(isbn) ? isbn : null,
    coverUrl: image, coverSource: image ? 'tiki' : null,
    // Retail HTML is not a bibliographic description.
    description: null, pageCount: Number.isInteger(pages) && pages > 0 ? pages : null,
  };
}

export function normalizeTikiResults(items: unknown, title: string, author: string | null): BookMetadata[] {
  if (!Array.isArray(items)) throw new Error('Invalid Tiki search response');
  const seen = new Set<string>();
  const retailPenalty = new Map(items.filter(item => item && typeof item.name === 'string')
    .map(item => [String(item.id), /tặng|khuyến mãi|giảm giá|freeship/iu.test(item.name) ? 1 : 0]));
  return items.map(normalize).filter((book): book is BookMetadata => {
    if (!book || bookTextSimilarity(matchingTitle(title), matchingTitle(book.title)) < 0.7 ||
      (author && book.authors?.length && !book.authors.some(name => bookTextSimilarity(author, name) >= 0.5))) return false;
    // Deduplicate seller listings sharing the same title and cover/ISBN. Preserve
    // different covers and edition annotations rather than collapse translations.
    const asset = book.coverUrl?.replace(/^https:\/\/[^/]+(?:\/cache\/[^/]+)?/, '');
    const key = `${foldBookText(book.title)}|${book.isbn ?? asset ?? book.externalId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => bookTextSimilarity(matchingTitle(title), matchingTitle(b.title)) -
    bookTextSimilarity(matchingTitle(title), matchingTitle(a.title)) ||
    (retailPenalty.get(a.externalId!) ?? 0) - (retailPenalty.get(b.externalId!) ?? 0) ||
    Number(!!b.coverUrl) - Number(!!a.coverUrl));
}

async function request(path: string, signal?: AbortSignal): Promise<any> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 5000);
  try {
    // No retries, cookies, impersonation or challenge handling. Fail to the next provider.
    const response = await fetch(`https://tiki.vn/api/v2/products${path}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Tiki API error: ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export const tikiProvider: BookProvider = {
  source: 'tiki',
  async search(title, author, options = {}) {
    const json = await request(`?q=${encodeURIComponent(title)}&category=316&limit=12`, options.signal);
    return normalizeTikiResults(json.data, title, author);
  },
  async details(book, options = {}) {
    if (!book.externalId || !/^\d+$/.test(book.externalId)) return null;
    const json = await request(`/${book.externalId}`, options.signal);
    if (String(json.id) !== book.externalId) return null;
    return normalizeTikiResults([json], book.title, null)[0] ?? null;
  },
};

export async function fetchTikiMetadata(title: string, author: string | null, options: DiscoveryOptions = {}): Promise<BookMetadata | null> {
  const selected = (await tikiProvider.search(title, author, options))[0];
  if (!selected) return null;
  // The current voice flow selects one credible match. A future picker can call
  // search alone, then details only after the user selects a result.
  try {
    const detailed = await tikiProvider.details!(selected, options);
    if (!detailed || (author && detailed.authors?.length &&
      !detailed.authors.some(name => bookTextSimilarity(author, name) >= 0.5))) return null;
    return detailed;
  } catch {
    throwIfAborted(options.signal);
    // Missing authors cannot be verified against a stated author after a detail failure.
    return author && !selected.author ? null : selected;
  }
}
