// A new download needs two matching permissions. Removing either before exposure
// survives an unwritable app store or download volume. History never grants one.
import { createHash } from 'node:crypto';
import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import { AnchoredDir, captureFile, ensureDirectory, parseIdentity, removeOwned, stableIdentity, storedIdentity, verifyFile, writeExclusive, writeOwned, type OwnedFile, type StoredIdentity } from './safe-fs';
import { ManagedRoot } from './managed-root';

function key(id: StoredIdentity): string { return `v1-${id.ino}-${id.birth}`; }
function permission(id: StoredIdentity, path: string): string { return createHash('sha256').update(JSON.stringify([stableIdentity(id), path])).digest('hex'); }
function directory(root: ManagedRoot, name: string, create = false): AnchoredDir {
  const parent = AnchoredDir.capture(root.verify(), root);
  return create ? ensureDirectory(parent, name) : AnchoredDir.capture(parent.child(name), root);
}

export class CleanupEligibility {
  private readonly exposed = new Set<string>();
  constructor(readonly data: ManagedRoot) {}

  grant(file: OwnedFile): void {
    try {
      const id = storedIdentity(file);
      if (!id || this.exposed.has(key(id))) return;
      const body = permission(id, file.path);
      writeExclusive(directory(this.data, 'cleanup', true), key(id), body);
      writeExclusive(directory(file.dir.root, '.clipdock-cleanup', true), key(id), body);
    } catch { /* An incomplete pair cannot authorize cleanup. */ }
  }

  revoke(path: string, root?: ManagedRoot): boolean {
    // The picker can expose a download through another name or a hard link.
    const info = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (!info) return true;
    const id = parseIdentity({ dev: String(info.dev), ino: String(info.ino), birth: String(info.birthtimeNs) });
    if (!id) return true;
    this.exposed.add(key(id));
    let safe = false;
    for (const [base, name] of [[this.data, 'cleanup'], [root, '.clipdock-cleanup']] as const) {
      if (!base) continue;
      try {
        const dir = directory(base, name);
        const marker = captureFile(dir, dir.child(key(id)));
        const body = readFileSync(verifyFile(marker), 'utf8');
        if (!/^[a-f0-9]{64}$/.test(body)) { safe = true; continue; }
        try { if (removeOwned(marker) !== 'replaced') safe = true; }
        catch {
          // A read-only directory can still contain a writable permission.
          // Never truncate a linked file or an unrecognized entry.
          if (base === this.data && body === permission(id, path) && lstatSync(verifyFile(marker)).nlink === 1) {
            writeOwned(marker, '');
            safe = true;
          }
        }
      } catch (error) {
        // Absence breaks the pair. An unreadable permission may still be valid.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT' && (base === this.data || base.contains(path))) safe = true;
      }
    }
    return safe;
  }

  /** Call before a delete. The result drops the permissions of the files that are then gone. */
  forget(files: ReadonlyArray<OwnedFile | null | undefined>): () => void {
    const known = files.flatMap(file => {
      try { const id = file && storedIdentity(file); return id ? [{ file, id }] : []; } catch { return []; }
    });
    return () => {
      for (const { file, id } of known) for (const [base, name] of [[this.data, 'cleanup'], [file.dir.root, '.clipdock-cleanup']] as const) {
        try {
          if (lstatSync(file.path, { throwIfNoEntry: false })) continue;
          const dir = directory(base, name);
          removeOwned(captureFile(dir, dir.child(key(id))));
        } catch { /* A leftover permission matches no file; the delete itself succeeded. */ }
      }
    };
  }

  allows(file: OwnedFile, consume: boolean): boolean {
    try {
      const id = storedIdentity(file);
      if (!id) return false;
      const markers = [directory(this.data, 'cleanup'), directory(file.dir.root, '.clipdock-cleanup')].map(dir => {
        accessSync(dir.verify(), constants.W_OK);
        return captureFile(dir, dir.child(key(id)));
      });
      const expected = permission(id, file.path);
      if (!markers.every(marker => readFileSync(verifyFile(marker), 'utf8') === expected)) return false;
      return !consume || markers.every(marker => removeOwned(marker) === 'removed');
    } catch { return false; }
  }
}
