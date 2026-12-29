const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const BACKEND_PORT = 5005;
let sidecarProcess = null;
let logListeners = [];

const MAX_STARTUP_LOG_BYTES = 256 * 1024;
let startupLog = null;

/** Keeps every line until `endStartupLog` in a file, so a slow start can be looked into afterwards. */
function beginStartupLog(filePath) {
  if (startupLog) return;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const isFull = fs.existsSync(filePath) && fs.statSync(filePath).size > MAX_STARTUP_LOG_BYTES;
    startupLog = fs.createWriteStream(filePath, { flags: isFull ? 'w' : 'a' });
    startupLog.on('error', () => { startupLog = null; });
    startupLog.write(`\n--- ${new Date().toLocaleString('sv-SE')} ---\n`);
  } catch {
    startupLog = null;
  }
}

function endStartupLog() {
  if (startupLog) startupLog.end();
  startupLog = null;
}

/** Every line starts with the time since the app was opened, so gaps show where a start hangs. */
function emitLog(text) {
  const line = `+${process.uptime().toFixed(2)}s ${text}`;
  if (startupLog) startupLog.write(`${line}\n`);
  for (const cb of logListeners) {
    try { cb(line); } catch { /* no-op */ }
  }
}

function emitOutput(source, data) {
  for (const line of data.toString().split(/\r?\n/)) {
    if (line.trim()) emitLog(`[${source}] ${line}`);
  }
}

function onLog(cb) {
  logListeners.push(cb);
  return () => { logListeners = logListeners.filter((l) => l !== cb); };
}
function resolveSidecarPath() {
  const isPackaged = require('electron').app.isPackaged;
  const exe = process.platform === 'win32' ? 'MapsetVerifier.exe' : 'MapsetVerifier';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const rid =
    process.platform === 'win32' ? `win-${arch}` :
      process.platform === 'darwin' ? `mac-${arch}` :
        `linux-${arch}`;
  
  if (isPackaged) {
    return path.join(process.resourcesPath, 'bin', 'server', 'dist', rid, exe);
  }
  return path.join(__dirname, '..', '..', 'bin', 'server', 'dist', rid, exe);
}

function spawnSidecar(options = {}) {
  if (sidecarProcess) return sidecarProcess;
  const exePath = resolveSidecarPath();
  if (!fs.existsSync(exePath)) {
    emitLog(`[sidecar] executable not found at ${exePath}`);
    return null;
  }
  emitLog(`[sidecar] spawning ${exePath}`);
  try {
    sidecarProcess = spawn(exePath, [`--urls=http://localhost:${BACKEND_PORT}`], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: path.dirname(exePath),
      env: {
        ...process.env,
        MAPSET_VERIFIER_CUSTOM_CHECKS_ENABLED:
          options.customChecksEnabled === false ? 'false' : 'true',
      },
    });
  } catch (e) {
    emitLog(`[sidecar] failed to spawn: ${e && e.message ? e.message : e}`);
    sidecarProcess = null;
    return null;
  }
  // A gap before 'spawn' is Windows starting the file, a gap after it is the backend itself loading.
  sidecarProcess.on('spawn', () => emitLog('[sidecar] process started'));
  sidecarProcess.stdout.on('data', (d) => emitOutput('stdout', d));
  sidecarProcess.stderr.on('data', (d) => emitOutput('stderr', d));
  sidecarProcess.on('close', (code, signal) => {
    emitLog(`[sidecar] exited with code ${code}, signal ${signal}`);
    sidecarProcess = null;
  });
  sidecarProcess.on('error', (err) => {
    emitLog(`[sidecar] error: ${err && err.message ? err.message : err}`);
    // Without a pid it never started (e.g. blocked by antivirus), and 'close' may not follow.
    if (sidecarProcess && sidecarProcess.pid === undefined) sidecarProcess = null;
  });
  return sidecarProcess;
}

function killSidecar() {
  if (sidecarProcess && !sidecarProcess.killed) {
    try { sidecarProcess.kill(); } catch { /* ignore */ }
  }
  sidecarProcess = null;
}

function isRunning() {
  return !!sidecarProcess && !sidecarProcess.killed;
}

module.exports = {
  spawnSidecar,
  killSidecar,
  emitLog,
  beginStartupLog,
  endStartupLog,
  onLog,
  isRunning,
  BACKEND_PORT,
};
