import React, { useState, useRef, useEffect } from 'react';
import './RecordingPanel.css';

function RecordingPanel({
  recordedBlob,
  callTranscript,
  isTranscribing,
  isModelLoaded,
  onTranscribe,
  onDownload,
  onExportTranscript,
  onClear
}) {
  const [videoUrl, setVideoUrl] = useState(null);
  const videoRef = useRef(null);

  // Create video URL when blob is available
  useEffect(() => {
    if (recordedBlob) {
      const url = URL.createObjectURL(recordedBlob);
      setVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    }
  }, [recordedBlob]);

  // Format file size
  const formatSize = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  // Copy transcript to clipboard
  const copyTranscript = () => {
    if (callTranscript.length === 0) return;

    const text = callTranscript
      .map(t => {
        const speaker = t.speakerName || 'Unknown';
        const timestamp = t.timestamp || '';
        return `[${timestamp}] ${speaker}: ${t.text}`;
      })
      .join('\n\n');

    navigator.clipboard.writeText(text).then(() => {
      alert('Transcript copied to clipboard!');
    });
  };

  return (
    <div className="recording-panel">
      <div className="panel-header">
        <h2>Recording Complete</h2>
        <button className="close-btn" onClick={onClear}>×</button>
      </div>

      {/* Video Preview */}
      <div className="video-section">
        <video
          ref={videoRef}
          src={videoUrl}
          controls
          className="video-player"
        />
        <div className="video-info">
          <span>Size: {formatSize(recordedBlob?.size || 0)}</span>
          <span>Type: {recordedBlob?.type || 'video/webm'}</span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="action-buttons">
        <button
          className="btn-primary"
          onClick={onTranscribe}
          disabled={isTranscribing || !isModelLoaded}
        >
          {isTranscribing ? 'Generating...' : 'View Call Transcript'}
        </button>
        <button
          className="btn-secondary"
          onClick={() => onDownload(`call-recording-${new Date().toISOString().slice(0, 10)}.webm`)}
        >
          Download Video
        </button>
      </div>

      {/* Transcription Progress */}
      {isTranscribing && (
        <div className="transcribing-status">
          <div className="spinner" />
          <span>Transcribing audio... This may take a while for long recordings.</span>
        </div>
      )}

      {/* Transcript Display */}
      {callTranscript.length > 0 && (
        <div className="transcript-section">
          <div className="section-header">
            <h3>Call Transcript</h3>
            <div className="transcript-actions">
              <button className="btn-small" onClick={copyTranscript}>
                Copy
              </button>
              <button className="btn-small" onClick={onExportTranscript}>
                Export .txt
              </button>
            </div>
          </div>
          <div className="transcript-content">
            {callTranscript.map((item, index) => (
              <div key={index} className={`transcript-item ${item.speaker ? `speaker-${item.speaker}` : ''}`}>
                <div className="transcript-header">
                  {item.speakerName && (
                    <span className={`speaker-name ${item.speaker || ''}`}>{item.speakerName}</span>
                  )}
                  <span className="timestamp">{item.timestamp}</span>
                </div>
                <span className="text">{item.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}

export default RecordingPanel;
