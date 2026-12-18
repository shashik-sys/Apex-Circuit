import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);

  // Base dark tarmac
  ctx.fillStyle = '#25282f';
  ctx.fillRect(0, 0, 512, 512);

  // Fine aggregate grain
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 26 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Tire wear tracks along racing lanes
  const trackGradL = ctx.createLinearGradient(110, 0, 210, 0);
  trackGradL.addColorStop(0, 'rgba(15, 17, 22, 0)');
  trackGradL.addColorStop(0.5, 'rgba(12, 14, 18, 0.35)');
  trackGradL.addColorStop(1, 'rgba(15, 17, 22, 0)');
  ctx.fillStyle = trackGradL;
  ctx.fillRect(110, 0, 100, 512);

  const trackGradR = ctx.createLinearGradient(302, 0, 402, 0);
  trackGradR.addColorStop(0, 'rgba(15, 17, 22, 0)');
  trackGradR.addColorStop(0.5, 'rgba(12, 14, 18, 0.35)');
  trackGradR.addColorStop(1, 'rgba(15, 17, 22, 0)');
  ctx.fillStyle = trackGradR;
  ctx.fillRect(302, 0, 100, 512);

  // Crisp edge white lines
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Center dashed line
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  for (let y = 16; y < 512; y += 64) {
    ctx.fillRect(253, y, 6, 32);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createCurbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 256);

  // Alternating FIA red & off-white rumble strips
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 128, 128, 128);

  // Subtle weathered concrete texture
  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * 128;
    const y = Math.random() * 256;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createTerrainTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);

  // Alpine meadow & granite grass base
  ctx.fillStyle = '#3b5239';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 46 + Math.floor(Math.random() * 28);
    const g = 70 + Math.floor(Math.random() * 34);
    const b = 42 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createCheckeredTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createGantryBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 192);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 192);

  // Red motorsport accent bars
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 1024, 16);
  ctx.fillRect(0, 176, 1024, 16);

  // Checkered flank blocks
  const sq = 22;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#1e293b';
      ctx.fillRect(24 + c * sq, 30 + r * sq, sq, sq);
      ctx.fillRect(1024 - 24 - 4 * sq + c * sq, 30 + r * sq, sq, sq);
    }
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 78px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX CIRCUIT', 512, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(5, 8, 12, 0.85)');
  grad.addColorStop(0.55, 'rgba(5, 8, 12, 0.45)');
  grad.addColorStop(1, 'rgba(5, 8, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSkyDomeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  // Golden-hour alpine sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#1e3c68');
  grad.addColorStop(0.32, '#4a7bb0');
  grad.addColorStop(0.58, '#a6bfd4');
  grad.addColorStop(0.76, '#e7c39d');
  grad.addColorStop(0.88, '#dfcdb9');
  grad.addColorStop(1, '#c8bca9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle warm sun glow
  const sunGrad = ctx.createRadialGradient(380, 320, 8, 380, 320, 140);
  sunGrad.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
  sunGrad.addColorStop(0.25, 'rgba(255, 210, 145, 0.45)');
  sunGrad.addColorStop(1, 'rgba(255, 195, 120, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
