/**
 * Frontend API client bridging React triage components to the Express backend.
 *
 * Isolates payload encoding, response normalization, and stateless chat history
 * so UI components remain decoupled from transport details.
 */
import type { AnalysisResult, Location, ChatMessage } from '../types';

/**
 * Converts a browser File into a base64 inlineData payload for `/api/analyze`.
 *
 * Args:
 *     file (File): Validated JPEG, PNG, or WebP image selected by the user.
 *
 * Returns:
 *     Promise<{ inlineData: { data: string, mimeType: string } }>: Base64 image part.
 */
const fileToGenerativePart = async (file: File) => {
  const base64EncodedDataPromise = new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
        if (typeof reader.result === 'string') {
            resolve(reader.result.split(',')[1]);
        }
    };
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
  };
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
  location: Location
): Promise<{ analysis: AnalysisResult; chat: any; initialHistory: ChatMessage[] }> => {
  
  // Format the image for JSON transmission to our backend
  let imagePayload = null;
  if (image) {
    imagePayload = await fileToGenerativePart(image);
  }

  // 1. Call our secure local backend instead of Google directly
  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        description,
        location,
        image: imagePayload
    })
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
