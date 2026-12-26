const childProcess = require('node:child_process');
const path = require('node:path');

function pidLiveness(pid) {
  try {
    process.kill(pid, 0);
    return 'live';
  } catch (error) {
    if (error.code === 'ESRCH') return 'exited';
    if (error.code === 'EPERM') return 'unknown';
    throw error;
  }
}

function windowsProcessStartTime(pid, timeout, options = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {state: 'unknown'};
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `[Diagnostics.Process]::GetProcessById(${pid}).StartTime.ToFileTimeUtc().ToString([Globalization.CultureInfo]::InvariantCulture)`;
  try {
    const result = childProcess.execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout, ...options,
    }).trim();
    if (/^[1-9]\d*$/.test(result)) return {state: 'started', startTime: result};
  } catch { /* Check whether the process exited during the query. */ }
  return pid !== process.pid && pidLiveness(pid) === 'exited' ? {state: 'exited'} : {state: 'unknown'};
}

// A POSIX elapsed time gives a lower bound on the process start, in epoch ms.
function probeProcessStart(pid, timeout, now = Date.now) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {state: 'unknown'};
  const options = {killSignal: 'SIGKILL', shell: false};
  try {
    if (process.platform === 'win32') {
      const result = windowsProcessStartTime(pid, timeout, options);
      if (result.state !== 'started') return result;
      const startedAt = Number(BigInt(result.startTime) / 10000n - 11644473600000n);
      return Number.isFinite(startedAt) ? {state: 'started', startedAt} : {state: 'unknown'};
    }
    if (process.platform !== 'darwin' && process.platform !== 'linux') return {state: 'unknown'};
    const sampledFrom = now();
    const output = childProcess.execFileSync('ps', ['-o', 'etime=', '-p', String(pid)], {
      encoding: 'utf8', timeout, ...options, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const match = /^(?:(?:(\d+)-)?(\d+):)?(\d{1,2}):(\d{2})$/.exec(output);
    if (!match) return {state: 'unknown'};
    const days = Number(match[1] ?? 0), hours = Number(match[2] ?? 0), minutes = Number(match[3]), seconds = Number(match[4]);
    if (minutes >= 60 || seconds >= 60 || (match[1] !== undefined && hours >= 24)) return {state: 'unknown'};
    const elapsedMs = ((days * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
    return Number.isFinite(elapsedMs) ? {state: 'started', startedAt: sampledFrom - elapsedMs - 1000} : {state: 'unknown'};
  } catch { return {state: 'unknown'}; }
}

module.exports = {pidLiveness, probeProcessStart, windowsProcessStartTime};
