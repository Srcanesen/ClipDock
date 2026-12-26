import net from 'node:net';
import { createInterface } from 'node:readline';

/** NDJSON client for the --no-resolve fake host; same handle protocol as bridge.mjs. */
export function createTcpBridge(port, { timeoutMs = 10000 } = {}) {
  const socket = net.connect({ host: '127.0.0.1', port });
  socket.setEncoding('utf8');
  const lines = createInterface({ input: socket });
  const objects = new Map();
  const references = new WeakMap();
  let nextId = 1;
  let pending = null;
  let tail = Promise.resolve();
  let fatal = null;
  let closing = null;

  function fail(error) {
    fatal ??= error;
    if (pending) pending.reject(fatal);
  }
  socket.on('error', fail);
  socket.on('close', () => fail(new Error('fake host connection closed')));

  function encode(value) {
    if (value && references.has(value)) return { $h: references.get(value) };
    if (Array.isArray(value)) return value.map(encode);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
    return value;
  }

  function decode(value) {
    if (Array.isArray(value)) return value.map(decode);
    if (!value || typeof value !== 'object') return value;
    if ('$h' in value) {
      if (!objects.has(value.$h)) {
        const object = {};
        references.set(object, value.$h);
        objects.set(value.$h, object);
        for (const method of value.methods || []) {
          if (method === 'then') continue;
          Object.defineProperty(object, method, { enumerable: true, value: async (...args) => request({ op: 'call', handle: value.$h, method, args: encode(args) }) });
        }
      }
      return objects.get(value.$h);
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
  }

  lines.on('line', (line) => {
    try {
      const response = JSON.parse(line);
      if (!pending || response.id !== pending.id) throw new Error('unexpected fake host response id');
      if ('error' in response) pending.reject(new Error(response.error));
      else pending.resolve(response.result);
    } catch (error) { fail(new Error(`Invalid fake host response: ${error.message}`)); }
  });

  function request(payload) {
    const result = tail.then(async () => {
      if (fatal) throw fatal;
      if (closing) throw new Error('fake host client is closed');
      const id = nextId++;
      let timer;
      try {
        return decode(await new Promise((resolve, reject) => {
          pending = { id, resolve, reject };
          timer = setTimeout(() => {
            const error = new Error(`fake host ${payload.op}${payload.method ? ` ${payload.method}` : ''} timed out after ${timeoutMs} ms`);
            fail(error);
            reject(error);
          }, timeoutMs);
          socket.write(JSON.stringify({ id, ...payload }) + '\n', (error) => { if (error) fail(error); });
        }));
      } finally { clearTimeout(timer); pending = null; }
    });
    tail = result.catch(() => {});
    return result;
  }

  const close = () => {
    if (!closing) {
      closing = new Promise((resolve) => {
        try { socket.end(); } catch { /* closed */ }
        try { socket.destroy(); } catch { /* closed */ }
        lines.close();
        objects.clear();
        resolve(true);
      });
    }
    return closing;
  };

  return {
    getResolve: () => request({ op: 'root' }),
    call: (handle, method, ...args) => request({ op: 'call', handle: typeof handle === 'number' ? handle : references.get(handle), method, args: encode(args) }),
    close,
    get closed() { return Boolean(closing); },
  };
}
