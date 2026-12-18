/** OpenAI extraction contract tests. Live model quality is checked separately. */
import { extractNoteOnly, extractBookInfo, amendNote, ExtractError } from '../extract';

function makeOpenAIResponse(input: Record<string, unknown>): Response {
  return {
    ok: true,
    json: async () => ({
      status: 'completed',
      output: [
        { type: 'reasoning', summary: [] },
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(input) }] },
      ],
    }),
  } as unknown as Response;
}

function makeTruncatedNoToolResponse(): Response {
  return {
    ok: true,
    json: async () => ({
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [],
    }),
  } as unknown as Response;
}

function makeOpenAIErrorResponse(status: number): Response {
  return { ok: false, status } as Response;
}

function makeOpenAINoToolResponse(): Response {
  return {
    ok: true,
    json: async () => ({ status: 'completed', output: [] }),
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  // Replace the global fetch with a Jest mock before each test.
  // Individual tests configure the mock's return value via mockResolvedValueOnce.
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.resetAllMocks();
});

// ---------------------------------------------------------------------------
// extractNoteOnly
// ---------------------------------------------------------------------------

describe('extractNoteOnly', () => {
  /**
   * Happy path: OpenAI returns a chapter reference AND a clean note.
   * Verifies that extractNoteOnly correctly parses the output_text message
   * and returns both fields as-is.
   */
  it('returns chapter and blocks when OpenAI responds with both fields', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        chapter: 'chapter 5',
        blocks: [{ type: 'thought', text: 'I found the section on decision fatigue particularly compelling.', location: null }],
      })
    );

    const result = await extractNoteOnly(
      'Just finished chapter 5. The decision fatigue section was really compelling.',
      'Test Book', 'Test Author'
    );

    expect(result.chapter).toBe('chapter 5');
    expect(result.blocks).toEqual([{ type: 'thought', text: 'I found the section on decision fatigue particularly compelling.', location: null }]);
  });

  /**
   * Transcripts often don't mention a chapter at all — e.g. "I read some
   * of this book today, really liked the part about X". OpenAI should return
   * null for chapter in this case, and extractNoteOnly must pass that through
   * without substituting a default.
   */
  it('returns null chapter when the transcript has no chapter reference', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        chapter: null,
        blocks: [{ type: 'thought', text: 'The section on habits was insightful.', location: null }],
      })
    );

    const result = await extractNoteOnly('Read some of it today. The habits section was insightful.', 'Test Book', 'Test Author');

    expect(result.chapter).toBeNull();
    expect(result.blocks).toEqual([{ type: 'thought', text: 'The section on habits was insightful.', location: null }]);
  });

  /**
   * When the OpenAI API returns a non-2xx status (e.g. 429 rate limit, 500
   * server error), extractNoteOnly should throw ExtractError with the status
   * code in the message. It must NOT silently return garbage data.
   */
  it('throws ExtractError when the OpenAI API returns a non-ok status', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAIErrorResponse(429));

    // Must throw ExtractError with the status code in the message so callers
    // can surface a meaningful error to the user (not a generic crash).
    await expect(
      extractNoteOnly('Some transcript text.', 'Test Book', 'Test Author')
    ).rejects.toThrow(ExtractError);
  });

  /**
   * If OpenAI returns a response without a output_text message (e.g. it refuses
   * or replies with plain text), extractNoteOnly must throw ExtractError
   * rather than returning undefined fields. This guards against silent data
   * corruption in the database.
   */
  it('throws ExtractError when OpenAI response contains no output_text message', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAINoToolResponse());

    await expect(
      extractNoteOnly('Some transcript text.', 'Test Book', 'Test Author')
    ).rejects.toThrow(ExtractError);
  });

  /**
   * Quote capture: when the user says "quote ... end quote", OpenAI should
   * return a quote block. This is the core new behavior in T03.
   */
  it('returns a quote block when the transcript contains a quote signal', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        chapter: null,
        blocks: [
          { type: 'thought', text: 'There was a great line in this chapter.', location: null },
          { type: 'quote', text: 'The value of a man resides in what he gives.', location: 'page 42' },
        ],
      })
    );

    const result = await extractNoteOnly(
      'There was a great line in this chapter. Quote: The value of a man resides in what he gives. End quote. Page 42.',
      'Test Book', 'Test Author'
    );

    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[0]).toEqual({ type: 'thought', text: 'There was a great line in this chapter.', location: null });
    expect(result.blocks[1]).toEqual({ type: 'quote', text: 'The value of a man resides in what he gives.', location: 'page 42' });
  });

  /**
   * Regression test for the bug where a long, quote-heavy note got cut off by
   * a fixed max_tokens ceiling, producing corrupted data. If the first attempt
   * comes back truncated (status: 'incomplete'), extractNoteOnly must
   * retry once with a larger budget rather than trusting the incomplete output.
   */
  it('retries with a larger budget when the first attempt is truncated', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeTruncatedNoToolResponse())
      .mockResolvedValueOnce(
        makeOpenAIResponse({
          chapter: null,
          blocks: [
            { type: 'quote', text: 'A long quote that needed more room to generate.', location: 'page 100' },
          ],
        })
      );

    const result = await extractNoteOnly('A very long transcript with several quotes.', 'Test Book', 'Test Author');

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result.blocks).toEqual([
      { type: 'quote', text: 'A long quote that needed more room to generate.', location: 'page 100' },
    ]);
  });

  /**
   * If the response is STILL truncated even after the retry, extractNoteOnly
   * must throw rather than persist incomplete/corrupted blocks — this is what
   * lets the caller fall back to a null note (raw transcript shown instead)
   * instead of writing bad data to the database.
   */
  it('throws ExtractError if still truncated after the retry', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeTruncatedNoToolResponse())
      .mockResolvedValueOnce(makeTruncatedNoToolResponse());

    await expect(
      extractNoteOnly('An extremely long transcript.', 'Test Book', 'Test Author')
    ).rejects.toThrow(ExtractError);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  /**
   * Defends against a malformed-but-structurally-present response — e.g.
   * OpenAI's tool call input is missing `blocks` entirely. Must throw rather
   * than let `undefined` flow through to JSON.stringify(undefined), which
   * would write invalid data to the database.
   */
  it('throws ExtractError when blocks is missing from the response', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({ chapter: null })
    );

    await expect(
      extractNoteOnly('Some transcript.', 'Test Book', 'Test Author')
    ).rejects.toThrow(ExtractError);
  });
});

// ---------------------------------------------------------------------------
// extractBookInfo
// ---------------------------------------------------------------------------

describe('extractBookInfo', () => {
  /**
   * Happy path: user clearly states the book title and author.
   * All four fields (title, author, chapter, note) should come back populated.
   */
  it('returns title, author, chapter, and blocks when the book is clearly mentioned', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        title: 'High Output Management',
        author: 'Andy Grove',
        chapter: 'chapter 3',
        blocks: [{ type: 'thought', text: 'I keep thinking about how leverage applies to my own work.', location: null }],
      })
    );

    const result = await extractBookInfo(
      "Finished chapter 3 of High Output Management by Andy Grove. Really makes me think about leverage in my own work."
    );

    expect(result.title).toBe('High Output Management');
    expect(result.author).toBe('Andy Grove');
    expect(result.chapter).toBe('chapter 3');
    expect(result.blocks).toEqual([{ type: 'thought', text: 'I keep thinking about how leverage applies to my own work.', location: null }]);
  });

  /**
   * CRITICAL: when the user speaks a note without mentioning any book — e.g.
   * "Just a quick thought about what I read today" — OpenAI should return
   * null for title. This is the trigger for the useRecording fallback that
   * routes the note to the most recently recorded book.
   *
   * If this returns a non-null title when it shouldn't, the app creates a
   * phantom book instead of attaching the note to the right one.
   */
  it('returns null title when the transcript mentions no book', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        title: null,
        author: null,
        chapter: null,
        blocks: [{ type: 'thought', text: "I keep coming back to this idea about compounding small habits.", location: null }],
      })
    );

    const result = await extractBookInfo(
      "Just a quick thought — I keep coming back to this idea about compounding small habits."
    );

    expect(result.title).toBeNull();
    expect(result.author).toBeNull();
    // blocks should still be extracted even without a book reference
    expect(result.blocks).toEqual([{ type: 'thought', text: "I keep coming back to this idea about compounding small habits.", location: null }]);
  });

  /**
   * Author is optional — user might say the title but not the author.
   * title should be populated; author should be null.
   */
  it('returns null author when the transcript does not mention one', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      makeOpenAIResponse({
        title: 'Thinking, Fast and Slow',
        author: null,
        chapter: null,
        blocks: [{ type: 'thought', text: 'The dual process theory really changed how I think about decisions.', location: null }],
      })
    );

    const result = await extractBookInfo(
      "Reading Thinking Fast and Slow. The dual process theory really changed how I think."
    );

    expect(result.title).toBe('Thinking, Fast and Slow');
    expect(result.author).toBeNull();
  });

  /**
   * Same error handling contract as extractNoteOnly: non-ok OpenAI response
   * must throw ExtractError, not return partial data.
   */
  it('throws ExtractError when the OpenAI API returns a non-ok status', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAIErrorResponse(500));

    await expect(
      extractBookInfo('Some transcript.')
    ).rejects.toThrow(ExtractError);
  });
});


describe('Responses API contract', () => {
  const note = { chapter: null, blocks: [{ type: 'thought', text: 'An idea.', location: null }] };

  it('sends Terra medium with strict schemas, existing OpenAI auth, and no storage', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAIResponse(note));
    await extractNoteOnly('An idea.', 'Test Book', null);
    const [url, options] = (global.fetch as jest.Mock).mock.calls[0];
    const body = JSON.parse(options.body);
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(options.headers.Authorization).toBe('Bearer test-openai-key');
    expect(body).toMatchObject({
      model: 'gpt-6.1-terra', reasoning: { effort: 'medium' }, store: false,
      text: { format: { type: 'json_schema', strict: true } },
    });
    function checkObjects(schema: any) {
      if (schema.type === 'object') expect(schema.additionalProperties).toBe(false);
      Object.values(schema.properties ?? {}).forEach(checkObjects);
      if (schema.items) checkObjects(schema.items);
    }
    checkObjects(body.text.format.schema);
    expect(body.max_output_tokens).toBeGreaterThan(25000);
  });

  it('increases the reasoning/output budget on truncation', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(makeTruncatedNoToolResponse())
      .mockResolvedValueOnce(makeOpenAIResponse(note));
    await extractNoteOnly('An idea.', 'Test Book', null);
    const budgets = (global.fetch as jest.Mock).mock.calls.map(([, options]) => JSON.parse(options.body).max_output_tokens);
    expect(budgets[1]).toBeGreaterThan(budgets[0]);
  });

  it.each([
    { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Declined' }] }] },
    { status: 'incomplete', incomplete_details: { reason: 'content_filter' }, output: [] },
    { status: 'failed', output: [] },
    { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{bad JSON' }] }] },
  ])('rejects refusals, failures, and malformed JSON without retrying (%#)', async response => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => response });
    await expect(extractBookInfo('Some transcript.')).rejects.toThrow(ExtractError);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed blocks rather than saving them', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAIResponse({
      chapter: null, blocks: [{ type: 'quote', text: 123, location: null }],
    }));
    await expect(extractNoteOnly('An idea.', 'Test Book', null)).rejects.toThrow(ExtractError);
  });

  it('does not trust parseable output when status is incomplete', async () => {
    const response: any = makeOpenAIResponse(note);
    const completed = await response.json();
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...completed, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }) })
      .mockResolvedValueOnce(makeOpenAIResponse(note));
    await expect(extractNoteOnly('An idea.', 'Test Book', null)).resolves.toEqual(note);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('applies amendments through the same OpenAI endpoint and preserves quote locations', async () => {
    const blocks = [{ type: 'quote' as const, text: 'A corrected quote.', location: 'page 4' }];
    (global.fetch as jest.Mock).mockResolvedValueOnce(makeOpenAIResponse({ blocks }));
    await expect(amendNote(blocks, 'Correct the quote.', 'Test Book', null)).resolves.toEqual(blocks);
    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.text.format.name).toBe('amend_reading_note');
    expect(body.text.format.schema.additionalProperties).toBe(false);
    expect(body.text.format.schema.properties.blocks.items.additionalProperties).toBe(false);
  });
});
