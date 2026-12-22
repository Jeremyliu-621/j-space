import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { BatchBuffers, bakeStatic, resolveBatchStyle } from "../src/components/arena-3d/batch/BatchBuffers.ts";
import { BW_WHITE, LANDING_BW } from "../src/components/arena-3d/core/bwStyle.ts";

const box = (color = "#ff0000", material: THREE.Material = new THREE.MeshStandardMaterial({ color })) =>
  new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), material);
const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-5) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < eps, `[${i}] ${a[i]} vs ${b[i]}`);
};

test("tints lit materials toward white exactly like BWEffects", () => {
  const style = resolveBatchStyle(box("#8b5e32"))!;
  const expected = new THREE.Color("#8b5e32").lerp(new THREE.Color(BW_WHITE), LANDING_BW.tintPureWhite);
  close(style.color.toArray(), expected.toArray());
  assert.equal(style.edges, true);
});

test("emissive accents keep their color and get no outline", () => {
  const style = resolveBatchStyle(box("", new THREE.MeshBasicMaterial({ color: "#4A9AFF", toneMapped: false })))!;
  close(style.color.toArray(), new THREE.Color("#4A9AFF").toArray());
  assert.equal(style.edges, false);
});

test("uses the saved original when BWEffects got to the mesh first", () => {
  const mesh = box("#ffffff");
  mesh.userData.__bwOriginalMaterial = new THREE.MeshStandardMaterial({ color: "#000000" });
  close(resolveBatchStyle(mesh)!.color.toArray(), resolveBatchStyle(box("#000000"))!.color.toArray());
});

test("respects opt-outs and refuses what it can't draw", () => {
  const noEdges = box();
  noEdges.userData.__skipBWEdges = true;
  assert.equal(resolveBatchStyle(noEdges)!.edges, false);
  const optedOut = box();
  optedOut.userData.__skipBW = true;
  assert.equal(resolveBatchStyle(optedOut), null);
  assert.equal(resolveBatchStyle(box("", new THREE.ShaderMaterial())), null);
  assert.equal(resolveBatchStyle(box("", new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true }))), null);
  assert.equal(resolveBatchStyle(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())), null);
});

test("bakes nested transforms to world space, outlines included", () => {
  const root = new THREE.Group();
  const parent = new THREE.Group();
  parent.position.set(5, 1, -2);
  parent.rotation.y = 0.7;
  const mesh = box();
  mesh.scale.set(2, 0.5, 1);
  parent.add(mesh);
  root.add(parent);
  root.updateWorldMatrix(true, true);

  const b = bakeStatic(root)!;
  const src = mesh.geometry.getAttribute("position");
  const expected: number[] = [];
  for (let i = 0; i < src.count; i++) {
    expected.push(...new THREE.Vector3().fromBufferAttribute(src, i).applyMatrix4(mesh.matrixWorld).toArray());
  }
  close(b.positions.subarray(0, b.vertexLength), expected);

  const edges = new THREE.EdgesGeometry(mesh.geometry, LANDING_BW.edgeThreshold).getAttribute("position");
  const overlay = new THREE.Object3D();
  overlay.position.y = 0.02;
  mesh.add(overlay);
  overlay.updateWorldMatrix(true, false);
  const lines: number[] = [];
  for (let i = 0; i < edges.count; i++) {
    lines.push(...new THREE.Vector3().fromBufferAttribute(edges, i).applyMatrix4(overlay.matrixWorld).toArray());
  }
  close(b.lines.subarray(0, b.lineLength), lines);
});

test("offsets indices so the second mesh points at its own vertices", () => {
  const root = new THREE.Group();
  root.add(box("#ff0000"), box("#00ff00"));
  root.updateWorldMatrix(true, true);
  const b = bakeStatic(root)!;
  const half = b.indexLength / 2;
  assert.equal(Math.min(...b.index.subarray(half, b.indexLength)), b.vertexLength / 3 / 2);
  assert.ok(Math.max(...b.index.subarray(0, half)) < b.vertexLength / 3 / 2);
});

test("keeps mirrored meshes front-facing", () => {
  const normalZ = (mesh: THREE.Mesh) => {
    mesh.updateWorldMatrix(true, true);
    const b = new BatchBuffers();
    b.append(mesh, resolveBatchStyle(mesh)!);
    const p = (i: number) => new THREE.Vector3().fromArray(b.positions, b.index[i] * 3);
    return new THREE.Triangle(p(0), p(1), p(2)).getNormal(new THREE.Vector3()).z;
  };
  const make = () => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  const mirrored = make();
  mirrored.scale.x = -1;
  assert.ok(normalZ(make()) > 0.99);
  assert.ok(normalZ(mirrored) > 0.99);
});

test("handles non-indexed geometry", () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), new THREE.MeshBasicMaterial());
  const b = new BatchBuffers();
  b.append(mesh, resolveBatchStyle(mesh)!);
  assert.equal(b.indexLength, 36);
  assert.equal(b.index[35], 35);
});

test("same-shape primitives share a template but different sizes don't", () => {
  const lengths = [1, 1, 4].map((w) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 1, 1), new THREE.MeshBasicMaterial());
    const b = new BatchBuffers();
    b.append(mesh, resolveBatchStyle(mesh)!);
    return Math.max(...b.positions.subarray(0, b.vertexLength));
  });
  assert.deepEqual(lengths, [0.5, 0.5, 2]);
});

test("re-appending without topology moves vertices and leaves colors and indices alone", () => {
  const mesh = box();
  const style = resolveBatchStyle(mesh)!;
  const b = new BatchBuffers();
  b.append(mesh, style);
  const colors = b.colors.slice(), index = b.index.slice(), x = b.positions[0];
  mesh.position.x = 10;
  mesh.updateWorldMatrix(true, false);
  b.reset();
  b.append(mesh, style, false);
  assert.ok(Math.abs(b.positions[0] - x - 10) < 1e-5);
  assert.deepEqual(b.colors, colors);
  assert.deepEqual(b.index, index);
});

test("static bake skips hidden meshes and bails out on anything unbatchable", () => {
  const root = new THREE.Group();
  const hidden = box();
  hidden.visible = false;
  root.add(box(), hidden);
  root.updateWorldMatrix(true, true);
  assert.equal(bakeStatic(root)!.vertexLength, 24 * 3);

  root.add(box("", new THREE.ShaderMaterial()));
  assert.equal(bakeStatic(root), null);
  assert.equal(bakeStatic(new THREE.Group()), null);
  const withLine = new THREE.Group();
  withLine.add(box(), new THREE.Line());
  assert.equal(bakeStatic(withLine), null);
});
