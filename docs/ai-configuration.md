# AI configuration

Voice transcription uses OpenAI `gpt-transcribe` with automatic English/Vietnamese recognition. Book identification, note extraction,
and spoken amendments use OpenAI Responses with strict JSON schemas.

Configure the text model in the local `.env` file:

```dotenv
EXPO_PUBLIC_OPENAI_TRANSCRIPTION_MODEL=gpt-transcribe
EXPO_PUBLIC_OPENAI_TEXT_MODEL=gpt-6.1-terra
EXPO_PUBLIC_OPENAI_REASONING_EFFORT=medium
```

Both services use the existing `EXPO_PUBLIC_OPENAI_API_KEY`. The model and effort
above are also the defaults if those settings are absent. Restart Expo and reload
the app after changing `.env`; these settings are bundled into the JavaScript.
Distributed builds need to be rebuilt or updated to receive new values.

The extraction prompt supports identifying a book from distinctive plot clues.
Insufficient clues still return a null title through the existing fallback flow.
The migration does not introduce a new confirmation screen.

Responses budgets include reasoning tokens as well as visible output. Extraction
reserves room for reasoning and retries once with a larger budget on token-limit
truncation. It rejects incomplete output, refusals, and malformed note blocks.

## Verification

On December 18, 2026, all 53 automated tests and TypeScript checking passed in
the original shared workspace. On the isolated branch stacked on the book hero
PR, all 21 extraction tests pass. The full suite has five recording-test failures
and TypeScript reports four errors; the unchanged base reproduces the same
failures and errors. Validation reused the shared workspace dependencies. Live calls through the extraction service with Terra / medium verified explicit book
and chapter extraction, the plot-only phrase “The guy killed the grand mother
with an axe” identifying *Crime and Punishment*, filler returning no title,
quote locations, and amendments preserving quotes. These are smoke checks, not
a model-quality benchmark.

Full device verification is still required before treating the integration as
complete: record a note, verify transcription and book matching, save it, reopen
it, and apply a spoken amendment. Also exercise a plot-only book reference and
the existing fallback when no book can be identified.

Before distribution, move API credentials and requests to a server endpoint;
`EXPO_PUBLIC_*` values are included in the app bundle.

## Bilingual capture in v1.1

Main language is identified automatically for each recording and amendment. Titles,
quotes and mixed-language words retain their original language. Vietnamese quote
markers are supported. See [bilingual testing](bilingual-testing.md). The owner
confirmed Vietnamese capture and book identification functional on a physical iPhone.
The broader quote/amendment acceptance matrix remains documented there.
