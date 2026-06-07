# Remote Browser Control System - Implementation Plan

## Goal Description
Build a remote browser control system (similar to a lightweight, browser-based TeamViewer) where a user can spin up a Dockerized headless Chromium instance on demand and control it in real time from a modern, premium Web UI.

### Key Objectives:
- **Docker Control**: Spin up and destroy Chromium Docker containers locally via the Web UI.
- **Real-time Video/Frame Streaming**: Capture and stream Chromium's viewport frames back to the frontend with low latency.
- **Interactive Remote Control**: Translate frontend mouse clicks, movements, scroll events, and keyboard typing to the remote browser.
- **Premium User Experience**: Design a gorgeous dark-themed dashboard with glassmorphism, stateful panels, an interactive browser viewport, and a live terminal showing Docker container logs.

---

## Technical Architecture

```mermaid
graph TD
    Client[Web UI - React/Vite] <-->|WebSocket: Events & Frames| Backend[Node.js Server]
    Backend -->|Spawn Commands| Docker[Docker Daemon]
    Docker -->|Launch| Container[Chromium Headless Container]
    Backend <-->|CDP & Puppeteer| Container
```

### 1. Docker Container (Chromium Headless)
We will create a lightweight `Dockerfile` based on `node:20-slim`. It will:
- Install Chromium, standard fonts (essential for rendering non-ASCII text/emojis), and required X11/headless libraries.
- Expose port `9222` for Chrome DevTools Protocol (CDP).
- Run Chromium with flags optimised for Docker:
  `--headless`, `--remote-debugging-address=0.0.0.0`, `--remote-debugging-port=9222`, `--no-sandbox`, `--disable-gpu`, `--disable-dev-shm-usage`, `--window-size=1280,720`

### 2. Backend (Node.js & WebSockets)
The backend will run an Express server and a WebSocket (`ws`) server. It will handle:
- **Docker Lifecycle**: Check if Docker image exists (build if missing); start/stop/force-remove container on client requests.
- **Puppeteer Integration**: Once Chromium is healthy inside the container, connect via `puppeteer-core` using `browserURL: http://localhost:9222`.
- **CDP Screencasting**: Open a Chrome DevTools Protocol session on the active page and enable screencasting (`Page.startScreencast` at 80% JPEG quality) to stream viewport updates.
- **Input Forwarding**: Receive mouse/keyboard/scroll inputs from WebSocket and forward them to Chromium via Puppeteer APIs:
  - Clicks/Movement: `page.mouse.move(x, y)` and `page.mouse.click(x, y)`
  - Keyboard: `page.keyboard.down(key)` and `page.keyboard.up(key)`
  - Scroll: `page.mouse.wheel({ deltaX, deltaY })` or evaluation-based scroll
  - Navigation: `page.goto(url)`

### 3. Frontend (React / Vite)
A highly polished single-page application built using React and custom CSS variables.
- **Theme**: Dark glassmorphic design featuring custom gradients, glowing status dots, and transition micro-animations.
- **Main Interface**:
  - **Header**: Control buttons ("Start Browser", "Stop Browser") with animated status indicators.
  - **Browser Viewport**: A mock browser window (address bar, reload/back/forward controls) wrapping a custom `<canvas>` element. The canvas handles drawing the streamed frames and capturing user interactions.
  - **Stats & Logger Panel**: Terminal component streaming live Docker build/start logs, plus stats like latency (WS ping), active session timer, and frame FPS.
  - **Interaction Handling**:
    - Canvas-relative mouse coordinates scaled to the remote viewport ($1280 \times 720$).
    - Keydown/keyup listener enabled when the canvas has focus (`tabIndex={0}`).
    - A "Clipboard Paste Helper" input box for copy-pasting long text into the remote browser.

---

## User Review Required

> [!WARNING]
> **Docker Daemon Requirement**: The local Docker daemon must be running for this application to operate. Since it is currently offline, you will need to start Docker Desktop. The application will log errors to the console if it cannot connect to `npipe:////./pipe/dockerDesktopLinuxEngine`.

---

## Open Questions

> [!NOTE]
> 1. **Default Homepage**: Would you like the Chromium browser to load a default homepage on startup (e.g., `https://www.google.com` or a custom BLD page)?
> 2. **Docker Image Build**: The custom Docker image build takes about 1-2 minutes on the first run. Would you prefer us to automatically stream the build progress directly to the Web UI terminal? (We planned this by default as it makes for a fantastic UI experience!)

---

## Proposed Changes

### Docker Configuration
#### [NEW] [Dockerfile](file:///b:/bld%20assignment/docker/Dockerfile)
Create the custom lightweight Chromium image.

---

### Backend Components
#### [NEW] [package.json](file:///b:/bld%20assignment/backend/package.json)
Define Node.js backend dependencies (`express`, `ws`, `puppeteer-core`, `cors`).

#### [NEW] [server.js](file:///b:/bld%20assignment/backend/server.js)
Express & WebSocket server managing Docker CLI runs, connection to Chromium CDP, and bidirectional streaming.

---

### Frontend Components
#### [NEW] [package.json](file:///b:/bld%20assignment/frontend/package.json)
Vite + React configuration, including standard icon libraries (`lucide-react`).

#### [NEW] [index.html](file:///b:/bld%20assignment/frontend/index.html)
Root HTML file with custom title and Google Font integrations (e.g., *Inter* or *Outfit*).

#### [NEW] [src/index.css](file:///b:/bld%20assignment/frontend/src/index.css)
The design system core. Standard colors (sleek dark mode, electric cyan, violet neon accents), glassmorphism styles, glowing status frames, and animations.

#### [NEW] [src/App.jsx](file:///b:/bld%20assignment/frontend/src/App.jsx)
Main dashboard UI containing state variables (webSocket status, logs, browser frames, current page URL) and the remote control logic.

---

### Root Orchestration
#### [NEW] [package.json](file:///b:/bld%20assignment/package.json)
Root configuration with scripts to install dependencies and run both servers concurrently (`concurrently`).

---

## Verification Plan

### Automated Verification
We will verify server startup, package assembly, and compile correctness using local terminal checks.

### Manual Verification
1. Ensure Docker Desktop is running.
2. Launch the application with `npm run dev` at the root.
3. Open the UI at `http://localhost:5173`.
4. Click **Start Browser**. Check that the terminal panel streams docker build/run stdout logs.
5. Verify that a viewport image displays once Chromium starts, and the status changes to "Running".
6. Navigate to websites (e.g., `https://news.ycombinator.com`).
7. Test interactions:
   - Click links to navigate.
   - Hover and scroll up/down.
   - Click a text field, focus the canvas, and type letters.
   - Click **Stop Browser** to ensure the container stops and deletes correctly.
