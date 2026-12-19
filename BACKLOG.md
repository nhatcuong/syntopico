# Product flow backlog

Collected December 19, 2026. These are follow-ups, not part of the v1.1 bilingual
release. The owner confirmed Vietnamese capture, mixed English words, and book
identification functional on a physical iPhone. Broader catalog recovery is deferred.

## P1 — Recover book details without risking notes

- [ ] Add **Retry book details** to an existing book. Refresh metadata without
  deleting the book, its notes, or its recordings. Keep user-provided fields intact.
- [ ] Distinguish catalog timeout/network failure, rate limit, no match, rejected
  candidates, and incomplete metadata. Preserve a bounded diagnostic trace with
  provider, status, duration, candidate count and selected volume ID; omit API keys
  and reading thoughts. Never describe an unrecorded failure as a proven no-match.
- [ ] Retry transient failures with a bounded backoff and respect Retry-After.
  Persist unfinished enrichment and resume it when the app reopens. Avoid stacked
  retry budgets or duplicate requests for the same book.
- [ ] Revisit incomplete locally matched books rather than caching missing fields
  forever. A successful retry must update one book instead of creating a duplicate.
- [ ] Separate successful note saving from optional metadata enrichment. Show a
  placeholder while details load and preserve the transcript/blocks through catalog
  outages. This is broader flow work, separate from Vietnamese support.

Acceptance: timeout then success, rate limiting, app restart during enrichment,
provider outage, genuine no-match, and refresh of a populated book all preserve notes.

## P1 — Make Google Books retrieval and edition selection more complete

- [ ] Retrieve the full volume record when search results omit fields or report
  zero pages. Confirmed examples: Bạch Dạ Hành's 2025 record supplies a real cover
  and 586 pages; Tướng về hưu's 2026 detail record supplies 301 pages.
- [ ] Broaden an incomplete author-filtered search with title-only candidates;
  deduplicate volume IDs and bound detail requests before selecting the best edition.
- [ ] Support abbreviated spoken authors. **Thiệp** should be evaluated against
  **Nguyễn Huy Thiệp / Huy Thiệp Nguyễn**, rather than losing to an authorless record
  because the current word-overlap threshold rejects a one-word name. Do not accept
  ambiguous short names without enough book evidence.
- [ ] Validate author aliases across scripts, e.g. **Higashino Keigo / Keigo Higashino /
  東野圭吾**. Treat unresolved equivalence separately from a conflicting author.
- [ ] Prefer a real cover among credible matches for the correct book and language.
  Keep ISBN, page count and cover from the same edition; do not assemble a fictional
  edition from several records. Verify that supplied image links are usable covers.
- [ ] Resolve work/title aliases across languages without silently merging distinct
  translations, volumes, or editions. Speech language must not select book language.

## P2 — Measure and handle Vietnamese catalog gaps

- [ ] Expand the live transcript/catalog evaluation with a representative Vietnamese
  sample, separating identity accuracy, edition accuracy, covers and page coverage.
- [ ] Keep regression cases for **Bạch Dạ Hành**, **Tướng về hưu**, **Tuổi thơ dữ dội**,
  **Tư duy nhanh và chậm**, and **Mở lòng — Đào Thanh Bình**. Record response outcomes
  rather than relying on a fixed result order or catalog count.
- [ ] Evaluate ISBN lookup and a suitable additional metadata source when Google
  and Open Library cannot supply the book. For a genuine no-match, retain the spoken
  title/author with a placeholder; never substitute a similarly titled book.
- [ ] Consider an optional cover/ISBN scan as a recovery path that preserves
  voice-first capture and avoids requiring manual typing.

Evidence: title/author searches found no matching Google record for Mở lòng by
Đào Thanh Bình (NXB Văn học, 2026). Five Vietnamese Tướng về hưu records lacked
cover links even in full-volume responses. These are coverage observations, not
proof of permanent absence or evidence that the app should invent missing data.

## P2 — Validate bilingual speech and make testing easier

- [ ] Maintain a small real-phone audio set for Vietnamese accents and English
  titles, author names and quotes embedded in Vietnamese speech. Synthetic speech
  is an integration smoke check, not a substitute for native-speaker acceptance.
- [ ] Expand quote/amendment acceptance: trích dẫn … hết trích dẫn, mixed English /
  Vietnamese boundaries, exact quote-word preservation, locations, and amendments
  spoken in a different language. Keep transcript-based cases inexpensive to maintain.
- [ ] Make development onboarding explicit: install Syntopico (Dev) first, then
  connect Metro. Provide a clear server URL/QR path and local-network permission
  instructions. Use standalone TestFlight builds for testing away from the Mac.
