import React from 'react';
import './ControlPanel.css';

function ControlPanel({
  isModelLoaded,
  whisperLoading,
  loadProgress,
  onStartScreenCapture,
  onStopScreenCapture,
  isCapturing,
  isRecording,
  recordingDuration,
  transcription,
  onClearTranscription,
  errors,
  onRetryWhisper
}) {
  // Format recording duration as MM:SS
  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="control-panel">
      {/* Loading Progress */}
      {whisperLoading && (
        <div className="loading-section">
          <span className="loading-label">Loading Whisper Model... {loadProgress}%</span>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${loadProgress}%` }}></div>
          </div>
        </div>
      )}

      {/* Error Display */}
      {errors.whisper && (
        <div className="error-msg">
          {errors.whisper}
          {onRetryWhisper && (
            <button className="btn-retry" onClick={onRetryWhisper}>
              Retry
            </button>
          )}
        </div>
      )}
      {errors.screen && <div className="error-msg">{errors.screen}</div>}

      {/* Recording Status */}
      {isRecording && (
        <div className="recording-status">
          <span className="rec-dot">●</span>
          <span className="rec-label">Recording</span>
          <span className="rec-duration">{formatDuration(recordingDuration)}</span>
        </div>
      )}

      {/* Record Phone Call Button */}
      <div className="controls">
        <button
          className={`btn-primary ${isCapturing ? 'recording' : ''}`}
          onClick={isCapturing ? onStopScreenCapture : onStartScreenCapture}
          disabled={!isModelLoaded && !whisperLoading}
        >
          <span className="btn-icon">{isCapturing ? '⏹' : '📞'}</span>
          {isCapturing ? 'Stop Recording Call' : 'Record Phone Call'}
        </button>
      </div>

      {/* Transcription Display */}
      <div className="transcription-section">
        <div className="section-header">
          <h3>Live Transcription</h3>
          {isRecording && <span className="recording-indicator">● Live</span>}
        </div>

        <div className="transcription-box">
          {transcription.length === 0 ? (
            <p className="placeholder">
              {isRecording
                ? "Listening for speech... Make sure to share a tab/window with audio for customer voice."
                : "Start a call to see live transcription. Share a browser tab or window that has the call audio."}
            </p>
          ) : (
            transcription.map((item, index) => (
              <div key={index} className={`transcription-item speaker-${item.speaker || 'unknown'}`}>
                <div className="speaker-header">
                  <span className={`speaker-name ${item.speaker || 'unknown'}`}>
                    {item.speakerName || 'Unknown'}
                  </span>
                  <span className="timestamp">{item.timestamp}</span>
                </div>
                <p className="text">{item.text}</p>
              </div>
            ))
          )}
        </div>

        {transcription.length > 0 && (
          <div className="transcription-actions">
            <button
              className="btn-small"
              onClick={onClearTranscription}
            >
              Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default ControlPanel;
