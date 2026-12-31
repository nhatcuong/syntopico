/* Read-only live catalogue evaluation. No LLM calls. Run explicitly, not in Jest. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
for (const filename of ['.env', '.env.local']) {
  const fullPath = path.resolve(__dirname, '..', filename);
  if (fs.existsSync(fullPath)) process.loadEnvFile(fullPath);
}
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { tikiProvider } = require('../src/services/tiki.ts');
const { fetchGoogleBookMetadata } = require('../src/services/googleBooksCatalogue.ts');
const { bookTextSimilarity, foldBookText } = require('../src/services/bookText.ts');
const fixtures = require('./fixtures/book-discovery.json');
const rows = [];
const realFetch = global.fetch;
let metrics;
global.fetch = async (url, options) => {
  metrics.requests++;
  const response = await realFetch(url, options);
  metrics.statuses.push(response.status);
  if (response.ok) {
    const json = await response.clone().json();
    const titles = json.data?.map(p => foldBookText(p.name)) ?? json.items?.map(p => foldBookText(p.volumeInfo?.title ?? ''));
    if (titles) {
      metrics.rawResults = titles.length;
      metrics.repeatedTitles = titles.length - new Set(titles).size;
    }
  }
  return response;
};
(async () => {
  const cases = fixtures.flatMap(f => [f.title, f.title.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd')]
    .map(query => ({ ...f, query, language: 'vi' })));
  cases.push({ title: 'Dune', query: 'Dune', authors: ['Frank Herbert'], language: 'en' },
    { title: 'Thinking, Fast and Slow', query: 'Thinking, Fast and Slow', authors: ['Daniel Kahneman'], language: 'en' });
  for (const fixture of cases) {
    for (const provider of fixture.language === 'vi' ? ['tiki', 'google-books'] : ['google-books']) {
      metrics = { requests: 0, statuses: [], rawResults: 0, repeatedTitles: 0 };
      const start = Date.now();
      let book = null, error = null, normalizedResults = null;
      try {
        if (provider === 'tiki') {
          const results = await tikiProvider.search(fixture.query, null);
          normalizedResults = results.length;
          if (results[0]) book = await tikiProvider.details(results[0]);
        } else book = await fetchGoogleBookMetadata(fixture.query, null);
      } catch (e) { error = e.message; }
      const row = { query: fixture.query, provider, ...metrics, durationMs: Date.now() - start, normalizedResults,
        titleMatch: !!book && bookTextSimilarity(book.title.replace(/\([^)]*(?:tái bản|bìa|ấn bản|phiên bản)[^)]*\)/giu, ''), fixture.title) >= 0.7,
        editionLanguage: book?.language ?? null,
        authorMatch: book?.authors?.length ? fixture.authors.every(a => book.authors.some(b => bookTextSimilarity(a, b) >= 0.5)) : null,
        coverAvailable: !!book?.coverUrl, book, error };
      rows.push(row);
      console.log(JSON.stringify(row));
      // A conservative evaluation pace; no documented storefront quota was found.
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  const output = process.argv[2] ?? '/tmp/syntopico-book-discovery-results.json';
  fs.writeFileSync(output, JSON.stringify({ evaluatedAt: new Date().toISOString(), rows }, null, 2));
  console.log(`Saved ${rows.length} comparisons to ${output}`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
