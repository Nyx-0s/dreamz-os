/**
 * Logical document folders inside the Drive root "Dreamz Power CRM".
 *
 *   Dreamz Power CRM
 *   ├─ Immigration
 *   │  ├─ Study Visa
 *   │  └─ Work Visa
 *   ├─ Language
 *   │  ├─ IELTS · PTE · German · French · Spanish · Japanese · English
 *   ├─ MBBS Abroad
 *   ├─ Education
 *   ├─ Infra Solution
 *   └─ Foundation
 *
 * In Google Drive mode the same folders are created automatically on first upload.
 * In local mode the folder is still recorded on the document so the structure is preserved.
 */
export const DOCUMENT_ROOT = 'Dreamz Power CRM';

export const DOCUMENT_TREE: { name: string; children?: string[] }[] = [
  { name: 'Immigration', children: ['Study Visa', 'Work Visa'] },
  { name: 'Language', children: ['IELTS', 'PTE', 'German', 'French', 'Spanish', 'Japanese', 'English'] },
  { name: 'MBBS Abroad' },
  { name: 'Education' },
  { name: 'Infra Solution' },
  { name: 'Foundation' },
];

/** Every valid logical path (relative to the CRM root), parents first. */
export const DOCUMENT_FOLDER_PATHS: string[] = DOCUMENT_TREE.flatMap((d) => [
  d.name,
  ...(d.children || []).map((c) => `${d.name}/${c}`),
]);

/** Full path including the root, e.g. "Dreamz Power CRM/Immigration/Study Visa". */
export function fullDocumentPath(relative: string | null | undefined): string | null {
  const rel = (relative || '').trim();
  if (!rel) return null;
  return `${DOCUMENT_ROOT}/${rel}`;
}

/** Validate a client-supplied "domain" + optional "subDomain" (or a combined "domain/sub") into a relative path. */
export function resolveDocumentFolder(domain?: string | null, subDomain?: string | null): { ok: true; relative: string | null } | { ok: false } {
  const dom = (domain || '').trim();
  const sub = (subDomain || '').trim();
  if (!dom) return { ok: true, relative: null };
  const rel = sub ? `${dom}/${sub}` : dom;
  if (!DOCUMENT_FOLDER_PATHS.includes(rel)) return { ok: false };
  return { ok: true, relative: rel };
}
