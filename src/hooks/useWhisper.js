import { useState, useCallback, useRef, useEffect } from 'react';

// Dynamically import transformers to handle errors better
let pipeline = null;
let env = null;

export function useWhisper(modelName = 'Xenova/whisper-tiny.en') {
  const [isModelLoaded, setIsModelLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [error, setError] = useState(null);
  const pipelineRef = useRef(null);
  const currentModelRef = useRef(null);
  const loadAttemptRef = useRef(0);

  // Load the Whisper model
  useEffect(() => {
    let cancelled = false;

    async function loadModel() {
      // Skip if already loaded with same model
      if (currentModelRef.current === modelName && pipelineRef.current) {
        setIsLoading(false);
        setIsModelLoaded(true);
        return;
      }

      setIsLoading(true);
      setIsModelLoaded(false);
      setLoadProgress(0);
      setError(null);
      loadAttemptRef.current += 1;
      const currentAttempt = loadAttemptRef.current;

      try {
        // Dynamically import transformers.js
        if (!pipeline) {
          console.log('Importing @huggingface/transformers...');
          const transformers = await import('@huggingface/transformers');
          pipeline = transformers.pipeline;
          env = transformers.env;

          // Configure transformers.js
          env.allowLocalModels = false;
          env.useBrowserCache = true;

          // Disable WASM SIMD if causing issues (for older browsers)
          if (env.backends?.onnx?.wasm) {
            env.backends.onnx.wasm.simd = true;
            env.backends.onnx.wasm.proxy = false;
          }
        }

        if (cancelled || currentAttempt !== loadAttemptRef.current) return;

        console.log(`Loading Whisper model: ${modelName}`);

        const transcriber = await pipeline(
          'automatic-speech-recognition',
          modelName,
          {
            progress_callback: (progress) => {
              if (cancelled || currentAttempt !== loadAttemptRef.current) return;
              if (progress.status === 'progress' && progress.total) {
                const percent = Math.round((progress.loaded / progress.total) * 100);
                setLoadProgress(percent);
              } else if (progress.status === 'done') {
                setLoadProgress(100);
              } else if (progress.status === 'ready') {
                setLoadProgress(100);
              }
            },
            // Use q8 quantization for smaller model size and better compatibility
            dtype: 'q8',
            device: 'wasm',
          }
        );

        if (cancelled || currentAttempt !== loadAttemptRef.current) return;

        pipelineRef.current = transcriber;
        currentModelRef.current = modelName;
        setIsModelLoaded(true);
        setIsLoading(false);
        setError(null);
        console.log('Whisper model loaded successfully');
      } catch (err) {
        if (cancelled || currentAttempt !== loadAttemptRef.current) return;
        console.error('Error loading Whisper model:', err);

        // Provide more helpful error messages
        let errorMessage = err.message || 'Unknown error';
        if (errorMessage.includes('Aborted')) {
          errorMessage = 'Model loading failed. Try refreshing the page or using a smaller model (whisper-tiny.en).';
        } else if (errorMessage.includes('memory')) {
          errorMessage = 'Not enough memory. Try closing other tabs or using whisper-tiny.en.';
        } else if (errorMessage.includes('network') || errorMessage.includes('fetch')) {
          errorMessage = 'Network error. Check your internet connection and try again.';
        }

        setError(errorMessage);
        setIsLoading(false);
      }
    }

    loadModel();

    return () => {
      cancelled = true;
    };
  }, [modelName]);

  // Transcribe audio blob
  const transcribe = useCallback(async (audioBlob, options = {}) => {
    if (!pipelineRef.current) {
      console.warn('Whisper model not loaded yet');
      return { text: '' };
    }

    const { skipSilenceCheck = false } = options;

    try {
      // Skip very small audio blobs (likely silence or noise) - but only for live transcription
      if (!skipSilenceCheck && audioBlob.size < 500) {
        console.log('Skipping tiny audio blob:', audioBlob.size, 'bytes');
        return { text: '' };
      }

      // Convert blob to array buffer
      const arrayBuffer = await audioBlob.arrayBuffer();

      // Decode audio using Web Audio API
      const audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: 16000
      });

      let audioBuffer;
      try {
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      } catch (decodeErr) {
        // If decoding fails, try with a copy of the buffer
        try {
          const bufferCopy = arrayBuffer.slice(0);
          audioBuffer = await audioContext.decodeAudioData(bufferCopy);
        } catch (e) {
          console.warn('Could not decode audio:', e);
          await audioContext.close();
          return { text: '' };
        }
      }

      // Get audio data as Float32Array (mono)
      const audioData = audioBuffer.getChannelData(0);

      // Check if audio has actual content (not just silence) - can be skipped for full recording
      if (!skipSilenceCheck) {
        // Sample a subset of the audio to check for silence (faster than checking all samples)
        const sampleSize = Math.min(audioData.length, 10000);
        const step = Math.floor(audioData.length / sampleSize);
        let maxAmplitude = 0;
        for (let i = 0; i < audioData.length; i += step) {
          const abs = Math.abs(audioData[i]);
          if (abs > maxAmplitude) maxAmplitude = abs;
        }

        if (maxAmplitude < 0.005) {
          // Audio is essentially silence
          console.log('Audio appears to be silence, skipping (max amplitude:', maxAmplitude.toFixed(4), ')');
          await audioContext.close();
          return { text: '' };
        }
      }

      // Resample to 16kHz if needed
      let processedAudio = audioData;
      if (audioBuffer.sampleRate !== 16000) {
        processedAudio = resampleAudio(audioData, audioBuffer.sampleRate, 16000);
      }

      // Close the audio context
      await audioContext.close();

      // Run transcription with error handling
      // Note: Don't pass language/task for English-only models (.en suffix)
      const result = await pipelineRef.current(processedAudio, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
      });

      return result;
    } catch (err) {
      console.error('Transcription error:', err);
      // Don't throw for minor errors, return empty result
      return { text: '' };
    }
  }, []);

  // Transcribe from audio URL or file
  const transcribeFromUrl = useCallback(async (url) => {
    if (!pipelineRef.current) {
      throw new Error('Whisper model not loaded');
    }

    try {
      // Note: Don't pass language/task for English-only models (.en suffix)
      const result = await pipelineRef.current(url, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
      });
      return result;
    } catch (err) {
      console.error('Transcription error:', err);
      throw err;
    }
  }, []);

  // Retry loading the model
  const retryLoad = useCallback(() => {
    setError(null);
    setIsLoading(true);
    setLoadProgress(0);
    pipelineRef.current = null;
    currentModelRef.current = null;
    // Force re-run of useEffect by incrementing attempt counter
    loadAttemptRef.current += 1;
  }, []);

  return {
    isModelLoaded,
    isLoading,
    loadProgress,
    transcribe,
    transcribeFromUrl,
    retryLoad,
    error
  };
}

// Helper function to resample audio
function resampleAudio(audioData, fromSampleRate, toSampleRate) {
  const ratio = fromSampleRate / toSampleRate;
  const newLength = Math.round(audioData.length / ratio);
  const result = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const srcIndexFloor = Math.floor(srcIndex);
    const srcIndexCeil = Math.min(srcIndexFloor + 1, audioData.length - 1);
    const t = srcIndex - srcIndexFloor;
    result[i] = audioData[srcIndexFloor] * (1 - t) + audioData[srcIndexCeil] * t;
  }

  return result;
}
