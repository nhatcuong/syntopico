import { fetchGoogleBooksMetadata } from './googleBooksCatalogue';
import { fetchTikiMetadata, tikiEnabled } from './tiki';
import { BookMetadata, BookProvider, DiscoveryOptions, discoveryLanguage, throwIfAborted, withEditionCover } from './bookProvider';

export const googleBooksProvider: BookProvider = {
  source: 'google-books',
  async search(title, author, options) {
    const book = await fetchGoogleBooksMetadata(title, author, options);
    return book ? [book] : [];
  },
};

export async function fetchBookMetadata(title: string, author: string | null, options: DiscoveryOptions = {}): Promise<BookMetadata | null> {
  throwIfAborted(options.signal);
  const enabled = tikiEnabled();
  const vietnamese = discoveryLanguage(title, options) === 'vi';
  const tikiFirst = enabled && (options.provider === 'tiki' || (!options.provider && vietnamese));
  const tiki = async () => {
    try {
      const result = await fetchTikiMetadata(title, author, options);
      throwIfAborted(options.signal);
      return result;
    } catch {
      throwIfAborted(options.signal);
      return null;
    }
  };
  if (tikiFirst) {
    const result = await tiki();
    if (result) return result;
  }
  let google: BookMetadata | null;
  try {
    google = await fetchGoogleBooksMetadata(title, author, vietnamese && !options.language ? { ...options, language: 'vi' } : options);
    throwIfAborted(options.signal);
  } catch (error) {
    throwIfAborted(options.signal);
    // Ambiguous title: an alternative provider is useful when the usual flow fails.
    if (enabled && !tikiFirst && !options.provider && !options.language) {
      const alternative = await tiki();
      if (alternative) return alternative;
    }
    throw error;
  }
  if (!google && enabled && !tikiFirst && !options.provider && !options.language) return tiki();
  return google;
}

/** Optional edition-safe cover enrichment; never changes provider or local identity. */
export async function enrichBookCover(book: BookMetadata, options: DiscoveryOptions = {}): Promise<BookMetadata> {
  if (book.coverUrl || !book.isbn || !tikiEnabled()) return book;
  try {
    const candidate = await fetchTikiMetadata(book.title, book.author, options);
    throwIfAborted(options.signal);
    return candidate ? withEditionCover(book, candidate) : book;
  } catch {
    throwIfAborted(options.signal);
    return book;
  }
}
