import React, { useState, useRef, useEffect } from 'react';
import './Overlay.css';

function Overlay({
  visible,
  response,
  isProcessing,
  onClose,
  onMinimize,
  transcription,
  isListening
}) {
  const [position, setPosition] = useState({ x: window.innerWidth - 420, y: 20 });
  const [isDragging, setIsDragging] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showTranscription, setShowTranscription] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const overlayRef = useRef(null);

  // Handle drag start
  const handleMouseDown = (e) => {
    if (e.target.closest('.overlay-controls') || e.target.closest('.overlay-tabs')) {
      return;
    }
    setIsDragging(true);
    dragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y
    };
  };

  // Handle drag
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;

      const newX = e.clientX - dragOffset.current.x;
      const newY = e.clientY - dragOffset.current.y;

      // Keep within viewport
      const maxX = window.innerWidth - (overlayRef.current?.offsetWidth || 400);
      const maxY = window.innerHeight - (overlayRef.current?.offsetHeight || 300);

      setPosition({
        x: Math.max(0, Math.min(newX, maxX)),
        y: Math.max(0, Math.min(newY, maxY))
      });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Auto-scroll to bottom when new content arrives
  const contentRef = useRef(null);
  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [response, transcription]);

  if (!visible) return null;

  return (
    <div
      ref={overlayRef}
      className={`overlay ${isMinimized ? 'minimized' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`
      }}
      onMouseDown={handleMouseDown}
    >
      <div className="overlay-header">
        <div className="overlay-title">
          <span className="overlay-icon">🤖</span>
          AI Assistant
          {isListening && <span className="listening-dot" />}
        </div>
        <div className="overlay-controls">
          <button
            className="overlay-btn minimize"
            onClick={() => setIsMinimized(!isMinimized)}
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            {isMinimized ? '□' : '−'}
          </button>
          <button
            className="overlay-btn close"
            onClick={onClose}
            title="Close"
          >
            ×
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          <div className="overlay-tabs">
            <button
              className={`tab-btn ${!showTranscription ? 'active' : ''}`}
              onClick={() => setShowTranscription(false)}
            >
              Response
            </button>
            <button
              className={`tab-btn ${showTranscription ? 'active' : ''}`}
              onClick={() => setShowTranscription(true)}
            >
              Transcription
              {transcription.length > 0 && (
                <span className="tab-badge">{transcription.length}</span>
              )}
            </button>
          </div>

          <div ref={contentRef} className="overlay-content">
            {showTranscription ? (
              transcription.length === 0 ? (
                <p className="placeholder">
                  {isListening ? 'Listening for speech...' : 'Start listening to capture audio'}
                </p>
              ) : (
                <div className="transcription-list">
                  {transcription.map((item, index) => (
                    <div key={index} className="transcription-entry">
                      <span className="entry-time">{item.timestamp}</span>
                      <span className="entry-text">{item.text}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <>
                {isProcessing ? (
                  <div className="processing">
                    <div className="processing-spinner" />
                    <span>Generating response...</span>
                  </div>
                ) : response ? (
                  <div className="response-text">{response}</div>
                ) : (
                  <p className="placeholder">
                    AI responses will appear here. Click "Get AI Response" to generate suggestions based on the transcription.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="overlay-footer">
            <div className="overlay-status">
              {isProcessing && <span className="status-processing">Processing</span>}
              {isListening && !isProcessing && <span className="status-listening">Listening</span>}
              {!isListening && !isProcessing && <span className="status-ready">Ready</span>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Overlay;
