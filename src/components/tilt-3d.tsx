'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

export function Tilt3D() {
  const pathname = usePathname();
  useEffect(() => {
    function bind(el: HTMLElement) {
      if ((el as any).__tiltBound) return;
      (el as any).__tiltBound = true;
      const onMove = (e: MouseEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        const rx = (0.5 - y) * 16;
        const ry = (x - 0.5) * 18;
        el.style.transform = `perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-8px) scale3d(1.015,1.015,1.015)`;
        el.style.setProperty('--mx', `${(x*100).toFixed(2)}%`);
        el.style.setProperty('--my', `${(y*100).toFixed(2)}%`);
      };
      const onLeave = () => { el.style.transform = ''; el.style.removeProperty('--mx'); el.style.removeProperty('--my'); };
      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', onLeave);
      (el as any).__tiltCleanup = () => { el.removeEventListener('mousemove', onMove); el.removeEventListener('mouseleave', onLeave); };
    }
    function scan() {
      document.querySelectorAll<HTMLElement>('.tilt-card, .card, .btn-primary, .btn-secondary').forEach(bind);
    }
    scan();
    const obs = new MutationObserver(() => scan());
    obs.observe(document.body, { childList: true, subtree: true });
    return () => { obs.disconnect(); document.querySelectorAll<HTMLElement>('.tilt-card, .card, .btn-primary, .btn-secondary').forEach((el:any)=>el.__tiltCleanup?.()); };
  }, [pathname]);
  return null;
}
