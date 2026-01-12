import { useState, useCallback, useRef } from 'react';

export function useScreenCapture() {
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [error, setError] = useState(null);

  const streamRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const durationIntervalRef = useRef(null);
  const audioContextRef = useRef(null);
  const combinedStreamRef = useRef(null);

  // Separate audio streams for speaker detection
  const micStreamRef = useRef(null);
  const systemStreamRef = useRef(null);

  const onLiveAudioCallbackRef = useRef(null);
  const liveChunkIntervalRef = useRef(null);

  // Helper to convert audio blob to WAV format for Whisper
  const convertToWav = async (audioBlob) => {
    try {
      const arrayBuffer = await audioBlob.arrayBuffer();
      const audioContext = new AudioContext({ sampleRate: 16000 });

      let audioBuffer;
      try {
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      } catch (e) {
        // Try with a copy if first attempt fails
        const bufferCopy = arrayBuffer.slice(0);
        audioBuffer = await audioContext.decodeAudioData(bufferCopy);
      }

      // Convert to WAV
      const wavBlob = audioBufferToWav(audioBuffer);
      await audioContext.close();
      return wavBlob;
    } catch (err) {
      console.error('Error converting to WAV:', err);
      return audioBlob; // Return original if conversion fails
    }
  };

  // Create a new recorder for a stream
  const createRecorder = (stream, speaker) => {
    const audioMimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

    const recorder = new MediaRecorder(stream, {
      mimeType: audioMimeType,
      audioBitsPerSecond: 128000
    });

    const chunks = [];

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      if (chunks.length > 0 && onLiveAudioCallbackRef.current) {
        const audioBlob = new Blob(chunks, { type: audioMimeType });
        // Clear chunks array
        chunks.length = 0;

        // Only process if blob has meaningful size (> 500 bytes)
        if (audioBlob.size > 500) {
          console.log(`Processing ${speaker} audio chunk: ${(audioBlob.size / 1024).toFixed(2)}KB`);
          try {
            // Convert to WAV for better Whisper compatibility
            const wavBlob = await convertToWav(audioBlob);
            console.log(`Converted to WAV: ${(wavBlob.size / 1024).toFixed(2)}KB, sending to transcription...`);
            await onLiveAudioCallbackRef.current(wavBlob, speaker);
          } catch (err) {
            console.error(`${speaker} transcription error:`, err);
          }
        } else {
          console.log(`Skipping ${speaker} audio chunk - too small: ${audioBlob.size} bytes`);
        }
      }
    };

    return { recorder, chunks };
  };

  // Start live audio transcription with speaker separation
  const startLiveTranscription = useCallback(() => {
    if (!onLiveAudioCallbackRef.current) {
      console.log('No live audio callback set');
      return;
    }

    // Don't start if already running
    if (liveChunkIntervalRef.current) {
      console.log('Live transcription already running');
      return;
    }

    const hasMic = micStreamRef.current && micStreamRef.current.active;
    const hasSystem = systemStreamRef.current && systemStreamRef.current.active;

    console.log('Starting live transcription...');
    console.log('Mic stream available:', hasMic);
    console.log('System stream available:', hasSystem);

    if (!hasMic && !hasSystem) {
      console.warn('No audio streams available for live transcription');
      return;
    }

    // Function to record a chunk from both streams
    const recordChunk = () => {
      const currentHasMic = micStreamRef.current && micStreamRef.current.active;
      const currentHasSystem = systemStreamRef.current && systemStreamRef.current.active;

      // Record mic audio (Sales Rep / You)
      if (currentHasMic) {
        try {
          const { recorder } = createRecorder(micStreamRef.current, 'you');
          recorder.start();
          console.log('Started mic recording chunk');

          // Stop after chunk duration
          setTimeout(() => {
            if (recorder.state === 'recording') {
              recorder.stop();
              console.log('Stopped mic recording chunk');
            }
          }, 2500); // Leave more gap for processing
        } catch (err) {
          console.error('Error starting mic recorder:', err);
        }
      }

      // Record system audio (Customer)
      if (currentHasSystem) {
        try {
          const { recorder } = createRecorder(systemStreamRef.current, 'customer');
          recorder.start();
          console.log('Started system audio recording chunk');

          // Stop after chunk duration
          setTimeout(() => {
            if (recorder.state === 'recording') {
              recorder.stop();
              console.log('Stopped system audio recording chunk');
            }
          }, 2500);
        } catch (err) {
          console.error('Error starting system recorder:', err);
        }
      }
    };

    // Small delay before first chunk to ensure streams are ready
    setTimeout(() => {
      recordChunk();
      // Then record every 3 seconds
      liveChunkIntervalRef.current = setInterval(recordChunk, 3000);
      console.log('Live transcription started with 3-second chunks');
    }, 500);
  }, []);

  // Stop screen capture
  const stopCapture = useCallback(() => {
    console.log('Stopping capture...');

    // Stop chunk interval
    if (liveChunkIntervalRef.current) {
      clearInterval(liveChunkIntervalRef.current);
      liveChunkIntervalRef.current = null;
    }

    // Stop duration timer
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }

    // Stop media recorder
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }

    // Stop all streams
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (combinedStreamRef.current) {
      combinedStreamRef.current.getTracks().forEach(track => track.stop());
      combinedStreamRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(track => track.stop());
      micStreamRef.current = null;
    }
    // Don't stop system stream tracks as they're from display stream
    systemStreamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    setIsCapturing(false);
    setIsRecording(false);
    setError(null);
    console.log('Capture stopped');
  }, []);

  // Start screen capture with audio and video recording
  const startCapture = useCallback(async (options = {}) => {
    try {
      setError(null);
      setRecordedBlob(null);
      setRecordingDuration(0);
      recordedChunksRef.current = [];

      // Request screen capture WITH system audio
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: 'always',
          displaySurface: options.displaySurface || 'monitor',
          ...options.video
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          suppressLocalAudioPlayback: false
        }
      });

      streamRef.current = displayStream;

      // Store system audio stream separately for speaker detection (Customer audio)
      const systemAudioTracks = displayStream.getAudioTracks();
      console.log('System audio tracks from screen share:', systemAudioTracks.length);
      if (systemAudioTracks.length > 0) {
        systemStreamRef.current = new MediaStream(systemAudioTracks);
        console.log('System audio stream created for customer voice');
      } else {
        console.warn('No system audio available - make sure to share a tab/window with audio');
      }

      // Also capture microphone for your voice (Sales Rep)
      let micStream = null;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        micStreamRef.current = micStream;
        console.log('Microphone stream created for sales rep voice');
      } catch (micErr) {
        console.warn('Could not capture microphone:', micErr);
        console.warn('Sales rep voice will not be transcribed');
      }

      // Combine audio tracks for recording
      let combinedStream = displayStream;

      if (micStream && displayStream.getAudioTracks().length > 0) {
        // Mix system audio and mic audio together for the recording
        const audioContext = new AudioContext();
        audioContextRef.current = audioContext;

        const destination = audioContext.createMediaStreamDestination();

        // Add system audio
        const systemSource = audioContext.createMediaStreamSource(
          new MediaStream(displayStream.getAudioTracks())
        );
        systemSource.connect(destination);

        // Add mic audio
        const micSource = audioContext.createMediaStreamSource(micStream);
        micSource.connect(destination);

        // Create combined stream with video + mixed audio
        combinedStream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...destination.stream.getAudioTracks()
        ]);
      } else if (micStream) {
        // Only mic audio available
        combinedStream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...micStream.getAudioTracks()
        ]);
      }

      combinedStreamRef.current = combinedStream;

      // Create video element to capture frames
      const video = document.createElement('video');
      video.srcObject = displayStream;
      video.autoplay = true;
      video.muted = true;
      videoRef.current = video;

      // Create canvas for frame capture
      const canvas = document.createElement('canvas');
      canvasRef.current = canvas;

      // Wait for video to be ready
      await new Promise((resolve) => {
        video.onloadedmetadata = () => {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          resolve();
        };
      });

      // Start recording the combined stream (for final video)
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';

      const mediaRecorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 2500000,
        audioBitsPerSecond: 128000
      });

      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        if (recordedChunksRef.current.length > 0) {
          const blob = new Blob(recordedChunksRef.current, { type: mimeType });
          setRecordedBlob(blob);
        }
        setIsRecording(false);
      };

      // Start recording
      mediaRecorder.start(1000);
      setIsRecording(true);
      setIsCapturing(true);

      // Start live transcription if callback is already set
      if (onLiveAudioCallbackRef.current) {
        startLiveTranscription();
      }

      // Track duration
      const startTime = Date.now();
      durationIntervalRef.current = setInterval(() => {
        setRecordingDuration(Math.floor((Date.now() - startTime) / 1000));
      }, 1000);

      // Handle stream ending (user stops sharing)
      displayStream.getVideoTracks()[0].onended = () => {
        stopCapture();
      };

      return displayStream;
    } catch (err) {
      console.error('Screen capture error:', err);
      if (err.name === 'NotAllowedError') {
        setError('Screen capture was denied. Please allow screen sharing and enable audio.');
      } else {
        setError(err.message);
      }
      throw err;
    }
  }, [stopCapture, startLiveTranscription]);

  // Set callback for live audio chunks (for transcription)
  const setOnLiveAudio = useCallback((callback) => {
    onLiveAudioCallbackRef.current = callback;

    // If we're already capturing, start live transcription
    if (callback && isRecording) {
      startLiveTranscription();
    }
  }, [isRecording, startLiveTranscription]);

  // Capture a single frame as base64
  const captureFrame = useCallback(async (format = 'image/jpeg', quality = 0.8) => {
    if (!videoRef.current || !canvasRef.current) {
      return null;
    }

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);

      return canvas.toDataURL(format, quality);
    } catch (err) {
      console.error('Frame capture error:', err);
      return null;
    }
  }, []);

  // Get the recorded video blob
  const getRecordedBlob = useCallback(() => {
    return recordedBlob;
  }, [recordedBlob]);

  // Download the recorded video
  const downloadRecording = useCallback((filename = 'recording.webm') => {
    if (!recordedBlob) return;

    const url = URL.createObjectURL(recordedBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [recordedBlob]);

  // Extract audio from the recorded video for transcription
  const extractAudio = useCallback(async () => {
    if (!recordedBlob) {
      console.log('No recorded blob available');
      return null;
    }

    console.log('Extracting audio from recording, blob size:', (recordedBlob.size / 1024).toFixed(1), 'KB');

    try {
      const audioContext = new AudioContext();
      const arrayBuffer = await recordedBlob.arrayBuffer();

      let audioBuffer;
      try {
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      } catch (decodeErr) {
        console.warn('First decode attempt failed, trying with buffer copy...');
        const bufferCopy = arrayBuffer.slice(0);
        audioBuffer = await audioContext.decodeAudioData(bufferCopy);
      }

      console.log('Audio decoded, duration:', audioBuffer.duration.toFixed(1), 's');
      const wavBlob = audioBufferToWav(audioBuffer);
      console.log('WAV blob created, size:', (wavBlob.size / 1024).toFixed(1), 'KB');
      await audioContext.close();
      return wavBlob;
    } catch (err) {
      console.error('Error extracting audio:', err);
      // Return original blob as fallback
      console.log('Returning original blob as fallback');
      return recordedBlob;
    }
  }, [recordedBlob]);

  // Clear the recorded video
  const clearRecording = useCallback(() => {
    setRecordedBlob(null);
    setRecordingDuration(0);
    recordedChunksRef.current = [];
  }, []);

  // Get video stream for display
  const getVideoStream = useCallback(() => {
    return streamRef.current;
  }, []);

  // Get audio track from screen capture (if available)
  const getAudioTrack = useCallback(() => {
    if (combinedStreamRef.current) {
      const audioTracks = combinedStreamRef.current.getAudioTracks();
      return audioTracks.length > 0 ? audioTracks[0] : null;
    }
    return null;
  }, []);

  return {
    isCapturing,
    isRecording,
    recordedBlob,
    recordingDuration,
    startCapture,
    stopCapture,
    captureFrame,
    getRecordedBlob,
    downloadRecording,
    extractAudio,
    clearRecording,
    getVideoStream,
    getAudioTrack,
    setOnLiveAudio,
    error
  };
}

// Helper function to convert AudioBuffer to WAV blob
function audioBufferToWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const format = 1; // PCM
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

  // WAV header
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

  // Interleave samples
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
