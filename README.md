# Remote Browser Control System (Mini-TeamViewer for Browser)

A high-performance remote browser control system that runs entirely on your local machine. This project allows you to spin up a headless Chromium instance inside a Docker container on demand, streams its viewport to a web interface in real time, and translates mouse, scroll, and keyboard events back into the container.

---
🔗 [Demo Video](https://drive.google.com/file/d/1d2pw6ipzjzaLPhwcLinWs1dNIzV7QFuV/view?usp=drive_link)
---
## 📌 Problem Statement

The goal is to build a remote browser control system (akin to a mini-TeamViewer for the browser) where a user can spin up a headless Chromium instance inside a local Docker container on demand, see the browser screen streamed back in real-time, and control it interactively (clicking, scrolling, typing) through a web application.

This presents several technical challenges:
1. **Low-Latency Streaming**: Transferring the browser screen state in real-time without lag.
2. **Interactive Input Mapping**: Capturing mouse movements, clicks, scrolling, and keyboard actions on a web canvas and accurately translating them into virtual browser actions on a remote headless instance.
3. **Containerized Network Isolation**: Bypassing Chromium's built-in security policies (since Chromium v111) which block remote debugging connections originating outside of localhost (`127.0.0.1`), rendering standard port forwarding useless.
4. **Environment Startup Visibility**: Providing the user transparency during the multi-step initialization process (checking/building Docker images, launching containers, starting Chromium, and establishing DevTools links).

## 💡 Solution & Approach

Our implementation solves these challenges with a clean, high-performance architecture:

1. **Dockerized Environment with Port-Forwarding (The `socat` Bridge)**:
   We created a lightweight Docker image based on `node:20-slim` carrying Chromium, core font families, and `socat`.
   To bypass Chromium's security sandbox (which ignores `--remote-debugging-address=0.0.0.0` or blocks non-localhost origins), we start Chromium bound to `127.0.0.1:9223`. We then run `socat` listening on `0.0.0.0:9222` to proxy incoming traffic into `127.0.0.1:9223`. This forces Chromium to accept connection requests since they appear to originate locally.

2. **Bidirectional WebSocket Server (Node.js/Express & `ws`)**:
   We built a lightweight backend service that orchestrates the Docker container's lifecycle. It detects when Chromium is ready by polling the internal CDP HTTP interface (`127.0.0.1:9222/json/version`) and establishes a persistent connection using `puppeteer-core`. It starts a Chrome DevTools Protocol (CDP) screencast session on the browser page, transmitting live, high-frequency JPEG frames as base64-encoded strings over WebSockets to the client.

3. **React-Based Interactive Canvas & Live Logger UI**:
   The frontend features a dark-themed glassmorphism dashboard.
   - **Canvas Rendering**: Streamed JPEG frames are rendered on a `<canvas>` element, which manages mouse/keyboard inputs.
   - **Coordinate Translation**: Mouse clicks, drags, and move coordinates on the client's screen are dynamically scaled to the remote browser viewport's native size (1280x720).
   - **Keyboard Capture**: A focused canvas (via `tabIndex`) routes physical keystrokes, including modifier keys, directly to the backend.
   - **Clipboard Injection**: A text injector lets users paste long strings of text from their local clipboard into the remote browser inputs.
   - **Live Log Stream**: Stdio/stderr logs from the docker build and container startup are captured on the backend and streamed to a live, terminal-styled component on the webpage in real-time.

---

## 🚀 Key Features

- **Dockerized browser lifecycle**: Spin up and destroy Chromium containers dynamically via the web client.
- **High-performance streaming**: Uses Chrome DevTools Protocol (CDP) to stream page frames as low-latency JPEG screencasts over WebSockets.
- **Interactive controls**:
  - **Mouse events**: Left & right click, click & drag, hover/movement.
  - **Scroll support**: Transmits wheel scrolling directly to the page.
  - **Keyboard input**: Captures keypresses (with modifier support) when the viewport canvas is focused.
- **Address Bar & Navigation**: Fully operational address bar, back, forward, and reload controls.
- **Live Terminal Console**: Displays real-time stdout/stderr logs from the backend and Docker engine directly on the web page.
- **Telemetry Indicators**: Displays real-time frame rates (FPS), connection status, and active session timers.
- **Clipboard Injector**: Enables pasting large text segments from your host machine into the remote browser.

---

## 🛠️ Architecture

- **Frontend**: React (Vite) + Vanilla CSS (Glassmorphism design, dark mode).
- **Backend**: Node.js + Express + `ws` WebSocket server.
- **Container**: Debian-based Docker image containing Chromium, `socat` (port forwarding utility), and international/Unicode fonts.

### The Port Forwarding Solution
Recent versions of Chromium (v111+) reject remote debugging connections not originating from `127.0.0.1` for security reasons. Inside a Docker container, the host machine connects through the bridge gateway (usually `172.17.0.1`), which causes Chromium to reject the connection.

To bypass this restriction, our custom container starts Chromium on local-only port `9223`. It then runs `socat` to accept traffic on external port `9222` and forward it locally to `127.0.0.1:9223`. This tricks Chromium into believing all traffic is local, enabling seamless external control!

---

## 📋 Prerequisites

Before running the application, make sure you have:
1. **Node.js** (v18 or higher recommended).
2. **Docker Desktop** installed and running on your machine.

---

## 💻 Getting Started

### 1. Install Dependencies
Run the following helper script in the root directory to install all dependencies for both frontend, backend, and root workspaces:
```bash
npm run install-all
```

### 2. Start the Application
Run the development servers:
```bash
npm run dev
```
This command starts:
- The backend API & WebSocket server on `http://localhost:5000`
- The Vite frontend client on `http://localhost:5173`

### 3. Open the Web UI
Open your web browser and navigate to:
```
http://localhost:5173
```

---

## 🧪 Running Tests (Optional)
We have included a test script that exercises the end-to-end flow without requiring the frontend UI:
```bash
node backend/test_scratch.mjs
```
This script will open a WebSocket connection, launch the container, verify that the stream starts, print incoming logs, and then clean up the container after 35 seconds.
