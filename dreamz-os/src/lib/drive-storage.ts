import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const ROOT = path.join(process.cwd(), process.env.LOCAL_STORAGE_PATH || '.data/uploads');

function ensureLocal() { fs.mkdirSync(ROOT, { recursive: true }); return ROOT; }

async function getAccessToken(): Promise<string | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  if (!res.ok) throw new Error('Google token refresh failed: ' + res.status);
  const data: any = await res.json();
  return data.access_token || null;
}

function driveEnabled() {
  return String(process.env.GOOGLE_DRIVE_MODE || 'disabled').toLowerCase() === 'enabled';
}

// Cache of Drive folder ids by "parentId/name" so repeat uploads do not re-search.
const folderCache = new Map<string, string>();

async function findOrCreateFolder(token: string, name: string, parentId: string): Promise<string> {
  const cacheKey = `${parentId}/${name}`;
  const cached = folderCache.get(cacheKey);
  if (cached) return cached;
  const q = `name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?spaces=drive&fields=files(id,name)&pageSize=5&q=' + encodeURIComponent(q),
    { headers: { Authorization: 'Bearer ' + token } },
  );
  if (searchRes.ok) {
    const found: any = await searchRes.json().catch(() => ({}));
    const id = found.files?.[0]?.id;
    if (id) { folderCache.set(cacheKey, id); return id; }
  }
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  });
  if (!createRes.ok) {
    const t = await createRes.text().catch(() => '');
    throw new Error('Google Drive folder create failed: ' + createRes.status + ' ' + t.slice(0, 160));
  }
  const created: any = await createRes.json();
  folderCache.set(cacheKey, created.id);
  return created.id;
}

/**
 * Resolve (and create on demand) the Drive folder for a logical path such as
 * "Dreamz Power CRM/Immigration/Study Visa". Returns the leaf folder id.
 */
async function ensureDriveFolderPath(token: string, fullPath: string): Promise<string | null> {
  const segments = fullPath.split('/').map((x) => x.trim()).filter(Boolean);
  let parentId = 'root';
  for (const seg of segments) {
    parentId = await findOrCreateFolder(token, seg, parentId);
  }
  return parentId === 'root' ? null : parentId;
}

export async function savePrivateFileAsync(buffer: Buffer, originalName: string, folderPath?: string | null) {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
  const name = `${Date.now()}-${crypto.randomUUID()}-${safe}`;
  if (driveEnabled()) {
    const token = await getAccessToken();
    if (token) {
      // Base folder: the configured Drive folder, or the "Dreamz Power CRM" root folder (auto-created).
      let folderId: string | undefined = process.env.GOOGLE_DRIVE_FOLDER_ID || undefined;
      try {
        if (folderPath) {
          const leaf = await ensureDriveFolderPath(token, folderPath);
          if (leaf) folderId = leaf;
        } else if (!folderId) {
          folderId = (await ensureDriveFolderPath(token, 'Dreamz Power CRM')) || undefined;
        }
      } catch (e) {
        // Folder setup failing must never block the upload itself — fall back to the base folder.
        console.error('Drive folder setup failed, uploading to base folder instead:', e);
      }
      const metadata: any = { name };
      if (folderId) metadata.parents = [folderId];
      const boundary = 'dreamz-' + crypto.randomUUID();
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
        buffer,
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary },
        body,
      });
      if (!res.ok) {
        const t = await res.text().catch(()=>'');
        throw new Error('Google Drive upload failed: ' + res.status + ' ' + t.slice(0,200));
      }
      const data: any = await res.json();
      return { storageKey: 'gdrive:' + data.id, fullPath: '', provider: 'google-drive' as const };
    }
  }
  ensureLocal();
  const key = name;
  const full = path.join(ROOT, key);
  fs.writeFileSync(full, buffer);
  return { storageKey: key, fullPath: full, provider: 'local' as const };
}

export async function readPrivateFileAsync(storageKey: string) {
  if (storageKey.startsWith('gdrive:')) {
    const token = await getAccessToken();
    if (!token) throw new Error('Google Drive not configured for download');
    const id = storageKey.slice('gdrive:'.length);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Google Drive download failed: ' + res.status);
    const ab = await res.arrayBuffer();
    return { fullPath: '', buffer: Buffer.from(ab), provider: 'google-drive' as const };
  }
  ensureLocal();
  const full = path.join(ROOT, path.basename(storageKey));
  return { fullPath: full, buffer: fs.readFileSync(full), provider: 'local' as const };
}
