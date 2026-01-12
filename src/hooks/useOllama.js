import { useState, useCallback, useRef, useEffect } from 'react';

export function useOllama(baseUrl = 'http://localhost:11434') {
  const [isConnected, setIsConnected] = useState(false);
  const [availableModels, setAvailableModels] = useState([]);
  const [error, setError] = useState(null);
  const abortControllerRef = useRef(null);

  // Check connection and get available models
  const checkConnection = useCallback(async () => {
    try {
      const response = await fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        const models = data.models?.map(m => m.name) || [];
        setAvailableModels(models);
        setIsConnected(true);
        setError(null);
        return models;
      } else {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (err) {
      console.error('Ollama connection error:', err);
      setIsConnected(false);
      setAvailableModels([]);
      setError('Cannot connect to Ollama. Make sure it is running.');
      return [];
    }
  }, [baseUrl]);

  // Send chat message to Ollama
  const chat = useCallback(async (model, prompt, systemPrompt = '') => {
    // Cancel any ongoing request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      const messages = [];

      if (systemPrompt) {
        messages.push({
          role: 'system',
          content: systemPrompt
        });
      }

      messages.push({
        role: 'user',
        content: prompt
      });

      const response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model,
          messages: messages,
          stream: false,
          options: {
            temperature: 0.7,
            top_p: 0.9,
          }
        }),
        signal: abortControllerRef.current.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      return data.message?.content || '';
    } catch (err) {
      if (err.name === 'AbortError') {
        return '';
      }
      console.error('Ollama chat error:', err);
      throw err;
    }
  }, [baseUrl]);

  // Stream chat for real-time responses
  const streamChat = useCallback(async function* (model, prompt, systemPrompt = '') {
    // Cancel any ongoing request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      const messages = [];

      if (systemPrompt) {
        messages.push({
          role: 'system',
          content: systemPrompt
        });
      }

      messages.push({
        role: 'user',
        content: prompt
      });

      const response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model,
          messages: messages,
          stream: true,
          options: {
            temperature: 0.7,
            top_p: 0.9,
          }
        }),
        signal: abortControllerRef.current.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n').filter(line => line.trim());

        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.message?.content) {
              yield data.message.content;
            }
          } catch (e) {
            // Skip malformed JSON
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Ollama stream error:', err);
        throw err;
      }
    }
  }, [baseUrl]);

  // Generate embeddings (for potential future use with screen content)
  const generateEmbedding = useCallback(async (model, text) => {
    try {
      const response = await fetch(`${baseUrl}/api/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model,
          prompt: text
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      return data.embedding;
    } catch (err) {
      console.error('Ollama embedding error:', err);
      throw err;
    }
  }, [baseUrl]);

  // Cancel ongoing request
  const cancelRequest = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  // Check connection on mount and URL change
  useEffect(() => {
    checkConnection();
  }, [checkConnection]);

  return {
    isConnected,
    availableModels,
    chat,
    streamChat,
    generateEmbedding,
    checkConnection,
    cancelRequest,
    error
  };
}
