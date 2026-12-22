import * as THREE from "three";
import {
  EDGE_LIFT_Y,
  LANDING_BW,
  extractColor,
  isEmissiveMarker,
  isUnswappable,
  tintTowardWhite,
  type MeshUserData,
} from "../core/bwStyle.ts";

/** How one source mesh is drawn inside a batch. */
export interface BatchStyle {
  color: THREE.Color;
  edges: boolean;
}

/**
 * Resolve the B&W style for a mesh, or null if it can't go in a flat-color
 * batch (text shaders, opted-out meshes, see-through emissives) and has to be
 * drawn on its own.
 */
export function resolveBatchStyle(mesh: THREE.Mesh): BatchStyle | null {
  const ud = mesh.userData as MeshUserData;
  // BWEffects may have restyled this mesh before the batch first saw it.
  const original = ud.__bwOriginalMaterial ?? mesh.material;
  if (ud.__skipBW || !original || !mesh.geometry?.getAttribute("position")) return null;

  const mats = Array.isArray(original) ? original : [original];
  if (mats.some(isUnswappable)) return null;
  if (mats.every(isEmissiveMarker)) {
    const plain = mats.length === 1 && !mats[0].transparent && mats[0].side === THREE.FrontSide;
    // Emissive accents keep their own color and get no outline.
    return plain ? { color: extractColor(original), edges: false } : null;
  }
  return {
    color: tintTowardWhite(extractColor(original), LANDING_BW.tintPureWhite),
    edges: !ud.__skipBWEdges,
  };
}

interface Template {
  positions: Float32Array;
  index: Uint32Array;
  edges: Float32Array;
}

// Keyed by geometry, so repeated furniture computes its edges once.
const templates = new WeakMap<THREE.BufferGeometry, Template>();
// Every agent creates its own copies of the same few boxes; those share by shape.
const primitiveTemplates = new Map<string, Template>();

/** Shape key for three's built-in primitives, null for loaded/custom geometry. */
function primitiveKey(geometry: THREE.BufferGeometry): string | null {
  const { parameters } = geometry as THREE.BufferGeometry & { parameters?: Record<string, unknown> };
  if (!parameters || !Object.values(parameters).every((p) => p === undefined || typeof p === "number" || typeof p === "boolean")) {
    return null;
  }
  return `${geometry.type}:${JSON.stringify(parameters)}`;
}

function readPositions(geometry: THREE.BufferGeometry): Float32Array {
  const attr = geometry.getAttribute("position");
  const out = new Float32Array(attr.count * 3);
  // Via getX/Y/Z because GLB attributes can be interleaved or quantized.
  for (let i = 0; i < attr.count; i++) {
    out[i * 3] = attr.getX(i);
    out[i * 3 + 1] = attr.getY(i);
    out[i * 3 + 2] = attr.getZ(i);
  }
  return out;
}

function getTemplate(geometry: THREE.BufferGeometry): Template {
  let t = templates.get(geometry);
  if (t) return t;

  const key = primitiveKey(geometry);
  t = key ? primitiveTemplates.get(key) : undefined;
  if (!t) {
    const positions = readPositions(geometry);
    const edgeGeometry = new THREE.EdgesGeometry(geometry, LANDING_BW.edgeThreshold);
    t = {
      positions,
      index: geometry.index
        ? Uint32Array.from(geometry.index.array)
        : Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
      edges: readPositions(edgeGeometry),
    };
    edgeGeometry.dispose();
    if (key) primitiveTemplates.set(key, t);
  }
  templates.set(geometry, t);
  return t;
}

function grow<T extends Float32Array | Uint32Array>(array: T, needed: number): T {
  if (needed <= array.length) return array;
  const next = new (array.constructor as new (n: number) => T)(Math.max(needed, array.length * 2));
  next.set(array);
  return next;
}

function writeTransformed(src: Float32Array, m: ArrayLike<number>, lift: number, out: Float32Array, offset: number) {
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i];
    const y = src[i + 1] + lift;
    const z = src[i + 2];
    out[offset + i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[offset + i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[offset + i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
}

/**
 * World-space triangles + outline segments for many meshes, in growable
 * arrays. Lengths (`*Length`) count floats/indices in use; the arrays
 * themselves may be larger.
 */
export class BatchBuffers {
  positions = new Float32Array(0);
  colors = new Float32Array(0);
  index = new Uint32Array(0);
  lines = new Float32Array(0);
  vertexLength = 0;
  indexLength = 0;
  lineLength = 0;

  reset() {
    this.vertexLength = 0;
    this.indexLength = 0;
    this.lineLength = 0;
  }

  /**
   * Append one mesh using its current matrixWorld. Pass topology=false when
   * the same meshes are being re-appended in the same order: colors and
   * indices are then already right and only positions need rewriting.
   */
  append(mesh: THREE.Mesh, style: BatchStyle, topology = true) {
    const t = getTemplate(mesh.geometry);
    const m = mesh.matrixWorld.elements;
    const v = this.vertexLength;

    this.positions = grow(this.positions, v + t.positions.length);
    writeTransformed(t.positions, m, 0, this.positions, v);

    if (topology) {
      this.colors = grow(this.colors, v + t.positions.length);
      for (let i = 0; i < t.positions.length; i += 3) style.color.toArray(this.colors, v + i);

      this.index = grow(this.index, this.indexLength + t.index.length);
      const base = v / 3;
      // Mirrored transforms reverse winding; swap two corners to keep the
      // triangle front-facing, as three does per mesh.
      const [b, c] = mesh.matrixWorld.determinant() < 0 ? [2, 1] : [1, 2];
      for (let i = 0; i < t.index.length; i += 3) {
        this.index[this.indexLength + i] = base + t.index[i];
        this.index[this.indexLength + i + 1] = base + t.index[i + b];
        this.index[this.indexLength + i + 2] = base + t.index[i + c];
      }
    }

    if (style.edges) {
      this.lines = grow(this.lines, this.lineLength + t.edges.length);
      writeTransformed(t.edges, m, EDGE_LIFT_Y, this.lines, this.lineLength);
      this.lineLength += t.edges.length;
    }
    this.vertexLength += t.positions.length;
    this.indexLength += t.index.length;
  }
}

/**
 * Merge every visible mesh under `root` (whose world matrices must be
 * current). Returns null if any of them can't be batched, in which case the
 * caller should keep rendering the originals.
 */
export function bakeStatic(root: THREE.Object3D): BatchBuffers | null {
  const buffers = new BatchBuffers();
  let ok = true;
  root.traverseVisible((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((mesh.userData as MeshUserData).__isBWEdgeOverlay) return;
    if (!mesh.isMesh) {
      if ("isLine" in obj || "isPoints" in obj || "isSprite" in obj) ok = false;
      return;
    }
    const style = resolveBatchStyle(mesh);
    if (style) buffers.append(mesh, style);
    else ok = false;
  });
  return ok && buffers.vertexLength > 0 ? buffers : null;
}
