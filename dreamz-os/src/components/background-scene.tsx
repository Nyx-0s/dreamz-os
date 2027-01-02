'use client';
import { useEffect, useRef } from 'react';

type Particle = { x:number;y:number;z:number;r:number;a:number;tw:number;phase:number; };
type Plane = { x:number;y:number;z:number;speed:number;scale:number;tilt:number; };
type Paper = { x:number;y:number;z:number;vx:number;vy:number;rot:number;vr:number;w:number;h:number;type:'paper'|'file'|'passport'; phase:number; };

export function BackgroundScene() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    let W=0,H=0,dpr=1,raf=0,t=0;
    // Phones get a lighter scene (fewer particles, capped pixel ratio) so pages open fast and scroll smoothly.
    // Reduced-motion users get one static painted frame instead of an animation loop.
    const compact = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
    const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stars:Particle[] = Array.from({length: compact ? 36 : 110}, ()=>({x:Math.random(),y:Math.random(),z:Math.random(),r:Math.random()*1.8+0.2,a:Math.random(),tw:Math.random()*2+1,phase:Math.random()*Math.PI*2}));
    const planes:Plane[] = [
      {x:-0.2,y:0.20,z:0.7,speed:0.00042,scale:1,tilt:0.08},
      {x:1.2,y:0.76,z:0.35,speed:-0.00024,scale:0.7,tilt:-0.05},
    ];
    const papers:Paper[] = Array.from({length: compact ? 6 : 12}, (_,i)=>({
      x:Math.random(), y:Math.random(), z:0.3+Math.random()*0.7,
      vx:(Math.random()-0.5)*0.00015, vy: -0.00004 - Math.random()*0.00010,
      rot:Math.random()*Math.PI*2, vr:(Math.random()-0.5)*0.003,
      w:28+Math.random()*30, h:36+Math.random()*28,
      type: i%4===0?'passport': i%4===1?'file':'paper',
      phase: Math.random()*Math.PI*2
    }));

    function resize(){
      dpr = Math.min(window.devicePixelRatio||1, compact ? 1.5 : 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.floor(W*dpr); canvas.height = Math.floor(H*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
    function R(x:number,y:number,w:number,h:number,r:number){
      ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
    }
    function drawBackground(){
      const g = ctx.createLinearGradient(0,0,0,H);
      g.addColorStop(0,'#15254a'); g.addColorStop(0.45,'#0d1528'); g.addColorStop(1,'#070c16');
      ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
      const g1 = ctx.createRadialGradient(W*0.18,H*0.25,0,W*0.18,H*0.25,W*0.38);
      g1.addColorStop(0,'rgba(139,30,45,0.32)'); g1.addColorStop(1,'rgba(139,30,45,0)');
      ctx.fillStyle=g1; ctx.fillRect(0,0,W,H);
      const g2 = ctx.createRadialGradient(W*0.82,H*0.72,0,W*0.82,H*0.72,W*0.36);
      g2.addColorStop(0,'rgba(45,80,170,0.28)'); g2.addColorStop(1,'rgba(45,80,170,0)');
      ctx.fillStyle=g2; ctx.fillRect(0,0,W,H);
      const g3 = ctx.createRadialGradient(W*0.5,H*0.45,0,W*0.5,H*0.45,W*0.28);
      g3.addColorStop(0,'rgba(214,194,138,0.08)'); g3.addColorStop(1,'rgba(214,194,138,0)');
      ctx.fillStyle=g3; ctx.fillRect(0,0,W,H);
      ctx.save(); ctx.strokeStyle='rgba(214,194,138,0.035)'; ctx.lineWidth=1;
      const vpX=W*0.5, vpY=H*0.28;
      for(let i=-12;i<=12;i++){ ctx.beginPath(); ctx.moveTo(vpX + i*90, vpY); ctx.lineTo(vpX + i*280, H+40); ctx.stroke(); }
      for(let j=0;j<13;j++){ const yy=vpY + j*j*5 + 20; ctx.beginPath(); ctx.moveTo(0,yy); ctx.lineTo(W,yy); ctx.stroke(); }
      ctx.restore();
    }
    function drawStars(){
      for(const s of stars){
        const tw = (Math.sin(t*0.001*s.tw + s.phase*10)+1)/2;
        const a = 0.12 + tw*0.55*s.a;
        ctx.fillStyle = `rgba(214,210,190,${a})`;
        ctx.beginPath(); ctx.arc(s.x*W, s.y*H, s.r*(0.8+tw*0.6), 0, Math.PI*2); ctx.fill();
      }
    }
    function drawRoute(){
      ctx.save();
      ctx.strokeStyle='rgba(214,194,138,0.22)'; ctx.lineWidth=1.4; ctx.setLineDash([6,10]);
      ctx.beginPath(); ctx.moveTo(W*0.08,H*0.78); ctx.quadraticCurveTo(W*0.32,H*0.20,W*0.72,H*0.30); ctx.quadraticCurveTo(W*0.9,H*0.38,W*0.92,H*0.72); ctx.stroke();
      ctx.setLineDash([]);
      const labels = [['DEL',0.08,0.78],['DXB',0.35,0.42],['LHR',0.72,0.30],['ROH',0.90,0.68]];
      ctx.font='9px monospace'; ctx.fillStyle='rgba(214,194,138,0.28)'; ctx.textAlign='center';
      for(const [name,px,py] of labels as any[]){ ctx.beginPath(); ctx.arc(W*px,H*py,3,0,Math.PI*2); ctx.fill(); ctx.fillText(name, W*px, H*py-8); }
      ctx.restore();
    }
    function drawPlane(p:Plane){
      p.x += p.speed;
      if(p.speed>0 && p.x>1.25) {p.x=-0.25; p.y=0.15+Math.random()*0.25;}
      if(p.speed<0 && p.x<-0.25) {p.x=1.25; p.y=0.55+Math.random()*0.2;}
      const bob = Math.sin(t*0.0012 + p.z*5)*8;
      const x=p.x*W, y=p.y*H + bob;
      const s=78*p.scale*(0.7+p.z*0.5);
      const dir = p.speed>0?1:-1;
      ctx.save();
      ctx.translate(x,y); ctx.rotate(p.tilt*dir); ctx.scale(dir,1);
      ctx.strokeStyle='rgba(214,194,138,0.14)'; ctx.lineWidth=1.5; ctx.setLineDash([4,10]);
      ctx.beginPath(); ctx.moveTo(-s*0.7,0); ctx.quadraticCurveTo(-s*1.6,-s*0.2,-s*2.8,Math.sin(t*0.001)*8); ctx.stroke();
      ctx.setLineDash([]);
      const glow=ctx.createRadialGradient(0,0,0,0,0,s*0.9);
      glow.addColorStop(0,'rgba(214,194,138,0.12)'); glow.addColorStop(1,'rgba(214,194,138,0)');
      ctx.fillStyle=glow; ctx.beginPath(); ctx.arc(0,0,s*0.9,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='rgba(225,232,245,0.22)'; ctx.strokeStyle='rgba(214,194,138,0.55)'; ctx.lineWidth=1.2;
      ctx.beginPath();
      ctx.moveTo(s*0.75,0); ctx.quadraticCurveTo(s*0.55,-s*0.08, s*0.1,-s*0.1);
      ctx.lineTo(-s*0.55,-s*0.08); ctx.lineTo(-s*0.75,-s*0.28); ctx.lineTo(-s*0.6,-s*0.05);
      ctx.lineTo(-s*0.7,0); ctx.lineTo(-s*0.6,s*0.05); ctx.lineTo(-s*0.75,s*0.28);
      ctx.lineTo(-s*0.55,s*0.08); ctx.lineTo(s*0.1,s*0.1); ctx.quadraticCurveTo(s*0.55,s*0.08,s*0.75,0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(214,194,138,0.13)';
      ctx.beginPath(); ctx.moveTo(s*0.05,-s*0.08); ctx.lineTo(-s*0.15,-s*0.58); ctx.lineTo(-s*0.35,-s*0.58); ctx.lineTo(-s*0.2,-s*0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s*0.05,s*0.08); ctx.lineTo(-s*0.15,s*0.58); ctx.lineTo(-s*0.35,s*0.58); ctx.lineTo(-s*0.2,s*0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(214,194,138,0.45)';
      for(let i=0;i<4;i++){ ctx.beginPath(); ctx.arc(s*0.15 - i*s*0.14, -s*0.01, s*0.025, 0, Math.PI*2); ctx.fill(); }
      ctx.restore();
    }
    function drawPaper(p:Paper){
      p.x += p.vx + Math.sin(t*0.0008+p.phase)*0.00012;
      p.y += p.vy;
      p.rot += p.vr;
      if(p.y < -0.1) { p.y=1.1; p.x=Math.random(); }
      if(p.x < -0.1) p.x=1.1; if(p.x>1.1) p.x=-0.1;
      const x=p.x*W, y=p.y*H;
      const s = 0.65 + p.z*0.75;
      ctx.save(); ctx.translate(x,y); ctx.rotate(p.rot); ctx.scale(s,s);
      ctx.globalAlpha = 0.22 + p.z*0.14;
      if(p.type==='passport'){
        R(-p.w/2,-p.h/2,p.w,p.h,3); ctx.fillStyle='#5c1a24'; ctx.fill();
        ctx.strokeStyle='rgba(214,194,138,0.65)'; ctx.lineWidth=0.8; ctx.stroke();
        ctx.fillStyle='rgba(214,194,138,0.75)'; ctx.font='bold 6px Georgia'; ctx.textAlign='center'; ctx.fillText('PASSPORT',0,2);
        ctx.strokeStyle='rgba(214,194,138,0.45)'; ctx.beginPath(); ctx.arc(0,-8,6,0,Math.PI*2); ctx.stroke();
      } else if(p.type==='file'){
        R(-p.w/2,-p.h/2,p.w,p.h,2); ctx.fillStyle='#e8e2d2'; ctx.fill();
        ctx.fillStyle='#cdbf9f'; ctx.fillRect(-p.w/2,-p.h/2,p.w,8);
        R(-p.w/2+6,-p.h/2-4,18,6,2); ctx.fillStyle='#d8cfae'; ctx.fill();
        ctx.strokeStyle='rgba(100,90,70,0.4)'; ctx.lineWidth=0.6; ctx.stroke();
        ctx.strokeStyle='rgba(120,110,90,0.28)'; for(let i=0;i<4;i++){ ctx.beginPath(); ctx.moveTo(-p.w/2+5,-p.h/2+14+i*7); ctx.lineTo(p.w/2-5,-p.h/2+14+i*7); ctx.stroke(); }
      } else {
        R(-p.w/2,-p.h/2,p.w*0.85,p.h,2); ctx.fillStyle='#f3efe4'; ctx.fill();
        ctx.strokeStyle='rgba(120,110,90,0.3)'; ctx.lineWidth=0.6; ctx.stroke();
        ctx.strokeStyle='rgba(120,110,90,0.22)'; for(let i=0;i<5;i++){ ctx.beginPath(); ctx.moveTo(-p.w/2+5,-p.h/2+10+i*6); ctx.lineTo(p.w*0.85/2-5,-p.h/2+10+i*6); ctx.stroke(); }
      }
      ctx.globalAlpha=1;
      ctx.restore();
    }

    function drawFiling(){
      // filing tray on left-bottom
      const x=W*0.12, y=H*0.78;
      ctx.save();
      ctx.globalAlpha=0.38;
      // tray
      ctx.strokeStyle='rgba(214,194,138,0.5)'; ctx.lineWidth=1.2;
      ctx.beginPath(); ctx.moveTo(x-70,y-10); ctx.lineTo(x-80,y+55); ctx.lineTo(x+80,y+55); ctx.lineTo(x+70,y-10); ctx.closePath(); ctx.stroke();
      ctx.fillStyle='rgba(20,30,55,0.35)'; ctx.fill();
      // filed papers inside
      for(let i=0;i<4;i++){ R(x-45+i*3,y-5-i*8,90,42,2); ctx.fillStyle=i%2? 'rgba(232,226,210,0.25)':'rgba(214,194,138,0.18)'; ctx.fill(); ctx.strokeStyle='rgba(214,194,138,0.25)'; ctx.stroke(); }
      // animated paper dropping into tray
      const cycle = (t*0.0009) % (Math.PI*2);
      const drop = Math.min(1, Math.max(0, (Math.sin(cycle)+0.2)/1.2));
      const py = y - 90 + drop*80;
      const rot = -0.18 + drop*0.18;
      ctx.save(); ctx.translate(x, py); ctx.rotate(rot);
      R(-42,-26,84,44,2); ctx.fillStyle='rgba(243,239,228,0.30)'; ctx.fill();
      ctx.strokeStyle='rgba(214,194,138,0.45)'; ctx.stroke();
      ctx.strokeStyle='rgba(120,110,90,0.25)'; for(let i=0;i<3;i++){ ctx.beginPath(); ctx.moveTo(-30,-10+i*9); ctx.lineTo(30,-10+i*9); ctx.stroke(); }
      ctx.fillStyle='rgba(122,31,45,0.45)'; ctx.font='bold 8px Georgia'; ctx.textAlign='center'; ctx.fillText('APPLICATION FILE',0,18);
      ctx.restore();
      ctx.globalAlpha=1;
      ctx.restore();
    }

    function drawStamp(){
      const x=W*0.84, y=H*0.62;
      ctx.save();
      ctx.globalAlpha=0.40;
      // ink pad
      R(x-75,y+52,150,20,4); ctx.fillStyle='#1f1a1a'; ctx.fill();
      R(x-62,y+48,124,12,3); ctx.fillStyle='#7a1f2d'; ctx.fill();
      ctx.strokeStyle='rgba(214,194,138,0.25)'; ctx.stroke();
      // stamp animation
      const cycle = (t*0.00075) % (Math.PI*2);
      const press = Math.max(0, Math.sin(cycle));
      const lift = (1-Math.pow(press,0.7))*36;
      // handle
      R(x-20,y-18-lift,40,44,7); ctx.fillStyle='#6b4a2a'; ctx.fill();
      ctx.strokeStyle='rgba(214,194,138,0.25)'; ctx.stroke();
      R(x-32,y+22-lift,64,18,4); ctx.fillStyle='#7a1f2d'; ctx.fill();
      ctx.strokeStyle='rgba(214,194,138,0.35)'; ctx.stroke();
      // stamp face
      R(x-24,y+38-lift,48,8,2); ctx.fillStyle='#8b2432'; ctx.fill();
      // impression on paper
      ctx.globalAlpha = 0.08;
      R(x-55,y+72,110,80,3); ctx.fillStyle='#f3efe4'; ctx.fill();
      ctx.strokeStyle='rgba(120,110,90,0.3)'; ctx.stroke();
      if(press>0.82){
        const a = Math.min(0.50, (press-0.82)/0.18 * 0.50);
        ctx.globalAlpha=a;
        ctx.strokeStyle='#8b1e2d'; ctx.lineWidth=2.2;
        ctx.beginPath(); ctx.arc(x, y+112, 28, 0, Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y+112, 22, 0, Math.PI*2); ctx.stroke();
        ctx.font='bold 9px Georgia'; ctx.fillStyle='#a32638'; ctx.textAlign='center';
        ctx.fillText('DREAMZ POWER', x, y+106);
        ctx.font='bold 10px Georgia'; ctx.fillText('APPROVED', x, y+120);
        ctx.font='7px monospace'; ctx.fillText('ROHTAK • INDIA', x, y+131);
      }
      ctx.restore();
    }

    function frame(){
      t += 16;
      ctx.clearRect(0,0,W,H);
      drawBackground();
      drawStars();
      drawRoute();
      planes.forEach(drawPlane);
      papers.forEach(drawPaper);
      drawFiling();
      drawStamp();
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (raf || reducedMotion) return;
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
    function onVisibility() {
      if (document.hidden) stop(); else { if (!reducedMotion) t += 16; start(); }
    }
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    if (reducedMotion) {
      // Paint a single static frame.
      ctx.clearRect(0,0,W,H); drawBackground(); drawStars(); drawRoute(); planes.forEach(drawPlane); papers.forEach(drawPaper); drawFiling(); drawStamp();
    } else {
      start();
    }
    return ()=>{ stop(); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  return <canvas ref={ref} className="bg-scene" aria-hidden="true" />;
}
