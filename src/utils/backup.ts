import * as fs from 'fs/promises';
import * as path from 'path';

const BACKUP_DIR_NAME = '.stackgen-backup';

/**
 * Backs up specific files (relative paths) from outputPath into a hidden backup dir.
 * Only backs up files that actually exist on disk.
 */
export async function backupFiles(outputPath: string, relativePaths: string[]): Promise<void> {
  const backupRoot = path.join(outputPath, BACKUP_DIR_NAME);
  await fs.mkdir(backupRoot, { recursive: true });

  for (const rel of relativePaths) {
    const src = path.join(outputPath, rel);
    const dest = path.join(backupRoot, rel);
    try {
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(src, dest);
    } catch {
      // File may not exist yet (e.g. new migration) — skip
    }
  }
}

/**
 * Restores backed-up files back to their original locations.
 * Files that didn't exist before (new files) are deleted.
 */
export async function restoreBackup(outputPath: string, relativePaths: string[]): Promise<void> {
  const backupRoot = path.join(outputPath, BACKUP_DIR_NAME);

  for (const rel of relativePaths) {
    const src = path.join(backupRoot, rel);
    const dest = path.join(outputPath, rel);
    try {
      await fs.copyFile(src, dest);
    } catch {
      // Backup didn't exist for this file — it was newly created, remove it
      try { await fs.unlink(dest); } catch { /* ignore */ }
    }
  }
}

/**
 * Removes the backup directory after a successful apply.
 */
export async function clearBackup(outputPath: string): Promise<void> {
  const backupRoot = path.join(outputPath, BACKUP_DIR_NAME);
  try {
    await fs.rm(backupRoot, { recursive: true, force: true });
  } catch { /* ignore */ }
}
