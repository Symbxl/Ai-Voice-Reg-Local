import React, { useState, useCallback, useEffect } from 'react';
import './App.css';
import ControlPanel from './components/ControlPanel';
import RecordingPanel from './components/RecordingPanel';
import { useWhisper } from './hooks/useWhisper';
import { useScreenCapture } from './hooks/useScreenCapture';

function App() {
  const [transcription, setTranscription] = useState([]);
  const [callTranscript, setCallTranscript] = useState([]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [userName, setUserName] = useState('Sales Rep');
  const [customerName, setCustomerName] = useState('Customer');
  const [userNameDetected, setUserNameDetected] = useState(false);
  const [customerNameDetected, setCustomerNameDetected] = useState(false);

  // Try to detect name from speech
  const detectNameFromSpeech = useCallback((text, alreadyDetected) => {
    if (alreadyDetected) return null;

    // Common introduction patterns
    const patterns = [
      /(?:hi|hello|hey),?\s+(?:this is|i'm|i am|my name is|it's|its)\s+([A-Z][a-z]+)/i,
      /(?:this is|i'm|i am|my name is)\s+([A-Z][a-z]+)/i,
      /^([A-Z][a-z]+)\s+(?:here|speaking)/i,
      /(?:call me|name's|names)\s+([A-Z][a-z]+)/i,
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) {
        const name = match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase();
        // Avoid common false positives
        const excludedWords = ['hi', 'hello', 'hey', 'yes', 'no', 'the', 'this', 'that', 'here', 'there', 'well', 'sure', 'okay'];
        if (!excludedWords.includes(name.toLowerCase()) && name.length > 1) {
          return name;
        }
      }
    }
    return null;
  }, []);

  const {
    isModelLoaded,
    isLoading: whisperLoading,
    loadProgress,
    transcribe,
    retryLoad: retryWhisper,
    error: whisperError
  } = useWhisper('Xenova/whisper-tiny.en');

  const {
    isCapturing,
    isRecording,
    recordedBlob,
    recordingDuration,
    startCapture,
    stopCapture,
    downloadRecording,
    extractAudio,
    clearRecording,
    setOnLiveAudio,
    error: screenError
  } = useScreenCapture();

  // Process audio chunks and transcribe (for live transcription)
  // Now accepts speaker parameter: 'you' or 'customer'
  const processAudio = useCallback(async (audioBlob, speaker = 'unknown') => {
    console.log(`[processAudio] Called with speaker: ${speaker}, blob size: ${(audioBlob.size / 1024).toFixed(2)}KB`);

    if (!isModelLoaded) {
      console.log('[processAudio] Model not loaded, skipping transcription');
      return;
    }

    try {
      console.log(`[processAudio] Transcribing ${speaker} audio...`);
      const result = await transcribe(audioBlob);

      if (result && result.text && result.text.trim()) {
        const text = result.text.trim();
        console.log(`[processAudio] Transcription result for ${speaker}: "${text}"`);

        // Filter out common Whisper artifacts, very short text, and hallucinations
        const isValidText = text.length > 2 &&
          !text.match(/^[.,!?\s]+$/) &&
          !text.match(/^(you|\.+|thanks for watching|thank you|bye|music|applause|\[.*\]|\(.*\))$/i) &&
          !text.includes('Subscribe') &&
          !text.includes('Like and');

        if (isValidText) {
          // Try to detect names from speech
          let detectedName = null;
          if (speaker === 'you') {
            detectedName = detectNameFromSpeech(text, userNameDetected);
            if (detectedName) {
              setUserName(detectedName);
              setUserNameDetected(true);
            }
          } else if (speaker === 'customer') {
            detectedName = detectNameFromSpeech(text, customerNameDetected);
            if (detectedName) {
              setCustomerName(detectedName);
              setCustomerNameDetected(true);
            }
          }

          setTranscription(prev => [...prev, {
            text: text,
            timestamp: new Date().toLocaleTimeString(),
            speaker: speaker,
            speakerName: speaker === 'you' ? (detectedName || userName) : speaker === 'customer' ? (detectedName || customerName) : 'Unknown'
          }]);
        }
      }
    } catch (err) {
      console.error('[processAudio] Transcription error:', err);
    }
  }, [isModelLoaded, transcribe, userName, customerName, userNameDetected, customerNameDetected, detectNameFromSpeech]);

  // Set up live transcription callback - always set it so it's ready when recording starts
  useEffect(() => {
    console.log('[App] Setting up live audio callback, model loaded:', isModelLoaded);
    setOnLiveAudio(processAudio);
  }, [isModelLoaded, setOnLiveAudio, processAudio]);

  // Process the full recording for transcript
  // Note: This won't have speaker separation since audio is mixed
  const transcribeRecording = useCallback(async () => {
    // If we have live transcription with speaker data, use that instead
    if (transcription.length > 0) {
      console.log('[transcribeRecording] Using live transcription data with speaker info');
      console.log('[transcribeRecording] Total entries:', transcription.length);
      console.log('[transcribeRecording] Speakers found:', [...new Set(transcription.map(t => t.speakerName))].join(', '));
      setCallTranscript([...transcription]);
      return;
    }

    if (!recordedBlob || !isModelLoaded) {
      console.log('Cannot transcribe: recordedBlob:', !!recordedBlob, 'isModelLoaded:', isModelLoaded);
      return;
    }

    console.log('Starting full recording transcription (no speaker data available)...');
    setIsTranscribing(true);
    setCallTranscript([]);

    try {
      console.log('Extracting audio from recording...');
      const audioBlob = await extractAudio();
      if (!audioBlob) {
        throw new Error('Could not extract audio from recording');
      }
      console.log('Audio extracted, size:', (audioBlob.size / 1024).toFixed(1), 'KB');

      const arrayBuffer = await audioBlob.arrayBuffer();
      const audioContext = new AudioContext({ sampleRate: 16000 });

      let audioBuffer;
      try {
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      } catch (decodeErr) {
        console.warn('First decode attempt failed, trying with buffer copy...');
        const bufferCopy = arrayBuffer.slice(0);
        audioBuffer = await audioContext.decodeAudioData(bufferCopy);
      }

      console.log('Audio decoded, duration:', audioBuffer.duration.toFixed(1), 's, channels:', audioBuffer.numberOfChannels);

      const chunkDuration = 30;
      const sampleRate = audioBuffer.sampleRate;
      const totalSamples = audioBuffer.length;
      const samplesPerChunk = chunkDuration * sampleRate;
      const numChunks = Math.ceil(totalSamples / samplesPerChunk);

      console.log('Processing', numChunks, 'chunks...');
      const transcriptParts = [];

      for (let i = 0; i < numChunks; i++) {
        console.log(`Processing chunk ${i + 1}/${numChunks}...`);
        const startSample = i * samplesPerChunk;
        const endSample = Math.min((i + 1) * samplesPerChunk, totalSamples);
        const chunkLength = endSample - startSample;

        const chunkBuffer = audioContext.createBuffer(
          audioBuffer.numberOfChannels,
          chunkLength,
          sampleRate
        );

        for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
          const sourceData = audioBuffer.getChannelData(channel);
          const destData = chunkBuffer.getChannelData(channel);
          for (let j = 0; j < chunkLength; j++) {
            destData[j] = sourceData[startSample + j];
          }
        }

        const chunkBlob = audioBufferToBlob(chunkBuffer);
        console.log(`Chunk ${i + 1} blob size:`, (chunkBlob.size / 1024).toFixed(1), 'KB');

        // Skip silence check for full recording transcription
        const result = await transcribe(chunkBlob, { skipSilenceCheck: true });

        if (result && result.text && result.text.trim()) {
          const text = result.text.trim();
          console.log(`Chunk ${i + 1} result:`, text);

          const startTime = formatTime(i * chunkDuration);
          const endTime = formatTime(Math.min((i + 1) * chunkDuration, audioBuffer.duration));

          transcriptParts.push({
            text: text,
            startTime,
            endTime,
            timestamp: `${startTime} - ${endTime}`,
            // No speaker info available for mixed audio
            speaker: null,
            speakerName: null
          });

          setCallTranscript([...transcriptParts]);
        } else {
          console.log(`Chunk ${i + 1}: No speech detected`);
        }
      }

      await audioContext.close();
      console.log('Transcription complete, total parts:', transcriptParts.length);
    } catch (err) {
      console.error('Recording transcription error:', err);
      setCallTranscript([{ text: 'Error transcribing recording: ' + err.message, timestamp: 'Error' }]);
    } finally {
      setIsTranscribing(false);
    }
  }, [recordedBlob, isModelLoaded, extractAudio, transcribe, transcription]);

  // Clear transcription
  const clearTranscription = useCallback(() => {
    setTranscription([]);
    setCallTranscript([]);
    setUserName('Sales Rep');
    setUserNameDetected(false);
    setCustomerName('Customer');
    setCustomerNameDetected(false);
  }, []);

  // Export transcript as text file
  const exportTranscript = useCallback(() => {
    const allTranscript = [...transcription, ...callTranscript];
    if (allTranscript.length === 0) return;

    const text = allTranscript
      .map(t => {
        const speaker = t.speakerName || 'Unknown';
        const timestamp = t.timestamp || '';
        return `[${timestamp}] ${speaker}: ${t.text}`;
      })
      .join('\n\n');

    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `call-transcript-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [transcription, callTranscript]);

  return (
    <div className="App">
      <div className="app-container">
        <ControlPanel
          isModelLoaded={isModelLoaded}
          whisperLoading={whisperLoading}
          loadProgress={loadProgress}
          onStartScreenCapture={startCapture}
          onStopScreenCapture={stopCapture}
          isCapturing={isCapturing}
          isRecording={isRecording}
          recordingDuration={recordingDuration}
          transcription={transcription}
          onClearTranscription={clearTranscription}
          errors={{ whisper: whisperError, screen: screenError }}
          onRetryWhisper={retryWhisper}
        />

        {recordedBlob && (
          <RecordingPanel
            recordedBlob={recordedBlob}
            callTranscript={callTranscript}
            isTranscribing={isTranscribing}
            isModelLoaded={isModelLoaded}
            onTranscribe={transcribeRecording}
            onDownload={downloadRecording}
            onExportTranscript={exportTranscript}
            onClear={clearRecording}
          />
        )}
      </div>
    </div>
  );
}

// Helper to format seconds as MM:SS
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

// Helper to convert AudioBuffer to Blob
function audioBufferToBlob(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const format = 1;
  const bitDepth = 16;

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;

  const data = [];
  for (let channel = 0; channel < numChannels; channel++) {
    data.push(audioBuffer.getChannelData(channel));
  }

  const samples = audioBuffer.length;
  const buffer = new ArrayBuffer(44 + samples * blockAlign);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples * blockAlign, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(view, 36, 'data');
  view.setUint32(40, samples * blockAlign, true);

  let offset = 44;
  for (let i = 0; i < samples; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = Math.max(-1, Math.min(1, data[channel][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

export default App;
