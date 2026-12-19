# English / Vietnamese testing

Language handling is automatic for each recording, including amendments. No language
selector is needed. The interface remains English. Notes retain Vietnamese/English
mixing; book titles and quotes retain their own language. Spoken quote boundaries
accept `quote … end quote`, `trích dẫn … hết trích dẫn`, and mixed pairs.

## Run locally

This requires an installed development build; Metro alone cannot update TestFlight.
Use **Syntopico (Dev)** and Metro (`npm start`), then reload the app.
For a first local iPhone installation, the maintainer builds with
`APP_VARIANT=development`, using the separate bundle ID `com.nnc.syntopico.dev`.
The phone must be paired, unlocked, and accessible to Xcode development services.
The developer app has its own library; the TestFlight library remains separate.
The development EAS profile now sets `APP_VARIANT=development` for iOS as well as
Android. On iOS only, the development config builds React Native from source to
avoid SDK 55's prebuilt-core debug linker issue (Expo issue #45960). Production
prebuilds keep the default prebuilt-core setting. After changing that setting,
regenerate the native project and run `pod install` before compiling.
The changes are JavaScript-only; no database migration or native dependency change
is required. An already installed standalone APK/TestFlight build needs a new build
to include this code; the older links in android-beta-testing.md do not include it.

Transcription now defaults to `gpt-transcribe`, with automatic language recognition
with both input languages allowed and a preservation prompt. The optional developer environment variable
`EXPO_PUBLIC_OPENAI_TRANSCRIPTION_MODEL` overrides that model; it is not a user
language control. Keep it unset for this trial. Extraction remains Terra / medium.

## Automated checks

```sh
npm test -- --runInBand
npm run typecheck
npm run test:live:bilingual
```

The live command loads `.env` / `.env.local`, uses real OpenAI and Google Books
credentials, makes paid model calls, and imports the production extraction and
metadata services. It does not record audio, access the app database, or run Jest
mocks. It writes a JSON report to the system temporary directory, prints each
scenario's result, and exits nonzero if any fail. Failures distinguish quality
assertions from service/network failures. To rerun one scenario:

```sh
npm run test:live:bilingual -- vi-native-book
```

Fixtures are in `scripts/fixtures/bilingual-notes.json`. Quotations in these fixtures
are synthetic test text, not verified passages from the named books. They test
preservation and must never be repaired from model memory.

Key live scenarios:

| Scenario | Required behavior |
| --- | --- |
| Vietnamese thought + English book/quote | Preserve `relevant`, English title and exact quote words |
| Vietnamese translated title/quote | Keep Tư duy nhanh và chậm and select a Vietnamese catalog result |
| Vietnamese original book | Find Tuổi thơ dữ dội despite Google storing the author as Quán Phùng |
| English-only regression | Keep English title, thought, chapter and quote |
| English thought + Vietnamese quote | Accept `quote … hết trích dẫn`, preserve both languages |
| Unidentified Vietnamese note | Return no title rather than inventing one |
| Vietnamese paraphrase | Store a thought, not a fabricated quote |
| Recording within an existing book | Extract Vietnamese thoughts and mixed quote markers without needing a title |
| Cross-language amendments | Correct Vietnamese speech, preserve an existing English quote/location, append an English thought |

Deterministic tests also cover composed/decomposed Unicode, missing accents,
author order, ambiguous local matches, cover-over-ISBN selection, conflicting
catalog authors, translation-safe fallbacks, automatic transcription requests,
and saving a recognized note during a catalog outage.

## Phone acceptance gate

Use natural speech, not just reading perfectly articulated scripts. For each case,
check the saved note and raw transcript, reopen the app, and check again. Keep
existing data; do not uninstall to update.

1. English baseline: name Thinking, Fast and Slow and Daniel Kahneman; say a chapter,
   an English thought, and `quote … end quote` with a page number.
2. Mixed input: speak Vietnamese about that English book. Include `relevant` or
   `workflow`, then an English quote inside `trích dẫn … hết trích dẫn`.
3. Vietnamese translation: name Tư duy nhanh và chậm, Daniel Kahneman, a chapter,
   and a Vietnamese quote. Check the Vietnamese title and cover. Missing ISBN is
   acceptable; it must not be borrowed from another edition.
4. Vietnamese original: name Tuổi thơ dữ dội and Phùng Quán. Check accents, selected
   book and readable text. Catalog author order may appear as Quán Phùng.
5. Record within a book without saying its title. Then amend the note in Vietnamese,
   and amend it again in English. Unchanged quotes and locations must survive.
6. Mix quote markers in both directions. Speak a paraphrase without explicit markers
   and verify it does not become a quote. Also try a short ambiguous note: on Home,
   unidentified books follow the existing unsaved-note alert; within a book, the note
   can save under that book.
7. Export JSON/Markdown and inspect Vietnamese accents, quote words and filename.
   Check font rendering, diacritics, line wrapping and italic quotes on both platforms.

Record the platform/build, exact steps, expected result, raw transcript and saved
blocks when sharing a failure. Use non-private test content. Separate speech errors
from extraction/catalog errors by comparing the raw transcript to the saved note.

Known limits: book identity still depends on the existing direct-save flow and its
manual wrong-book correction; this change does not add a new confirmation screen.
Translated titles are not automatically merged into one work. Catalog ranking is
heuristic, and quote fidelity is model-instructed rather than guaranteed. Full
microphone → saved note → reopen → amendment verification on a physical phone is
the remaining acceptance gate.

## Verification recorded on December 19, 2026

- Nine live transcript/extraction/catalog/amendment scenarios passed with Terra / medium.
- A temporary, synthetic Vietnamese recording generated with macOS Linh passed through
  the production transcription service and extraction. It retained Tuổi thơ dữ dội,
  Phùng Quán, chương 3 and both Vietnamese quote boundaries. This is an API smoke
  check, not an accent benchmark or a phone microphone test.
- All 65 automated tests and TypeScript checking passed; iOS and Android bundling passed.
- The development app reloaded successfully from Metro in the iOS simulator.
- Physical-phone acceptance remains outstanding. Do not treat the bilingual trial as
  device-verified until the checklist above passes.

A second synthetic audio probe, with clearly articulated Vietnamese and English
segments, preserved the English title/author, `relevant`, the exact English quote,
and Vietnamese markers through transcription and extraction. A Vietnamese-only TTS
voice reading all the English segments produced corrupted English words; extraction
preserved those corrupted words rather than reconstructing a quote. This is a
recorded limitation of that probe, and reinforces the need to test real bilingual
speakers and accents before acceptance.

Local iPhone setup: a signed Debug build of **Syntopico (Dev)**
(`com.nnc.syntopico.dev`) compiled successfully after refreshing Pods and enabling
the development-only source-build workaround. Signature verification passed.
The first direct install attempt was blocked by the phone being locked
(`kAMDMobileImageMounterDeviceLocked`); it did not install the app. Unlock the paired
phone and keep its screen awake before retrying. Metro QR codes connect an already
installed developer client; this local app build is installed through Xcode/device tools.

After the phone was unlocked, direct installation succeeded for
`com.nnc.syntopico.dev`, and device tools confirmed the app launched with the Metro
server URL. Metro was running and advertised the correct LAN bundle address.
Physical-phone local-network permission and visible Home/recording acceptance remain
user checks; installation/launch alone does not verify the bilingual capture flow.

## v1.1 release acceptance

The owner confirmed the Vietnamese flow functional on December 19, 2026 after
physical-iPhone recordings mixing Vietnamese and English identified Thinking, Fast
and Slow, The Emperor of All Maladies, Tuổi thơ dữ dội and Bạch Dạ Hành. A fresh
Bạch Dạ Hành lookup later succeeded after the first saved entry had no catalog
metadata; the historical request failure reason was not retained. Catalog gaps and
short-author matching remain follow-ups in BACKLOG.md. This acceptance covers
capture/book identification; it does not claim every quote/amendment/format case in
the broader phone checklist was manually verified.

The isolated 1.1.0 release checkout passed all 65 tests and TypeScript checking.
Production configuration resolves to Syntopico / com.nnc.syntopico and disables the
development-only React Native source-build workaround.
