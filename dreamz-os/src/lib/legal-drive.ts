/**
 * Legal & compliance vault — Google Drive mirror.
 *
 * Lists the owner's shared Drive folder (public link, no Google credentials needed), copies new or
 * changed files into the CRM's private storage, and records each copy. Sync runs in small batches
 * (DOWNLOAD_BUDGET files per call) so every request stays short; the caller repeats until `done`.
 */
import { prisma } from './prisma';
import { auditLog } from './audit';
import { savePrivateFileSmart } from './storage';
import {
  decodeDriveFolderHtml,
  decodeDriveFolderTitle,
  driveDownloadPlan,
  legalDriveFolderId,
  looksLikeHtmlBlock,
  type DriveItem,
} from './legal-vault';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const FETCH_TIMEOUT_MS = 20_000;
const MAX_DEPTH = 5;
const MAX_FOLDERS = 80;
const MAX_FILES = 800;
export const MAX_DRIVE_FILE_BYTES = 40 * 1024 * 1024;
/** Files copied per sync call. */
export const DOWNLOAD_BUDGET = 8;

export type WalkedFile = DriveItem & { folderPath: string };

export type DriveWalk = {
  title: string | null;
  folders: number;
  files: WalkedFile[];
  truncated: boolean;
};

export type LegalSyncSummary = {
  folderId: string;
  folderName: string | null;
  totalFiles: number;
  folders: number;
  truncated: boolean;
  imported: number;
  updated: number;
  unchanged: number;
  skippedTooLarge: number;
  failed: number;
  remaining: number;
  done: boolean;
  errors: string[];
  syncedAt: string;
};

async function timedFetch(url: string, init?: RequestInit) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, cache: 'no-store', signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Read one shared folder page. Throws a readable message if the folder is not publicly readable. */
export async function fetchPublicFolder(folderId: string): Promise<{ items: DriveItem[]; title: string | null }> {
  const res = await timedFetch(`https://drive.google.com/drive/folders/${folderId}?usp=sharing`, {
    headers: { 'User-Agent': UA, Accept: 'text/html' },
  });
  if (!res.ok) throw new Error(`Google Drive answered HTTP ${res.status}`);
  const html = await res.text();
  if (!html.includes('_DRIVE_ivd')) {
    throw new Error('The folder is not shared with "Anyone with the link" (or the link has changed)');
  }
  return { items: decodeDriveFolderHtml(html), title: decodeDriveFolderTitle(html) };
}

/** Breadth-first walk of the shared folder tree (bounded, so a huge folder cannot hang the sync). */
export async function walkDriveFolder(rootId: string): Promise<DriveWalk> {
  const root = await fetchPublicFolder(rootId);
  const files: WalkedFile[] = [];
  const seenFolders = new Set<string>([rootId]);
  const queue: { path: string; depth: number; items: DriveItem[] }[] = [{ path: '', depth: 0, items: root.items }];
  let folders = 0;
  let truncated = false;
  while (queue.length) {
    const cur = queue.shift()!;
    for (const it of cur.items) {
      if (it.isFolder) {
        if (cur.depth + 1 > MAX_DEPTH || seenFolders.size >= MAX_FOLDERS) {
          truncated = true;
          continue;
        }
        seenFolders.add(it.id);
        folders++;
        try {
          const sub = await fetchPublicFolder(it.id);
          queue.push({ path: cur.path ? `${cur.path} / ${it.name}` : it.name, depth: cur.depth + 1, items: sub.items });
        } catch {
          truncated = true;
        }
      } else if (files.length >= MAX_FILES) {
        truncated = true;
      } else {
        files.push({ ...it, folderPath: cur.path });
      }
    }
  }
  return { title: root.title, folders, files, truncated };
}

/** Download one shared Drive file (native Google Docs/Sheets/Slides are exported). */
export async function downloadDriveItem(item: Pick<DriveItem, 'id' | 'name' | 'mimeType'>): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
  const plan = driveDownloadPlan(item);
  let last = '';
  for (const url of plan.urls) {
    try {
      const res = await timedFetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) {
        last = `HTTP ${res.status}`;
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length === 0) {
        last = 'empty response';
        continue;
      }
      if (looksLikeHtmlBlock(contentType, buffer.subarray(0, 64))) {
        last = 'Google Drive returned a web page instead of the file';
        continue;
      }
      return { buffer, fileName: plan.fileName, mimeType: plan.mimeType };
    } catch (e) {
      last = e instanceof Error ? e.message : 'network error';
    }
  }
  throw new Error(`download failed (${last || 'no response'})`);
}

/**
 * Copy up to DOWNLOAD_BUDGET new/changed Drive files into private CRM storage.
 * Repeat the call while `done` is false.
 */
export async function syncLegalDrive(actorId: string | null): Promise<LegalSyncSummary> {
  const folderId = legalDriveFolderId();
  const tree = await walkDriveFolder(folderId);
  const existing = await prisma.legalFile.findMany({
    where: { driveFileId: { in: tree.files.map((f) => f.id) } },
    select: { id: true, driveFileId: true, driveModifiedAt: true, sizeBytes: true },
  });
  const byDrive = new Map(existing.map((e) => [e.driveFileId as string, e]));

  let skippedTooLarge = 0;
  const pending: WalkedFile[] = [];
  for (const f of tree.files) {
    const cur = byDrive.get(f.id);
    const changed = !cur
      ? true
      : f.modifiedMs !== null && cur.driveModifiedAt
        ? cur.driveModifiedAt.getTime() !== f.modifiedMs
        : (cur.sizeBytes ?? null) !== (f.sizeBytes ?? null);
    if (!changed) continue;
    if (f.sizeBytes !== null && f.sizeBytes > MAX_DRIVE_FILE_BYTES) {
      skippedTooLarge++;
      continue;
    }
    pending.push(f);
  }

  const batch = pending.slice(0, DOWNLOAD_BUDGET);
  let imported = 0;
  let updated = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const f of batch) {
    try {
      const dl = await downloadDriveItem(f);
      if (dl.buffer.length > MAX_DRIVE_FILE_BYTES) throw new Error('larger than 40 MB — not copied');
      const saved = await savePrivateFileSmart(dl.buffer, dl.fileName);
      const data = {
        title: dl.fileName,
        fileName: dl.fileName,
        folderPath: f.folderPath || null,
        mimeType: dl.mimeType,
        sizeBytes: dl.buffer.length,
        storageKey: saved.storageKey,
        source: 'DRIVE',
        driveModifiedAt: f.modifiedMs ? new Date(f.modifiedMs) : new Date(),
      };
      const cur = byDrive.get(f.id);
      if (cur) {
        // The previous copy's bytes stay in storage; only the pointer moves to the new copy.
        await prisma.legalFile.update({ where: { id: cur.id }, data });
        await prisma.legalFileAccessLog.create({ data: { fileId: cur.id, userId: actorId, action: 'DRIVE_SYNC' } });
        updated++;
      } else {
        const created = await prisma.legalFile.create({ data: { ...data, driveFileId: f.id, uploadedById: actorId } });
        await prisma.legalFileAccessLog.create({ data: { fileId: created.id, userId: actorId, action: 'DRIVE_SYNC' } });
        imported++;
      }
    } catch (e) {
      failed++;
      if (errors.length < 6) errors.push(`${f.name}: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  const remaining = pending.length - batch.length;
  const summary: LegalSyncSummary = {
    folderId,
    folderName: tree.title,
    totalFiles: tree.files.length,
    folders: tree.folders,
    truncated: tree.truncated,
    imported,
    updated,
    unchanged: tree.files.length - pending.length - skippedTooLarge,
    skippedTooLarge,
    failed,
    remaining,
    done: remaining <= 0,
    errors,
    syncedAt: new Date().toISOString(),
  };

  if (batch.length > 0) {
    const status = imported + updated > 0 ? (failed > 0 ? 'PARTIAL' : 'OK') : 'FAILED';
    await prisma.integrationSyncRecord.create({
      data: {
        integration: 'LEGAL_DRIVE',
        direction: 'IMPORT',
        entityType: 'LegalFile',
        externalId: folderId,
        status,
        message: `Drive sync: ${imported} copied, ${updated} updated, ${failed} failed, ${remaining} remaining`,
        payload: {
          folderName: summary.folderName,
          totalFiles: summary.totalFiles,
          imported,
          updated,
          failed,
          remaining,
          skippedTooLarge,
        },
      },
    }).catch(() => undefined);
    if (imported + updated > 0) {
      await auditLog({
        actorId,
        action: 'SYNC_LEGAL_DRIVE',
        entityType: 'LegalFile',
        entityId: folderId,
        summary: `Copied ${imported} new and ${updated} changed file(s) from the legal Drive folder`,
        after: { imported, updated, failed, remaining, folderName: summary.folderName },
      });
    }
  }

  return summary;
}
