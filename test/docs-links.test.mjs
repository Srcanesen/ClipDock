import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const REPO_ROOT = path.resolve(new URL('..', import.meta.url).pathname);

function slugifyGitHubHeading(text) {
  const counts = new Map();
  return (heading) => {
    const clean = heading
      .replace(/<[^>]+>/g, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-');
    const seen = counts.get(clean) || 0;
    counts.set(clean, seen + 1);
    return seen === 0 ? clean : `${clean}-${seen}`;
  };
}

function collectHtmlIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\bid\s*=\s*(["'])([^"']+)\1/gi)) ids.add(m[2]);
  return ids;
}

function collectMarkdownSlugs(md) {
  const stripped = md.replace(/```[\s\S]*?```/g, '');
  const slug = slugifyGitHubHeading('');
  const slugs = new Set();
  for (const line of stripped.split(/\r?\n/)) {
    const m = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (m) slugs.add(slug(m[1]));
  }
  return slugs;
}

function checkLocalTarget(rootDir, sourceFile, rawRef, htmlIdCache, mdSlugCache) {
  const trimmed = rawRef.trim();
  if (!trimmed || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(trimmed)) return false;

  const hashIdx = trimmed.indexOf('#');
  const filePart = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const anchor = hashIdx === -1 ? '' : trimmed.slice(hashIdx + 1);

  const targetFile = filePart
    ? path.resolve(path.dirname(sourceFile), decodeURIComponent(filePart))
    : sourceFile;

  assert.ok(
    targetFile === rootDir || targetFile.startsWith(rootDir + path.sep),
    `${path.relative(rootDir, sourceFile)}: local reference escapes root: ${rawRef}`,
  );
  assert.ok(
    fs.existsSync(targetFile) && fs.statSync(targetFile).isFile(),
    `${path.relative(rootDir, sourceFile)}: broken reference "${rawRef}" (missing ${path.relative(rootDir, targetFile)})`,
  );

  if (anchor) {
    if (targetFile.endsWith('.md')) {
      if (!mdSlugCache.has(targetFile)) mdSlugCache.set(targetFile, collectMarkdownSlugs(fs.readFileSync(targetFile, 'utf8')));
      assert.ok(
        mdSlugCache.get(targetFile).has(anchor),
        `${path.relative(rootDir, sourceFile)}: missing Markdown anchor "#${anchor}" in ${path.relative(rootDir, targetFile)}`,
      );
    } else {
      if (!htmlIdCache.has(targetFile)) htmlIdCache.set(targetFile, collectHtmlIds(fs.readFileSync(targetFile, 'utf8')));
      assert.ok(
        htmlIdCache.get(targetFile).has(anchor),
        `${path.relative(rootDir, sourceFile)}: missing HTML anchor "#${anchor}" in ${path.relative(rootDir, targetFile)}`,
      );
    }
  }
  return true;
}

export function verifyDocsAndReadmeLinks(rootDir) {
  const docsDir = path.join(rootDir, 'docs');
  const guidesDir = path.join(docsDir, 'guides');
  const htmlFiles = [
    ...fs.readdirSync(docsDir).filter((f) => f.endsWith('.html')).map((f) => path.join(docsDir, f)),
    ...(fs.existsSync(guidesDir)
      ? fs.readdirSync(guidesDir).filter((f) => f.endsWith('.html')).map((f) => path.join(guidesDir, f))
      : []),
  ];
  const readmeFile = path.join(rootDir, 'README.md');
  assert.ok(htmlFiles.length > 0, 'Expected at least one HTML file under docs/');
  assert.ok(fs.existsSync(readmeFile), 'Expected README.md at repository root');

  const htmlIdCache = new Map();
  const mdSlugCache = new Map();
  const cssChecked = new Set();
  let localCount = 0;

  for (const htmlFile of htmlFiles) {
    const html = fs.readFileSync(htmlFile, 'utf8');
    const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    let fileLocal = 0;
    for (const m of clean.matchAll(/\b(?:href|src|poster)\s*=\s*(["'])([^"']+)\1/gi)) {
      const ref = m[2];
      if (checkLocalTarget(rootDir, htmlFile, ref, htmlIdCache, mdSlugCache)) {
        fileLocal++;
        localCount++;
        if (ref.split('#')[0].endsWith('.css')) {
          const cssFile = path.resolve(path.dirname(htmlFile), ref.split('#')[0]);
          if (!cssChecked.has(cssFile)) {
            cssChecked.add(cssFile);
            const css = fs.readFileSync(cssFile, 'utf8');
            for (const u of css.matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi)) {
              if (checkLocalTarget(rootDir, cssFile, u[2], htmlIdCache, mdSlugCache)) {
                fileLocal++;
                localCount++;
              }
            }
          }
        }
      }
    }
    assert.ok(fileLocal > 0, `${path.relative(rootDir, htmlFile)}: found no local links or assets`);
  }

  const md = fs.readFileSync(readmeFile, 'utf8').replace(/```[\s\S]*?```/g, '');
  let readmeLocal = 0;
  for (const m of md.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (checkLocalTarget(rootDir, readmeFile, m[1], htmlIdCache, mdSlugCache)) {
      readmeLocal++;
      localCount++;
    }
  }
  for (const m of md.matchAll(/\b(?:href|src|srcset)\s*=\s*(["'])([^"']+)\1/gi)) {
    if (checkLocalTarget(rootDir, readmeFile, m[2], htmlIdCache, mdSlugCache)) {
      readmeLocal++;
      localCount++;
    }
  }
  assert.ok(readmeLocal > 0, 'README.md: found no local links or images');
  assert.ok(localCount > 0, 'Expected local links and assets across docs/ and README.md');
  return localCount;
}

test('all local links, images, videos, fonts and anchors in docs/ and README.md resolve', () => {
  const count = verifyDocsAndReadmeLinks(REPO_ROOT);
  assert.ok(count >= 10, `expected at least 10 local references, got ${count}`);
});

test('link checker fails on broken references and on pages with zero links', (t) => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'clipdock-docs-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(path.join(REPO_ROOT, 'docs'), path.join(root, 'docs'), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, 'README.md'), path.join(root, 'README.md'));

  // Broken image target
  const brokenIndex = path.join(root, 'docs/index.html');
  fs.writeFileSync(brokenIndex, fs.readFileSync(brokenIndex, 'utf8').replace('poster="./assets/poster.png"', 'poster="./assets/missing-poster.png"'));
  assert.throws(() => verifyDocsAndReadmeLinks(root), /broken reference/);

  // Page with zero links
  fs.copyFileSync(path.join(REPO_ROOT, 'docs/index.html'), brokenIndex);
  fs.writeFileSync(brokenIndex, '<!DOCTYPE html><html><body><h1>Empty</h1></body></html>');
  assert.throws(() => verifyDocsAndReadmeLinks(root), /found no local links or assets/);
});
