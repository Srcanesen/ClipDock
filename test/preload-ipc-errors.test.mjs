import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function loadPreload(invoke) {
  let api;
  const listeners = new Map();
  vm.runInNewContext(readFileSync(new URL('../dist/preload.js', import.meta.url), 'utf8'), {
    exports: {},
    require(name) {
      assert.equal(name, 'electron/renderer');
      return {
        contextBridge: { exposeInMainWorld(name, value) { assert.equal(name, 'clipdockAPI'); api = value; } },
        ipcRenderer: {
          invoke,
          send() {},
          on(channel, listener) { listeners.set(channel, listener); },
          removeListener(channel, listener) { if (listeners.get(channel) === listener) listeners.delete(channel); },
        },
      };
    },
  });
  return { api, listeners };
}

test('every preload invoke method removes Electron\'s wrapper and error class name', async () => {
  const calls = [];
  const productMessage = channel => `Product failure for ${channel}.`;
  const { api } = loadPreload(async (channel, ...args) => {
    calls.push({ channel, args });
    throw new Error(`Error invoking remote method '${channel}': Error: ${productMessage(channel)}`);
  });
  const methods = Object.entries(api).filter(([name, value]) => typeof value === 'function' && !/^on[A-Z]/.test(name) && name !== 'startNativeDrag');
  assert.ok(methods.length > 50, `expected every invokable preload method, found ${methods.length}`);
  for (const [name, method] of methods) {
    const before = calls.length;
    await assert.rejects(Promise.resolve().then(() => method('arg')), error => {
      assert.equal(calls.length, before + 1, name);
      assert.equal(calls.at(-1).channel.startsWith('clipdock:'), true, name);
      assert.equal(error.message, productMessage(calls.at(-1).channel), name);
      assert.equal(error.message.includes('Error invoking remote method'), false, name);
      return true;
    });
  }
});

test('preload strips only the exact wrapper for the invoked channel and one error class name', async () => {
  const channel = 'clipdock:download-youtube';
  const wrapper = `Error invoking remote method '${channel}': `;
  const preserved = [
    'Download failed.',
    `Download failed. ${wrapper}Error: Nested`,
    `Error invoking remote method 'clipdock:other': Error: Download failed.`,
    ` ${wrapper}Error: Download failed.`,
    `${wrapper.slice(0, -1)}  Error: Download failed.`,
    `error invoking remote method '${channel}': Error: Download failed.`,
  ];
  for (const message of preserved) {
    const { api } = loadPreload(async () => { throw new Error(message); });
    await assert.rejects(api.downloadYoutube('url', 'best', 'original', 'job', {}), error => {
      assert.equal(error.message, message);
      return true;
    });
  }
  const unwrapped = [
    ['Error: Download failed.', 'Download failed.'],
    ['TypeError: Bad option.', 'Bad option.'],
    ['ProviderJobCancelledError: Download cancelled.', 'Download cancelled.'],
    ['SafeFsError: File safety check failed: ENOENT.', 'File safety check failed: ENOENT.'],
    ['Download failed.', 'Download failed.'],
    ['Error: Download failed: keep inner label', 'Download failed: keep inner label'],
    [`Error: Error invoking remote method 'clipdock:other': Error: nested`, `Error invoking remote method 'clipdock:other': Error: nested`],
  ];
  for (const [wrapped, expected] of unwrapped) {
    const { api } = loadPreload(async () => { throw new Error(wrapper + wrapped); });
    await assert.rejects(api.downloadYoutube('url', 'best', 'original', 'job', {}), error => {
      assert.equal(error.message, expected);
      return true;
    });
  }
});

test('preload leaves an error outside the Electron wrapper unchanged', async () => {
  const original = new Error('Download failed.');
  original.code = 'EPRODUCT';
  const { api } = loadPreload(async () => { throw original; });
  let caught;
  try { await api.downloadYoutube('url', 'best', 'original', 'job', {}); } catch (error) { caught = error; }
  assert.equal(caught, original);
  assert.equal(caught.code, 'EPRODUCT');
});
