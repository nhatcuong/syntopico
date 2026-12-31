import { bookTextSimilarity } from './bookText';
import { fetchOpenLibraryMetadata } from './openLibrary';

import type { BookMetadata, DiscoveryOptions } from './bookProvider';
import { throwIfAborted } from './bookProvider';
export type { BookMetadata } from './bookProvider';

export class GoogleBooksError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleBooksError';
  }
}

const GOOGLE_BOOKS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_BOOKS_API_KEY;

async function fetchWithRetry(url: string, signal?: AbortSignal, retries = 3): Promise<Response> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(() => controller.abort(), 8000);
  let res: Response;
  try {
    res = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  if ((res.status === 429 || res.status === 503) && retries > 0) {
    await new Promise(r => setTimeout(r, 2000));
    return fetchWithRetry(url, signal, retries - 1);
  }
  return res;
}

function parseItem(item: any, fallbackTitle: string): BookMetadata {
  const info = item.volumeInfo;
  const isbn =
    info.industryIdentifiers?.find(
      (id: any) => id.type === 'ISBN_13' || id.type === 'ISBN_10'
    )?.identifier ?? null;
  const rawCover: string | null = [info.imageLinks?.extraLarge, info.imageLinks?.large,
    info.imageLinks?.medium, info.imageLinks?.thumbnail, info.imageLinks?.smallThumbnail]
    .find(value => typeof value === 'string' && /^https?:\/\//.test(value) &&
      !/placeholder|no[_-]?(?:cover|image)|image[_-]?not[_-]?available/i.test(value)) ?? null;
  return {
    googleBooksId: item.id,
    externalId: item.id,
    metadataSource: 'google-books',
    coverSource: rawCover ? 'google-books' : null,
    authors: info.authors ?? [],
    publisher: info.publisher ?? null,
    title: info.title ?? fallbackTitle,
    author: info.authors?.[0] ?? null,
    coverUrl: rawCover ? rawCover.replace('http://', 'https://') : null,
    isbn,
    description: info.description ?? null,
    pageCount: info.pageCount > 0 ? info.pageCount : null,
    ...(info.language ? { language: info.language } : {}),
  };
}

async function queryBooks(query: string, key: string, signal?: AbortSignal, language?: string): Promise<any[]> {
  const lang = language ? `&langRestrict=${encodeURIComponent(language)}` : '';
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=8&printType=books${key}${lang}`;
  const response = await fetchWithRetry(url, signal);
  if (!response.ok) throw new GoogleBooksError(`Google Books API error: ${response.status}`);
  const json = await response.json();
  return json.items ?? [];
}

function credibleItems(items: any[], title: string, author: string | null, language?: string): any[] {
  return items.filter(item => {
    const info = item.volumeInfo ?? {};
    return (!language || !info.language || info.language === language) &&
      bookTextSimilarity(title, info.title ?? '') >= 0.7 &&
      (!author || !info.authors?.length || info.authors.some((name: string) => bookTextSimilarity(author, name) >= 0.5));
  });
}

function pickBest(items: any[], queryTitle: string): any {
  return [...items].sort((a, b) => {
    const left = a.volumeInfo;
    const right = b.volumeInfo;
    return bookTextSimilarity(queryTitle, right.title) - bookTextSimilarity(queryTitle, left.title) ||
      Number(Boolean(right.imageLinks?.thumbnail || right.imageLinks?.smallThumbnail)) -
        Number(Boolean(left.imageLinks?.thumbnail || left.imageLinks?.smallThumbnail)) ||
      (right.ratingsCount ?? 0) - (left.ratingsCount ?? 0);
  })[0];
}

export async function fetchGoogleBookMetadata(
  title: string,
  author: string | null,
  signal?: AbortSignal,
  language?: string,
): Promise<BookMetadata | null> {
  const key = GOOGLE_BOOKS_API_KEY ? `&key=${GOOGLE_BOOKS_API_KEY}` : '';

  // Try with author filter first, fall back to title-only if it yields nothing
  const queries = author
    ? [`intitle:"${title}" inauthor:"${author}"`, `intitle:"${title}"`]
    : [`intitle:"${title}"`];

  let items: any[] = [];
  for (const q of queries) {
    items = credibleItems(await queryBooks(q, key, signal, language), title, author, language);
    if (items.length > 0) break;
  }

  if (items.length === 0) return null;

  return parseItem(pickBest(items, title), title);
}

// Preserve the established Google Books → Open Library catalogue behavior.
export async function fetchGoogleBooksMetadata(
  title: string,
  author: string | null,
  options: DiscoveryOptions = {},
): Promise<BookMetadata | null> {
  let google: BookMetadata | null = null;
  let googleError: unknown;
  try {
    google = await fetchGoogleBookMetadata(title, author, options.signal, options.language?.split(/[-_]/)[0].toLowerCase());
  } catch (error) {
    throwIfAborted(options.signal);
    googleError = error;
  }
  throwIfAborted(options.signal);
  const complete = google && google.author && google.coverUrl && google.isbn &&
    google.description && google.pageCount && google.pageCount > 0;
  if (complete) return google;

  try {
    const fallback = await fetchOpenLibraryMetadata(title, google?.author ?? author, google?.isbn, options.signal);
    throwIfAborted(options.signal);
    if (!fallback) {
      if (googleError) throw googleError;
      return google;
    }
    if (options.language && fallback.language && fallback.language !== options.language.split(/[-_]/)[0].toLowerCase()) return google;
    if (!google) return fallback;
    // A translated work or differently named edition is not an enrichment of this edition.
    if (bookTextSimilarity(google.title, fallback.title) < 0.7 ||
      (google.language && fallback.language && google.language !== fallback.language)) return google;
    // Only merge edition-specific fields when the ISBN agrees. Otherwise choose
    // one whole record, keeping cover, ISBN and page count from the same edition.
    if (google.isbn && google.isbn === fallback.isbn) {
      return {
        ...google,
        author: google.author ?? fallback.author,
        authors: google.authors?.length ? google.authors : fallback.authors,
        publisher: google.publisher ?? fallback.publisher ?? null,
        coverUrl: google.coverUrl ?? fallback.coverUrl,
        coverSource: google.coverUrl ? google.coverSource : fallback.coverSource,
        description: google.description ?? fallback.description,
        pageCount: google.pageCount && google.pageCount > 0 ? google.pageCount : fallback.pageCount,
      };
    }
    // Cover wins over ISBN/completeness, without borrowing fields across editions.
    if (Boolean(google.coverUrl) !== Boolean(fallback.coverUrl)) return google.coverUrl ? google : fallback;
    const completeness = (book: BookMetadata) =>
      [book.author, book.coverUrl, book.isbn, book.description, book.pageCount && book.pageCount > 0]
        .filter(Boolean).length;
    return completeness(fallback) > completeness(google) ? fallback : google;
  } catch (error) {
    throwIfAborted(options.signal);
    if (google) return google;
    // Existing callers recognize this error class and display its message.
    throw new GoogleBooksError(googleError
      ? 'Could not retrieve book metadata from Google Books or Open Library. Please try again.'
      : 'Open Library lookup failed. Please try again.');
  }
}
