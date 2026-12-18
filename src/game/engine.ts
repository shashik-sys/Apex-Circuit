import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RacingAudioEngine } from './audio';
import { createRaceCarMesh, RaceCarRig } from './carModel';
import { ParticlePool } from './particles';
import { createContactShadowTexture, createSkyDomeTexture } from './textures';
import { BARRIER_HALF_WIDTH, CircuitData, createCircuit, ROAD_HALF_WIDTH, TRACK_SAMPLES } from './track';
import {
  CameraMode,
  CarLivery,
  GamePhase,
  HudTelemetry,
  PLAYER_LIVERIES,
  RaceStandingsEntry,
  SavedRecords,
} from './types';

// Reusable scratch math objects (zero GC allocations in tick)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const RECORDS_STORAGE_KEY = 'apex_circuit_records_v1';

interface RacerState {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  rig: RaceCarRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  bodyRoll: number;
  bodyPitch: number;
  sampleIndex: number;
  prevProgress: number;
  lapProgress: number;
  lap: number; // 1..totalLaps (can exceed on finish)
  hasCrossedStart: boolean;
  maxGateReached: number; // anti-cheat quarter-lap gates 0..3
  finished: boolean;
  finishTimeMs: number;
  lapStartTimeMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  // Player-specific drift/nitro
  nitro: number;
  isDrifting: boolean;
  driftDir: number;
  driftCharge: number;
  turboTimer: number;
  isBoosting: boolean;
  isBraking: boolean;
  isOffTrack: boolean;
  wrongWay: boolean;
  // AI-specific params
  aiLaneOffset: number;
  aiBasePace: number;
  aiSkillNoiseSeed: number;
}

export function loadSavedRecords(): SavedRecords {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return { bestLapMs: null, bestRaceMs3: null, bestRaceMs5: null };
    const parsed = JSON.parse(raw) as Partial<SavedRecords>;
    return {
      bestLapMs: typeof parsed.bestLapMs === 'number' ? parsed.bestLapMs : null,
      bestRaceMs3: typeof parsed.bestRaceMs3 === 'number' ? parsed.bestRaceMs3 : null,
      bestRaceMs5: typeof parsed.bestRaceMs5 === 'number' ? parsed.bestRaceMs5 : null,
    };
  } catch {
    return { bestLapMs: null, bestRaceMs3: null, bestRaceMs5: null };
  }
}

function saveRecords(records: SavedRecords): void {
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export class RacingGameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private isSoftwareGl: boolean;

  private circuit: CircuitData;
  private particles: ParticlePool;
  public audio: RacingAudioEngine;
  private contactShadowTex: THREE.Texture;
  private skyTex: THREE.Texture;
  private envRT: THREE.WebGLRenderTarget;

  private racers: RacerState[] = [];
  private playerRacer!: RacerState;

  private phase: GamePhase = 'title';
  private totalLaps = 3;
  private cameraMode: CameraMode = 'chase';
  private selectedLivery: CarLivery = PLAYER_LIVERIES[0];

  // Timing & feel
  private frameId = 0;
  private lastTime = 0;
  private countdownTimer = 0;
  private lastCountdownStep = -1;
  private raceElapsedMs = 0;
  private hitstopTimer = 0;
  private cameraShake = 0;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private titleOrbitAngle = 0.72;
  private smokeEmitAccum = 0;
  private hudEmitAccum = 0;

  private camPosCurrent = new THREE.Vector3(0, 6, -15);
  private camLookCurrent = new THREE.Vector3(0, 1, 0);

  // Input state (held vs justPressed)
  private heldKeys = new Set<string>();
  private onHudUpdate: (hud: HudTelemetry) => void;
  private records: SavedRecords;
  private newLapRecord = false;
  private newRaceRecord = false;
  private disposed = false;

  constructor(container: HTMLElement, onHudUpdate: (hud: HudTelemetry) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.records = loadSavedRecords();
    this.audio = new RacingAudioEngine();

    // 1. Software WebGL detection
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer setup
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 3. Scene, Camera, Sky Dome & Horizon Fog
    this.scene = new THREE.Scene();
    const fogColor = 0xd6cab8;
    this.scene.background = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(fogColor, 0.0021);

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.25, 950);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    this.skyTex = createSkyDomeTexture();
    const skyGeo = new THREE.SphereGeometry(520, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyDome);

    // 4. Balanced 3-Point Outdoor Golden-Hour Lighting Rig
    const hemi = new THREE.HemisphereLight(0x8bb8e8, 0x3b4935, 0.82);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe1b5, 2.35);
    sun.position.set(80, 110, 60);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 48;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    const rim = new THREE.DirectionalLight(0x9bc4f2, 0.65);
    rim.position.set(-90, 45, -80);
    this.scene.add(rim);

    // 5. Track, Particles & Racers
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.circuit = createCircuit(maxAniso);
    this.scene.add(this.circuit.group);

    this.particles = new ParticlePool(this.scene);
    this.contactShadowTex = createContactShadowTexture();

    this.createRacers();
    this.placeRacersOnGrid();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. Event listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private createRacers(): void {
    const aiPresets = [
      { id: 'ai_1', name: 'K. TANAKA', primary: '#1d6ce0', accent: '#facc15', lane: -2.6, pace: 0.99 },
      { id: 'ai_2', name: 'V. ROSSI', primary: '#0d9464', accent: '#f8fafc', lane: 2.6, pace: 0.965 },
      { id: 'ai_3', name: 'M. VANCE', primary: '#e07a16', accent: '#18181b', lane: -1.8, pace: 0.94 },
    ];

    const playerRig = createRaceCarMesh({
      primaryColor: this.selectedLivery.primaryHex,
      accentColor: this.selectedLivery.accentHex,
      contactShadowTexture: this.contactShadowTex,
      isSoftwareGl: this.isSoftwareGl,
    });
    this.scene.add(playerRig.root);

    this.playerRacer = this.makeRacerState('player', 'YOU', this.selectedLivery.primaryHex, true, playerRig, 0, 1);
    this.racers = [this.playerRacer];

    aiPresets.forEach((ai) => {
      // Ensure AI doesn't duplicate player's color awkwardly; shift if same
      let primary = ai.primary;
      if (primary.toLowerCase() === this.selectedLivery.primaryHex.toLowerCase()) {
        primary = '#7c3aed';
      }
      const rig = createRaceCarMesh({
        primaryColor: primary,
        accentColor: ai.accent,
        contactShadowTexture: this.contactShadowTex,
        isSoftwareGl: this.isSoftwareGl,
      });
      this.scene.add(rig.root);
      this.racers.push(this.makeRacerState(ai.id, ai.name, primary, false, rig, ai.lane, ai.pace));
    });
  }

  private makeRacerState(
    id: string,
    name: string,
    color: string,
    isPlayer: boolean,
    rig: RaceCarRig,
    aiLaneOffset: number,
    aiBasePace: number
  ): RacerState {
    return {
      id,
      name,
      color,
      isPlayer,
      rig,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vz: 0,
      yaw: 0,
      speed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      bodyRoll: 0,
      bodyPitch: 0,
      sampleIndex: 0,
      prevProgress: 0,
      lapProgress: 0,
      lap: 1,
      hasCrossedStart: false,
      maxGateReached: 0,
      finished: false,
      finishTimeMs: 0,
      lapStartTimeMs: 0,
      bestLapMs: null,
      lastLapMs: null,
      nitro: 100,
      isDrifting: false,
      driftDir: 0,
      driftCharge: 0,
      turboTimer: 0,
      isBoosting: false,
      isBraking: false,
      isOffTrack: false,
      wrongWay: false,
      aiLaneOffset,
      aiBasePace,
      aiSkillNoiseSeed: Math.random() * 100,
    };
  }

  private placeRacersOnGrid(): void {
    // Staggered 2x2 F1/GT starting grid just behind the finish line (s near 0.965..0.985)
    // Order: AI 1 (P1), AI 2 (P2), AI 3 (P3), Player (P4)
    const gridSlots = [
      { racerIdx: 1, s: 0.986, lat: -2.6 },
      { racerIdx: 2, s: 0.979, lat: 2.6 },
      { racerIdx: 3, s: 0.972, lat: -2.6 },
      { racerIdx: 0, s: 0.965, lat: 2.6 }, // Player starts P4
    ];

    for (const slot of gridSlots) {
      const r = this.racers[slot.racerIdx];
      const pt = this.circuit.sampleAtProgress(slot.s);
      r.x = pt.pos.x + pt.right.x * slot.lat;
      r.y = pt.pos.y;
      r.z = pt.pos.z + pt.right.z * slot.lat;
      r.vx = 0;
      r.vz = 0;
      r.speed = 0;
      r.yaw = Math.atan2(pt.tangent.x, pt.tangent.z);
      r.steerAngle = 0;
      r.bodyRoll = 0;
      r.bodyPitch = 0;

      const closest = this.circuit.getClosestSample(r.x, r.z);
      r.sampleIndex = closest.sample.index;
      r.lapProgress = closest.sample.t;
      r.prevProgress = closest.sample.t;
      r.lap = 1;
      r.hasCrossedStart = false;
      r.maxGateReached = 3; // Just behind start line, waiting to cross 0 to start lap 1 cleanly
      r.finished = false;
      r.finishTimeMs = 0;
      r.lapStartTimeMs = 0;
      r.bestLapMs = null;
      r.lastLapMs = null;
      r.nitro = 100;
      r.isDrifting = false;
      r.driftCharge = 0;
      r.turboTimer = 0;
      r.isBoosting = false;
      r.isBraking = false;
      r.isOffTrack = false;
      r.wrongWay = false;

      this.syncRacerTransform(r, 0.016);
    }

    // Snap camera behind player for clean transition
    const p = this.playerRacer;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    this.camPosCurrent.set(p.x - fx * 8, p.y + 3.2, p.z - fz * 8);
    this.camLookCurrent.set(p.x + fx * 6, p.y + 1.1, p.z + fz * 6);
  }

  public setPlayerLivery(livery: CarLivery): void {
    this.selectedLivery = livery;
    this.playerRacer.color = livery.primaryHex;
    this.playerRacer.rig.paintMat.color.set(livery.primaryHex);
    this.playerRacer.rig.accentMat.color.set(livery.accentHex);

    // Ensure AI 1 doesn't clash
    const ai1 = this.racers[1];
    if (ai1) {
      const c = livery.primaryHex === '#1d6ce0' ? '#7c3aed' : '#1d6ce0';
      ai1.color = c;
      ai1.rig.paintMat.color.set(c);
    }
    this.emitHud();
  }

  public setTotalLaps(laps: number): void {
    this.totalLaps = laps;
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitHud();
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'far', 'hood'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
  }

  public startRace(): void {
    this.audio.unlock();
    this.placeRacersOnGrid();
    this.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownStep = 4;
    this.raceElapsedMs = 0;
    this.hitstopTimer = 0;
    this.cameraShake = 0;
    this.bannerText = null;
    this.bannerTimer = 0;
    this.newLapRecord = false;
    this.newRaceRecord = false;
    this.updateGantryLights(0);
    this.emitHud();
  }

  public pauseRace(): void {
    if (this.phase === 'playing' || this.phase === 'countdown') {
      this.phase = 'paused';
      this.heldKeys.clear();
      this.audio.updateContinuous(false, 0, 0, 0, false);
      this.emitHud();
    }
  }

  public resumeRace(): void {
    if (this.phase === 'paused') {
      this.audio.unlock();
      this.phase = this.countdownTimer > 0 ? 'countdown' : 'playing';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.heldKeys.clear();
    this.placeRacersOnGrid();
    this.updateGantryLights(0);
    this.audio.updateContinuous(false, 0, 0, 0, false);
    this.emitHud();
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  public resetPlayerToTrack(): void {
    if (this.phase !== 'playing') return;
    const p = this.playerRacer;
    const sample = this.circuit.samples[p.sampleIndex];
    p.x = sample.pos.x;
    p.y = sample.pos.y;
    p.z = sample.pos.z;
    p.vx = 0;
    p.vz = 0;
    p.speed = 0;
    p.yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    p.isDrifting = false;
    p.driftCharge = 0;
    p.wrongWay = false;
    this.showBanner('TRACK RESET', 1.1);
  }

  private showBanner(text: string, duration: number): void {
    this.bannerText = text;
    this.bannerTimer = duration;
  }

  private updateGantryLights(litCount: number, isGo = false): void {
    this.circuit.countdownLights.forEach((mat, idx) => {
      if (isGo) {
        mat.color.setHex(0x22c55e);
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 3.0;
      } else if (idx < litCount) {
        mat.color.setHex(0xef4444);
        mat.emissive.setHex(0xff1e1e);
        mat.emissiveIntensity = 3.0;
      } else {
        mat.color.setHex(0x3f1d1d);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
    });
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    // Edge-triggered actions
    if (!e.repeat) {
      if (code === 'Escape' || code === 'KeyP') {
        if (this.phase === 'playing' || this.phase === 'countdown') {
          this.pauseRace();
          return;
        } else if (this.phase === 'paused') {
          this.resumeRace();
          return;
        }
      }
      if (code === 'KeyC' && (this.phase === 'playing' || this.phase === 'countdown')) {
        this.cycleCamera();
      }
      if (code === 'KeyR' && this.phase === 'playing') {
        this.resetPlayerToTrack();
      }
      if ((code === 'Enter' || code === 'Space') && this.phase === 'title') {
        this.startRace();
      }
    }

    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.heldKeys.clear();
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.heldKeys.clear();
      if (this.phase === 'playing' || this.phase === 'countdown') {
        this.pauseRace();
      }
    }
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private update(dt: number): void {
    if (this.phase === 'title') {
      this.titleOrbitAngle += dt * 0.22;
      this.updateTitleCamera(dt);
      this.particles.update(dt);
      this.audio.updateContinuous(false, 0, 0, 0, false);
      return;
    }

    if (this.phase === 'paused') {
      this.audio.updateContinuous(false, 0, 0, 0, false);
      return;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
    }

    // Countdown phase
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const step = Math.ceil(this.countdownTimer);
      if (step !== this.lastCountdownStep && step >= 1 && step <= 3) {
        this.lastCountdownStep = step;
        this.audio.playCountdownBeep(false);
        this.updateGantryLights(4 - step, false);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'playing';
        this.countdownTimer = 0;
        this.audio.playCountdownBeep(true);
        this.updateGantryLights(3, true);
        this.showBanner('GO!', 1.0);
        for (const r of this.racers) {
          r.lapStartTimeMs = 0;
        }
      }
      // Allow revving engine on starting grid!
      const throttleHeld = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
      this.audio.updateContinuous(true, throttleHeld ? 0.65 : 0.18, throttleHeld ? 0.7 : 0.1, 0, false);
      this.updateRacingCamera(dt);
      this.emitHudThrottled(dt);
      return;
    }

    // Brief hitstop on heavy collision
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.particles.update(dt * 0.35);
      this.updateRacingCamera(dt);
      return;
    }

    if (this.phase === 'playing') {
      this.raceElapsedMs += dt * 1000;
    }

    // Update all racers
    for (const r of this.racers) {
      if (r.isPlayer && this.phase === 'playing' && !r.finished) {
        this.updatePlayerPhysics(r, dt);
      } else {
        this.updateAiPhysics(r, dt);
      }
      this.updateTrackProgress(r);
      this.syncRacerTransform(r, dt);
    }

    this.resolveCarCollisions();
    this.particles.update(dt);

    // Update audio from player telemetry
    if (this.phase === 'playing') {
      const p = this.playerRacer;
      const speedKmh = Math.abs(p.speed) * 3.6;
      const { rpmRatio } = this.computeGearAndRpm(speedKmh);
      const throttle = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0;
      const driftSound = p.isDrifting ? Math.min(1, Math.abs(p.speed) / 28) : 0;
      this.audio.updateContinuous(true, rpmRatio, throttle, driftSound, p.isBoosting);
    } else {
      this.audio.updateContinuous(false, 0, 0, 0, false);
    }

    // Keep sun shadow frustum centered near player car for razor-sharp shadows everywhere
    this.sunLight.position.set(
      this.playerRacer.x + 80,
      this.playerRacer.y + 110,
      this.playerRacer.z + 60
    );
    this.sunLight.target.position.set(this.playerRacer.x, this.playerRacer.y, this.playerRacer.z);
    this.sunLight.target.updateMatrixWorld();

    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    this.updateRacingCamera(dt);
    this.emitHudThrottled(dt);
  }

  private updatePlayerPhysics(r: RacerState, dt: number): void {
    const accel = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
    const brake = this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown');
    const steerLeft = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const steerRight = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const driftHeld = this.heldKeys.has('Space');
    const nitroHeld = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');

    const steerInput = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);

    // Nitro & Drift Turbo
    if (r.turboTimer > 0) r.turboTimer = Math.max(0, r.turboTimer - dt);
    const usingNitro = nitroHeld && r.nitro > 1 && accel;
    if (usingNitro) {
      r.nitro = Math.max(0, r.nitro - dt * 28);
    } else {
      r.nitro = Math.min(100, r.nitro + dt * 5.2);
    }
    r.isBoosting = usingNitro || r.turboTimer > 0;

    // Forward & lateral basis vectors
    const fx = Math.sin(r.yaw);
    const fz = Math.cos(r.yaw);
    const rx = fz;
    const rz = -fx;

    let fwdSpeed = r.vx * fx + r.vz * fz;
    let latSpeed = r.vx * rx + r.vz * rz;

    // Closest track sample for surface grip & off-track detection
    const closest = this.circuit.getClosestSample(r.x, r.z, r.sampleIndex);
    r.sampleIndex = closest.sample.index;
    const absLat = Math.abs(closest.lateralOffset);
    r.isOffTrack = absLat > ROAD_HALF_WIDTH + 0.6;

    // Drift state machine
    if (driftHeld && fwdSpeed > 15 && (Math.abs(steerInput) > 0 || r.isDrifting)) {
      if (!r.isDrifting) {
        r.isDrifting = true;
        r.driftDir = steerInput !== 0 ? steerInput : latSpeed > 0 ? 1 : -1;
      }
      r.driftCharge = Math.min(1, r.driftCharge + dt * 0.72);
      r.nitro = Math.min(100, r.nitro + dt * 7.5);
    } else {
      if (r.isDrifting) {
        if (r.driftCharge >= 0.45) {
          r.turboTimer = 0.85;
          this.audio.playTurboPop();
          this.showBanner('DRIFT BOOST!', 0.85);
        }
        r.isDrifting = false;
        r.driftCharge = 0;
      }
    }

    // Acceleration / Braking / Reverse
    const maxSpeed = (r.isBoosting ? 82 : 64) * (r.isOffTrack ? 0.66 : 1);
    const enginePower = r.isBoosting ? 58 : 34;

    r.isBraking = false;
    if (accel) {
      if (fwdSpeed < maxSpeed) {
        // Punchy low-end torque tapering gently near top speed
        const torqueCurve = 1.15 - 0.35 * Math.max(0, fwdSpeed / maxSpeed);
        fwdSpeed += enginePower * torqueCurve * dt;
      }
    } else if (brake) {
      if (fwdSpeed > 1.5) {
        fwdSpeed -= 52 * dt;
        r.isBraking = true;
      } else {
        fwdSpeed = Math.max(-18, fwdSpeed - 22 * dt);
        r.isBraking = true;
      }
    } else {
      // Natural engine braking & aerodynamic drag
      fwdSpeed *= Math.exp(-0.55 * dt);
    }

    // Off-track drag
    if (r.isOffTrack) {
      fwdSpeed *= Math.exp(-1.15 * dt);
    }
    fwdSpeed = THREE.MathUtils.clamp(fwdSpeed, -18, maxSpeed * 1.06);

    // Steering responsiveness
    const speedFactor = THREE.MathUtils.clamp(Math.abs(fwdSpeed) / 14, 0, 1);
    const highSpeedDamp = 1 - 0.28 * THREE.MathUtils.clamp((Math.abs(fwdSpeed) - 35) / 45, 0, 1);
    const reverseSign = fwdSpeed >= -0.5 ? 1 : -1;
    const driftTurnMult = r.isDrifting ? 1.38 : 1.0;

    const targetSteerVisual = steerInput * 0.42;
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, targetSteerVisual, 14, dt);

    const turnRate = steerInput * 2.15 * speedFactor * highSpeedDamp * driftTurnMult * reverseSign;
    r.yaw += turnRate * dt;

    // Recompute basis after yaw update
    const nfx = Math.sin(r.yaw);
    const nfz = Math.cos(r.yaw);
    const nrx = nfz;
    const nrz = -nfx;

    // Lateral tire grip (tight when gripping, loose tail-out slide when drifting)
    const latGrip = r.isDrifting ? 2.6 : r.isOffTrack ? 5.5 : 10.5;
    latSpeed *= Math.exp(-latGrip * dt);

    // Subtle drift outward kick so power-slides look and feel natural
    if (r.isDrifting) {
      latSpeed -= steerInput * 9.5 * dt;
    }

    r.vx = nfx * fwdSpeed + nrx * latSpeed;
    r.vz = nfz * fwdSpeed + nrz * latSpeed;
    r.speed = fwdSpeed;

    r.x += r.vx * dt;
    r.z += r.vz * dt;

    // Track elevation & barrier collision
    const postClosest = this.circuit.getClosestSample(r.x, r.z, r.sampleIndex);
    r.sampleIndex = postClosest.sample.index;
    const targetY = postClosest.sample.pos.y;
    r.y = THREE.MathUtils.damp(r.y, targetY, 20, dt);

    // Barrier collision
    const maxLat = BARRIER_HALF_WIDTH - 1.15;
    if (Math.abs(postClosest.lateralOffset) > maxLat) {
      const sign = Math.sign(postClosest.lateralOffset);
      const excess = Math.abs(postClosest.lateralOffset) - maxLat;
      r.x -= postClosest.sample.right.x * sign * excess;
      r.z -= postClosest.sample.right.z * sign * excess;

      // Impact intensity along barrier normal
      const normalVel = r.vx * postClosest.sample.right.x * sign + r.vz * postClosest.sample.right.z * sign;
      if (normalVel > 2.5) {
        r.vx -= postClosest.sample.right.x * sign * normalVel * 1.35;
        r.vz -= postClosest.sample.right.z * sign * normalVel * 1.35;
        r.vx *= 0.84;
        r.vz *= 0.84;
        const impactStrength = Math.min(1, normalVel / 18);
        this.cameraShake = Math.min(1, this.cameraShake + impactStrength * 0.65);
        this.audio.playImpact(impactStrength);
        this.particles.emitSparks(
          r.x + postClosest.sample.right.x * sign * 0.9,
          r.y,
          r.z + postClosest.sample.right.z * sign * 0.9,
          14
        );
        if (impactStrength > 0.55) {
          this.hitstopTimer = 0.042;
        }
      }
    }

    // Wrong-way check
    const dotTangent = nfx * postClosest.sample.tangent.x + nfz * postClosest.sample.tangent.z;
    r.wrongWay = dotTangent < -0.35 && fwdSpeed > 4;

    // Suspension roll & pitch
    const targetRoll = -steerInput * speedFactor * 0.065 + (r.isDrifting ? -steerInput * 0.045 : 0);
    const targetPitch = accel ? -0.025 : r.isBraking ? 0.042 : 0;
    r.bodyRoll = THREE.MathUtils.damp(r.bodyRoll, targetRoll, 10, dt);
    r.bodyPitch = THREE.MathUtils.damp(r.bodyPitch, targetPitch, 10, dt);

    // Particles (drift smoke / off-track dust)
    this.smokeEmitAccum += dt;
    if (this.smokeEmitAccum >= 0.032) {
      this.smokeEmitAccum = 0;
      if (r.isDrifting && Math.abs(fwdSpeed) > 14) {
        this.particles.emitDriftSmoke(r.x - nfx * 1.4 - nrx * 0.9, r.y, r.z - nfz * 1.4 - nrz * 0.9);
        this.particles.emitDriftSmoke(r.x - nfx * 1.4 + nrx * 0.9, r.y, r.z - nfz * 1.4 + nrz * 0.9);
      } else if (r.isOffTrack && Math.abs(fwdSpeed) > 10) {
        this.particles.emitDust(r.x - nfx * 1.4, r.y, r.z - nfz * 1.4);
      }
    }
  }

  private updateAiPhysics(r: RacerState, dt: number): void {
    const closest = this.circuit.getClosestSample(r.x, r.z, r.sampleIndex);
    r.sampleIndex = closest.sample.index;

    // Lookahead target along track
    const lookSteps = 14 + Math.floor(r.speed * 0.28);
    const targetSample = this.circuit.samples[(r.sampleIndex + lookSteps) % TRACK_SAMPLES];
    const farSample = this.circuit.samples[(r.sampleIndex + lookSteps + 16) % TRACK_SAMPLES];

    // Rubber-banding relative to player
    const playerProgress = (this.playerRacer.lap - 1) + this.playerRacer.lapProgress;
    const aiProgress = (r.lap - 1) + r.lapProgress;
    const diff = playerProgress - aiProgress;
    const rubberBand = THREE.MathUtils.clamp(1 + diff * 0.28, 0.91, 1.1);

    // Corner speed braking
    const upcomingCurve = Math.max(targetSample.curvature, farSample.curvature);
    const cornerPenalty = THREE.MathUtils.clamp(upcomingCurve * 2.6, 0, 0.36);
    const desiredSpeed = (r.finished ? 42 : 60.5 * r.aiBasePace * rubberBand) * (1 - cornerPenalty);

    r.isBraking = r.speed > desiredSpeed + 3;
    const accelRate = r.speed < desiredSpeed ? 26 : -32;
    r.speed = THREE.MathUtils.clamp(r.speed + accelRate * dt, 10, 68);

    // Target world position with lane offset
    const laneSway = Math.sin(this.raceElapsedMs * 0.0004 + r.aiSkillNoiseSeed) * 1.1;
    const offset = THREE.MathUtils.clamp(r.aiLaneOffset + laneSway, -ROAD_HALF_WIDTH + 2.2, ROAD_HALF_WIDTH - 2.2);
    const tx = targetSample.pos.x + targetSample.right.x * offset;
    const tz = targetSample.pos.z + targetSample.right.z * offset;

    const desiredYaw = Math.atan2(tx - r.x, tz - r.z);
    let yawDiff = desiredYaw - r.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const turnStep = THREE.MathUtils.clamp(yawDiff * 3.8, -2.2, 2.2);
    r.yaw += turnStep * dt;
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, THREE.MathUtils.clamp(yawDiff * 0.6, -0.35, 0.35), 10, dt);

    r.vx = Math.sin(r.yaw) * r.speed;
    r.vz = Math.cos(r.yaw) * r.speed;
    r.x += r.vx * dt;
    r.z += r.vz * dt;
    r.y = THREE.MathUtils.damp(r.y, closest.sample.pos.y, 18, dt);

    r.bodyRoll = THREE.MathUtils.damp(r.bodyRoll, -turnStep * 0.025, 8, dt);
    r.bodyPitch = THREE.MathUtils.damp(r.bodyPitch, r.isBraking ? 0.03 : -0.015, 8, dt);
  }

  private resolveCarCollisions(): void {
    const minSep = 2.45;
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minSep * minSep) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minSep - dist) * 0.5;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          // Velocity exchange along collision normal
          const rvx = b.vx - a.vx;
          const rvz = b.vz - a.vz;
          const relNormal = rvx * nx + rvz * nz;
          if (relNormal < 0) {
            const impulse = -relNormal * 0.72;
            a.vx -= nx * impulse;
            a.vz -= nz * impulse;
            b.vx += nx * impulse;
            b.vz += nz * impulse;

            if (a.isPlayer || b.isPlayer) {
              const strength = Math.min(1, Math.abs(relNormal) / 14);
              if (strength > 0.12) {
                this.cameraShake = Math.min(1, this.cameraShake + strength * 0.5);
                this.audio.playImpact(strength);
                this.particles.emitSparks((a.x + b.x) * 0.5, a.y, (a.z + b.z) * 0.5, 10);
                if (strength > 0.5) this.hitstopTimer = 0.04;
              }
            }
          }
        }
      }
    }
  }

  private updateTrackProgress(r: RacerState): void {
    const sample = this.circuit.samples[r.sampleIndex];
    r.prevProgress = r.lapProgress;
    r.lapProgress = sample.t;

    // Anti-cheat quarter gates: 0 (0.0..0.25), 1 (0.25..0.5), 2 (0.5..0.75), 3 (0.75..1.0)
    const gate = Math.floor(r.lapProgress * 4);
    if (gate === r.maxGateReached + 1 || (r.maxGateReached === 3 && gate === 0)) {
      if (gate === 0 && r.maxGateReached === 3) {
        // Crossed Start/Finish line forward!
        if (!r.hasCrossedStart) {
          r.hasCrossedStart = true;
        } else {
          const lapDuration = this.raceElapsedMs - r.lapStartTimeMs;
          r.lastLapMs = lapDuration;
          if (r.bestLapMs === null || lapDuration < r.bestLapMs) {
            r.bestLapMs = lapDuration;
            if (r.isPlayer && (this.records.bestLapMs === null || lapDuration < this.records.bestLapMs)) {
              this.records.bestLapMs = lapDuration;
              this.newLapRecord = true;
              saveRecords(this.records);
            }
          }

          if (r.lap >= this.totalLaps) {
            if (!r.finished) {
              r.finished = true;
              r.finishTimeMs = this.raceElapsedMs;
              if (r.isPlayer) {
                this.finishPlayerRace();
              }
            }
          } else {
            r.lap += 1;
            r.lapStartTimeMs = this.raceElapsedMs;
            if (r.isPlayer) {
              this.audio.playLapChime(false);
              this.showBanner(r.lap === this.totalLaps ? 'FINAL LAP!' : `LAP ${r.lap} / ${this.totalLaps}`, 1.8);
            }
          }
        }
        r.maxGateReached = 0;
      } else {
        r.maxGateReached = gate;
      }
    }
  }

  private finishPlayerRace(): void {
    this.phase = 'finished';
    this.heldKeys.clear();
    this.audio.playLapChime(true);

    const totalMs = this.playerRacer.finishTimeMs;
    if (this.totalLaps === 3) {
      if (this.records.bestRaceMs3 === null || totalMs < this.records.bestRaceMs3) {
        this.records.bestRaceMs3 = totalMs;
        this.newRaceRecord = true;
        saveRecords(this.records);
      }
    } else if (this.totalLaps === 5) {
      if (this.records.bestRaceMs5 === null || totalMs < this.records.bestRaceMs5) {
        this.records.bestRaceMs5 = totalMs;
        this.newRaceRecord = true;
        saveRecords(this.records);
      }
    }
    this.emitHud();
  }

  private syncRacerTransform(r: RacerState, dt: number): void {
    const sample = this.circuit.samples[r.sampleIndex];
    r.rig.root.position.set(r.x, r.y + 0.02, r.z);

    // Align chassis pitch with road slope + dynamic suspension pitch/roll
    const slopePitch = -Math.asin(THREE.MathUtils.clamp(sample.tangent.y, -0.45, 0.45));
    r.rig.root.rotation.order = 'YXZ';
    r.rig.root.rotation.y = r.yaw;
    r.rig.root.rotation.x = slopePitch;

    r.rig.bodyGroup.rotation.z = r.bodyRoll;
    r.rig.bodyGroup.rotation.x = r.bodyPitch;

    // Spin & steer wheels
    r.wheelSpin += (r.speed / 0.36) * dt;
    r.rig.frontWheelPivots[0].rotation.y = r.steerAngle;
    r.rig.frontWheelPivots[1].rotation.y = r.steerAngle;
    for (const w of r.rig.wheelSpinGroups) {
      w.rotation.x = r.wheelSpin;
    }

    // Brake light glow
    r.rig.brakeLightMat.emissiveIntensity = r.isBraking ? 4.2 : 0.85;

    // Nitro flame cones
    const [fl, fr] = r.rig.nitroFlames;
    if (r.isBoosting && this.phase === 'playing') {
      const flicker = 0.85 + Math.random() * 0.45;
      fl.visible = true;
      fr.visible = true;
      fl.scale.set(1, 1, flicker);
      fr.scale.set(1, 1, flicker);
    } else {
      fl.visible = false;
      fr.visible = false;
    }
  }

  private updateTitleCamera(dt: number): void {
    const p = this.playerRacer;
    const radius = 9.2;
    const cx = p.x + Math.cos(this.titleOrbitAngle) * radius;
    const cz = p.z + Math.sin(this.titleOrbitAngle) * radius;
    const cy = p.y + 2.75 + Math.sin(this.titleOrbitAngle * 0.5) * 0.35;

    _targetCamPos.set(cx, cy, cz);
    _targetLookAt.set(p.x - 1.2, p.y + 1.0, p.z + 2.2);

    this.camPosCurrent.lerp(_targetCamPos, 1 - Math.exp(-5 * dt));
    this.camLookCurrent.lerp(_targetLookAt, 1 - Math.exp(-5 * dt));

    this.camera.position.copy(this.camPosCurrent);
    this.camera.lookAt(this.camLookCurrent);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 6, dt);
    this.camera.updateProjectionMatrix();
  }

  private updateRacingCamera(dt: number): void {
    const p = this.playerRacer;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);

    // Direction of velocity blended with heading so drift angles look cinematic
    let dirX = fx;
    let dirZ = fz;
    const spdSq = p.vx * p.vx + p.vz * p.vz;
    if (spdSq > 25 && this.cameraMode !== 'hood') {
      const inv = 1 / Math.sqrt(spdSq);
      dirX = THREE.MathUtils.lerp(fx, p.vx * inv, 0.32);
      dirZ = THREE.MathUtils.lerp(fz, p.vz * inv, 0.32);
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;
    }

    if (this.cameraMode === 'hood') {
      _targetCamPos.set(p.x + fx * 0.65, p.y + 1.28, p.z + fz * 0.65);
      _targetLookAt.set(p.x + fx * 24, p.y + 1.15, p.z + fz * 24);
      this.camPosCurrent.copy(_targetCamPos);
      this.camLookCurrent.copy(_targetLookAt);
    } else {
      const dist = this.cameraMode === 'far' ? 10.6 : 7.3;
      const height = this.cameraMode === 'far' ? 4.2 : 2.85;
      _targetCamPos.set(p.x - dirX * dist, p.y + height, p.z - dirZ * dist);
      _targetLookAt.set(p.x + fx * 7.5, p.y + 1.15, p.z + fz * 7.5);

      this.camPosCurrent.x = THREE.MathUtils.damp(this.camPosCurrent.x, _targetCamPos.x, 11, dt);
      this.camPosCurrent.y = THREE.MathUtils.damp(this.camPosCurrent.y, _targetCamPos.y, 9, dt);
      this.camPosCurrent.z = THREE.MathUtils.damp(this.camPosCurrent.z, _targetCamPos.z, 11, dt);

      this.camLookCurrent.x = THREE.MathUtils.damp(this.camLookCurrent.x, _targetLookAt.x, 16, dt);
      this.camLookCurrent.y = THREE.MathUtils.damp(this.camLookCurrent.y, _targetLookAt.y, 12, dt);
      this.camLookCurrent.z = THREE.MathUtils.damp(this.camLookCurrent.z, _targetLookAt.z, 16, dt);
    }

    // Apply decaying trauma camera shake
    this.camera.position.copy(this.camPosCurrent);
    if (this.cameraShake > 0.005) {
      const mag = this.cameraShake * this.cameraShake * 0.42;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
    }
    this.camera.lookAt(this.camLookCurrent);

    // Dynamic speed FOV surge
    const speedRatio = THREE.MathUtils.clamp(Math.abs(p.speed) / 72, 0, 1);
    const targetFov = 60 + speedRatio * 14 + (p.isBoosting ? 7 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private computeGearAndRpm(speedKmh: number): { gear: number; rpmRatio: number } {
    const thresholds = [0, 42, 85, 132, 182, 232, 310];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (speedKmh >= thresholds[g - 1]) gear = g;
    }
    const low = thresholds[gear - 1];
    const high = thresholds[gear];
    const rpmRatio = THREE.MathUtils.clamp(0.22 + ((speedKmh - low) / Math.max(1, high - low)) * 0.78, 0.18, 1);
    return { gear, rpmRatio };
  }

  private getStandings(): RaceStandingsEntry[] {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      const progA = (a.lap - 1) + (!a.hasCrossedStart && a.lapProgress > 0.7 ? a.lapProgress - 1 : a.lapProgress);
      const progB = (b.lap - 1) + (!b.hasCrossedStart && b.lapProgress > 0.7 ? b.lapProgress - 1 : b.lapProgress);
      return progB - progA;
    });

    return sorted.map((r, idx) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      isPlayer: r.isPlayer,
      position: idx + 1,
      totalTimeMs: r.finished ? r.finishTimeMs : this.raceElapsedMs,
      bestLapMs: r.bestLapMs,
      finished: r.finished,
    }));
  }

  private emitHudThrottled(dt: number): void {
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.045) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  public getMinimapPath(): Array<{ x: number; y: number }> {
    return this.circuit.minimapPoints;
  }

  public getSavedRecords(): SavedRecords {
    return this.records;
  }

  private emitHud(): void {
    const p = this.playerRacer;
    const speedKmh = Math.round(Math.abs(p.speed) * 3.6);
    const { gear, rpmRatio } = this.computeGearAndRpm(speedKmh);
    const standings = this.getStandings();
    const playerStanding = standings.find((s) => s.isPlayer);

    const carDots = this.racers.map((r) => {
      const m = this.circuit.worldToMinimap(r.x, r.z);
      return {
        id: r.id,
        x: m.x,
        y: m.y,
        color: r.color,
        isPlayer: r.isPlayer,
      };
    });

    this.onHudUpdate({
      phase: this.phase,
      speedKmh,
      rpmRatio,
      gear,
      nitro: Math.round(p.nitro),
      driftCharge: p.driftCharge,
      isDrifting: p.isDrifting,
      isBoosting: p.isBoosting,
      isOffTrack: p.isOffTrack,
      wrongWay: p.wrongWay,
      position: playerStanding ? playerStanding.position : 4,
      totalCars: this.racers.length,
      lap: Math.min(this.totalLaps, p.lap),
      totalLaps: this.totalLaps,
      raceTimeMs: this.raceElapsedMs,
      currentLapMs: p.lapStartTimeMs > 0 || this.phase === 'playing' ? Math.max(0, this.raceElapsedMs - p.lapStartTimeMs) : 0,
      bestLapMs: p.bestLapMs ?? this.records.bestLapMs,
      lastLapMs: p.lastLapMs,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      bannerText: this.bannerText,
      cameraMode: this.cameraMode,
      carDots,
      standings,
      newLapRecord: this.newLapRecord,
      newRaceRecord: this.newRaceRecord,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);

    this.audio.dispose();
    this.particles.dispose();
    this.circuit.dispose();
    for (const r of this.racers) {
      r.rig.dispose();
    }
    this.contactShadowTex.dispose();
    this.skyTex.dispose();
    this.envRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    void _v1;
    void _v2;
    void _v3;
    void _q1;
    void _up;
  }
}
