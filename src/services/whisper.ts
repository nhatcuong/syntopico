const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export class WhisperError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
    this.name = 'WhisperError';
  }
}

export async function transcribeAudio(fileUri: string): Promise<string> {
  if (!OPENAI_API_KEY || OPENAI_API_KEY === 'your_openai_api_key_here') {
    throw new WhisperError('OpenAI API key not set in .env');
  }

  const formData = new FormData();
  formData.append('file', {
    uri: fileUri,
    name: 'recording.m4a',
    type: 'audio/m4a',
  } as any);
  const model = process.env.EXPO_PUBLIC_OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe';
  formData.append('model', model);
  // These are both allowed input languages, not a selection of the main language.
  if (model === 'gpt-transcribe') {
    formData.append('languages[]', 'en');
    formData.append('languages[]', 'vi');
  }
  // No single-language constraint: every recording (including amendments) can switch languages.
  formData.append('prompt',
    'A reading journal in English or Vietnamese, possibly switching between both. ' +
    'Transcribe in the languages spoken. Preserve English words, book titles, author names, ' +
    'and quotations within Vietnamese speech, and Vietnamese within English. Do not translate. ' +
    'Spoken quotation markers may be quote, end quote, trích dẫn, hết trích dẫn.');

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const body = await response.text();
    throw new WhisperError(`Whisper API error: ${response.status}`, response.status);
  }

  const json = await response.json();
  if (typeof json.text !== 'string') throw new WhisperError('Transcription returned no text');
  return json.text;
}
