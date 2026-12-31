# Language-aware book discovery

Tiki is available as an experimental, opt-in provider. The `testflight-internal` EAS profile enables it for the production app identity and targets only the existing internal `Team (Expo)` group; the ordinary production profile is unchanged. Build with `eas build --platform ios --profile testflight-internal --auto-submit`. This release remains on a PR branch for internal acceptance testing. Enable it with `EXPO_PUBLIC_TIKI_ENABLED=true` in the local Expo environment and restart Metro. Leaving the variable unset or setting it to `false` disables Tiki routing, alternative lookups and cover enrichment. No credentials are required for the tested Tiki endpoints. No new dependencies or infrastructure were added.

## API feasibility, checked 31 December 2026

Ordinary unauthenticated requests returned HTTP 200 and JSON from both:

- `https://tiki.vn/api/v2/products?q=Dam%20bi%20ghet&category=316&limit=12`
- `https://tiki.vn/api/v2/products/1476937`

The same endpoints and an actual cover load succeeded through React Native on the connected Android emulator. No cookies, guest tokens, browser impersonation, proxies or challenge handling were used. Search supports category `316` (Vietnamese books); the broader `8322` bookstore category includes other products and is not used by the integration. Results are checked against the primary category path, and detail records against their Vietnamese-book breadcrumbs/category.

| Metadata | Observed fields and limitations |
| --- | --- |
| Title | Search/detail `name`; retailer text and combos occur frequently |
| Author | Detail `authors[].name`; absent on search results; sometimes missing or incorrect even in details |
| Publisher | Detail `specifications[].attributes[]`, `code=manufacturer` is the publishing house; `publisher_vn` is the distributor and is not substituted |
| ISBN | Optional `isbn13`/`isbn` attribute supported; none of the 19 selected detail records in the final benchmark supplied one; SKU is never treated as ISBN |
| Page count | Optional `number_of_page` attribute |
| Language | Derived from the Vietnamese-book category; not inferred from the author's nationality |
| Images | Search `thumbnail_url`; detail `images` supplies base, small, medium and `large_url` variants. Both `/ts/product/` and legacy `/media/catalog/product/` assets occur |
| Resolution | Selected detail images decoded at 1200×1200, except the portrait *Rừng Na Uy* image at 1200×1909; square images often contain white margins |

The returned response headers did not advertise a storefront rate limit. A quota was not established by deliberately increasing traffic. Requests have a five-second timeout and no Tiki retries; 401/403/429, malformed JSON, network failures and timeouts fall back to the existing catalogue flow. The evaluation pauses one second between provider comparisons.

Tiki's [robots file](https://tiki.vn/robots.txt) did not disallow these two product paths when checked. This does not establish permission for external catalogue use or image reuse. Published [Open API documentation](https://open.tiki.vn/docs/docs/current/faqs/general-questions/) describes seller-store integration, a different service. Its [seller rate limit](https://open.tiki.vn/docs/docs/current/api-references/commons/common-exceptions/) must not be applied to undocumented storefront endpoints. No clear storefront quota or external cover reuse/caching permission was located. The guessed usage-terms URL returned 404. These uncertainties are why Tiki is off by default. Confirm applicable terms before enabling it for a released app. The implementation saves image URLs and adds no custom image download/cache; normal native image loading may still use the platform cache.

## Routing and compatibility

`googleBooks.ts` retains its existing exports for both capture paths. `bookDiscovery.ts` orchestrates providers; `googleBooksCatalogue.ts` retains Google Books → Open Library behavior. `bookProvider.ts` defines the shared metadata, search/detail interface and options. A further provider can implement that interface and be inserted into routing; no Serper, Goodreads or shared catalogue was added.

With Tiki enabled, Vietnamese requests try Tiki first, then the existing Google/Open Library flow on no acceptable result or failure. Other requests start with the existing flow. An ambiguous request can try Tiki if that flow has no result or fails. Explicit non-Vietnamese edition language prevents that automatic alternative lookup.

Language precedence is explicit edition language, Vietnamese query characteristics, then a preferred-language hint. Characteristics include Vietnamese-specific letters and common unaccented word pairs. This covers all ten requested titles with and without accents, but is intentionally a heuristic, not a comprehensive language detector. No extra LLM request is made. The app currently has no language preference or search-results picker; its voice resolution and existing “wrong book” experience are retained. Transcript language is not assumed to be book language.

Callers can supply `{ language: 'vi' }` for a Vietnamese edition of an English-word title such as *Mindset*, or `{ provider: 'google-books' }` / `{ provider: 'tiki' }` to request the alternative path. The feature flag still overrides an explicit Tiki choice. Explicit edition language, and inferred Vietnamese fallback language, constrain Google retrieval and reject conflicting Open Library editions. Ambiguous titles without context retain existing Google ranking.

`signal` supports cancellation throughout routing and provider calls. A cancelled lookup does not return a late record or start a fallback. No shared results state was introduced. Home-screen image measurements are keyed by URL and ignore callbacks after the current load changes. There was no debounced interactive search in the existing app to replace.

## Normalization, covers and persistence

Tiki search fetches up to 12 products and performs no detail fan-out. Combos/sets, non-Vietnamese-book categories, unrelated titles and stated-author conflicts are rejected. Leading “Sách” and gift/discount promotions are removed from display titles; edition annotations remain. Seller listings sharing title plus ISBN or image asset are deduplicated. Different covers and edition annotations remain separate when there is insufficient evidence to collapse them. Listings without gift promotions win ties. Only the selected result receives a detail request. A future picker can call `tikiProvider.search`, followed by `details` after selection.

Cover selection prefers a labeled clean front cover, otherwise the highest supplied resolution of the selected listing's main asset. It excludes known placeholder URLs and labeled advertisements, seller icons and badge assets. It does not guess higher-resolution URLs or borrow an arbitrary gallery image. Unlabeled advertising mockups cannot reliably be identified from these fields. Visual inspection found them for *Tư duy nhanh và chậm* and *Đắc nhân tâm*; this remains a quality limitation. High pixel dimensions alone do not guarantee a sharp original scan.

`BookCover` preserves aspect ratio and uses the existing placeholder when a URL fails. Google likewise prefers larger supplied image links and rejects known placeholder URL patterns. Missing images do not prevent saving a recognized book and note.

`enrichBookCover` and `withEditionCover` can borrow a Tiki cover only when ISBNs agree and known languages do not conflict. `updateBookCover` persists the cover and its provenance while retaining the SQLite ID, original metadata source, Google ID and reading sessions. Enrichment is an explicit service operation, not a background request added to every library render. Because the tested Tiki listings lacked ISBNs, those particular records cannot safely enrich an existing Google edition through this strict path. They can still be discovered as Tiki records. Title-only cross-edition image merging is deliberately avoided.

A nullable JSON `discovery_metadata` column stores authors, language, publisher, external provider ID, metadata source and cover source. Migration is additive and idempotent; it does not rewrite existing IDs, books or sessions. Startup runs migration before child screens query the library. Old records retain unknown provenance rather than having it invented. Version-2 backups accept the optional metadata, preserve it in new exports/imports, and still accept old backups.

## Live comparison

Run `npm run test:live:discovery -- /tmp/book-discovery-results.json`. This explicitly contacts Tiki even when the app feature flag is off, loads existing local Google Books configuration, and uses no LLM. It compares catalogue providers directly; the Google numbers below exclude Open Library and routing fallback. Metadata request counts exclude image loads. The checked-in [results](book-discovery-benchmark-2026-12-31.json) omit catalogue description text.

The final run used all ten requested titles, each accented and unaccented, with no author supplied, plus two English titles. Results are a small sample from one location and time; a repeat run changed some Tiki listing choices and latency.

| Metric, 20 Vietnamese queries | Tiki | Google Books |
| --- | ---: | ---: |
| Accepted title-matching record | 19/20 | 13/20 |
| Record declares Vietnamese language | 19/20 | 12/20 |
| Expected author(s) confirmed by word comparison | 16/20 | 11/20 |
| Author mismatch | 2/20 | 1/20 |
| Author unavailable, including no record | 2/20 | 8/20 |
| Cover URL available and decoded in native audit | 19/20 | 3/20 |
| Median metadata latency | 492 ms | 944.5 ms |
| Metadata latency range | 170–787 ms | 362–1162 ms |
| Metadata requests | 40 | 20 |
| Repeated raw display titles across all result pages | 59 | 28 |

A title match is not proof of correct author or exact edition. Duplicate-title counts are diagnostic; some are legitimate different editions. Tiki's normalized candidates still retain editions with different covers, rather than over-deduplicating them.

| Title | Tiki observations, accented / unaccented | Google Books observations, accented / unaccented |
| --- | --- | --- |
| Dám bị ghét | Cover in both; author absent / both authors present | Match without cover / no accepted match |
| Bức tranh kỳ quái | Uketsu and cover in both | Match without cover / no accepted match |
| Cho tôi xin một vé đi tuổi thơ | Selected detail rejected / special edition with author and cover | Author and cover / no accepted match |
| Tư duy nhanh và chậm | Cover shows Daniel Kahneman, but API incorrectly names Phillip Kerr in both | Correct author and cover / no accepted match |
| Hoàng tử bé | Author and legacy-path cover in both | Match without cover / no accepted match |
| Nhà giả kim | Paulo Coelho and cover in both | Michael Scott (wrong work) / title with missing author and declared English language |
| Cây cam ngọt của tôi | Author and cover in both | Match without cover / no accepted match |
| Rừng Na Uy | Author and portrait cover in both | Match without cover / no accepted match |
| Không gia đình | Author and cover in both; edition annotation retained | Match without cover in both |
| Đắc nhân tâm | Author and advertising mockup in both | Correct author and small cover / match without cover |

All selected image URLs were loaded through native `Image.getSize` in the Android harness. The three Google Vietnamese covers were 128 pixels wide and visibly Vietnamese editions. Tiki's selected covers for nine of the ten titles were visually inspected: seven titles had clean covers (including the special edition), while the two advertising mockups noted above remained. Both accented/unaccented *Dám bị ghét* cover variants were inspected. Retail white padding remains intact rather than being cropped or rewritten.

The bare *Dune* query returned a Swedish Google edition: an existing ambiguity in unqualified ranking, not a successful English-edition check. *Thinking, Fast and Slow* returned English metadata and a cover. A separate on-emulator lookup with `language: 'en'` and Daniel Kahneman verified the English path. Other languages were covered by routing tests, not a broad live catalogue sample.

## Validation and remaining checks

`npm run typecheck` and the full Jest suite passed: 11 suites, 101 tests. Coverage includes normalization, duplicate and combo filtering, language routing, flag behavior, author conflicts, alternative lookup, failures, timeout, cancellation, edition-safe cover borrowing, optional backup provenance and failed/replacement images.

An isolated Expo harness ran in the installed Android development client, with a separate test SQLite database and telemetry disabled. It checked real Tiki search → selected details → cover decode, production routing, a deliberately injected Tiki 503 followed by real Google fallback, and a real English lookup. A copied production database module differing only in test filename migrated a legacy row twice, retained its ID/Google ID, saved a Tiki record and note, and applied a cover to a Google record without changing its metadata source or losing its note. The full copied app then rendered the library and book screens with the cover and preserved note. No user library database was modified by the harness.

Physical-device and iOS verification remain outstanding. This did not record new microphone audio or rerun paid transcription/extraction evaluations; those services were unchanged. Before a public release, resolve storefront/image-use terms and review catalogue confirmation for unknown authors and unlabeled promotional images. Keep the flag off if those limitations are unacceptable.
