import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Script } from 'node:vm';

export function assertBrowserScript(source) {
  if (/\brequire\s*\(|\bexports\b|\bmodule\.exports\b/.test(source)) throw new Error('Renderer has unresolved CommonJS dependencies');
  new Script(source);
}

// Keep module scopes intact: the session imports its output internals, while the
// renderer imports only the session interface. No function-name rewrite table.
export function bundleBrowserRenderer(dist) {
  const rendererJsPath = path.join(dist, 'renderer.js');
  if (!existsSync(rendererJsPath)) throw new Error('Missing renderer.js');
  const stateFiles = ['output-model', 'queue-model', 'search-session', 'item-output-session', 'preview-session', 'status-session', 'history-session'];
  const sharedFiles = ['messages', 'ytdlp-url'];
  const resolveBindings = (source, fromRenderer) => source.replace(/require\(\s*(['"])([^'"]+)\1\s*\)/g, (_, quote, dependency) => {
    let name;
    if (fromRenderer) {
      if (dependency.startsWith('./renderer-state/')) name = dependency.slice('./renderer-state/'.length);
      else if (dependency.startsWith('./')) name = dependency.slice(2);
      if (!stateFiles.includes(name) && !sharedFiles.includes(name)) throw new Error(`Renderer has unresolved CommonJS dependency: ${dependency}`);
      if (dependency.startsWith('./renderer-state/') && !dependency.endsWith(`/${name}`)) throw new Error(`Renderer has unresolved CommonJS dependency: ${dependency}`);
    } else {
      if (dependency.startsWith('./')) name = dependency.slice(2);
      else if (dependency.startsWith('../')) name = dependency.slice(3);
      if (!stateFiles.includes(name) && !sharedFiles.includes(name)) throw new Error(`Renderer has unresolved CommonJS dependency: ${dependency}`);
      if (dependency.startsWith('./') && !stateFiles.includes(name)) throw new Error(`Renderer has unresolved CommonJS dependency: ${dependency}`);
      if (dependency.startsWith('../') && !sharedFiles.includes(name)) throw new Error(`Renderer has unresolved CommonJS dependency: ${dependency}`);
    }
    return `rendererStateModules["${name}"]`;
  });
  let prefix = 'const rendererStateModules = {};\n';
  for (const [name, filePath] of [...sharedFiles.map(name => [name, path.join(dist, `${name}.js`)]), ...stateFiles.map(name => [name, path.join(dist, 'renderer-state', `${name}.js`)])]) {
    if (!existsSync(filePath)) throw new Error(`Missing renderer module: ${filePath}`);
    const source = resolveBindings(readFileSync(filePath, 'utf8'), false).replace(/\bexports\b/g, 'stateExports');
    assertBrowserScript(source);
    prefix += `rendererStateModules["${name}"] = (() => { const stateExports = {};\n${source}\nreturn stateExports; })();\n`;
  }
  let renderer = resolveBindings(readFileSync(rendererJsPath, 'utf8'), true);
  renderer = renderer.replace(/Object\.defineProperty\(exports, "__esModule", \{ value: true \}\);\s*/g, '');
  const bundled = prefix + renderer;
  assertBrowserScript(bundled);
  writeFileSync(rendererJsPath, bundled);
}
