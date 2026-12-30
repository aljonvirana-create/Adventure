/**
 * Stylized low-poly modular building renderer (InstancedMesh-backed), ghost preview,
 * demolish highlight, and rotated AABB collision resolution.
 * Receives the local Three.js r160 namespace so React stays completely separate.
 */

import {
  BUILD_GRID_SIZE,
  BuildDeltas,
  BuildPlacement,
  BuildRotation,
  BuildableId,
  buildCellKey,
  findBuildable,
  flattenBuildDeltas,
  getRotatedHalfExtents,
  gridToWorld,
} from '../systems/buildables';
import { chunkKey, getGroundY, worldToChunk } from './chunks';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ThreeNS = any;

const MAX_INSTANCES_PER_TYPE = 256;
const MAX_TORCH_LIGHTS = 4;

interface PieceTemplate {
  geo: ThreeNS;
  mat: ThreeNS;
}

export class BuildWorldRenderer {
  private readonly THREE: ThreeNS;
  private readonly root: ThreeNS;
  private readonly templates = new Map<BuildableId, PieceTemplate>();
  private readonly instanced = new Map<BuildableId, ThreeNS>();
  private readonly doorGroup: ThreeNS;
  private readonly torchGroup: ThreeNS;
  private readonly doorMeshes = new Map<string, ThreeNS>();
  private readonly torchEntries: Array<{ key: string; x: number; y: number; z: number; flame: ThreeNS }> = [];
  private readonly torchLights: ThreeNS[] = [];
  private readonly ghostGroup: ThreeNS;
  private readonly ghostMatValid: ThreeNS;
  private readonly ghostMatInvalid: ThreeNS;
  private readonly highlightBox: ThreeNS;
  private readonly dummyObj: ThreeNS;
  private readonly piecesByCell = new Map<string, BuildPlacement>();
  private isLowQuality = false;

  constructor(THREE: ThreeNS, parent: ThreeNS) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    parent.add(this.root);

    this.doorGroup = new THREE.Group();
    this.torchGroup = new THREE.Group();
    this.root.add(this.doorGroup, this.torchGroup);

    this.dummyObj = new THREE.Object3D();

    this.ghostMatValid = new THREE.MeshBasicMaterial({
      color: 0xe3b959,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.ghostMatInvalid = new THREE.MeshBasicMaterial({
      color: 0xe0544e,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    this.ghostGroup = new THREE.Group();
    this.ghostGroup.visible = false;
    this.root.add(this.ghostGroup);

    const hlGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.06, 2.35, 2.06));
    const hlMat = new THREE.LineBasicMaterial({ color: 0xe0544e, transparent: true, opacity: 0.92 });
    this.highlightBox = new THREE.LineSegments(hlGeo, hlMat);
    this.highlightBox.visible = false;
    this.root.add(this.highlightBox);

    this.initTemplates();
    this.initInstancedMeshes();

    // Small pool of dynamic point lights reused by the nearest player-placed Camp Torches
    for (let i = 0; i < MAX_TORCH_LIGHTS; i++) {
      const lt = new THREE.PointLight(0xffb55a, 0, 12, 1.7);
      lt.visible = false;
      this.root.add(lt);
      this.torchLights.push(lt);
    }
  }

  private initTemplates(): void {
    const T = this.THREE;
    const mat = (color: number, roughness = 0.88, metalness = 0.04) =>
      new T.MeshStandardMaterial({ color, roughness, metalness });

    // Stylized low-poly silhouettes (distinct from blocky Minecraft cubes)
    this.templates.set('floor', {
      geo: new T.BoxGeometry(BUILD_GRID_SIZE - 0.04, 0.14, BUILD_GRID_SIZE - 0.04),
      mat: mat(0x7c5334, 0.9),
    });

    this.templates.set('wall_wood', {
      geo: new T.BoxGeometry(BUILD_GRID_SIZE, 2.2, 0.34),
      mat: mat(0x6e472b, 0.9),
    });

    this.templates.set('wall_stone', {
      geo: new T.BoxGeometry(BUILD_GRID_SIZE, 2.3, 0.44),
      mat: mat(0x646e73, 0.96, 0.03),
    });

    const roofGeo = new T.BoxGeometry(BUILD_GRID_SIZE + 0.16, 0.22, BUILD_GRID_SIZE + 0.28);
    roofGeo.rotateX(0.42);
    this.templates.set('roof', {
      geo: roofGeo,
      mat: mat(0x4b3525, 0.92),
    });

    this.templates.set('fence', {
      geo: new T.BoxGeometry(BUILD_GRID_SIZE, 0.95, 0.22),
      mat: mat(0x8a5f3c, 0.92),
    });

    this.templates.set('door', {
      geo: new T.BoxGeometry(BUILD_GRID_SIZE - 0.08, 2.08, 0.18),
      mat: mat(0x9a6b3e, 0.84),
    });

    this.templates.set('torch', {
      geo: new T.CylinderGeometry(0.08, 0.12, 1.45, 7),
      mat: mat(0x4d3421, 0.9),
    });

    this.templates.set('worktable', {
      geo: new T.BoxGeometry(1.62, 0.92, 0.94),
      mat: mat(0x785032, 0.85),
    });

    this.templates.set('chest', {
      geo: new T.BoxGeometry(1.12, 0.72, 0.72),
      mat: mat(0x694225, 0.76, 0.14),
    });
  }

  private initInstancedMeshes(): void {
    const T = this.THREE;
    for (const [id, tpl] of this.templates.entries()) {
      if (id === 'door' || id === 'torch') continue;
      const im = new T.InstancedMesh(tpl.geo, tpl.mat, MAX_INSTANCES_PER_TYPE);
      im.count = 0;
      im.castShadow = !this.isLowQuality;
      im.receiveShadow = !this.isLowQuality;
      im.frustumCulled = false;
      this.root.add(im);
      this.instanced.set(id, im);
    }
  }

  public setLowQuality(low: boolean): void {
    this.isLowQuality = low;
    for (const im of this.instanced.values()) {
      im.castShadow = !low;
      im.receiveShadow = !low;
    }
  }

  public getAllPieces(): BuildPlacement[] {
    return Array.from(this.piecesByCell.values());
  }

  public getPieceAt(gx: number, gz: number, layer = 0): BuildPlacement | null {
    return this.piecesByCell.get(buildCellKey(gx, gz, layer)) ?? null;
  }

  public findNearestPiece(x: number, z: number, maxDist: number, idFilter?: BuildableId): BuildPlacement | null {
    let best: BuildPlacement | null = null;
    let bestD = maxDist;
    for (const p of this.piecesByCell.values()) {
      if (idFilter && p.id !== idFilter) continue;
      const w = gridToWorld(p.gx, p.gz);
      const d = Math.hypot(w.x - x, w.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  public addPiece(deltas: BuildDeltas, piece: BuildPlacement): void {
    const w = gridToWorld(piece.gx, piece.gz);
    const ch = worldToChunk(w.x, w.z);
    const ck = chunkKey(ch.cx, ch.cz);
    if (!deltas[ck]) deltas[ck] = [];
    const layer = piece.layer ?? 0;
    deltas[ck] = deltas[ck].filter((x) => !(x.gx === piece.gx && x.gz === piece.gz && (x.layer ?? 0) === layer));
    deltas[ck].push(piece);
    this.rebuild(deltas);
  }

  public removePiece(deltas: BuildDeltas, gx: number, gz: number, layer = 0): BuildPlacement | null {
    let removed: BuildPlacement | null = null;
    for (const [ck, list] of Object.entries(deltas)) {
      const idx = list.findIndex((p) => p.gx === gx && p.gz === gz && (p.layer ?? 0) === layer);
      if (idx >= 0) {
        [removed] = list.splice(idx, 1);
        if (list.length === 0) delete deltas[ck];
        break;
      }
    }
    if (removed) this.rebuild(deltas);
    return removed;
  }

  public toggleDoor(deltas: BuildDeltas, gx: number, gz: number, layer = 0, forceOpen?: boolean): boolean | null {
    const key = buildCellKey(gx, gz, layer);
    const piece = this.piecesByCell.get(key);
    if (!piece || piece.id !== 'door') return null;
    piece.open = forceOpen !== undefined ? forceOpen : !piece.open;
    const pivot = this.doorMeshes.get(key);
    if (pivot) {
      pivot.rotation.y = piece.rot * (Math.PI / 2) + (piece.open ? -1.45 : 0);
    }
    return !!piece.open;
  }

  public rebuild(deltas: BuildDeltas): void {
    this.piecesByCell.clear();
    const list = flattenBuildDeltas(deltas);

    // Reset instanced counts
    const counts = new Map<BuildableId, number>();
    for (const id of this.instanced.keys()) counts.set(id, 0);

    // Clear dynamic door & torch groups cleanly
    while (this.doorGroup.children.length > 0) this.doorGroup.remove(this.doorGroup.children[0]);
    while (this.torchGroup.children.length > 0) this.torchGroup.remove(this.torchGroup.children[0]);
    this.doorMeshes.clear();
    this.torchEntries.length = 0;

    const T = this.THREE;
    const flameGeo = new T.OctahedronGeometry(0.18, 0);
    const flameMat = new T.MeshBasicMaterial({ color: 0xffc857 });
    const postTpl = this.templates.get('torch')!;
    const doorTpl = this.templates.get('door')!;

    for (const piece of list) {
      const def = findBuildable(piece.id);
      if (!def) continue;
      const layer = piece.layer ?? 0;
      const key = buildCellKey(piece.gx, piece.gz, layer);
      this.piecesByCell.set(key, piece);

      const w = gridToWorld(piece.gx, piece.gz);
      const baseY = getGroundY(w.x, w.z) + layer * 2.2;
      const yaw = piece.rot * (Math.PI / 2);

      if (piece.id === 'door') {
        const pivot = new T.Group();
        pivot.position.set(w.x, baseY, w.z);
        pivot.rotation.y = yaw + (piece.open ? -1.45 : 0);
        const panel = new T.Mesh(doorTpl.geo, doorTpl.mat);
        panel.position.y = def.height / 2;
        panel.castShadow = !this.isLowQuality;
        panel.receiveShadow = !this.isLowQuality;
        pivot.add(panel);
        // Amber handle accent
        const knob = new T.Mesh(
          new T.SphereGeometry(0.06, 6, 6),
          new T.MeshStandardMaterial({ color: 0xe3b959, metalness: 0.65, roughness: 0.3 }),
        );
        knob.position.set(0.68, 1.0, 0.12);
        pivot.add(knob);
        this.doorGroup.add(pivot);
        this.doorMeshes.set(key, pivot);
        continue;
      }

      if (piece.id === 'torch') {
        const grp = new T.Group();
        grp.position.set(w.x, baseY, w.z);
        const post = new T.Mesh(postTpl.geo, postTpl.mat);
        post.position.y = 0.725;
        post.castShadow = !this.isLowQuality;
        const flame = new T.Mesh(flameGeo, flameMat);
        flame.position.y = 1.56;
        grp.add(post, flame);
        this.torchGroup.add(grp);
        this.torchEntries.push({ key, x: w.x, y: baseY + 1.65, z: w.z, flame });
        continue;
      }

      const im = this.instanced.get(piece.id);
      if (!im) continue;
      const idx = counts.get(piece.id) ?? 0;
      if (idx >= MAX_INSTANCES_PER_TYPE) continue;

      const offsetY =
        piece.id === 'floor'
          ? 0.07
          : piece.id === 'roof'
            ? 2.25
            : def.height / 2;

      this.dummyObj.position.set(w.x, baseY + offsetY, w.z);
      this.dummyObj.rotation.set(0, yaw, 0);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      im.setMatrixAt(idx, this.dummyObj.matrix);
      counts.set(piece.id, idx + 1);
    }

    for (const [id, im] of this.instanced.entries()) {
      im.count = counts.get(id) ?? 0;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  public updateTorches(elapsedTime: number, playerX: number, playerZ: number): void {
    // Gentle flame flicker
    for (let i = 0; i < this.torchEntries.length; i++) {
      const te = this.torchEntries[i];
      te.flame.scale.y = 0.85 + Math.sin(elapsedTime * 11 + i * 1.7) * 0.22;
      te.flame.rotation.y = elapsedTime * 1.9 + i;
    }
    if (this.torchEntries.length === 0 || this.isLowQuality) {
      for (const lt of this.torchLights) lt.visible = false;
      return;
    }
    // Pool nearest 4 torches onto PointLights so large bases stay fast
    const sorted = [...this.torchEntries]
      .sort((a, b) => Math.hypot(a.x - playerX, a.z - playerZ) - Math.hypot(b.x - playerX, b.z - playerZ))
      .slice(0, MAX_TORCH_LIGHTS);
    for (let i = 0; i < MAX_TORCH_LIGHTS; i++) {
      const lt = this.torchLights[i];
      const te = sorted[i];
      if (te && Math.hypot(te.x - playerX, te.z - playerZ) < 28) {
        lt.visible = true;
        lt.position.set(te.x, te.y + 0.2, te.z);
        lt.intensity = 1.9 + Math.sin(elapsedTime * 12 + i * 2.1) * 0.35;
      } else {
        lt.visible = false;
      }
    }
  }

  public updateGhost(
    visible: boolean,
    id: BuildableId,
    gx: number,
    gz: number,
    rot: BuildRotation,
    valid: boolean,
    highlightRemove = false,
  ): void {
    this.ghostGroup.visible = visible && !highlightRemove;
    this.highlightBox.visible = visible && highlightRemove;
    if (!visible) return;

    const w = gridToWorld(gx, gz);
    const baseY = getGroundY(w.x, w.z);
    if (highlightRemove) {
      this.highlightBox.position.set(w.x, baseY + 1.15, w.z);
      return;
    }

    const def = findBuildable(id);
    const tpl = this.templates.get(id);
    if (!def || !tpl) return;

    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    const ghostMesh = new this.THREE.Mesh(tpl.geo, valid ? this.ghostMatValid : this.ghostMatInvalid);
    const offsetY =
      id === 'floor' ? 0.07 : id === 'roof' ? 2.25 : id === 'torch' ? 0.725 : def.height / 2;
    ghostMesh.position.y = offsetY;
    this.ghostGroup.add(ghostMesh);
    this.ghostGroup.position.set(w.x, baseY, w.z);
    this.ghostGroup.rotation.y = rot * (Math.PI / 2);
  }

  public clearGhost(): void {
    this.ghostGroup.visible = false;
    this.highlightBox.visible = false;
  }

  /** Sliding AABB push-out so players, monsters, and boss respect player-built walls/fences. */
  public resolveCollisions(pos: { x: number; z: number }, radius: number): void {
    for (const piece of this.piecesByCell.values()) {
      const def = findBuildable(piece.id);
      if (!def || !def.blocksMovement) continue;
      if (piece.id === 'door' && piece.open) continue;
      if ((piece.layer ?? 0) > 0) continue;

      const w = gridToWorld(piece.gx, piece.gz);
      const { hx, hz } = getRotatedHalfExtents(def, piece.rot);
      const minX = w.x - hx;
      const maxX = w.x + hx;
      const minZ = w.z - hz;
      const maxZ = w.z + hz;

      if (pos.x + radius > minX && pos.x - radius < maxX && pos.z + radius > minZ && pos.z - radius < maxZ) {
        const left = pos.x + radius - minX;
        const right = maxX - (pos.x - radius);
        const back = pos.z + radius - minZ;
        const front = maxZ - (pos.z - radius);
        const m = Math.min(left, right, back, front);
        if (m === left) pos.x = minX - radius;
        else if (m === right) pos.x = maxX + radius;
        else if (m === back) pos.z = minZ - radius;
        else pos.z = maxZ + radius;
      }
    }
  }
}
