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

export async function savePrivateFileAsync(buffer: Buffer, originalName: string) {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
  const name = `${Date.now()}-${crypto.randomUUID()}-${safe}`;
  if (driveEnabled()) {
    const token = await getAccessToken();
    if (token) {
      const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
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
