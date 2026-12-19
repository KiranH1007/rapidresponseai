/**
 * Frontend API client bridging React triage components to the Express backend.
 *
 * Isolates payload encoding, response normalization, and stateless chat history
 * so UI components remain decoupled from transport details.
 */
import type {
  AnalysisResult,
  AudioPayload,
  ChatMessage,
  Location,
  ReportMode,
  VoiceLanguage,
} from '../types';

export interface StartAnalysisOptions {
  audio?: AudioPayload | null;
  language?: VoiceLanguage;
  reportMode?: ReportMode;
}

/**
 * Converts a browser Blob or File into a base64 inlineData payload.
 *
 * Args:
 *     blob (Blob): Validated image or audio media blob.
 *     mimeType (string): Normalized MIME type for the API payload.
 *
 * Returns:
 *     Promise<{ inlineData: { data: string, mimeType: string } }>: Base64 media part.
 */
const blobToGenerativePart = async (blob: Blob, mimeType: string) => {
  const base64Data = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result.split(',')[1] || '');
      }
    };
    reader.readAsDataURL(blob);
  });
  return {
    inlineData: { data: base64Data, mimeType },
  };
};

/**
 * Encodes a recorded browser audio Blob into an AudioPayload for `/api/analyze`.
 *
 * Args:
 *     blob (Blob): Recorded audio clip (`<= 15s`).
 *
 * Returns:
 *     Promise<AudioPayload>: Validated base64 audio payload.
 */
export const audioBlobToPayload = async (blob: Blob): Promise<AudioPayload> => {
  const rawType = (blob.type || 'audio/webm').split(';')[0].trim();
  const allowed: Array<AudioPayload['inlineData']['mimeType']> = [
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
  ];
  const mimeType = allowed.includes(rawType as AudioPayload['inlineData']['mimeType'])
    ? (rawType as AudioPayload['inlineData']['mimeType'])
    : 'audio/webm';
  return (await blobToGenerativePart(blob, mimeType)) as AudioPayload;
};

/**
 * Submits an emergency report to `/api/analyze` and returns a chat session adapter.
 *
 * Args:
 *     description (string): Incident text description (>= 10 characters).
 *     image (File | null): Optional scene photo (JPEG, PNG, or WebP).
 *     location (Location): Incident GPS or manually entered coordinates.
 *
 * Returns:
 *     Promise<{ analysis: AnalysisResult, chat: object, initialHistory: ChatMessage[] }>:
 *         Normalized triage analysis, chat stream handle, and initial conversation.
 *
 * Raises:
 *     Error: When the backend rejects the request or is unreachable.
 */
export const startAnalysisChat = async (
  description: string,
  image: File | null,
  location: Location,
  options: StartAnalysisOptions = {}
): Promise<{ analysis: AnalysisResult; chat: any; initialHistory: ChatMessage[] }> => {
  // Format optional image/audio payloads for JSON transmission to our backend
  const imagePayload = image ? await blobToGenerativePart(image, image.type) : null;

  // 1. Call our secure local backend instead of Google directly
  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description,
      location,
      image: imagePayload,
      ...(options.audio ? { audio: options.audio } : {}),
      ...(options.language ? { language: options.language } : {}),
      ...(options.reportMode ? { reportMode: options.reportMode } : {}),
    }),
  });

  if (!response.ok) {
    let errorMessage = 'Failed to connect to the backend server. Please verify the server is running.';
    try {
      const errorBody = await response.json();
      if (errorBody?.error) {
        errorMessage = errorBody.error;
      }
    } catch {
      // Keep default fallback error message when response is not JSON
    }
    throw new Error(errorMessage);
  }

  const data = await response.json();
  const normalizedAnalysis: AnalysisResult = {
    ...data.analysis,
    doNotDo: Array.isArray(data.analysis?.doNotDo) ? data.analysis.doNotDo : [],
    nearbyResources: Array.isArray(data.analysis?.nearbyResources) ? data.analysis.nearbyResources : [],
    clarifyingQuestions: Array.isArray(data.analysis?.clarifyingQuestions)
      ? data.analysis.clarifyingQuestions.slice(0, 2)
      : [],
  };
  
  // 2. We keep track of the AI's internal history state here
  let currentAiHistory = data.aiHistory;

  // 3. Create a "fake" chat object that mimics the Gemini SDK so `App.tsx` doesn't need to change
  const chat = {
    sendMessageStream: async function* ({ message }: { message: string }) {
      const chatRes = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            message,
            aiHistory: currentAiHistory,
            location
        })
      });

      if (!chatRes.ok) {
        let errorMessage = 'Chat request failed. Please try again.';
        try {
          const errBody = await chatRes.json();
          if (errBody?.error) {
            errorMessage = errBody.error;
          }
        } catch {
          // Keep default message when server response is not JSON
        }
        throw new Error(errorMessage);
      }

      const chatData = await chatRes.json();
      if (Array.isArray(chatData.aiHistory)) {
        currentAiHistory = chatData.aiHistory; // Update history for next message
      }
      
      // Yield the full response in one fake "stream" chunk
      yield { text: chatData.text || '' };
    }
  };

  return { analysis: normalizedAnalysis, chat, initialHistory: data.initialHistory };
};
