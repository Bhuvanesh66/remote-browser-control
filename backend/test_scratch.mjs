import WebSocket from 'ws';

console.log('Connecting to WebSocket server at ws://localhost:5000...');
const ws = new WebSocket('ws://localhost:5000');

ws.on('open', () => {
  console.log('WebSocket connection opened successfully!');
  console.log('Sending "start" command to launch Chromium in Docker...');
  ws.send(JSON.stringify({ type: 'start' }));
});

let frameCount = 0;
ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  
  if (msg.type === 'log') {
    console.log('  [LOG]', msg.data);
  } else if (msg.type === 'status') {
    console.log('  [STATUS CHANGE]', msg.status);
  } else if (msg.type === 'url') {
    console.log('  [CURRENT URL]', msg.url);
  } else if (msg.type === 'frame') {
    frameCount++;
    if (frameCount === 1) {
      console.log('  [FRAME] First frame received! Viewport stream is active.');
    } else if (frameCount % 20 === 0) {
      console.log(`  [FRAME] Received frame #${frameCount}`);
    }
  }
});

// Run for 15 seconds, then stop
setTimeout(() => {
  console.log('Time limit reached. Sending "stop" command to clean up Docker container...');
  ws.send(JSON.stringify({ type: 'stop' }));
  
  setTimeout(() => {
    console.log('Closing websocket and ending test...');
    ws.close();
    process.exit(0);
  }, 4000);
}, 35000);
