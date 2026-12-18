import * as THREE from 'three';

const MAX_PARTICLES = 240;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private active = new Uint8Array(MAX_PARTICLES);
  private life = new Float32Array(MAX_PARTICLES);
  private maxLife = new Float32Array(MAX_PARTICLES);
  private px = new Float32Array(MAX_PARTICLES);
  private py = new Float32Array(MAX_PARTICLES);
  private pz = new Float32Array(MAX_PARTICLES);
  private vx = new Float32Array(MAX_PARTICLES);
  private vy = new Float32Array(MAX_PARTICLES);
  private vz = new Float32Array(MAX_PARTICLES);
  private baseScale = new Float32Array(MAX_PARTICLES);
  private growRate = new Float32Array(MAX_PARTICLES);
  private gravity = new Float32Array(MAX_PARTICLES);
  private cr = new Float32Array(MAX_PARTICLES);
  private cg = new Float32Array(MAX_PARTICLES);
  private cb = new Float32Array(MAX_PARTICLES);
  private cursor = 0;

  private geo: THREE.IcosahedronGeometry;
  private mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.geo = new THREE.IcosahedronGeometry(0.24, 0);
    this.mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Initialize hidden zero-scale instances
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, _color.setRGB(1, 1, 1));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    scale: number,
    growRate: number,
    lifetime: number,
    grav: number
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    this.active[i] = 1;
    this.life[i] = lifetime;
    this.maxLife[i] = lifetime;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.cr[i] = r;
    this.cg[i] = g;
    this.cb[i] = b;
    this.baseScale[i] = scale;
    this.growRate[i] = growRate;
    this.gravity[i] = grav;
  }

  emitDriftSmoke(x: number, y: number, z: number): void {
    const shade = 0.82 + Math.random() * 0.14;
    this.emit(
      x + (Math.random() - 0.5) * 0.4,
      y + 0.15,
      z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 1.4,
      1.1 + Math.random() * 1.0,
      (Math.random() - 0.5) * 1.4,
      shade,
      shade,
      shade + 0.03,
      0.85 + Math.random() * 0.45,
      2.4,
      0.48 + Math.random() * 0.2,
      -0.8
    );
  }

  emitDust(x: number, y: number, z: number): void {
    this.emit(
      x + (Math.random() - 0.5) * 0.5,
      y + 0.15,
      z + (Math.random() - 0.5) * 0.5,
      (Math.random() - 0.5) * 2.2,
      1.5 + Math.random() * 1.4,
      (Math.random() - 0.5) * 2.2,
      0.56,
      0.49,
      0.36,
      0.7 + Math.random() * 0.4,
      1.8,
      0.42,
      3.5
    );
  }

  emitSparks(x: number, y: number, z: number, count = 16): void {
    for (let k = 0; k < count; k++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 11;
      this.emit(
        x,
        y + 0.45,
        z,
        Math.cos(ang) * spd,
        3.5 + Math.random() * 6.5,
        Math.sin(ang) * spd,
        1.0,
        0.55 + Math.random() * 0.4,
        0.1,
        0.45 + Math.random() * 0.35,
        -0.5,
        0.3 + Math.random() * 0.22,
        16.0
      );
    }
  }

  update(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.active[i]) continue;
      anyChanged = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.active[i] = 0;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const age = 1 - this.life[i] / this.maxLife[i];
      this.vy[i] -= this.gravity[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;

      const fade = Math.max(0, 1 - age * age);
      const s = Math.max(0.01, (this.baseScale[i] + this.growRate[i] * age) * fade);

      _dummy.position.set(this.px[i], this.py[i], this.pz[i]);
      _dummy.rotation.set(age * 2.5, age * 1.8, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);

      _color.setRGB(this.cr[i], this.cg[i], this.cb[i]);
      this.mesh.setColorAt(i, _color);
    }

    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
