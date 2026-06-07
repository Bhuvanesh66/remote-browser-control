import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import cors from 'cors';
import { spawn, exec } from 'child_process';
import puppeteer from 'puppeteer-core';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;
const CONTAINER_NAME = 'remote-chromium-session';
const IMAGE_NAME = 'remote-chromium';
const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 720;

// State management
let currentStatus = 'stopped'; // 'stopped' | 'starting' | 'running' | 'stopping'
let browserInstance = null;
let pageInstance = null;
let cdpSession = null;
let activeClients = new Set();
let autoCleanupTimeout = null;

// Send status update to all connected WebSocket clients
function broadcastStatus(status) {
  currentStatus = status;
  const message = JSON.stringify({ type: 'status', status });
  activeClients.forEach((client) => {
    if (client.readyState === 1) client.send(message);
  });
}

// Send logs to all connected WebSocket clients
function broadcastLog(data) {
  console.log(data.trim());
  const message = JSON.stringify({ type: 'log', data: data.trim() });
  activeClients.forEach((client) => {
    if (client.readyState === 1) client.send(message);
  });
}

// Helper to run shell command and return promise
function runCommand(cmd, args, onStdout = () => {}, onStderr = () => {}) {
  return new Promise((resolve, reject) => {
    broadcastLog(`[System] Executing: ${cmd} ${args.join(' ')}`);
    const proc = spawn(cmd, args, { shell: true });

    proc.stdout.on('data', (data) => {
      const text = data.toString();
      onStdout(text);
    });

    proc.stderr.on('data', (data) => {
      const text = data.toString();
      onStderr(text);
    });

    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command exited with code ${code}`));
    });
  });
}

// Check if Docker image exists
async function checkDockerImageExists() {
  return new Promise((resolve) => {
    exec(`docker image inspect ${IMAGE_NAME}`, (error) => {
      if (error) {
        resolve(false); // image doesn't exist
      } else {
        resolve(true); // image exists
      }
    });
  });
}

// Build Docker image
async function buildDockerImage() {
  broadcastLog('[Docker] Building Chromium Docker image. This may take 1-2 minutes on first run...');
  const dockerfileDir = path.join(__dirname, '..', 'docker');
  await runCommand(
    'docker',
    ['build', '-t', IMAGE_NAME, dockerfileDir],
    (stdout) => broadcastLog(`[Docker Build] ${stdout}`),
    (stderr) => broadcastLog(`[Docker Build] ${stderr}`)
  );
  broadcastLog('[Docker] Docker image remote-chromium built successfully.');
}

// Stop and remove existing container
async function removeExistingContainer() {
  broadcastLog('[Docker] Cleaning up any old container instance...');
  try {
    await runCommand('docker', ['rm', '-f', CONTAINER_NAME], () => {}, () => {});
    broadcastLog('[Docker] Cleanup completed.');
  } catch (err) {
    // Ignore if container doesn't exist
  }
}

// Start container
async function startContainer() {
  broadcastLog('[Docker] Starting Chromium Docker container...');
  await runCommand(
    'docker',
    [
      'run',
      '-d',
      '--name',
      CONTAINER_NAME,
      '-p',
      '9222:9222',
      IMAGE_NAME
    ],
    (stdout) => broadcastLog(`[Docker Run] Container ID: ${stdout.substring(0, 12)}`),
    (stderr) => broadcastLog(`[Docker Run Err] ${stderr}`)
  );
  broadcastLog('[Docker] Container is up. Waiting for Chromium to initialize remote debugging...');
}

// Poll Chromium remote debugging endpoint to see if it is healthy
async function waitForChromiumReady(maxAttempts = 30) {
  const checkUrl = 'http://127.0.0.1:9222/json/version';
  broadcastLog('[Docker] Checking Chromium debugging interface health...');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(checkUrl);
      if (response.ok) {
        const data = await response.json();
        broadcastLog(`[Docker] Chromium ready! Version: ${data.Browser}`);
        return true;
      }
    } catch (err) {
      // Not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Chromium did not start remote debugging interface in time.');
}

// Tear down browser connection and stop container
async function stopBrowserSession() {
  if (currentStatus === 'stopping' || currentStatus === 'stopped') return;
  broadcastStatus('stopping');
  broadcastLog('[System] Stopping browser session...');

  try {
    if (cdpSession) {
      await cdpSession.detach().catch(() => {});
      cdpSession = null;
    }
    if (browserInstance) {
      await browserInstance.disconnect().catch(() => {});
      browserInstance = null;
    }
    pageInstance = null;
  } catch (err) {
    broadcastLog(`[Error] Error disconnecting puppeteer: ${err.message}`);
  }

  try {
    await runCommand('docker', ['stop', CONTAINER_NAME], () => {}, () => {});
    await removeExistingContainer();
    broadcastLog('[Docker] Container stopped and removed.');
  } catch (err) {
    broadcastLog(`[Error] Error stopping Docker container: ${err.message}`);
  }

  broadcastStatus('stopped');
  broadcastLog('[System] Browser session terminated.');
}

// Initialize Browser Session
async function startBrowserSession() {
  if (currentStatus === 'starting' || currentStatus === 'running') {
    broadcastLog('[System] Browser session already active or starting.');
    return;
  }

  broadcastStatus('starting');
  broadcastLog('[System] Starting browser control session...');

  try {
    // 1. Check if image exists, build if not
    const imageExists = await checkDockerImageExists();
    if (!imageExists) {
      await buildDockerImage();
    } else {
      broadcastLog('[Docker] Found existing remote-chromium image.');
    }

    // 2. Remove any running/dangling containers
    await removeExistingContainer();

    // 3. Run the container
    await startContainer();

    // 4. Poll Chromium debug interface
    await waitForChromiumReady();

    // 5. Connect Puppeteer
    broadcastLog('[Puppeteer] Connecting to headless browser inside container...');
    browserInstance = await puppeteer.connect({
      browserURL: 'http://127.0.0.1:9222',
      defaultViewport: null // we set viewport size explicitly per page
    });

    const pages = await browserInstance.pages();
    pageInstance = pages.length > 0 ? pages[0] : await browserInstance.newPage();
    
    // Set fixed viewport
    await pageInstance.setViewport({
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      deviceScaleFactor: 1
    });

    broadcastLog('[Puppeteer] Successfully connected to browser.');

    // 6. Navigate to default page
    const homepage = 'https://www.google.com';
    broadcastLog(`[Puppeteer] Navigating page to default homepage: ${homepage}...`);
    await pageInstance.goto(homepage, { waitUntil: 'domcontentloaded' }).catch((err) => {
      broadcastLog(`[Puppeteer Warning] Navigation took long or failed: ${err.message}`);
    });

    // 7. Setup CDP Screencasting
    broadcastLog('[Puppeteer] Creating CDP session for screencasting...');
    cdpSession = await pageInstance.target().createCDPSession();
    
    // Start Screencasting
    await cdpSession.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 70,
      everyNthFrame: 1
    });

    cdpSession.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      // Send the base64 JPEG frame to all websocket clients
      const payload = JSON.stringify({
        type: 'frame',
        data,
        metadata
      });
      activeClients.forEach((client) => {
        if (client.readyState === 1) client.send(payload);
      });

      // Acknowledge the frame to keep screencasting going
      cdpSession.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });

    // Listen for navigation changes
    pageInstance.on('framenavigated', (frame) => {
      if (frame === pageInstance.mainFrame()) {
        const currentUrl = pageInstance.url();
        const payload = JSON.stringify({ type: 'url', url: currentUrl });
        activeClients.forEach((client) => {
          if (client.readyState === 1) client.send(payload);
        });
      }
    });

    broadcastStatus('running');
    broadcastLog('[System] Remote browser session is fully operational.');

  } catch (err) {
    broadcastLog(`[Fatal Error] Failed to start browser session: ${err.message}`);
    broadcastStatus('stopped');
    await removeExistingContainer().catch(() => {});
  }
}

// Websocket logic
wss.on('connection', (ws) => {
  activeClients.add(ws);
  console.log(`[WebSocket] Client connected. Total: ${activeClients.size}`);

  // Clear cleanup timeout since a client is active
  if (autoCleanupTimeout) {
    clearTimeout(autoCleanupTimeout);
    autoCleanupTimeout = null;
    broadcastLog('[System] Reconnected. Session auto-cleanup cancelled.');
  }

  // Send initial state to newly connected client
  ws.send(JSON.stringify({ type: 'status', status: currentStatus }));
  if (pageInstance) {
    ws.send(JSON.stringify({ type: 'url', url: pageInstance.url() }));
  }

  ws.on('message', async (message) => {
    try {
      const packet = JSON.parse(message);

      if (packet.type === 'start') {
        startBrowserSession();
        return;
      }

      if (packet.type === 'stop') {
        stopBrowserSession();
        return;
      }

      // Ensure we have a page before executing interactions
      if (!pageInstance) return;

      switch (packet.type) {
        case 'click':
          await pageInstance.mouse.click(packet.x, packet.y, {
            button: packet.button || 'left',
            clickCount: packet.clickCount || 1
          });
          break;

        case 'mousemove':
          await pageInstance.mouse.move(packet.x, packet.y);
          break;

        case 'mousedown':
          await pageInstance.mouse.down({ button: packet.button || 'left' });
          break;

        case 'mouseup':
          await pageInstance.mouse.up({ button: packet.button || 'left' });
          break;

        case 'scroll':
          // Attempt using mouse wheel API (standard in modern puppeteer)
          try {
            await pageInstance.mouse.wheel({
              deltaX: packet.deltaX,
              deltaY: packet.deltaY
            });
          } catch (e) {
            // Fallback to page evaluation
            await pageInstance.evaluate((dx, dy) => {
              window.scrollBy(dx, dy);
            }, packet.deltaX, packet.deltaY).catch(() => {});
          }
          break;

        case 'keydown':
          try {
            await pageInstance.keyboard.down(packet.key);
          } catch (err) {
            // Ignore keypress errors for unsupported control characters
          }
          break;

        case 'keyup':
          try {
            await pageInstance.keyboard.up(packet.key);
          } catch (err) {
            // Ignore keypress errors
          }
          break;

        case 'typeText':
          // Useful helper for clipboard pasting
          await pageInstance.keyboard.type(packet.text);
          break;

        case 'navigate':
          let targetUrl = packet.url;
          if (!/^https?:\/\//i.test(targetUrl)) {
            targetUrl = 'https://' + targetUrl;
          }
          broadcastLog(`[Puppeteer] Navigating to: ${targetUrl}`);
          await pageInstance.goto(targetUrl, { waitUntil: 'load' }).catch((err) => {
            broadcastLog(`[Navigation Error] ${err.message}`);
          });
          break;

        case 'goBack':
          broadcastLog('[Puppeteer] Back navigation');
          await pageInstance.goBack().catch(() => {});
          break;

        case 'goForward':
          broadcastLog('[Puppeteer] Forward navigation');
          await pageInstance.goForward().catch(() => {});
          break;

        case 'reload':
          broadcastLog('[Puppeteer] Reloading page');
          await pageInstance.reload().catch(() => {});
          break;

        default:
          break;
      }
    } catch (err) {
      console.error(`[WebSocket Error] Failed processing message: ${err.message}`);
    }
  });

  ws.on('close', () => {
    activeClients.delete(ws);
    console.log(`[WebSocket] Client disconnected. Total: ${activeClients.size}`);

    // If no clients remain and browser is running, start a timeout to stop Docker
    // This cleans up resources but prevents sudden drops (e.g. F5 refreshes)
    if (activeClients.size === 0 && currentStatus === 'running') {
      console.log('[System] No clients active. Scheduling browser session cleanup in 30 seconds...');
      autoCleanupTimeout = setTimeout(() => {
        if (activeClients.size === 0) {
          stopBrowserSession();
        }
      }, 30000);
    }
  });
});

// HTTP status routes
app.get('/api/status', (req, res) => {
  res.json({
    status: currentStatus,
    activeSessions: activeClients.size,
    containerName: CONTAINER_NAME,
    imageName: IMAGE_NAME
  });
});

// Handle graceful server shutdown
process.on('SIGINT', async () => {
  console.log('\n[System] Server shutting down...');
  await stopBrowserSession().catch(() => {});
  process.exit(0);
});

server.listen(PORT, () => {
  console.log(`===================================================`);
  console.log(` REMOTE BROWSER BACKEND RUNNING ON PORT ${PORT}`);
  console.log(`===================================================`);
});
