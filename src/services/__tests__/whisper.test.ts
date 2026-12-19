import { transcribeAudio, WhisperError } from '../whisper';

beforeEach(() => { global.fetch = jest.fn(); });

test('all captures use automatic language recognition with a preservation prompt', async () => {
  (fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ text: 'Mình thấy ý này useful.' }) });
  expect(await transcribeAudio('file:///recording.m4a')).toBe('Mình thấy ý này useful.');
  const [url, request] = (fetch as jest.Mock).mock.calls[0];
  expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
  const parts = Object.fromEntries(request.body.entries());
  expect(parts.model).toBe('gpt-transcribe');
  expect(parts.language).toBeUndefined();
  expect(request.body.getAll('languages[]')).toEqual(['en', 'vi']);
  expect(parts.prompt).toContain('Do not translate');
  expect(parts.prompt).toContain('hết trích dẫn');
});
test('rejects malformed transcripts rather than saving undefined', async () => {
  (fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });
  await expect(transcribeAudio('file:///recording.m4a')).rejects.toBeInstanceOf(WhisperError);
});
