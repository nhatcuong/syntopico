/* Explicit, paid live evaluation. No Jest mocks; imports the production services. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
for (const filename of ['.env.local', '.env']) {
  const fullPath = path.join(root, filename);
  if (fs.existsSync(fullPath)) process.loadEnvFile(fullPath);
}
if (!process.env.EXPO_PUBLIC_OPENAI_API_KEY || !process.env.EXPO_PUBLIC_GOOGLE_BOOKS_API_KEY) {
  throw new Error('Configure real EXPO_PUBLIC_OPENAI_API_KEY and EXPO_PUBLIC_GOOGLE_BOOKS_API_KEY in .env');
}
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
// Bound a stalled live request without changing the production request body.
const networkFetch = global.fetch;
global.fetch = (url, options = {}) => networkFetch(url, {
  ...options,
  signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000),
});
const { extractBookInfo, extractNoteOnly, amendNote } = require('../src/services/extract.ts');
const { fetchBookMetadata } = require('../src/services/googleBooks.ts');
const { foldBookText, bookTextSimilarity } = require('../src/services/bookText.ts');
const fixtures = require('./fixtures/bilingual-notes.json');
const filter = process.argv[2];
const results = [];
// Compare words while allowing the model to clean punctuation/capitalization.
const words = text => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
async function run(id, action) {
  if (filter && !id.includes(filter)) return;
  const start = Date.now();
  try {
    const output = await action();
    results.push({ id, passed: true, durationMs: Date.now() - start, ...output });
    console.log(`PASS ${id} (${Math.round((Date.now() - start) / 1000)}s)`);
  } catch (error) {
    const kind = error instanceof assert.AssertionError ? 'quality' : 'service';
    results.push({ id, passed: false, kind, error: error.message, durationMs: Date.now() - start });
    console.error(`FAIL [${kind}] ${id}: ${error.message}`);
  }
}
(async () => {
  for (const fixture of fixtures) {
    await run(fixture.id, async () => {
      const note = await extractBookInfo(fixture.transcript);
      console.log(JSON.stringify({ id: fixture.id, note }));
      assert.equal(foldBookText(note.title ?? ''), foldBookText(fixture.title ?? ''), 'Stated title must retain its language');
      if (fixture.author) assert.ok(bookTextSimilarity(note.author ?? '', fixture.author) >= 0.5, 'Wrong author');
      else assert.equal(note.author, null, 'Do not invent an unspoken author');
      if (fixture.chapterContains) assert.ok(note.chapter?.includes(fixture.chapterContains), 'Missing chapter');
      const quotes = note.blocks.filter(block => block.type === 'quote');
      if (fixture.quote) {
        assert.equal(quotes.length, 1, 'Expected exactly one quote');
        assert.equal(words(quotes[0].text), words(fixture.quote), 'Quote words changed or translated');
        assert.ok(quotes[0].location?.includes(fixture.locationContains), 'Quote location lost');
      } else assert.equal(quotes.length, 0, 'Paraphrase or thought became a quote');
      const thoughts = note.blocks.filter(block => block.type === 'thought').map(block => block.text).join(' ').toLowerCase();
      for (const word of fixture.thoughtContains) assert.ok(thoughts.includes(word), `Thought lost original wording/language: ${word}`);
      assert.ok(!note.blocks.some(block => /hết trích dẫn|end quote|trích dẫn:/i.test(block.text)), 'Spoken marker leaked');
      let book = null;
      if (note.title) {
        book = await fetchBookMetadata(note.title, note.author);
        console.log(JSON.stringify({ id: fixture.id, book }));
        assert.ok(book, 'No catalog match');
        assert.ok(bookTextSimilarity(fixture.title, book.title) >= 0.7, 'Wrong catalog title');
        assert.equal(book.language, fixture.bookLanguage, 'Wrong book language/edition');
        if (fixture.author) assert.ok(bookTextSimilarity(book.author ?? '', fixture.author) >= 0.5, 'Wrong catalog author');
      }
      return { note, book };
    });
  }
  await run('pinned-book-vietnamese-note', async () => {
    const note = await extractNoteOnly('Chương 4. Trích dẫn: Keep the English words exactly. End quote. Trang 9. Mình thấy ý này khá useful.', 'Thinking, Fast and Slow', 'Daniel Kahneman');
    const quote = note.blocks.find(block => block.type === 'quote');
    assert.equal(words(quote?.text ?? ''), words('Keep the English words exactly.'));
    assert.ok(quote.location?.includes('9'));
    assert.ok(note.blocks.some(block => block.type === 'thought' && block.text.includes('useful') && /mình/i.test(block.text)));
    return { note };
  });
  await run('cross-language-amendments-preserve-quotes', async () => {
    const original = [
      { type: 'thought', text: 'Mình thấy ý này hữu ích cho matrix.' },
      { type: 'quote', text: 'Keep the English words exactly.', location: 'page 9' },
    ];
    const amended = await amendNote(original, 'Ý mình là metrics, sửa matrix thành metrics. Giữ nguyên trích dẫn.', 'Thinking, Fast and Slow', 'Daniel Kahneman');
    assert.deepEqual(amended.filter(block => block.type === 'quote'), original.filter(block => block.type === 'quote'));
    assert.ok(amended.some(block => block.type === 'thought' && block.text.includes('metrics') && /mình/i.test(block.text)));
    const updated = await amendNote(amended, 'Add this thought: I will try this tomorrow. Keep the existing note unchanged.', 'Thinking, Fast and Slow', 'Daniel Kahneman');
    for (const block of amended) assert.ok(updated.some(next => next.type === block.type && next.text === block.text), 'Existing language/content changed');
    assert.ok(updated.some(block => block.type === 'thought' && /try this tomorrow/i.test(block.text)));
    return { amended, updated };
  });
  assert.ok(results.length, 'No scenarios matched the filter');
  const reportPath = path.join(require('node:os').tmpdir(), `syntopico-bilingual-${Date.now()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify({ model: process.env.EXPO_PUBLIC_OPENAI_TEXT_MODEL || 'gpt-6.1-terra', results }, null, 2));
  console.log(`${results.filter(result => result.passed).length}/${results.length} passed. Report: ${reportPath}`);
  if (results.some(result => !result.passed)) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
