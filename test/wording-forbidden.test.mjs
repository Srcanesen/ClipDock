import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const FORBIDDEN = /\b(?:queues?|queued|enqueued?|handoffs?|staged|marked|overrides?|bridges?|items?|frames?|sheets?|ranges?|profiles?|workspaces?|assets?|intents?|hosts?)\b/i;

// Only data labels that are never shown as text: selected row labels for trims.
const EXCEPTIONS = [
  {
    name: 'stored selection labels for a trimmed clip (never shown; rows show "Trim …")',
    files: ['src/renderer-state/output-model.ts', 'src/renderer-state/item-output-session.ts', 'src/renderer-state/queue-model.ts', 'src/history.ts', 'src/main-process.ts'],
    text: /^(Custom range|Range)$/,
  },
  {
    name: 'Resolve API clip property name',
    files: ['src/transfer.ts', 'src/main-process.ts'],
    text: /^Frames$/,
  },
  {
    name: 'legacy host delete message accepted only for compatibility (never shown)',
    files: ['src/messages.ts'],
    text: /^The file is no longer available\. It remains in the queue\.$/,
  },
];

function visibleHtmlTexts(html) {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  const texts = [];
  const attrPattern = /\b(aria-label|title|placeholder|alt)\s*=\s*"([^"]*)"/gi;
  for (const match of withoutComments.matchAll(attrPattern)) texts.push({ place: `attribute ${match[1]}`, text: match[2] });
  const withBreaks = withoutComments.replace(/<[^>]+>/g, '\n').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&middot;/g, '·').replace(/&hellip;/g, '…');
  for (const line of withBreaks.split(/\n+/)) {
    const text = line.replace(/\s+/g, ' ').trim();
    if (text) texts.push({ place: 'text', text });
  }
  return texts;
}

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...sourceFiles(full));
    else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) files.push(full);
  }
  return files;
}

function messageTexts(file) {
  const source = readFileSync(file, 'utf8');
  return messageTextsFromSource(file, source);
}

export const MESSAGE_PROPERTY_KEYS = new Set(['message', 'text', 'title', 'label', 'reason', 'detail', 'hint', 'placeholder', 'ariaLabel', 'ariaLabelText', 'description', 'prompt', 'error', 'warning', 'statusText', 'summary', 'subtitle', 'note', 'tooltip', 'confirmation']);
const DATA_CALL_CALLEES = /^(?:(?:document\.)?getElementById|\$|querySelector|querySelectorAll|readOutputControl|setSurface|readPreference|wireSplitter|setCssVar|updateResultOption|createResultOptionSelect|setValue)$/;
const ID_CALL_CALLEES = /^(?:(?:document\.)?getElementById|\$|querySelector|querySelectorAll|ipc\.invoke|readPreference|setSurface|readOutputControl|wireSplitter|setCssVar|updateResultOption|createResultOptionSelect|setValue)$/;
const CLASS_LIST_CALLEE = /classList\??\.(?:add|remove|toggle|contains)$/;
function isCallData(callee) { return callee === '$' || DATA_CALL_CALLEES.test(callee) || CLASS_LIST_CALLEE.test(callee); }
function isCallIdOnly(callee) { return ID_CALL_CALLEES.test(callee) || CLASS_LIST_CALLEE.test(callee); }
function isDataAssignmentTarget(text) {
  return /(?:^|\.)(?:className|id|dataset|classList)$/.test(text) || /^[A-Za-z_$][\w$]*\.dataset\./.test(text);
}
function isMessageWordContext(node, sf) {
  let current = node;
  while (current.parent && (ts.isConditionalExpression(current.parent) || ts.isParenthesizedExpression(current.parent))) {
    if (ts.isConditionalExpression(current.parent) && current === current.parent.condition) return false;
    current = current.parent;
  }
  const parent = current.parent;
  if (!parent) return false;
  if (ts.isTemplateExpression(parent) || ts.isTemplateSpan(parent)) {
    const template = ts.isTemplateExpression(parent) ? parent : current.parent?.parent;
    if (!template || !ts.isTemplateExpression(template)) return true;
    const usage = template.parent;
    if (!usage) return false;
    if (ts.isCallExpression(usage)) {
      const callee = usage.expression.getText(sf);
      if (isCallIdOnly(callee) || /^(?:setOptionalText|setText)$/.test(callee)) {
        const index = usage.arguments.indexOf(template);
        if (isCallIdOnly(callee) || index === 0) return false;
      }
      return true;
    }
    if (ts.isBinaryExpression(usage)) return !isDataAssignmentTarget(usage.left.getText(sf));
    if (ts.isVariableDeclaration(usage) || ts.isPropertyAssignment(usage) || ts.isReturnStatement(usage)) return false;
    return true;
  }
  if (ts.isPropertyAssignment(parent)) {
    if (parent.name === node) return false;
    const key = parent.name.getText(sf).replace(/['"]/g, '');
    return MESSAGE_PROPERTY_KEYS.has(key);
  }
  if (ts.isBinaryExpression(parent)) return parent.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken && /message|text|title/i.test(parent.left.getText(sf));
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
    if (ts.isNewExpression(parent)) return /^(?:Error|TypeError|RangeError)$/.test(parent.expression.getText(sf));
    const callee = parent.expression.getText(sf);
    if (isCallIdOnly(callee) || /^(?:setOptionalText|setText)$/.test(callee)) {
      if (isCallIdOnly(callee)) return false;
      return parent.arguments.indexOf(node) > 0;
    }
    return true;
  }
  if (ts.isArrayLiteralExpression(parent) || ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent)) return false;
  return false;
}

export function messageTextsFromSource(file, source) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (node, text) => {
    if (!/[A-Za-z]/.test(text)) return;
    if (/^(https?:\/\/|\/|\.|#|-)/.test(text)) return;
    const trimmed = text.trim();
    const hasSpace = /\s/.test(trimmed);
    const startsUpper = /^[A-Z]/.test(trimmed);
    const allLowerTokens = trimmed.split(/\s+/).every((token) => /^[a-z0-9:_-]+$/.test(token));
    if (!hasSpace && !startsUpper) {
      if (!allLowerTokens || !isMessageWordContext(node, sf)) return;
    } else if (allLowerTokens) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    found.push({ file: file.split(path.sep).join('/'), line, text });
  };
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node, node.text);
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) add(node, node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function isException(entry) {
  return EXCEPTIONS.some((exception) => exception.files.includes(entry.file) && exception.text.test(entry.text));
}

test('visible panel texts and source message texts never use internal wording', () => {
  const html = readFileSync('static/index.html', 'utf8');
  const texts = visibleHtmlTexts(html).map((entry) => ({ ...entry, file: 'static/index.html' }));
  const htmlWords = texts
    .filter((entry) => FORBIDDEN.test(entry.text))
    .map((entry) => `static/index.html (${entry.place}): ${entry.text}`);
  assert.ok(texts.length > 100, 'the HTML scan reads the panel copy');
  assert.deepEqual(htmlWords, []);

  const messages = sourceFiles('src').flatMap(messageTexts);
  assert.ok(messages.length > 200, 'the source scan reads user-facing messages');
  const words = messages
    .filter((entry) => FORBIDDEN.test(entry.text))
    .filter((entry) => !isException(entry))
    .map((entry) => `${entry.file}:${entry.line}: ${JSON.stringify(entry.text)}`);
  assert.deepEqual(words, []);
});

test('the forbidden wording scan catches a known bad label', () => {
  assert.ok(FORBIDDEN.test('Queued.'));
  assert.ok(FORBIDDEN.test('Remove from queue'));
  assert.ok(FORBIDDEN.test('2 item overrides'));
  assert.equal(FORBIDDEN.test('Add at end of timeline'), false);
});

test('the wording scan catches a lone lowercase word inside a message template', () => {
  const source = "const plantedNoun = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;\n";
  const texts = messageTextsFromSource('planted.ts', source).map((entry) => entry.text);
  assert.ok(texts.includes('item'), 'singular lowercase message word is scanned');
  assert.ok(texts.includes('items'), 'plural lowercase message word is scanned');
});

test('the wording scan ignores lone lowercase values used only as data', () => {
  const source = [
    "const kind = value === 'item' ? 'item' : 'video';",
    "const record = { kind: 'item', status: 'queued' };",
    "document.getElementById('workspace-status');",
    "const list = ['item', 'queued'];",
  ].join('\n');
  assert.deepEqual(messageTextsFromSource('data.ts', source), []);
});
