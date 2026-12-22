import * as THREE from "three";

/**
 * Shared rules for the arena's black & white look: which materials get
 * restyled, and what color they become. Used by both BWEffects (restyles live
 * meshes one by one) and the batchers in ../batch (bake the same look into
 * merged buffers), so the two paths can't drift apart.
 */

export const BW_WHITE = "#FDFCFC";

/** Overlay lines sit this far above their mesh, in the mesh's local space. */
export const EDGE_LIFT_Y = 0.02;
export const EDGE_RENDER_ORDER = 2;

/** The landing page's look: b&w + tint + pure white. */
export const LANDING_BW = {
  variant: "unlit-tint",
  pureWhite: true,
  tintNormal: 0.5,
  tintPureWhite: 0.6,
  edgeThreshold: 40,
} as const;

export type MeshUserData = {
  __bwOriginalMaterial?: THREE.Material | THREE.Material[];
  __bwOriginalCastShadow?: boolean;
  __bwOriginalReceiveShadow?: boolean;
  __bwTintedMaterial?: THREE.Material;
  __isBWEdgeOverlay?: boolean;
  /** Opt-out set on the source mesh — skip the black edge overlay. */
  __skipBWEdges?: boolean;
  /** Opt-out entirely — skip BOTH the material swap AND the edge overlay.
   *  Used by invisible/interactive meshes (click hit-boxes, hover rings)
   *  whose custom materials must not be replaced with the BW white. */
  __skipBW?: boolean;
};

export function isEmissiveMarker(mat: THREE.Material): boolean {
  if (!(mat instanceof THREE.MeshBasicMaterial)) return false;
  return mat.toneMapped === false;
}

/**
 * True if the material is not a plain THREE.Material instance we can safely
 * replace/tint (e.g. troika-three-text shader material used by drei <Text>).
 * Replacing these breaks the renderer because the downstream scene expects
 * their custom uniforms / shader handles.
 */
export function isUnswappable(mat: THREE.Material): boolean {
  if (!(mat instanceof THREE.Material)) return true;
  // Troika text marks its material with `isTroikaText` or similar fingerprints.
  const asRecord = mat as unknown as Record<string, unknown>;
  if (asRecord.isTroikaText === true) return true;
  if (typeof asRecord.isDerivedMaterial === "function" || asRecord.isDerivedMaterial === true) return true;
  // Shader-only types without a `color` property — safe to skip.
  if (mat.type === "ShaderMaterial" || mat.type === "RawShaderMaterial") return true;
  return false;
}

export function shouldSkip(material: THREE.Material | THREE.Material[]): boolean {
  if (Array.isArray(material)) {
    return material.every((m) => isEmissiveMarker(m) || isUnswappable(m));
  }
  return isEmissiveMarker(material) || isUnswappable(material);
}

export function extractColor(material: THREE.Material | THREE.Material[]): THREE.Color {
  const first = Array.isArray(material) ? material[0] : material;
  const maybeColor = (first as { color?: THREE.Color }).color;
  if (maybeColor instanceof THREE.Color) return maybeColor.clone();
  return new THREE.Color("#FFFFFF");
}

export function tintTowardWhite(color: THREE.Color, amount: number): THREE.Color {
  return color.clone().lerp(new THREE.Color(BW_WHITE), amount);
}
