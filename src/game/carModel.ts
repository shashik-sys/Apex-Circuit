import * as THREE from 'three';

export interface RaceCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: [THREE.Group, THREE.Group];
  wheelSpinGroups: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: [THREE.Mesh, THREE.Mesh];
  paintMat: THREE.MeshPhysicalMaterial;
  accentMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface CarModelOptions {
  primaryColor: string;
  accentColor: string;
  contactShadowTexture: THREE.Texture;
  isSoftwareGl: boolean;
}

function createChassisGeometry(): THREE.ExtrudeGeometry {
  // Side-profile silhouette (length along X in shape, extruded along width, then rotated)
  const shape = new THREE.Shape();
  shape.moveTo(-2.15, 0.18); // front splitter tip
  shape.lineTo(-2.05, 0.36); // front nose lip
  shape.lineTo(-1.35, 0.56); // front hood slope
  shape.lineTo(-0.55, 0.72); // windshield base
  shape.lineTo(0.15, 1.02);  // roof apex
  shape.lineTo(0.95, 0.94);  // fastback rear slope
  shape.lineTo(1.75, 0.72);  // rear deck
  shape.lineTo(2.14, 0.64);  // rear lip
  shape.lineTo(2.18, 0.24);  // rear diffuser top
  shape.lineTo(1.92, 0.16);  // rear undertray
  shape.lineTo(-1.95, 0.16); // flat floor
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: 8,
  });
  // Center along extrusion depth and align forward = -Z (or +Z: let's orient forward along +Z)
  geo.translate(0, 0, -0.86);
  // Currently nose is -X, rear is +X. Rotate Y by +Math.PI/2 so nose points to +Z!
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createCanopyGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.62, 0.68);
  shape.lineTo(0.05, 1.06);
  shape.lineTo(0.75, 1.01);
  shape.lineTo(1.32, 0.72);
  shape.lineTo(-0.62, 0.68);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.24,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.62);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createRaceCarMesh(options: CarModelOptions): RaceCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];

  // Ground contact shadow plane (just above track surface to prevent floating look)
  const shadowGeo = new THREE.PlaneGeometry(2.75, 5.1);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: options.contactShadowTexture,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.025;
  shadowMesh.renderOrder = 1;
  root.add(shadowMesh);
  disposables.push(shadowGeo, shadowMat);

  // Materials (varied roughness >= 0.25 across adjacent body, carbon, glass, rubber)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(options.primaryColor),
    metalness: 0.72,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options.accentColor),
    metalness: 0.35,
    roughness: 0.32,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    metalness: 0.18,
    roughness: 0.78,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1524,
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: options.isSoftwareGl ? 0.78 : 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    metalness: 0.94,
    roughness: 0.16,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    metalness: 0.04,
    roughness: 0.9,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    metalness: 0.4,
    roughness: 0.35,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff2222,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  disposables.push(
    paintMat,
    accentMat,
    carbonMat,
    glassMat,
    chromeMat,
    tireMat,
    caliperMat,
    headlightMat,
    brakeLightMat,
    flameMat
  );

  // 1. Primary Silhouette: Sculpted Aerodynamic Chassis
  const chassisGeo = createChassisGeometry();
  const chassisMesh = new THREE.Mesh(chassisGeo, paintMat);
  chassisMesh.castShadow = true;
  chassisMesh.receiveShadow = true;
  bodyGroup.add(chassisMesh);
  disposables.push(chassisGeo);

  // 2. Racing Center Stripe Accent
  const stripeGeo = new THREE.BoxGeometry(0.32, 0.03, 3.85);
  const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
  stripeMesh.position.set(0, 0.68, 0.02);
  stripeMesh.rotation.x = 0.06;
  bodyGroup.add(stripeMesh);
  disposables.push(stripeGeo);

  // 3. Sculpted Sidepods (Left & Right)
  const podGeo = new THREE.BoxGeometry(0.28, 0.36, 2.25);
  const podL = new THREE.Mesh(podGeo, paintMat);
  podL.position.set(-0.96, 0.42, 0.05);
  podL.castShadow = true;
  const podR = new THREE.Mesh(podGeo, paintMat);
  podR.position.set(0.96, 0.42, 0.05);
  podR.castShadow = true;
  bodyGroup.add(podL, podR);
  disposables.push(podGeo);

  // 4. Carbon Front Splitter & Side Skirts & Rear Diffuser
  const splitterGeo = new THREE.BoxGeometry(2.04, 0.07, 0.68);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.17, 1.98);
  splitter.castShadow = true;

  const skirtGeo = new THREE.BoxGeometry(2.14, 0.08, 2.65);
  const skirt = new THREE.Mesh(skirtGeo, carbonMat);
  skirt.position.set(0, 0.16, 0.0);

  const diffuserGeo = new THREE.BoxGeometry(1.78, 0.16, 0.45);
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.21, -2.02);
  bodyGroup.add(splitter, skirt, diffuser);
  disposables.push(splitterGeo, skirtGeo, diffuserGeo);

  // 5. Cockpit Canopy Glass
  const canopyGeo = createCanopyGeometry();
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.castShadow = true;
  bodyGroup.add(canopy);
  disposables.push(canopyGeo);

  // 6. GT Rear Wing + Twin Pylons + Wing Endplates
  const wingBladeGeo = new THREE.BoxGeometry(2.02, 0.07, 0.42);
  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
  wingBlade.position.set(0, 1.18, -1.96);
  wingBlade.rotation.x = -0.14;
  wingBlade.castShadow = true;

  const pylonGeo = new THREE.BoxGeometry(0.06, 0.44, 0.26);
  const pylonL = new THREE.Mesh(pylonGeo, accentMat);
  pylonL.position.set(-0.52, 0.96, -1.92);
  const pylonR = new THREE.Mesh(pylonGeo, accentMat);
  pylonR.position.set(0.52, 0.96, -1.92);

  const endplateGeo = new THREE.BoxGeometry(0.05, 0.26, 0.48);
  const endplateL = new THREE.Mesh(endplateGeo, paintMat);
  endplateL.position.set(-1.02, 1.16, -1.96);
  const endplateR = new THREE.Mesh(endplateGeo, paintMat);
  endplateR.position.set(1.02, 1.16, -1.96);

  bodyGroup.add(wingBlade, pylonL, pylonR, endplateL, endplateR);
  disposables.push(wingBladeGeo, pylonGeo, endplateGeo);

  // 7. LED Headlights & Full-Width Taillight Bar
  const hlGeo = new THREE.BoxGeometry(0.38, 0.09, 0.14);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-0.68, 0.44, 2.09);
  hlL.rotation.y = 0.22;
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(0.68, 0.44, 2.09);
  hlR.rotation.y = -0.22;

  const tailGeo = new THREE.BoxGeometry(1.66, 0.08, 0.08);
  const tailBar = new THREE.Mesh(tailGeo, brakeLightMat);
  tailBar.position.set(0, 0.54, -2.16);
  bodyGroup.add(hlL, hlR, tailBar);
  disposables.push(hlGeo, tailGeo);

  // 8. Twin Chrome Exhausts & Nitro Exhaust Flame Cones
  const pipeGeo = new THREE.CylinderGeometry(0.075, 0.085, 0.26, 12);
  pipeGeo.rotateX(Math.PI / 2);
  const pipeL = new THREE.Mesh(pipeGeo, chromeMat);
  pipeL.position.set(-0.42, 0.28, -2.16);
  const pipeR = new THREE.Mesh(pipeGeo, chromeMat);
  pipeR.position.set(0.42, 0.28, -2.16);

  const flameGeo = new THREE.ConeGeometry(0.09, 0.72, 10);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.36);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.42, 0.28, -2.26);
  flameL.visible = false;
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.42, 0.28, -2.26);
  flameR.visible = false;

  bodyGroup.add(pipeL, pipeR, flameL, flameR);
  disposables.push(pipeGeo, flameGeo);

  // 9. Four Wheel Assemblies (Front Steerable Pivots + Rotating Tire/Rim/Spokes)
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.31, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.32, 0.42, 0.05);
  const hubGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.33, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const calGeo = new THREE.BoxGeometry(0.08, 0.16, 0.12);
  disposables.push(tireGeo, rimGeo, spokeGeo, hubGeo, calGeo);

  const wheelPositions: Array<{ x: number; y: number; z: number; isFront: boolean; isLeft: boolean }> = [
    { x: -0.96, y: 0.36, z: 1.38, isFront: true, isLeft: true },
    { x: 0.96, y: 0.36, z: 1.38, isFront: true, isLeft: false },
    { x: -0.98, y: 0.36, z: -1.36, isFront: false, isLeft: true },
    { x: 0.98, y: 0.36, z: -1.36, isFront: false, isLeft: false },
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];

  for (const wp of wheelPositions) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wp.x, wp.y, wp.z);
    root.add(steerPivot);

    // Non-spinning brake caliper
    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(wp.isLeft ? 0.07 : -0.07, 0.06, -0.14);
    steerPivot.add(caliper);

    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    const hub = new THREE.Mesh(hubGeo, accentMat);
    spinGroup.add(tire, rim, hub);

    // 3 cross spokes so wheel rotation reads crisply at speed
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, carbonMat);
      spoke.rotation.x = (s * Math.PI) / 3;
      spinGroup.add(spoke);
    }

    if (wp.isFront) {
      frontWheelPivots.push(steerPivot);
    }
    wheelSpinGroups.push(spinGroup);
  }

  return {
    root,
    bodyGroup,
    frontWheelPivots: [frontWheelPivots[0], frontWheelPivots[1]],
    wheelSpinGroups,
    brakeLightMat,
    nitroFlames: [flameL, flameR],
    paintMat,
    accentMat,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
