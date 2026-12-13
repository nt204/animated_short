import * as THREE from "three";
import { LIGHTS, LOOK, LightPreset } from "./lights";
import { TONE, CHAR, LFB, twoTone } from "./shade";
import { NOINK } from "./ink";
import { waterNear, waterFar, cloudHD, stoneHD, grassHD } from "./paint";
import { Actor, Fx, Pool, stageU1206 } from "./cast";
import { Light, SHOTS, subStateAt, camAt, FPS } from "./story";

export type Kit = Record<string, never>;
export const loadKit = async (): Promise<Kit> => ({});

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FRAG = `
  uniform vec3 uTop, uMid, uHor, uSunCol, uSunDir; uniform float uSunR, uGlow;
  varying vec3 vDir;
  void main(){
    float h = clamp(vDir.y, 0.0, 1.0);
    vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.28, h));
    col = mix(col, uTop, smoothstep(0.22, 0.85, h));
    float sd = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
    float disc = smoothstep(uSunR - 0.008, uSunR, sd);
    float halo = pow(sd, 12.0) * uGlow;
    col += uSunCol * (disc * 2.0 + halo);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const matTone = (col: string | number) =>
  twoTone(new THREE.MeshLambertMaterial({ color: col }));

const box = (w: number, h: number, d: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

const cyl = (rt: number, rb: number, h: number, seg: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

const makeToilet = () => {
  const g = new THREE.Group();
  const white = matTone("#f3f1eb");
  const rim = matTone("#d8d5ce");
  // pedestal
  const ped = cyl(0.22, 0.28, 0.38, 14, white);
  ped.position.y = 0.19;
  g.add(ped);
  // bowl
  const bowl = cyl(0.32, 0.22, 0.26, 16, white);
  bowl.position.y = 0.44;
  g.add(bowl);
  // seat ring
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18), rim);
  seat.rotation.x = Math.PI / 2;
  seat.position.y = 0.58;
  g.add(seat);
  // tank
  const tank = box(0.5, 0.52, 0.24, white);
  tank.position.set(0, 0.72, -0.24);
  g.add(tank);
  // flush handle
  const handle = box(0.12, 0.04, 0.04, matTone("#d8b65a"));
  handle.position.set(-0.28, 0.88, -0.2);
  g.add(handle);
  return g;
};

const makeValveWheel = (col: string) => {
  const g = new THREE.Group();
  const mat = matTone(col);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.038, 8, 16), mat);
  g.add(ring);
  for (let i = 0; i < 4; i++) {
    const spoke = box(0.42, 0.035, 0.035, mat);
    spoke.rotation.z = (i * Math.PI) / 4;
    g.add(spoke);
  }
  const hub = cyl(0.05, 0.05, 0.08, 10, mat);
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  return g;
};

export class World {
  readonly root = new THREE.Group();
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fill: THREE.DirectionalLight;
  private skyMat: THREE.ShaderMaterial;
  private fog: THREE.Fog;

  private extGroup = new THREE.Group();
  private subGroup = new THREE.Group();
  private hookToilet = makeToilet();
  private cutawayGroup = new THREE.Group();
  private redValve: THREE.Group;
  private blastGroup = new THREE.Group();
  private gasGroup = new THREE.Group();
  private gasMeshes: THREE.Mesh[] = [];
  private sodaGroup = new THREE.Group();
  private sodaBottle = new THREE.Group();
  private sodaCap: THREE.Mesh;
  private sodaFoam = new THREE.Group();
  private planeGroup = new THREE.Group();
  private floatToilet = makeToilet();
  private waterNearMesh: THREE.Mesh;
  private waterFarMesh: THREE.Mesh;
  private waterNearTex: THREE.CanvasTexture;
  private waterFarTex: THREE.CanvasTexture;

  private pool = new Pool();
  private actors: Actor[] = [];
  private fxs: Fx[] = [];
  private right = new THREE.Vector3();
  private sunVec = new THREE.Vector3();

  constructor(_kit: Kit) {
    // Lights & fog
    this.sun = new THREE.DirectionalLight("#fff8ea", 1.8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    const sc = 26;
    this.sun.shadow.camera.left = -sc;
    this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc;
    this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.bias = -0.0005;
    this.root.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight("#8cb8f0", "#4b5b6b", 0.9);
    this.fill = new THREE.DirectionalLight("#9dbce6", 0.45);
    this.root.add(this.hemi, this.fill);

    this.fog = new THREE.Fog("#b8d0ec", 25, 320);

    // Sky dome
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color("#3e7fd2") },
        uMid: { value: new THREE.Color("#7eb0e4") },
        uHor: { value: new THREE.Color("#b8d0ec") },
        uSunCol: { value: new THREE.Color("#fff0cc") },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
        uSunR: { value: 0.996 },
        uGlow: { value: 0.15 },
      },
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(650, 24, 16), this.skyMat);
    sky.layers.set(NOINK);
    this.root.add(sky);

    // Clouds
    const cloudMat = new THREE.MeshBasicMaterial({
      map: cloudHD(1),
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const cloudPositions: [number, number, number, number][] = [
      [-45, 38, -110, 26],
      [25, 44, -140, 32],
      [75, 34, -95, 22],
      [-85, 30, -130, 24],
    ];
    for (const [cx, cy, cz, cs] of cloudPositions) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(cs, cs * 0.45), cloudMat);
      c.position.set(cx, cy, cz);
      c.layers.set(NOINK);
      this.root.add(c);
    }

    // Ocean
    this.waterNearTex = waterNear();
    this.waterNearTex.repeat.set(16, 16);
    this.waterFarTex = waterFar();
    this.waterFarTex.repeat.set(12, 12);

    this.waterNearMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      matTone("#2299b4")
    );
    this.waterNearMesh.rotation.x = -Math.PI / 2;
    this.waterNearMesh.receiveShadow = true;
    this.waterNearMesh.layers.set(NOINK);

    this.waterFarMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      matTone("#1a669e")
    );
    this.waterFarMesh.rotation.x = -Math.PI / 2;
    this.waterFarMesh.position.y = -0.05;
    this.waterFarMesh.layers.set(NOINK);
    this.extGroup.add(this.waterNearMesh, this.waterFarMesh);

    // Scottish Coastline in background
    const hillMat = matTone("#6d8e58");
    hillMat.map = grassHD();
    const rockMat = matTone("#7a7870");
    rockMat.map = stoneHD();
    for (let i = 0; i < 5; i++) {
      const h = new THREE.Mesh(new THREE.ConeGeometry(18 + (i % 3) * 6, 11 + (i % 2) * 5, 10), hillMat);
      h.position.set(-55 + i * 28, 3.5, -75 - (i % 2) * 14);
      h.scale.set(1.6, 0.7, 1.1);
      this.extGroup.add(h);
    }
    // Lighthouse on coast
    const lhBase = cyl(1.2, 1.8, 8.5, 12, matTone("#f0ede6"));
    lhBase.position.set(22, 4.2, -55);
    const lhStripe = cyl(1.3, 1.45, 2.2, 12, matTone("#c8443a"));
    lhStripe.position.set(22, 5.2, -55);
    const lhTop = cyl(1.35, 1.35, 1.4, 12, matTone("#23272e"));
    lhTop.position.set(22, 9.0, -55);
    const lhGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 10, 10),
      new THREE.MeshStandardMaterial({ color: "#fff3b0", emissive: "#ffd56b", emissiveIntensity: 1.5 })
    );
    lhGlow.position.set(22, 9.0, -55);
    this.extGroup.add(lhBase, lhStripe, lhTop, lhGlow);

    // U-1206 Submarine (Exterior)
    const hullMat = matTone("#5c6672");
    const darkHull = matTone("#3b434d");
    const deckMat = matTone("#464e58");
    const brassMat = matTone("#d4a84a");

    // Main cylindrical hull + tapered bow/stern
    const mainHull = cyl(1.45, 1.45, 13.0, 20, hullMat);
    mainHull.rotation.z = Math.PI / 2;
    mainHull.position.y = 0.4;
    const bow = cyl(0.15, 1.45, 4.2, 20, hullMat);
    bow.rotation.z = Math.PI / 2;
    bow.position.set(-8.6, 0.4, 0);
    const stern = cyl(1.45, 0.25, 4.0, 20, darkHull);
    stern.rotation.z = Math.PI / 2;
    stern.position.set(8.5, 0.4, 0);
    const deck = box(14.0, 0.35, 1.55, deckMat);
    deck.position.set(0, 1.4, 0);
    const tower = box(3.6, 1.5, 1.3, hullMat);
    tower.position.set(-0.5, 2.3, 0);
    const periscope = cyl(0.08, 0.08, 2.2, 10, darkHull);
    periscope.position.set(-1.1, 3.6, 0);
    const scopeHead = box(0.32, 0.14, 0.14, darkHull);
    scopeHead.position.set(-1.22, 4.65, 0);
    const prop = cyl(0.75, 0.75, 0.18, 8, brassMat);
    prop.rotation.z = Math.PI / 2;
    prop.position.set(10.6, 0.4, 0);
    this.subGroup.add(mainHull, bow, stern, deck, tower, periscope, scopeHead, prop);

    // Hook toilet on top of conning tower
    this.hookToilet.position.set(0, 3.05, 0.25);
    this.hookToilet.scale.setScalar(1.15);
    this.subGroup.add(this.hookToilet);
    this.extGroup.add(this.subGroup);

    // Floating toilet for Shot 10
    this.floatToilet.scale.setScalar(1.35);
    this.floatToilet.position.set(0, 0.05, 0);
    this.extGroup.add(this.floatToilet);

    // Allied Patrol Plane (Shot 9)
    const planeMat = matTone("#6d776a");
    const pBody = cyl(0.35, 0.22, 4.5, 12, planeMat);
    pBody.rotation.z = Math.PI / 2;
    const pWing = box(1.2, 0.12, 6.2, planeMat);
    const pTail = box(0.6, 0.9, 0.12, planeMat);
    pTail.position.set(2.0, 0.45, 0);
    this.planeGroup.add(pBody, pWing, pTail);
    this.planeGroup.position.set(-30, 8.5, -6);
    this.extGroup.add(this.planeGroup);

    // Cutaway Interior (Shots 3, 4, 5, 7)
    const wallMat = matTone("#8c969e");
    const floorMat = matTone("#535b64");
    const pipeMat = matTone("#c89b44");

    // Upper Toilet Room (y = 0.95)
    const backWall = box(7.5, 3.2, 0.25, wallMat);
    backWall.position.set(0, 2.4, -1.2);
    const midFloor = box(7.5, 0.25, 3.0, floorMat);
    midFloor.position.set(0, 0.82, 0);
    const topWall = box(7.5, 0.3, 3.0, hullMat);
    topWall.position.set(0, 4.0, 0);
    this.cutawayGroup.add(backWall, midFloor, topWall);

    // Toilet in room
    const roomToilet = makeToilet();
    roomToilet.position.set(-0.25, 0.95, -0.5);
    roomToilet.scale.setScalar(1.1);
    this.cutawayGroup.add(roomToilet);

    // Complex brass pipes + 4 valve wheels
    const pipe1 = cyl(0.08, 0.08, 2.8, 10, pipeMat);
    pipe1.position.set(0.75, 2.3, -0.85);
    const pipe2 = cyl(0.07, 0.07, 2.2, 10, pipeMat);
    pipe2.rotation.z = Math.PI / 2;
    pipe2.position.set(1.2, 2.2, -0.85);
    const pipe3 = cyl(0.07, 0.07, 2.4, 10, pipeMat);
    pipe3.position.set(1.65, 2.1, -0.85);
    this.cutawayGroup.add(pipe1, pipe2, pipe3);

    this.redValve = makeValveWheel("#d63b30");
    this.redValve.position.set(0.85, 2.05, -0.7);
    const blueValve = makeValveWheel("#2e6fb8");
    blueValve.position.set(1.45, 2.45, -0.7);
    const yelValve = makeValveWheel("#e3b63a");
    yelValve.position.set(1.45, 1.75, -0.7);
    const gauge = cyl(0.24, 0.24, 0.08, 16, matTone("#f5f2ea"));
    gauge.rotation.x = Math.PI / 2;
    gauge.position.set(1.1, 2.75, -0.95);
    // Confusing blueprint poster on wall
    const manual = box(1.1, 1.35, 0.04, matTone("#2a5b9e"));
    manual.position.set(-1.5, 2.5, -1.04);
    this.cutawayGroup.add(this.redValve, blueValve, yelValve, gauge, manual);

    // Lower Battery Room (y = -1.2)
    const lowWall = box(7.5, 2.4, 0.25, matTone("#6b747c"));
    lowWall.position.set(0, -0.2, -1.2);
    const lowFloor = box(7.5, 0.3, 3.0, floorMat);
    lowFloor.position.set(0, -1.35, 0);
    this.cutawayGroup.add(lowWall, lowFloor);

    const battMat = matTone("#2f333a");
    for (let bx = -1.8; bx <= 1.8; bx += 0.9) {
      const batt = box(0.72, 0.85, 1.1, battMat);
      batt.position.set(bx, -0.78, -0.2);
      const term = box(0.5, 0.12, 0.25, brassMat);
      term.position.set(bx, -0.32, -0.2);
      this.cutawayGroup.add(batt, term);
    }

    // Water blast jet (Shot 5 & 7) - narrow at toilet, spraying wide upward
    const jetMat = matTone("#7cc8ff");
    const jet = cyl(0.52, 0.14, 2.5, 14, jetMat);
    jet.position.set(-0.25, 2.1, -0.4);
    const jetTop = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 12), matTone("#e6f5ff"));
    jetTop.position.set(-0.25, 3.3, -0.4);
    this.blastGroup.add(jet, jetTop);
    this.cutawayGroup.add(this.blastGroup);

    // Chlorine Gas Clouds (HDR emissive green-yellow)
    const gasMat = new THREE.MeshStandardMaterial({
      color: "#9dff4d",
      emissive: "#69e028",
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.52,
      roughness: 0.9,
    });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.26 + (i % 3) * 0.12, 12, 12), gasMat);
      m.layers.set(NOINK);
      this.gasMeshes.push(m);
      this.gasGroup.add(m);
    }
    this.root.add(this.gasGroup);

    // Soda Bottle Analogy (Shot 8)
    const table = box(8.0, 0.4, 5.0, matTone("#8d6748"));
    table.position.set(0, 0.8, 0);
    const bottleMat = matTone("#2d8c4e");
    const bBody = cyl(0.55, 0.58, 1.8, 18, bottleMat);
    bBody.position.y = 1.9;
    const bNeck = cyl(0.18, 0.52, 0.65, 18, bottleMat);
    bNeck.position.y = 3.1;
    const label = cyl(0.57, 0.57, 0.72, 18, matTone("#d9382e"));
    label.position.y = 1.9;
    this.sodaCap = cyl(0.21, 0.21, 0.14, 16, matTone("#f2c94c"));
    this.sodaCap.position.y = 3.48;
    this.sodaBottle.add(bBody, bNeck, label, this.sodaCap);

    const foamMat = matTone("#f5f2e6");
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(0.16 + (i % 3) * 0.08, 10, 10), foamMat);
      sp.position.set(Math.sin(i * 1.7) * 0.35, 3.6 + i * 0.22, Math.cos(i * 1.3) * 0.35);
      this.sodaFoam.add(sp);
    }
    this.sodaGroup.add(table, this.sodaBottle, this.sodaFoam);

    this.root.add(this.extGroup, this.cutawayGroup, this.sodaGroup);
  }

  private applyLight(preset: Light, camPos: THREE.Vector3, look: THREE.Vector3) {
    const L = LIGHTS[preset];
    const lk = LOOK[preset];
    const dir = new THREE.Vector3(look.x - camPos.x, 0, look.z - camPos.z).normalize();
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const az = (L.az * Math.PI) / 180;
    const el = (L.el * Math.PI) / 180;
    this.sunVec
      .copy(dir)
      .multiplyScalar(Math.cos(az) * Math.cos(el))
      .addScaledVector(right, Math.sin(az) * Math.cos(el))
      .add(new THREE.Vector3(0, Math.sin(el), 0))
      .normalize();

    this.sun.position.copy(look).addScaledVector(this.sunVec, 65);
    this.sun.target.position.copy(look);
    this.sun.color.set(L.sunCol);
    this.sun.intensity = L.sunI;

    this.hemi.color.set(L.sky);
    this.hemi.groundColor.set(L.ground);
    this.hemi.intensity = L.hemiI;

    this.fill.position.copy(look).addScaledVector(this.sunVec, -40).add(new THREE.Vector3(0, 15, 0));
    this.fill.color.set(L.sunCol);
    this.fill.intensity = 0.4;

    this.fog.color.set(L.fog);
    this.fog.near = L.fogNear;
    this.fog.far = L.fogFar;

    this.skyMat.uniforms.uTop.value.set(L.top);
    this.skyMat.uniforms.uMid.value.set(lk.sky.c[2]);
    this.skyMat.uniforms.uHor.value.set(L.hor);
    this.skyMat.uniforms.uSunCol.value.set(L.sunDisc);
    this.skyMat.uniforms.uSunDir.value.copy(this.sunVec);
    this.skyMat.uniforms.uSunR.value = 0.996;
    this.skyMat.uniforms.uGlow.value = preset === "golden" ? 0.35 : 0.12;

    TONE.uLitCol.value.set(...L.lit);
    TONE.uShadeCol.value.set(...L.shade);
    TONE.uShadeLift.value.set(...L.lift);
    TONE.uLambert.value = L.lambert;
    TONE.uSideK.value = L.sideK;
    TONE.uTerm.value = L.term;
    TONE.uBounce.value.set(...lk.bounce);
    TONE.uSat.value = lk.sat;
    CHAR.uCharTint.value.set(...L.charTint);
    CHAR.uCharShade.value = L.charShade;
    CHAR.uGrad.value = L.charGrad;
    CHAR.uBodyGrad.value = L.bodyGrad;
    CHAR.uSideTint.value.set(...L.sideTint);
    void LFB;
  }

  update(id: number, f: number, cam: THREE.PerspectiveCamera, scene: THREE.Scene) {
    const shot = SHOTS[id - 1];
    const st = subStateAt(id, f);
    const c = camAt(id, f);

    cam.position.set(...c.pos);
    cam.fov = c.fov;
    cam.lookAt(...c.look);
    if (c.roll) cam.rotateZ(c.roll);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const lookVec = new THREE.Vector3(...c.look);
    this.applyLight(shot.light, cam.position, lookVec);
    scene.fog = this.fog;

    // Animate water scroll
    const t = f / FPS;
    this.waterNearTex.offset.set(t * 0.04, t * 0.015);
    this.waterFarTex.offset.set(t * 0.02, 0);

    // Visibility by mode
    this.extGroup.visible = shot.mode === "exterior";
    this.cutawayGroup.visible = shot.mode === "cutaway";
    this.sodaGroup.visible = shot.mode === "soda";

    // Pose submarine & hook/floating toilet
    this.subGroup.position.y = st.subY;
    this.subGroup.rotation.set(st.roll, 0, st.pitch);
    this.hookToilet.visible = id === 1;
    this.floatToilet.visible = id === 10;
    this.floatToilet.position.y = 0.05 + Math.sin(t * 1.8) * 0.08;
    this.floatToilet.rotation.set(Math.sin(t * 1.3) * 0.08, t * 0.25, Math.cos(t * 1.1) * 0.06);

    // Patrol plane
    this.planeGroup.visible = id === 9;
    this.planeGroup.position.set(st.planeX, 8.2 + Math.sin(t * 2) * 0.25, -7);

    // Cutaway props
    this.redValve.rotation.z = st.valveSpin;
    this.blastGroup.visible = st.blast > 0.01;
    this.blastGroup.scale.setScalar(0.5 + st.blast * 0.65);

    // Chlorine gas clouds
    this.gasGroup.visible = st.gas > 0.02;
    if (this.gasGroup.visible) {
      for (let i = 0; i < this.gasMeshes.length; i++) {
        const m = this.gasMeshes[i];
        const phase = (t * 0.6 + i * 0.13) % 1;
        if (shot.mode === "cutaway") {
          m.position.set(-1.4 + (i % 5) * 0.7 + Math.sin(t * 2 + i) * 0.2, -0.6 + phase * 2.2, 0.2 + (i % 2) * 0.3);
        } else {
          m.position.set(-0.5 + Math.sin(t * 2 + i) * 0.5, 2.8 + phase * 2.8, 0.2);
        }
        m.scale.setScalar(st.gas * (0.6 + Math.sin(phase * Math.PI) * 0.7));
      }
    }

    // Soda bottle
    this.sodaBottle.position.x = st.sodaShake;
    this.sodaBottle.rotation.z = st.sodaShake * 0.6;
    this.sodaCap.position.y = 3.48 + st.sodaPop * 4.5;
    this.sodaCap.rotation.z = st.sodaPop * 2.4;
    this.sodaFoam.visible = st.sodaPop > 0.05;
    this.sodaFoam.scale.setScalar(0.4 + st.sodaPop * 1.2);

    // Characters & 2D FX
    this.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const stage = stageU1206(id, f, st, { pos: cam.position, right: this.right, sun: this.sunVec });

    while (this.actors.length < stage.places.length) {
      const a = new Actor();
      this.actors.push(a);
      this.root.add(a.mesh);
    }
    for (let i = 0; i < this.actors.length; i++) {
      if (i < stage.places.length) {
        const p = stage.places[i];
        const tex = this.pool.get(p.req);
        this.actors[i].set(tex, p.x, p.y, p.z, p.req.w, p.req.h, p.scale ?? 1, p.flip ?? false);
        this.actors[i].mesh.quaternion.copy(cam.quaternion);
      } else {
        this.actors[i].mesh.visible = false;
      }
    }

    while (this.fxs.length < stage.fx.length) {
      const fx = new Fx();
      this.fxs.push(fx);
      this.root.add(fx.mesh);
    }
    for (let i = 0; i < this.fxs.length; i++) {
      if (i < stage.fx.length) {
        const fx = stage.fx[i];
        const tex = this.pool.get({ key: fx.key, w: fx.cw, h: fx.ch, draw: fx.draw });
        this.fxs[i].set(tex, fx.x, fx.y, fx.z, fx.w, fx.h, fx.flat, fx.rot, fx.soft);
        if (!fx.flat) this.fxs[i].mesh.quaternion.copy(cam.quaternion);
      } else {
        this.fxs[i].mesh.visible = false;
      }
    }

    return lookVec;
  }
}
