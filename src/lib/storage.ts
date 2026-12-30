import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { savePrivateFileAsync as saveDriveAware, readPrivateFileAsync as readDriveAware } from './drive-storage';

const ROOT = path.join(process.cwd(), process.env.LOCAL_STORAGE_PATH || '.data/uploads');

export function ensureStorage() { fs.mkdirSync(ROOT, { recursive: true }); return ROOT; }

export function savePrivateFile(buffer: Buffer, originalName: string) {
  ensureStorage();
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
  const key = `${Date.now()}-${crypto.randomUUID()}-${safe}`;
  const full = path.join(ROOT, key);
  fs.writeFileSync(full, buffer);
  return { storageKey: key, fullPath: full };
}

export function readPrivateFile(storageKey: string) {
  ensureStorage();
  const full = path.join(ROOT, path.basename(storageKey));
  return { fullPath: full, buffer: fs.readFileSync(full) };
}

// Drive-aware async versions (used when GOOGLE_DRIVE_MODE=enabled + credentials configured)
export async function savePrivateFileSmart(buffer: Buffer, originalName: string, folderPath?: string | null) {
  return saveDriveAware(buffer, originalName, folderPath);
}
export async function readPrivateFileSmart(storageKey: string) {
  return readDriveAware(storageKey);
}
