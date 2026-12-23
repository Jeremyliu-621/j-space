import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { bakeStatic } from "../src/components/arena-3d/batch/BatchBuffers.ts";
import { decodeBakedScene, encodeBakedScene } from "../src/components/arena-3d/batch/bakedScene.ts";
import { BAKED_FILE, bake } from "../scripts/bake-arena.mjs";

const toArrayBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const corners = (positions: Float32Array, index: ArrayLike<number>) =>
  Array.from(index, (v) => Array.from(positions.subarray(v * 3, v * 3 + 3)));

function sample() {
  const root = new THREE.Group();
  for (const [i, color] of ["#ff0000", "#00ff00", "#ff0000"].entries()) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), new THREE.MeshStandardMaterial({ color }));
    mesh.position.x = i === 2 ? 0 : i; // third box sits exactly on the first
    root.add(mesh);
  }
  root.updateWorldMatrix(true, true);
  return bakeStatic(root)!;
}

test("round trip draws the same triangles, colors and outlines in the same order", () => {
  const b = sample();
  const d = decodeBakedScene(encodeBakedScene(b).buffer);
  const index = b.index.subarray(0, b.indexLength);
  assert.deepEqual(corners(d.positions, d.index), corners(b.positions, index));
  assert.deepEqual(corners(d.colors, d.index), corners(b.colors, index));
  const lineOrder = Array.from({ length: b.lineLength / 3 }, (_, i) => i);
  assert.deepEqual(corners(d.linePositions, d.lineIndex), corners(b.lines, lineOrder));
});

test("welding merges copies but never across colors", () => {
  const d = decodeBakedScene(encodeBakedScene(sample()).buffer);
  assert.equal(d.positions.length / 3, 16); // 8 red (two boxes) + 8 green
});

test("rejects corrupt, truncated and empty files", () => {
  const good = encodeBakedScene(sample());
  const wrongMagic = good.slice();
  wrongMagic[0] ^= 0xff;
  for (const bad of [wrongMagic, good.slice(0, -1), new Uint8Array(0), new TextEncoder().encode("<!DOCTYPE html>".padEnd(64))]) {
    assert.throws(() => decodeBakedScene(toArrayBuffer(bad)), /not a baked scene/);
  }
});

test("arena.bin is up to date with the office components (else: npm run bake)", { timeout: 60_000 }, async () => {
  const committed = decodeBakedScene(toArrayBuffer(gunzipSync(readFileSync(BAKED_FILE))));
  const fresh = decodeBakedScene(toArrayBuffer(await bake()));
  for (const key of ["positions", "colors", "index", "linePositions", "lineIndex"] as const) {
    assert.equal(fresh[key].length, committed[key].length, `${key} changed; run: npm run bake`);
    assert.ok(fresh[key].every((v, i) => Math.abs(v - committed[key][i]) < 1e-5), `${key} changed; run: npm run bake`);
  }
});
