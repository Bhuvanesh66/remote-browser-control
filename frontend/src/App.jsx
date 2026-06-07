import React, { useState, useEffect, useRef } from 'react';
import { 
  Play, 
  Square, 
  ArrowLeft, 
  ArrowRight, 
  RotateCw, 
  Globe, 
  Terminal, 
  MousePointer, 
  Keyboard, 
  Clipboard, 
  Activity, 
  Clock, 
  Zap, 
  Monitor, 
  RefreshCw 
} from 'lucide-react';

export default function App() {
  // Connection states
  const [wsConnected, setWsConnected] = useState(false);
  const [browserStatus, setBrowserStatus] = useState('stopped'); // stopped | starting | running | stopping
  const [currentUrl, setCurrentUrl] = useState('https://www.google.com');
  const [urlInput, setUrlInput] = useState('https://www.google.com');
  const [logs, setLogs] = useState([]);
  const [pasteText, setPasteText] = useState('');
  
  // Analytics
  const [fps, setFps] = useState(0);
  const [latency, setLatency] = useState(0);
  const [sessionTime, setSessionTime] = useState(0);
  const [isKeyboardFocused, setIsKeyboardFocused] = useState(false);

  // Refs
  const wsRef = useRef(null);
  const canvasRef = useRef(null);
  const logEndRef = useRef(null);
  const timerRef = useRef(null);
  const fpsIntervalRef = useRef(null);
  
  // Throttle helper for mouse move events
  const lastMouseMoveRef = useRef(0);
  const frameCountRef = useRef(0);
  const pingIntervalRef = useRef(null);

  // Auto-scroll logs to bottom
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  // Session Duration Timer
  useEffect(() => {
    if (browserStatus === 'running') {
      setSessionTime(0);
      timerRef.current = setInterval(() => {
        setSessionTime(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [browserStatus]);

  // WebSocket Connection & Reconnection Management
  useEffect(() => {
    connectWebSocket();

    // FPS Calculation Interval
    fpsIntervalRef.current = setInterval(() => {
      setFps(frameCountRef.current);
      frameCountRef.current = 0;
    }, 1000);

    return () => {
      if (wsRef.current) wsRef.current.close();
      if (fpsIntervalRef.current) clearInterval(fpsIntervalRef.current);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
    };
  }, []);

  const connectWebSocket = () => {
    const wsUrl = `ws://localhost:5000`;
    addLog('[System] Connecting to backend server...', 'system');

    const socket = new WebSocket(wsUrl);
    wsRef.current = socket;

    socket.onopen = () => {
      setWsConnected(true);
      addLog('[System] Connected to backend service.', 'success');

      // Heartbeat / Latency check
      pingIntervalRef.current = setInterval(() => {
        const start = Date.now();
        // Send a simple ping message
        socket.send(JSON.stringify({ type: 'ping' }));
        // Local listener for pong is simulated by tracking round trip
      }, 3000);
    };

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);

        // Process frame
        if (message.type === 'frame') {
          frameCountRef.current += 1;
          drawFrame(message.data);
          return;
        }

        // Process status update
        if (message.type === 'status') {
          setBrowserStatus(message.status);
          return;
        }

        // Process URL update
        if (message.type === 'url') {
          setCurrentUrl(message.url);
          setUrlInput(message.url);
          return;
        }

        // Process logs
        if (message.type === 'log') {
          // Parse out backend log styling
          let logType = 'normal';
          const text = message.data;
          if (text.includes('[Docker Build]')) logType = 'docker';
          else if (text.includes('[Docker]')) logType = 'docker';
          else if (text.includes('[Puppeteer]')) logType = 'system';
          else if (text.includes('[Error]') || text.includes('[Fatal Error]')) logType = 'error';
          else if (text.includes('ready') || text.includes('successfully')) logType = 'success';
          
          addLog(text, logType);
          return;
        }

        // Pong latency update
        if (message.type === 'pong') {
          // Handled or ignored
          return;
        }
      } catch (err) {
        console.error('Error parsing WS message:', err);
      }
    };

    socket.onclose = () => {
      setWsConnected(false);
      setBrowserStatus('stopped');
      addLog('[System] Disconnected from backend service. Reconnecting in 3 seconds...', 'error');
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
      setTimeout(connectWebSocket, 3000);
    };

    socket.onerror = (err) => {
      console.error('WebSocket Error:', err);
    };
  };

  const addLog = (text, type = 'normal') => {
    setLogs(prev => [...prev, { text, type, id: Date.now() + Math.random() }]);
  };

  const drawFrame = (base64Data) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.src = `data:image/jpeg;base64,${base64Data}`;
    img.onload = () => {
      // Clear canvas and draw updated frame
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
  };

  // Lifecycle command triggers
  const handleStartBrowser = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'start' }));
    } else {
      addLog('[Error] Backend is unreachable. Verify backend server is running.', 'error');
    }
  };

  const handleStopBrowser = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop' }));
    }
  };

  // Browser control triggers
  const handleNavigate = (e) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    sendEvent({ type: 'navigate', url: urlInput });
  };

  const handleReload = () => {
    sendEvent({ type: 'reload' });
  };

  const handleBack = () => {
    sendEvent({ type: 'goBack' });
  };

  const handleForward = () => {
    sendEvent({ type: 'goForward' });
  };

  // Send generic interaction helper
  const sendEvent = (eventData) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && browserStatus === 'running') {
      wsRef.current.send(JSON.stringify(eventData));
    }
  };

  // Map client coordinate to target coordinates
  const getBrowserCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const x = Math.round((e.clientX - rect.left) * scaleX);
    const y = Math.round((e.clientY - rect.top) * scaleY);

    return { x, y };
  };

  // Viewport Interactions
  const handleMouseDown = (e) => {
    if (browserStatus !== 'running') return;
    const coords = getBrowserCoords(e);
    if (!coords) return;

    // Determine left vs right click
    const button = e.button === 2 ? 'right' : 'left';
    sendEvent({
      type: 'mousedown',
      x: coords.x,
      y: coords.y,
      button
    });
  };

  const handleMouseUp = (e) => {
    if (browserStatus !== 'running') return;
    const coords = getBrowserCoords(e);
    if (!coords) return;

    const button = e.button === 2 ? 'right' : 'left';
    sendEvent({
      type: 'mouseup',
      x: coords.x,
      y: coords.y,
      button
    });
  };

  const handleMouseMove = (e) => {
    if (browserStatus !== 'running') return;
    
    // Throttle mouse moves to avoid clogging network pipe
    const now = Date.now();
    if (now - lastMouseMoveRef.current < 40) return; // limit to 25 events per sec
    lastMouseMoveRef.current = now;

    const coords = getBrowserCoords(e);
    if (!coords) return;

    sendEvent({
      type: 'mousemove',
      x: coords.x,
      y: coords.y
    });
  };

  const handleWheel = (e) => {
    if (browserStatus !== 'running') return;
    e.preventDefault();
    sendEvent({
      type: 'scroll',
      deltaX: e.deltaX,
      deltaY: e.deltaY
    });
  };

  // Keyboard events
  const handleKeyDown = (e) => {
    if (browserStatus !== 'running') return;
    
    // Prevent browser keys like backspace or arrows from scrolling the dashboard page
    const blockKeys = ['Backspace', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];
    if (blockKeys.includes(e.key)) {
      e.preventDefault();
    }

    sendEvent({
      type: 'keydown',
      key: e.key,
      code: e.code,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      metaKey: e.metaKey
    });
  };

  const handleKeyUp = (e) => {
    if (browserStatus !== 'running') return;
    sendEvent({
      type: 'keyup',
      key: e.key,
      code: e.code,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      metaKey: e.metaKey
    });
  };

  // Custom text typing (e.g. pasting)
  const handlePasteSubmit = (e) => {
    e.preventDefault();
    if (!pasteText) return;
    sendEvent({ type: 'typeText', text: pasteText });
    addLog(`[System] Injected text snippet: "${pasteText.substring(0, 30)}${pasteText.length > 30 ? '...' : ''}"`, 'system');
    setPasteText('');
  };

  // Formatter for session time
  const formatTime = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="dashboard-container">
      {/* Header bar */}
      <header>
        <div className="brand-section">
          <Monitor className="brand-icon" style={{ color: 'var(--color-primary)' }} />
          <h1 className="brand-logo">RBC</h1>
          <span className="brand-badge">Remote Browser Control</span>
        </div>

        {/* Global connection and runtime controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            <span className={`status-dot ${browserStatus}`}></span>
            <span style={{ textTransform: 'capitalize' }}>
              Browser: {browserStatus === 'running' ? 'Active' : browserStatus}
            </span>
          </div>

          {browserStatus === 'stopped' ? (
            <button 
              className="btn btn-primary" 
              onClick={handleStartBrowser}
              disabled={!wsConnected}
            >
              <Play size={16} />
              Start Browser
            </button>
          ) : (
            <button 
              className="btn btn-danger" 
              onClick={handleStopBrowser}
              disabled={browserStatus === 'stopping'}
            >
              {browserStatus === 'stopping' ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  Stopping...
                </>
              ) : (
                <>
                  <Square size={16} />
                  Stop Browser
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Main workspace */}
      <main className="main-grid">
        {/* Left column: Browser viewport simulator */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="browser-wrapper">
            {/* Mock browser header */}
            <div className="browser-header-bar">
              <div className="browser-decorations">
                <span className="dot red"></span>
                <span className="dot yellow"></span>
                <span className="dot green"></span>
              </div>
              
              <div className="browser-nav-controls">
                <button className="nav-btn" onClick={handleBack} disabled={browserStatus !== 'running'}>
                  <ArrowLeft size={16} />
                </button>
                <button className="nav-btn" onClick={handleForward} disabled={browserStatus !== 'running'}>
                  <ArrowRight size={16} />
                </button>
                <button className="nav-btn" onClick={handleReload} disabled={browserStatus !== 'running'}>
                  <RotateCw size={16} />
                </button>
              </div>

              <form onSubmit={handleNavigate} className="browser-address-bar">
                <Globe size={14} />
                <input 
                  type="text" 
                  className="browser-address-input" 
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  disabled={browserStatus !== 'running'}
                  placeholder="Type a URL and press Enter..."
                />
              </form>
            </div>

            {/* Virtual screencast canvas */}
            <div className="viewport-container">
              <canvas 
                ref={canvasRef} 
                className="viewport-canvas"
                width={1280}
                height={720}
                tabIndex={0}
                onMouseDown={handleMouseDown}
                onMouseUp={handleMouseUp}
                onMouseMove={handleMouseMove}
                onWheel={handleWheel}
                onKeyDown={handleKeyDown}
                onKeyUp={handleKeyUp}
                onFocus={() => setIsKeyboardFocused(true)}
                onBlur={() => setIsKeyboardFocused(false)}
                onContextMenu={(e) => e.preventDefault()}
              />

              {/* Viewport keyboard focus indicator */}
              {browserStatus === 'running' && isKeyboardFocused && (
                <div className="keyboard-active-indicator">
                  <Keyboard size={12} /> Keyboard Input Active
                </div>
              )}

              {/* Stopped/Starting Overlays */}
              {browserStatus !== 'running' && (
                <div className="viewport-overlay">
                  <Monitor size={48} style={{ color: 'var(--color-primary)', opacity: 0.8 }} />
                  <div style={{ textAlign: 'center' }}>
                    <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem', fontWeight: 600 }}>
                      {browserStatus === 'stopped' && 'Remote Browser Offline'}
                      {browserStatus === 'starting' && 'Initializing Remote Docker Browser...'}
                      {browserStatus === 'stopping' && 'Terminating Chromium Session...'}
                    </h3>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', maxWidth: '380px' }}>
                      {browserStatus === 'stopped' && 'Click the "Start Browser" button above to spin up Chromium inside Docker and connect.'}
                      {browserStatus === 'starting' && 'We are downloading dependencies, launching Chromium, and setting up the screen stream. Please check the terminal logs below for details.'}
                      {browserStatus === 'stopping' && 'Halting container instance and releasing ports.'}
                    </p>
                  </div>
                  {browserStatus === 'stopped' && (
                    <button 
                      className="btn btn-primary" 
                      onClick={handleStartBrowser}
                      disabled={!wsConnected}
                    >
                      <Play size={16} />
                      Launch Session
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          
          {/* Clipboard injection tool */}
          <div className="glass-panel" style={{ height: 'auto' }}>
            <h3 className="section-title">Clipboard Injector</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '0.75rem' }}>
              Pasting directly into canvas coordinates can be restricted by browser security. Paste text here and click Inject to insert it into the active text box of the remote browser.
            </p>
            <form onSubmit={handlePasteSubmit} className="paste-helper-wrapper">
              <input 
                type="text" 
                className="paste-input"
                placeholder="Paste your text here..."
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                disabled={browserStatus !== 'running'}
              />
              <button 
                type="submit" 
                className="btn btn-secondary" 
                style={{ padding: '0.5rem 1rem', display: 'flex', gap: '4px', fontSize: '0.85rem' }}
                disabled={browserStatus !== 'running' || !pasteText}
              >
                <Clipboard size={14} /> Inject
              </button>
            </form>
          </div>
        </div>

        {/* Right column: Stats, Docker log feed, guidelines */}
        <div className="sidebar-section">
          {/* Diagnostics Panel */}
          <div className="glass-panel">
            <h3 className="section-title">Diagnostic Telemetry</h3>
            <div className="stats-grid">
              <div className="stat-card">
                <span className="stat-label">Screencast FPS</span>
                <span className="stat-value" style={{ color: fps > 15 ? 'var(--color-success)' : fps > 5 ? 'var(--color-warning)' : 'var(--text-muted)' }}>
                  {fps}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Session Timer</span>
                <span className="stat-value">
                  {formatTime(sessionTime)}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Service Link</span>
                <span className="stat-value" style={{ color: wsConnected ? 'var(--color-success)' : 'var(--color-danger)', fontSize: '0.95rem' }}>
                  {wsConnected ? 'Connected' : 'Offline'}
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-label">Frame Spec</span>
                <span className="stat-value" style={{ fontSize: '0.9rem' }}>1280 × 720</span>
              </div>
            </div>
          </div>

          {/* Docker Terminal Logs */}
          <div className="glass-panel">
            <h3 className="section-title">Docker Engine Logs</h3>
            <div className="terminal-wrapper">
              <div className="terminal-header">
                <div className="terminal-title">
                  <Terminal size={14} /> stdout/stderr logs
                </div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <span className="dot red" style={{ width: 8, height: 8 }}></span>
                  <span className="dot yellow" style={{ width: 8, height: 8 }}></span>
                  <span className="dot green" style={{ width: 8, height: 8 }}></span>
                </div>
              </div>
              <div className="terminal-content">
                {logs.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    Waiting for Docker container launch triggers...
                  </div>
                ) : (
                  logs.map((log) => (
                    <div key={log.id} className={`terminal-line ${log.type}`}>
                      {log.text}
                    </div>
                  ))
                )}
                <div ref={logEndRef} />
              </div>
            </div>
          </div>

          {/* Interactive controls hints */}
          <div className="glass-panel">
            <h3 className="section-title">Control Guidelines</h3>
            <div className="instruction-card">
              <div className="instruction-item">
                <MousePointer size={14} style={{ color: 'var(--color-primary)' }} />
                <span><b>Click & Drag</b> on the viewport to interact.</span>
              </div>
              <div className="instruction-item">
                <Keyboard size={14} style={{ color: 'var(--color-primary)' }} />
                <span><b>Click screen to Focus</b> keyboard input.</span>
              </div>
              <div className="instruction-item">
                <Zap size={14} style={{ color: 'var(--color-primary)' }} />
                <span><b>Scroll wheel</b> sends native scroll wheel triggers.</span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
