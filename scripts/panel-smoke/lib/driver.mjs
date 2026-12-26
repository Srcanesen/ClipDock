// Scenario driver for the hidden ClipDock panel over the DevTools protocol.
// Clicks are real CDP mouse events at the element's live viewport position and
// fail when the target is missing, disabled, covered or off screen.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CdpConnection {
  constructor(url, timeoutMs = 20000) {
    this.url = url;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
  }

  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      const onOpen = () => { cleanup(); resolve(); };
      const onError = () => { cleanup(); reject(new Error('CDP websocket connection failed')); };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onError);
      };
      this.ws.addEventListener('open', onOpen, { once: true });
      this.ws.addEventListener('error', onError, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message || JSON.stringify(message.error)}`));
        else pending.resolve(message.result);
        return;
      }
      if (message.method && this.handlers.has(message.method)) {
        for (const handler of this.handlers.get(message.method)) {
          try { handler(message.params || {}); } catch { /* listener failure must not break CDP */ }
        }
      }
    });
    this.ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) pending.reject(new Error('CDP connection closed'));
      this.pending.clear();
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(handler);
  }

  send(method, params = {}, timeoutMs = this.timeoutMs) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`CDP not connected: ${method}`));
        return;
      }
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout ${method} after ${timeoutMs} ms`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { this.ws?.close(); } catch { /* already closed */ }
  }
}

export async function createDriver({ port, pageMatch = /index\.html/, screenshotsDir, root, resolve, rendererLogPath, timeoutMs = 20000 }) {
  const targetDeadline = Date.now() + timeoutMs;
  let pageTarget = null;
  let lastListError = null;
  while (Date.now() < targetDeadline && !pageTarget) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      pageTarget = targets.find((target) => target.type === 'page' && pageMatch.test(target.url)) || null;
    } catch (error) { lastListError = error; }
    if (!pageTarget) await sleep(100);
  }
  if (!pageTarget) throw new Error(`no panel page target on CDP port ${port}${lastListError ? `: ${lastListError.message}` : ''}`);

  const cdp = new CdpConnection(pageTarget.webSocketDebuggerUrl, timeoutMs);
  await cdp.open();
  const rendererErrors = [];
  const writeRendererLog = (entry) => {
    if (!rendererLogPath) return;
    try { appendFileSync(rendererLogPath, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n'); }
    catch { /* log evidence failure does not break the run */ }
  };
  const formatRemote = (arg) => {
    if (!arg || typeof arg !== 'object') return String(arg);
    if ('value' in arg) return typeof arg.value === 'string' ? arg.value : JSON.stringify(arg.value);
    if ('description' in arg) return String(arg.description);
    if ('unserializableValue' in arg) return String(arg.unserializableValue);
    return String(arg.type || 'unknown');
  };
  cdp.on('Runtime.consoleAPICalled', (params) => {
    const text = (params.args || []).map(formatRemote).join(' ');
    writeRendererLog({ source: 'console', type: params.type, text });
    if (params.type === 'error') rendererErrors.push({ source: 'console.error', message: text });
  });
  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails || {};
    const message = details.exception?.description || details.text || 'page exception';
    writeRendererLog({ source: 'exception', message });
    rendererErrors.push({ source: 'page-exception', message });
  });
  cdp.on('Log.entryAdded', (params) => {
    const entry = params.entry || {};
    writeRendererLog({ source: 'log', level: entry.level, text: entry.text, url: entry.url });
    if (entry.level === 'error') rendererErrors.push({ source: 'log.error', message: entry.text || 'log error' });
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  const dialogs = [];
  let dialogHandler = () => true;
  cdp.on('Page.javascriptDialogOpening', (params) => {
    const entry = { type: params.type, message: params.message, accepted: null, at: new Date().toISOString() };
    dialogs.push(entry);
    Promise.resolve().then(() => dialogHandler(entry.message, entry.type)).catch(() => true).then((accept) => {
      entry.accepted = accept !== false;
      return cdp.send('Page.handleJavaScriptDialog', { accept: entry.accepted }).catch(() => undefined);
    });
  });

  const evalExpression = async (expression, { awaitPromise = true } = {}) => {
    const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (result.exceptionDetails) {
      const description = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluation exception';
      throw new Error(`eval exception: ${description}`);
    }
    return result.result?.value;
  };

  async function waitFor(expression, { timeoutMs: waitMs = 10000, label = expression, equals, predicate } = {}) {
    const deadline = Date.now() + waitMs;
    let last;
    let lastError = null;
    const matches = (value) => {
      if (typeof predicate === 'function') return predicate(value);
      if (equals !== undefined) return JSON.stringify(value) === JSON.stringify(equals);
      return Boolean(value);
    };
    while (Date.now() < deadline) {
      try {
        last = await evalExpression(expression);
        lastError = null;
        if (matches(last)) return last;
      } catch (error) { lastError = error; }
      await sleep(75);
    }
    const expected = equals !== undefined ? JSON.stringify(equals) : 'truthy';
    throw new Error(`Timed out after ${waitMs} ms waiting for ${label}; expected ${expected}, last ${JSON.stringify(last)}${lastError ? ` (${lastError.message})` : ''}`);
  }

  async function positionFor(elementExpression) {
    const probe = await evalExpression(`(() => {
      const el = ${elementExpression};
      if (!el) return { ok: false, reason: 'missing' };
      if (el.disabled === true || el.getAttribute('aria-disabled') === 'true' || el.closest('[disabled], [aria-disabled="true"]')) return { ok: false, reason: 'disabled' };
      const style = getComputedStyle(el);
      if (el.hidden || style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none' || Number(style.opacity) === 0) return { ok: false, reason: 'hidden' };
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return { ok: false, reason: 'zero-size' };
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (rect.left < 0 || rect.top < 0 || rect.right > vw || rect.bottom > vh || x < 0 || y < 0 || x > vw || y > vh) {
        return { ok: false, reason: 'offscreen', rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }, viewport: { width: vw, height: vh } };
      }
      const hit = document.elementFromPoint(x, y);
      if (!hit) return { ok: false, reason: 'covered', coveredBy: null, x, y };
      if (!(hit === el || el.contains(hit))) {
        return { ok: false, reason: 'covered', coveredBy: hit.id ? '#' + hit.id : hit.tagName.toLowerCase() + (hit.className ? '.' + String(hit.className).split(/\\s+/).join('.') : ''), x, y };
      }
      return { ok: true, x, y, rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } };
    })()`);
    return probe;
  }

  async function clickElement(elementExpression, label) {
    const position = await positionFor(elementExpression);
    if (!position.ok) {
      throw new Error(`Cannot click ${label}: ${position.reason}${position.coveredBy ? ` by ${position.coveredBy}` : ''}${position.rect ? ` rect=${JSON.stringify(position.rect)}` : ''}${position.viewport ? ` viewport=${JSON.stringify(position.viewport)}` : ''}`);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: position.x, y: position.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: position.x, y: position.y, button: 'left', buttons: 1, clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: position.x, y: position.y, button: 'left', buttons: 0, clickCount: 1 });
    return { label, x: position.x, y: position.y, rect: position.rect };
  }

  async function click(selector, { timeoutMs: waitMs = 5000 } = {}) {
    await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, { timeoutMs: waitMs, label: `element ${selector}` });
    const clickResult = await clickElement(`document.querySelector(${JSON.stringify(selector)})`, selector);
    return { selector, x: clickResult.x, y: clickResult.y, rect: clickResult.rect };
  }

  async function clickByText(scopeSelector, text, { selector = 'button', timeoutMs: waitMs = 5000 } = {}) {
    const find = `(() => { const scope = document.querySelector(${JSON.stringify(scopeSelector)}); if (!scope) return null; const wanted = ${JSON.stringify(text)}; return Array.from(scope.querySelectorAll(${JSON.stringify(selector)})).find((el) => el.textContent.replace(/\\s+/g, ' ').trim() === wanted) || null; })()`;
    await waitFor(`!!(${find})`, { timeoutMs: waitMs, label: `${selector} "${text}" in ${scopeSelector}` });
    const result = await clickElement(find, `${scopeSelector} ${selector} "${text}"`);
    return { selector: `${scopeSelector} ${selector}`, text, x: result.x, y: result.y, rect: result.rect };
  }

  async function clickContainsText(scopeSelector, text, { selector = 'button', timeoutMs: waitMs = 5000 } = {}) {
    const find = `(() => { const scope = document.querySelector(${JSON.stringify(scopeSelector)}); if (!scope) return null; const wanted = ${JSON.stringify(text)}; return Array.from(scope.querySelectorAll(${JSON.stringify(selector)})).find((el) => el.textContent.replace(/\\s+/g, ' ').trim().includes(wanted)) || null; })()`;
    await waitFor(`!!(${find})`, { timeoutMs: waitMs, label: `${selector} containing "${text}" in ${scopeSelector}` });
    const result = await clickElement(find, `${scopeSelector} ${selector} ~ "${text}"`);
    return { selector: `${scopeSelector} ${selector}`, text, x: result.x, y: result.y, rect: result.rect };
  }

  const keyMetadata = (key) => {
    const named = {
      Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9], Backspace: ['Backspace', 8], Delete: ['Delete', 46],
      ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
      Home: ['Home', 36], End: ['End', 35], ' ': ['Space', 32],
    };
    if (named[key]) return { code: named[key][0], keyCode: named[key][1] };
    if (key.length === 1) {
      const upper = key.toUpperCase();
      if (/[A-Z]/.test(upper)) return { code: `Key${upper}`, keyCode: upper.charCodeAt(0) };
      if (/[0-9]/.test(key)) return { code: `Digit${key}`, keyCode: key.charCodeAt(0) };
    }
    return { code: key, keyCode: 0 };
  };

  async function pressKey(key, { modifiers = 0 } = {}) {
    const meta = keyMetadata(key);
    const base = { key, code: meta.code, windowsVirtualKeyCode: meta.keyCode, nativeVirtualKeyCode: meta.keyCode, modifiers };
    const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : (key.length === 1 && !modifiers ? key : undefined);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text === undefined ? {} : { text, unmodifiedText: text }) });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  async function typeText(text) {
    for (const char of String(text)) {
      const upper = char.toUpperCase();
      const modifiers = char !== char.toLowerCase() && char === upper ? 8 : 0;
      const meta = char === ' ' ? { code: 'Space', keyCode: 32 } : (char.length === 1 && /[a-z0-9]/i.test(char) ? { code: /[0-9]/.test(char) ? `Digit${char}` : `Key${upper}`, keyCode: char.toUpperCase().charCodeAt(0) } : keyMetadata(char));
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, code: meta.code, text: char, unmodifiedText: char, windowsVirtualKeyCode: meta.keyCode, nativeVirtualKeyCode: meta.keyCode, modifiers });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: char, code: meta.code, windowsVirtualKeyCode: meta.keyCode, nativeVirtualKeyCode: meta.keyCode, modifiers });
    }
  }

  async function type(selector, text, { timeoutMs: waitMs = 5000 } = {}) {
    await click(selector, { timeoutMs: waitMs });
    await typeText(text);
  }

  async function fill(selector, text, { timeoutMs: waitMs = 5000 } = {}) {
    await click(selector, { timeoutMs: waitMs });
    await evalExpression(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); if (typeof el.select === 'function') el.select(); else if (typeof el.setSelectionRange === 'function') el.setSelectionRange(0, el.value.length); return true; })()`);
    if (text === '') {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
    } else {
      await typeText(text);
    }
  }

  async function screenshot(name) {
    const file = path.join(screenshotsDir, name.endsWith('.png') ? name : `${name}.png`);
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(file, Buffer.from(result.data, 'base64'));
    return file;
  }

  const recordedCalls = () => {
    if (!root) return [];
    const file = path.join(root, 'recorded-calls.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
  };

  const text = (selector) => evalExpression(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const attribute = (selector, name) => evalExpression(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.getAttribute(${JSON.stringify(name)}) : null; })()`);
  const value = (selector) => evalExpression(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.value : null; })()`);
  const exists = (selector) => evalExpression(`!!document.querySelector(${JSON.stringify(selector)})`);
  const state = () => evalExpression(`(() => ({
    phase: document.body ? document.body.dataset.phase ?? null : null,
    bridgeState: document.querySelector('#bridge-state')?.textContent?.trim() ?? null,
    project: document.querySelector('#project-name')?.textContent?.trim() ?? null,
    timeline: document.querySelector('#timeline-name')?.textContent?.trim() ?? null,
    message: document.querySelector('#message')?.textContent?.trim() ?? null,
    refreshHint: document.querySelector('#refresh-hint')?.textContent?.trim() ?? null,
    currentNav: [...document.querySelectorAll('.surface-nav-item[aria-current="page"]')].map((el) => el.id),
    readyState: document.readyState,
  }))()`);

  return {
    port,
    resolve,
    waitFor,
    click,
    clickByText,
    clickContainsText,
    type,
    typeText,
    fill,
    pressKey,
    screenshot,
    text,
    attribute,
    value,
    exists,
    state,
    eval: evalExpression,
    read: evalExpression,
    recordedCalls,
    get dialogs() { return dialogs; },
    async confirms() { return evalExpression(`Array.isArray(window.__clipdockPanelConfirmDialogs) ? window.__clipdockPanelConfirmDialogs.map((entry) => ({ ...entry })) : []`); },
    setDialogHandler(handler) { dialogHandler = typeof handler === 'function' ? handler : () => true; },
    async setViewport(width, height) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(100);
    },
    async clearViewport() {
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await sleep(100);
    },
    get rendererErrors() { return [...rendererErrors]; },
    close() { cdp.close(); },
    cdp,
  };
}
