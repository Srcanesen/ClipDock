import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import { claimDownloadFolder, DOWNLOAD_FOLDER_MARKER } from '../dist/settings.js';
import { ManagedRoot } from '../dist/managed-root.js';

function tempRoot(prefix) {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

test('claimDownloadFolder ignores dotfiles in emptiness checks', () => {
  const root = tempRoot('clipdock-settings-dot-');
  try {
    const chosen = path.join(root, 'chosen');
    mkdirSync(chosen);
    writeFileSync(path.join(chosen, '.DS_Store'), 'finder');
    writeFileSync(path.join(chosen, '.hidden'), 'x');
    // Should not throw despite dotfiles present; should claim folder
    const captured = ManagedRoot.capture(chosen);
    claimDownloadFolder(captured);
    assert.equal(captured.verify(), fs.realpathSync(chosen));
    assert.ok(readdirSync(chosen).includes(DOWNLOAD_FOLDER_MARKER));
    assert.ok(readdirSync(chosen).includes('.DS_Store'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('claimDownloadFolder still rejects real non-dot files', () => {
  const root = tempRoot('clipdock-settings-dot2-');
  try {
    const chosen = path.join(root, 'chosen');
    mkdirSync(chosen);
    writeFileSync(path.join(chosen, 'real.txt'), 'keep');
    writeFileSync(path.join(chosen, '.DS_Store'), 'dot');
    assert.throws(() => claimDownloadFolder(ManagedRoot.capture(chosen)), /empty folder, or a folder ClipDock already uses/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('preparation observes additions made concurrently with marker creation', () => {
  const require = createRequire(import.meta.url);
  for (const addedName of ['.DS_Store', 'keep.mp4']) {
    const root = tempRoot('clipdock-settings-concurrent-');
    try {
      const module = { exports: {} };
      vm.runInNewContext(readFileSync('dist/settings.js', 'utf8'), {
        module, exports: module.exports,
        require: (id) => id === 'node:fs' ? {
          ...fs,
          writeFileSync(file, ...args) {
            const result = fs.writeFileSync(file, ...args);
            if (path.basename(file) === DOWNLOAD_FOLDER_MARKER) fs.writeFileSync(path.join(root, addedName), 'concurrent data');
            return result;
          },
        } : id.startsWith('.') ? require(path.resolve('dist', id)) : require(id),
      });
      if (addedName.startsWith('.')) {
        module.exports.claimDownloadFolder(ManagedRoot.capture(root));
        assert.equal(fs.existsSync(path.join(root, DOWNLOAD_FOLDER_MARKER)), true);
      } else {
        assert.throws(() => module.exports.claimDownloadFolder(ManagedRoot.capture(root)), /changed while ClipDock/);
        assert.equal(fs.existsSync(path.join(root, DOWNLOAD_FOLDER_MARKER)), false);
      }
      assert.equal(fs.readFileSync(path.join(root, addedName), 'utf8'), 'concurrent data');
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
});
