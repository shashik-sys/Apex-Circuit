import * as THREE from 'three';
import {
  createAsphaltTexture,
  createCheckeredTexture,
  createCurbTexture,
  createGantryBannerTexture,
  createTerrainTexture,
} from './textures';

export const ROAD_HALF_WIDTH = 7.8; // 15.6m total tarmac width
export const CURB_WIDTH = 1.1;
export const BARRIER_HALF_WIDTH = 10.2;
export const TRACK_SAMPLES = 720;

export interface TrackSample {
  index: number;
  t: number; // 0..1
  arcLength: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface CircuitData {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minimapPoints: Array<{ x: number; y: number }>;
  countdownLights: THREE.MeshStandardMaterial[];
  groundHeightAt: (x: number, z: number) => number;
  getClosestSample: (x: number, z: number, hintIndex?: number) => {
    sample: TrackSample;
    lateralOffset: number; // + is right of centerline
    distSq: number;
  };
  sampleAtProgress: (s: number) => {
    pos: THREE.Vector3;
    tangent: THREE.Vector3;
    right: THREE.Vector3;
  };
  worldToMinimap: (x: number, z: number) => { x: number; y: number };
  dispose: () => void;
}

// Natural rolling alpine terrain function outside the track corridor
function alpineNoise(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const hills =
    Math.sin(x * 0.018) * Math.cos(z * 0.016) * 7.5 +
    Math.sin(x * 0.043 + 1.2) * Math.sin(z * 0.039 - 0.6) * 3.2;

  // Perimeter mountain rim outside radius 230m
  const rimFactor = Math.max(0, (r - 220) / 140);
  const rimHeight = rimFactor * rimFactor * (26 + Math.sin(Math.atan2(z, x) * 7) * 8);

  return -1.5 + hills * 0.65 + rimHeight;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createCircuit(maxAnisotropy: number): CircuitData {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Closed-loop Grand Prix circuit with sweeping turns, S-chicanes, hairpin, and fast main straight
  // Forward direction at t=0 is along +Z (start/finish straight at x = 0, z = -40..+80)
  const controlPoints = [
    new THREE.Vector3(0, 0.2, -30),      // Start/Finish straight entry
    new THREE.Vector3(0, 0.2, 60),       // End of main straight
    new THREE.Vector3(24, 1.4, 130),     // Turn 1 fast right sweeper
    new THREE.Vector3(95, 4.2, 162),     // Climbing ridge
    new THREE.Vector3(168, 6.0, 135),    // Turn 2 crest
    new THREE.Vector3(198, 4.6, 62),     // Back straight entry
    new THREE.Vector3(172, 2.8, -14),    // Fast esses left
    new THREE.Vector3(212, 3.8, -86),    // Fast esses right
    new THREE.Vector3(186, 6.2, -162),   // Alpine hairpin entry
    new THREE.Vector3(106, 7.0, -182),   // Hairpin apex (highest elevation)
    new THREE.Vector3(44, 4.5, -135),    // Downhill canyon plunge
    new THREE.Vector3(-42, 2.2, -160),   // West chicane
    new THREE.Vector3(-126, 3.4, -134),  // West bend
    new THREE.Vector3(-164, 2.4, -55),   // Sweeping parabolica entry
    new THREE.Vector3(-135, 1.1, 32),    // Parabolica apex
    new THREE.Vector3(-68, 0.5, -82),    // Final corner complex
  ];

  // Wait — let's ensure the loop doesn't self-intersect! Let's check controlPoints order:
  // (0,-30) -> (0,60) -> (24,130) -> (95,162) -> (168,135) -> (198,62) -> (172,-14) -> (212,-86)
  // -> (186,-162) -> (106,-182) -> (44,-135) -> (-42,-160) -> (-126,-134) -> (-164,-55) -> (-135,32) -> (-68,-82)??
  // Wait (-135, 32) back to (-68, -82) -> (0, -30) works cleanly, OR let's make an even cleaner, wider, flowing GP loop without tight awkward zigzags near (-68,-82):
  const gpControlPoints = [
    new THREE.Vector3(0, 0.2, -45),      // Main straight start
    new THREE.Vector3(0, 0.2, 65),       // Main straight end
    new THREE.Vector3(24, 1.5, 140),     // Turn 1 sweeping right
    new THREE.Vector3(104, 4.6, 174),    // North canyon climb
    new THREE.Vector3(182, 6.4, 134),    // East ridge crest
    new THREE.Vector3(208, 4.8, 48),     // East high-speed straight
    new THREE.Vector3(174, 3.0, -28),    // S-bend left
    new THREE.Vector3(210, 4.4, -104),   // S-bend right
    new THREE.Vector3(168, 6.8, -176),   // Alpine hairpin
    new THREE.Vector3(78, 5.8, -162),    // South downhill run
    new THREE.Vector3(12, 3.2, -198),    // South chicane
    new THREE.Vector3(-82, 2.2, -182),   // Southwest bend
    new THREE.Vector3(-156, 3.4, -118),  // West canyon curve
    new THREE.Vector3(-152, 2.0, -20),   // West sweeper
    new THREE.Vector3(-92, 0.9, -105),   // Wait: (-152,-20) to (-92,-105) goes south, then (-36,-110) -> (0,-45)? Let's avoid crossing (-82,-182)!
  ];
  void controlPoints;
  void gpControlPoints;

  // Let's trace a strictly non-self-intersecting clockwise loop around origin (x, z):
  // Clockwise angles around (15, 0):
  // Straight at x=0 going +Z: (0,-55) -> (0,65)
  // Turn 1 right (+X, +Z): (28, 148) -> (112, 178)
  // East ridge (+X): (196, 140) -> (216, 48)
  // East esses (+X, -Z): (176, -24) -> (212, -104) -> (162, -178)
  // South run (-Z): (74, -188) -> (-18, -166) -> (-114, -182)
  // West canyon (-X): (-178, -124) -> (-166, -34) -> (-108, 28)
  // Final fast S into main straight (-X -> 0, -Z): (-64, -44) -> (-26, -108) -> (0, -55)
  // Check (-64, -44) to (-26, -108) to (0, -55): clean! No crossing anywhere!
  const cleanPoints = [
    new THREE.Vector3(0, 0.2, -55),
    new THREE.Vector3(0, 0.2, 65),
    new THREE.Vector3(28, 1.8, 148),
    new THREE.Vector3(114, 4.8, 178),
    new THREE.Vector3(196, 6.4, 138),
    new THREE.Vector3(216, 4.6, 48),
    new THREE.Vector3(178, 2.8, -26),
    new THREE.Vector3(214, 4.4, -104),
    new THREE.Vector3(162, 6.8, -178),
    new THREE.Vector3(74, 5.4, -188),
    new THREE.Vector3(-18, 3.0, -162),
    new THREE.Vector3(-114, 2.6, -184),
    new THREE.Vector3(-178, 3.8, -122),
    new THREE.Vector3(-164, 2.2, -32),
    new THREE.Vector3(-104, 1.2, 22),
    new THREE.Vector3(-58, 0.6, -54),
    new THREE.Vector3(-24, 0.3, -104),
  ];

  const curve = new THREE.CatmullRomCurve3(cleanPoints, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  // Pre-sample TRACK_SAMPLES evenly spaced points
  const samples: TrackSample[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const t = i / TRACK_SAMPLES;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({
      index: i,
      t,
      arcLength: t * totalLength,
      pos,
      tangent,
      right,
      curvature: 0,
    });
  }

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const prev = samples[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const next = samples[(i + 1) % TRACK_SAMPLES];
    samples[i].curvature = prev.tangent.angleTo(next.tangent);
  }

  // Minimap bounds
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ) + 40;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  const worldToMinimap = (x: number, z: number) => ({
    x: (x - cx) / span + 0.5,
    y: (z - cz) / span + 0.5,
  });

  const minimapPoints: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < TRACK_SAMPLES; i += 6) {
    minimapPoints.push(worldToMinimap(samples[i].pos.x, samples[i].pos.z));
  }

  // Spatial closest-sample query (local window when hint provided, full scan otherwise)
  const getClosestSample = (x: number, z: number, hintIndex?: number) => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined) {
      const window = 45;
      for (let offset = -window; offset <= window; offset++) {
        const idx = ((hintIndex + offset) % TRACK_SAMPLES + TRACK_SAMPLES) % TRACK_SAMPLES;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // Fallback to full scan if car jumped far away (e.g. reset)
      if (bestDistSq > 900) {
        bestDistSq = Infinity;
        for (let i = 0; i < TRACK_SAMPLES; i++) {
          const p = samples[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < TRACK_SAMPLES; i++) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const sample = samples[bestIdx];
    const dx = x - sample.pos.x;
    const dz = z - sample.pos.z;
    const lateralOffset = dx * sample.right.x + dz * sample.right.z;
    return { sample, lateralOffset, distSq: bestDistSq };
  };

  // Coarse track lookup for terrain heightfield (step by 3 for fast generation)
  const groundHeightAt = (x: number, z: number): number => {
    let bestDistSq = Infinity;
    let bestY = 0;
    for (let i = 0; i < TRACK_SAMPLES; i += 3) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestY = p.y;
      }
    }
    const dist = Math.sqrt(bestDistSq);
    const roadbedY = bestY - 0.16;
    if (dist <= 13.5) return roadbedY;
    const naturalY = alpineNoise(x, z);
    if (dist >= 44) return naturalY;
    const blend = smoothstep(13.5, 44, dist);
    return roadbedY * (1 - blend) + naturalY * blend;
  };

  // 1. Extended Alpine Canyon Terrain Mesh (860m x 860m)
  const terrainSize = 860;
  const terrainSegs = 150;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    tPos.setY(i, groundHeightAt(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrainTex = createTerrainTexture(maxAnisotropy);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainTex, terrainMat);

  // 2. Asphalt Road Ribbon Mesh
  const asphaltTex = createAsphaltTexture(maxAnisotropy);
  asphaltTex.repeat.set(1, Math.round(totalLength / 14));
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    roughness: 0.72,
    metalness: 0.06,
  });

  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  for (let i = 0; i <= TRACK_SAMPLES; i++) {
    const s = samples[i % TRACK_SAMPLES];
    const vCoord = (i / TRACK_SAMPLES) * Math.round(totalLength / 14);
    const lx = s.pos.x - s.right.x * ROAD_HALF_WIDTH;
    const lz = s.pos.z - s.right.z * ROAD_HALF_WIDTH;
    const rx = s.pos.x + s.right.x * ROAD_HALF_WIDTH;
    const rz = s.pos.z + s.right.z * ROAD_HALF_WIDTH;
    const y = s.pos.y + 0.02;

    roadVerts.push(lx, y, lz, rx, y, rz);
    roadUvs.push(0, vCoord, 1, vCoord);

    if (i < TRACK_SAMPLES) {
      const b = i * 2;
      roadIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, asphaltMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, asphaltTex, asphaltMat);

  // 3. FIA Red/White Curbs along left & right edges
  const curbTex = createCurbTexture(maxAnisotropy);
  curbTex.repeat.set(1, Math.round(totalLength / 3.5));
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.65,
    metalness: 0.05,
  });

  const buildCurbStrip = (side: -1 | 1) => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const innerOff = ROAD_HALF_WIDTH - 0.1;
    const outerOff = ROAD_HALF_WIDTH + CURB_WIDTH;

    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const s = samples[i % TRACK_SAMPLES];
      const vCoord = (i / TRACK_SAMPLES) * Math.round(totalLength / 3.5);
      const ix = s.pos.x + s.right.x * innerOff * side;
      const iz = s.pos.z + s.right.z * innerOff * side;
      const ox = s.pos.x + s.right.x * outerOff * side;
      const oz = s.pos.z + s.right.z * outerOff * side;
      const y = s.pos.y + 0.035;

      if (side === 1) {
        verts.push(ix, y, iz, ox, y, oz);
      } else {
        verts.push(ox, y, oz, ix, y, iz);
      }
      uvs.push(0, vCoord, 1, vCoord);

      if (i < TRACK_SAMPLES) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, curbMat);
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(geo);
  };
  buildCurbStrip(-1);
  buildCurbStrip(1);
  disposables.push(curbTex, curbMat);

  // 4. Steel Guardrails along both perimeter shoulders + Instanced Barrier Posts
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.78,
    roughness: 0.34,
    side: THREE.DoubleSide,
  });
  const buildGuardrail = (side: -1 | 1) => {
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const s = samples[i % TRACK_SAMPLES];
      const rx = s.pos.x + s.right.x * BARRIER_HALF_WIDTH * side;
      const rz = s.pos.z + s.right.z * BARRIER_HALF_WIDTH * side;
      const yBot = s.pos.y + 0.42;
      const yTop = s.pos.y + 0.92;
      verts.push(rx, yBot, rz, rx, yTop, rz);
      if (i < TRACK_SAMPLES) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, railMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(geo);
  };
  buildGuardrail(-1);
  buildGuardrail(1);
  disposables.push(railMat);

  // Guardrail posts (InstancedMesh)
  const postStep = 6;
  const postCount = Math.floor(TRACK_SAMPLES / postStep) * 2;
  const postGeo = new THREE.BoxGeometry(0.18, 0.95, 0.18);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.6,
    roughness: 0.45,
  });
  const postInstanced = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInstanced.castShadow = true;
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += postStep) {
    const s = samples[i];
    for (const side of [-1, 1] as const) {
      if (pIdx >= postCount) break;
      const ox = s.pos.x + s.right.x * (BARRIER_HALF_WIDTH + 0.12) * side;
      const oz = s.pos.z + s.right.z * (BARRIER_HALF_WIDTH + 0.12) * side;
      dummy.position.set(ox, s.pos.y + 0.45, oz);
      dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInstanced.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postInstanced.instanceMatrix.needsUpdate = true;
  postInstanced.computeBoundingSphere();
  group.add(postInstanced);
  disposables.push(postGeo, postMat);

  // 5. Start / Finish Line Strip + Gantry Arch + 5 Starting Light Pods
  const startSample = samples[0];
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const checkTex = createCheckeredTexture(maxAnisotropy);
  const checkMat = new THREE.MeshStandardMaterial({
    map: checkTex,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const checkGeo = new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2 - 0.5, 3.4);
  checkGeo.rotateX(-Math.PI / 2);
  const checkMesh = new THREE.Mesh(checkGeo, checkMat);
  checkMesh.position.set(startSample.pos.x, startSample.pos.y + 0.04, startSample.pos.z);
  checkMesh.rotation.y = startYaw;
  checkMesh.receiveShadow = true;
  group.add(checkMesh);
  disposables.push(checkTex, checkMat, checkGeo);

  // Gantry Arch Group
  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.pos);
  gantryGroup.rotation.y = startYaw;
  group.add(gantryGroup);

  const gantrySteelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.72,
    roughness: 0.35,
  });
  const pillarGeo = new THREE.BoxGeometry(0.9, 7.6, 1.1);
  const pillarL = new THREE.Mesh(pillarGeo, gantrySteelMat);
  pillarL.position.set(-ROAD_HALF_WIDTH - 1.4, 3.8, 0);
  pillarL.castShadow = true;
  const pillarR = new THREE.Mesh(pillarGeo, gantrySteelMat);
  pillarR.position.set(ROAD_HALF_WIDTH + 1.4, 3.8, 0);
  pillarR.castShadow = true;

  const trussGeo = new THREE.BoxGeometry((ROAD_HALF_WIDTH + 1.8) * 2, 1.4, 1.2);
  const truss = new THREE.Mesh(trussGeo, gantrySteelMat);
  truss.position.set(0, 7.2, 0);
  truss.castShadow = true;

  const bannerTex = createGantryBannerTexture(maxAnisotropy);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.4,
    metalness: 0.15,
  });
  const bannerGeo = new THREE.PlaneGeometry(15.6, 2.2);
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 7.2, 0.62);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 7.2, -0.62);
  bannerBack.rotation.y = Math.PI;

  gantryGroup.add(pillarL, pillarR, truss, bannerFront, bannerBack);
  disposables.push(gantrySteelMat, pillarGeo, trussGeo, bannerTex, bannerMat, bannerGeo);

  // Starting signal light pods on the gantry facing the grid
  const countdownLights: THREE.MeshStandardMaterial[] = [];
  const podBoxGeo = new THREE.BoxGeometry(4.8, 0.75, 0.35);
  const podBox = new THREE.Mesh(podBoxGeo, gantrySteelMat);
  podBox.position.set(0, 5.75, -0.5);
  gantryGroup.add(podBox);
  disposables.push(podBoxGeo);

  const bulbGeo = new THREE.SphereGeometry(0.22, 14, 14);
  disposables.push(bulbGeo);
  for (let i = 0; i < 3; i++) {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x3f1d1d,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set((i - 1) * 1.35, 5.75, -0.7);
    gantryGroup.add(bulb);
    countdownLights.push(bulbMat);
    disposables.push(bulbMat);
  }

  // 6. Trackside Grandstands near Main Straight
  const standGroup = new THREE.Group();
  standGroup.position.set(startSample.pos.x - 18, startSample.pos.y, startSample.pos.z + 24);
  standGroup.rotation.y = startYaw;
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.2 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.35 });
  const tierGeo = new THREE.BoxGeometry(6, 1.2, 42);
  for (let t = 0; t < 4; t++) {
    const tier = new THREE.Mesh(tierGeo, tierMat);
    tier.position.set(-t * 1.6, 0.6 + t * 1.1, 0);
    tier.castShadow = true;
    tier.receiveShadow = true;
    standGroup.add(tier);
  }
  const canopyRoofGeo = new THREE.BoxGeometry(8.5, 0.35, 44);
  const canopyRoof = new THREE.Mesh(canopyRoofGeo, roofMat);
  canopyRoof.position.set(-2.4, 6.2, 0);
  canopyRoof.rotation.z = -0.18;
  canopyRoof.castShadow = true;
  standGroup.add(canopyRoof);
  group.add(standGroup);
  disposables.push(tierMat, roofMat, tierGeo, canopyRoofGeo);

  // 7. Instanced Alpine Pine Trees (Trunks + Foliage Cones) & Canyon Boulders
  const treeCount = 280;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 2.8, 7);
  trunkGeo.translate(0, 1.4, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.92 });
  const foliageGeo = new THREE.ConeGeometry(2.3, 6.8, 8);
  foliageGeo.translate(0, 5.4, 0);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02 });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliageInst = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
  trunkInst.castShadow = true;
  foliageInst.castShadow = true;
  foliageInst.receiveShadow = true;

  const treeColor = new THREE.Color();
  let placedTrees = 0;
  let attempts = 0;
  while (placedTrees < treeCount && attempts < 2200) {
    attempts++;
    const rx = (Math.random() - 0.5) * 560;
    const rz = (Math.random() - 0.5) * 560;
    const closest = getClosestSample(rx, rz);
    if (closest.distSq < 26 * 26) continue; // Keep clear of track corridor & grandstands

    const y = groundHeightAt(rx, rz);
    const scale = 0.85 + Math.random() * 0.65;
    dummy.position.set(rx, y - 0.15, rz);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale * (0.9 + Math.random() * 0.3), scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(placedTrees, dummy.matrix);
    foliageInst.setMatrixAt(placedTrees, dummy.matrix);

    treeColor.setHSL(0.32 + (Math.random() - 0.5) * 0.04, 0.42, 0.22 + Math.random() * 0.1);
    foliageInst.setColorAt(placedTrees, treeColor);
    placedTrees++;
  }
  trunkInst.count = placedTrees;
  foliageInst.count = placedTrees;
  trunkInst.instanceMatrix.needsUpdate = true;
  foliageInst.instanceMatrix.needsUpdate = true;
  if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  foliageInst.computeBoundingSphere();
  group.add(trunkInst, foliageInst);
  disposables.push(trunkGeo, trunkMat, foliageGeo, foliageMat);

  // Instanced Canyon Boulders
  const rockCount = 110;
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.06 });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;

  let placedRocks = 0;
  attempts = 0;
  while (placedRocks < rockCount && attempts < 1000) {
    attempts++;
    const rx = (Math.random() - 0.5) * 520;
    const rz = (Math.random() - 0.5) * 520;
    const closest = getClosestSample(rx, rz);
    if (closest.distSq < 21 * 21) continue;

    const y = groundHeightAt(rx, rz);
    const s = 0.7 + Math.random() * 1.9;
    dummy.position.set(rx, y + s * 0.2, rz);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(s * 1.2, s * 0.75, s);
    dummy.updateMatrix();
    rockInst.setMatrixAt(placedRocks, dummy.matrix);

    const shade = 0.36 + Math.random() * 0.16;
    treeColor.setRGB(shade + 0.04, shade + 0.02, shade);
    rockInst.setColorAt(placedRocks, treeColor);
    placedRocks++;
  }
  rockInst.count = placedRocks;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);
  disposables.push(rockGeo, rockMat);

  const sampleAtProgress = (sNorm: number) => {
    const wrapped = ((sNorm % 1) + 1) % 1;
    const fIdx = wrapped * TRACK_SAMPLES;
    const i0 = Math.floor(fIdx) % TRACK_SAMPLES;
    const i1 = (i0 + 1) % TRACK_SAMPLES;
    const alpha = fIdx - Math.floor(fIdx);
    const s0 = samples[i0];
    const s1 = samples[i1];
    const pos = new THREE.Vector3().lerpVectors(s0.pos, s1.pos, alpha);
    const tangent = new THREE.Vector3().lerpVectors(s0.tangent, s1.tangent, alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(s0.right, s1.right, alpha).normalize();
    return { pos, tangent, right };
  };

  return {
    group,
    curve,
    samples,
    totalLength,
    minimapPoints,
    countdownLights,
    groundHeightAt,
    getClosestSample,
    sampleAtProgress,
    worldToMinimap,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
