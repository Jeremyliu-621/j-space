import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EDGE_RENDER_ORDER, type MeshUserData } from "../core/bwStyle";
import { BatchBuffers, bakeStatic, resolveBatchStyle, type BatchStyle } from "./BatchBuffers";

/**
 * Draw-call batching for the landing arenas.
 *
 * Styled one mesh at a time, an arena costs ~1,100 draw calls (each mesh plus
 * its outline), and the landing page shows four of them. These wrappers draw
 * the same pixels as two calls each: one merged triangle mesh with vertex
 * colors, one merged set of outline segments.
 */

const BATCH_USER_DATA: MeshUserData = { __skipBW: true, __isBWEdgeOverlay: true };

/** Two drawables + their GPU resources, created per canvas and freed with it. */
function useBatchObjects() {
  const objects = useMemo(() => {
    const fill = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: "#000000" }),
    );
    lines.renderOrder = EDGE_RENDER_ORDER;
    for (const o of [fill, lines]) {
      o.userData = { ...BATCH_USER_DATA };
      // Vertices are already in world space and always near the camera target.
      o.frustumCulled = false;
      o.matrixAutoUpdate = false;
    }
    return { fill, lines };
  }, []);

  useEffect(
    () => () => {
      for (const o of [objects.fill, objects.lines]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    },
    [objects],
  );
  return objects;
}

// ── Static ────────────────────────────────────────────────────────────────

type BakeResult = BatchBuffers | "unbatchable";
const bakes = new Map<string, BakeResult>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function useBake(bakeKey: string): BakeResult | undefined {
  return useSyncExternalStore(subscribe, () => bakes.get(bakeKey));
}

/** True once StaticBWBatch has settled on what it will draw for this key. */
export function useStaticBakeDone(bakeKey: string): boolean {
  return useBake(bakeKey) !== undefined;
}

function BakedStatic({ buffers }: { buffers: BatchBuffers }) {
  const { fill, lines } = useBatchObjects();
  useLayoutEffect(() => {
    fill.geometry.setAttribute("position", new THREE.BufferAttribute(buffers.positions.subarray(0, buffers.vertexLength), 3));
    fill.geometry.setAttribute("color", new THREE.BufferAttribute(buffers.colors.subarray(0, buffers.vertexLength), 3));
    fill.geometry.setIndex(new THREE.BufferAttribute(buffers.index.subarray(0, buffers.indexLength), 1));
    lines.geometry.setAttribute("position", new THREE.BufferAttribute(buffers.lines.subarray(0, buffers.lineLength), 3));
  }, [fill, lines, buffers]);
  return (
    <>
      <primitive object={fill} />
      <primitive object={lines} />
    </>
  );
}

/**
 * Renders never-moving children once, merges them, then replaces them with the
 * merged result. The bake is shared by every arena with the same `bakeKey`, so
 * only the first one pays for it, and children must be identical per key.
 */
export function StaticBWBatch({ bakeKey, children }: { bakeKey: string; children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);
  const bake = useBake(bakeKey);

  useLayoutEffect(() => {
    if (bakes.has(bakeKey) || !groupRef.current) return;
    groupRef.current.updateWorldMatrix(true, true);
    const result = bakeStatic(groupRef.current);
    if (!result) console.warn(`[arena] "${bakeKey}" has meshes that can't be batched; drawing them individually`);
    bakes.set(bakeKey, result ?? "unbatchable");
    listeners.forEach((fn) => fn());
  }, [bakeKey]);

  if (bake instanceof BatchBuffers) return <BakedStatic buffers={bake} />;
  return <group ref={groupRef}>{children}</group>;
}

// ── Dynamic ───────────────────────────────────────────────────────────────

function syncAttribute(
  geometry: THREE.BufferGeometry,
  name: "position" | "color" | "index",
  array: Float32Array | Uint32Array,
  length: number,
) {
  let attr = name === "index" ? geometry.index : (geometry.getAttribute(name) as THREE.BufferAttribute | undefined);
  if (!attr || attr.array !== array) {
    // The backing array grew. Free the old GPU buffers before replacing it.
    geometry.dispose();
    attr = new THREE.BufferAttribute(array, name === "index" ? 1 : 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    if (name === "index") geometry.setIndex(attr);
    else geometry.setAttribute(name, attr);
  }
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, length);
  attr.needsUpdate = true;
}

/**
 * Batches children that move. The original meshes stay in the scene graph as
 * plain transform nodes, so existing animation code keeps working, but they're
 * taken off every render layer and their current pose is copied into the
 * merged buffers right before each render.
 */
export function DynamicBWBatch({ children }: { children: ReactNode }) {
  const scene = useThree((s) => s.scene);
  const groupRef = useRef<THREE.Group>(null);
  const { fill, lines } = useBatchObjects();

  useLayoutEffect(() => {
    const buffers = new BatchBuffers();
    const styles = new WeakMap<THREE.Mesh, BatchStyle | null>();
    let drawn: THREE.Mesh[] = [];
    let previous: THREE.Mesh[] = [];

    /** Style for a mesh; the first call also takes it off the normal render path. */
    const claim = (mesh: THREE.Mesh) => {
      let style = styles.get(mesh);
      if (style === undefined) {
        style = resolveBatchStyle(mesh);
        styles.set(mesh, style);
        if (style) {
          mesh.layers.disableAll();
          (mesh.userData as MeshUserData).__skipBW = true;
        }
      }
      return style;
    };

    const collect = (obj: THREE.Object3D) => {
      if (!obj.visible) return;
      if ((obj.userData as MeshUserData).__isBWEdgeOverlay) {
        // Outline BWEffects attached before we claimed the mesh; ours replaces it.
        obj.layers.disableAll();
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && claim(mesh)) drawn.push(mesh);
      for (const child of obj.children) collect(child);
    };

    // Claim everything already mounted, hidden meshes included, so nothing is
    // styled or compiled individually before the first frame.
    groupRef.current?.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) claim(obj as THREE.Mesh);
    });

    const update = () => {
      if (!groupRef.current) return;
      [previous, drawn] = [drawn, previous];
      drawn.length = 0;
      collect(groupRef.current);
      const topology = drawn.length !== previous.length || drawn.some((m, i) => m !== previous[i]);

      buffers.reset();
      for (const mesh of drawn) buffers.append(mesh, styles.get(mesh)!, topology);

      fill.visible = buffers.vertexLength > 0;
      lines.visible = buffers.lineLength > 0;
      if (fill.visible) {
        syncAttribute(fill.geometry, "position", buffers.positions, buffers.vertexLength);
        if (topology) {
          syncAttribute(fill.geometry, "color", buffers.colors, buffers.vertexLength);
          syncAttribute(fill.geometry, "index", buffers.index, buffers.indexLength);
          fill.geometry.setDrawRange(0, buffers.indexLength);
        }
      }
      if (lines.visible) {
        syncAttribute(lines.geometry, "position", buffers.lines, buffers.lineLength);
        lines.geometry.setDrawRange(0, buffers.lineLength / 3);
      }
    };

    // Runs after three has updated every world matrix but before it decides
    // what to draw, so the batch is never a frame behind the animation.
    const original = scene.onBeforeRender;
    scene.onBeforeRender = update;
    return () => {
      scene.onBeforeRender = original;
    };
  }, [scene, fill, lines]);

  return (
    <>
      <group ref={groupRef}>{children}</group>
      <primitive object={fill} />
      <primitive object={lines} />
    </>
  );
}
