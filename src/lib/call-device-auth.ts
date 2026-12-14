import crypto from 'crypto';
import { prisma } from './prisma';

export function generateDeviceToken() {
  const raw = 'dpd_' + crypto.randomBytes(32).toString('hex'); // dpd = dreamz phone device
  const tokenPrefix = raw.slice(0, 12);
  const tokenHash = hashToken(raw);
  return { raw, tokenPrefix, tokenHash };
}

export function hashToken(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function authenticateDevice(req: Request) {
  const auth = req.headers.get('authorization') || '';
  const raw = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!raw) return null;
  const tokenPrefix = raw.slice(0, 12);
  const tokenHash = hashToken(raw);
  const device = await prisma.employeeDevice.findFirst({
    where: { tokenPrefix, tokenHash, isActive: true, revokedAt: null },
    include: { employee: { include: { user: true } } },
  });
  if (!device) return null;
  await prisma.employeeDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return device;
}
