import { foldBookText } from './bookText';

export type BookSource = 'google-books' | 'open-library' | 'tiki';
export type DiscoveryMetadata = {
  authors?: string[];
  language?: string | null;
  publisher?: string | null;
  externalId?: string | null;
  metadataSource?: BookSource;
  coverSource?: BookSource | null;
};
export type BookMetadata = DiscoveryMetadata & {
  // Legacy field, never the local book identity (SQLite owns that).
  googleBooksId: string | null;
  title: string;
  author: string | null;
  coverUrl: string | null;
  isbn: string | null;
  description: string | null;
  pageCount: number | null;
};
export type DiscoveryOptions = {
  /** Language of the requested edition, not of the speaker. */
  language?: string | null;
  preferredLanguage?: string | null;
  provider?: 'google-books' | 'tiki';
  signal?: AbortSignal;
};
export interface BookProvider {
  readonly source: BookSource;
  search(title: string, author: string | null, options?: DiscoveryOptions): Promise<BookMetadata[]>;
  details?(book: BookMetadata, options?: DiscoveryOptions): Promise<BookMetadata | null>;
}

export function discoveryLanguage(title: string, options: DiscoveryOptions = {}): string | undefined {
  if (options.language) return options.language.toLowerCase().split(/[-_]/)[0];
  // Vietnamese-specific letters plus common unaccented word pairs. Do not infer
  // an edition from transcript language: English titles occur in Vietnamese speech.
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu.test(title) ||
    /\b(dam bi|bi ghet|buc tranh|ky quai|cho toi|tuoi tho|tu duy|va cham|hoang tu|nha gia|gia kim|cay cam|ngot cua|cua toi|rung na|khong gia|gia dinh|dac nhan|nhan tam|tieng viet|cuoc song|hanh phuc|tinh yeu|con nguoi)\b/.test(foldBookText(title))) return 'vi';
  return options.preferredLanguage?.toLowerCase().split(/[-_]/)[0];
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('Book discovery cancelled');
    error.name = 'AbortError';
    throw error;
  }
}

/** Borrow covers only for an identified edition, retaining all book identity fields. */
export function withEditionCover(book: BookMetadata, candidate: BookMetadata): BookMetadata {
  const isbn = (value: string | null) => value?.replace(/[\s-]/g, '');
  if (book.coverUrl || !candidate.coverUrl || !book.isbn || isbn(book.isbn) !== isbn(candidate.isbn) ||
    (book.language && candidate.language && book.language !== candidate.language)) return book;
  return { ...book, coverUrl: candidate.coverUrl, coverSource: candidate.coverSource ?? candidate.metadataSource ?? null };
}
