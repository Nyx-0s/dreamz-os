import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

describe('security guardrails', () => {
  it('all API route handlers require auth/permission checks', () => {
    const apiDir = path.join(process.cwd(), 'src/app/api');
    const routes = walk(apiDir).filter(f => f.endsWith('route.ts'));
    const missing: string[] = [];
    const allowPublic = new Set(['src/app/api/health/route.ts']); // safe diagnostics only
    for (const f of routes) {
      const rel = path.relative(process.cwd(), f).replace(/\\/g, '/');
      if (allowPublic.has(rel)) continue;
      const s = fs.readFileSync(f, 'utf8');
      if (f.includes(path.sep + 'auth' + path.sep + '[...nextauth]' + path.sep + 'route.ts')) continue;
      // Meta webhook endpoint cannot log in; it is protected by fail-closed X-Hub-Signature-256 verification.
      if (rel === 'src/app/api/integrations/meta/leads/route.ts') {
        expect(s).toContain('verifySignature(');
        continue;
      }
      const hasGuard = s.includes('requirePermission(') || s.includes('requireUser(') || s.includes('getSessionUser(') || s.includes('authenticateDevice(') || s.includes('verifyIntelligenceApiKey(');
      if (!hasGuard) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });

  it('sensitive document download endpoint enforces RBAC and logs access', () => {
    const s = fs.readFileSync(path.join(process.cwd(), 'src/app/api/documents/[id]/download/route.ts'), 'utf8');
    expect(s).toContain('requirePermission');
    expect(s).toContain('documentAccessLog');
    expect(s).toContain('SENSITIVE');
  });

  it('high-risk ID mutation routes enforce record ownership checks', () => {
    const mustHaveOwnership = [
      'src/app/api/leads/[id]/route.ts',
      'src/app/api/leads/[id]/convert/route.ts',
      'src/app/api/cases/[id]/route.ts',
      'src/app/api/cases/[id]/stage/route.ts',
      'src/app/api/tasks/[id]/route.ts',
      'src/app/api/immigration/checklist/[id]/route.ts',
      'src/app/api/immigration/milestones/[id]/route.ts',
      'src/app/api/mbbs/applications/[id]/offers/route.ts',
      'src/app/api/education/applications/[id]/offers/route.ts',
      'src/app/api/documents/upload/route.ts',
    ];
    const missing = mustHaveOwnership.filter(f => !fs.readFileSync(path.join(process.cwd(), f), 'utf8').includes('assertRecordAccess'));
    expect(missing).toEqual([]);
  });
});
