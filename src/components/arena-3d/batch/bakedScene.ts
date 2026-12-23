import type { BatchBuffers } from "./BatchBuffers.ts";

/** A fully merged static scene, ready to upload to the GPU. */
export interface BakedScene {
  positions: Float32Array;
  colors: Float32Array;
  index: Uint32Array;
  linePositions: Float32Array;
  lineIndex: Uint32Array;
}

const MAGIC = 0x32425741; // "AWB2"
const HEADER_WORDS = 6;

/**
 * Collapse identical vertices. Flat unlit color needs no per-face normals, so
 * most of a box's 24 vertices are copies; this is lossless and shrinks the
 * file by more than half.
 */
function weld(positions: Float32Array, tag: (vertex: number) => number) {
  const seen = new Map<string, number>();
  const kept: number[] = [];
  const remap = new Uint32Array(positions.length / 3);
  for (let i = 0; i < remap.length; i++) {
    const key = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]},${tag(i)}`;
    let slot = seen.get(key);
    if (slot === undefined) {
      slot = kept.length;
      seen.set(key, slot);
      kept.push(i);
    }
    remap[i] = slot;
  }
  const out = new Float32Array(kept.length * 3);
  kept.forEach((from, to) => out.set(positions.subarray(from * 3, from * 3 + 3), to * 3));
  return { positions: out, remap, kept };
}

/**
 * Layout (little-endian): magic, vertex count, index count, outline point
 * count, outline index count, palette size; then positions, outline points,
 * both index lists, the palette, and one palette byte per vertex.
 */
export function encodeBakedScene(b: BatchBuffers): Uint8Array<ArrayBuffer> {
  const palette = new Map<string, number>();
  const paletteValues: number[] = [];
  const colorOf = new Uint8Array(b.vertexLength / 3);
  for (let i = 0; i < colorOf.length; i++) {
    const rgb = b.colors.subarray(i * 3, i * 3 + 3);
    const key = rgb.join();
    let slot = palette.get(key);
    if (slot === undefined) {
      slot = palette.size;
      if (slot > 255) throw new Error("baked scene has more than 256 colors");
      palette.set(key, slot);
      paletteValues.push(...rgb);
    }
    colorOf[i] = slot;
  }

  const fill = weld(b.positions.slice(0, b.vertexLength), (i) => colorOf[i]);
  const lines = weld(b.lines.slice(0, b.lineLength), () => 0);
  const parts = [
    new Uint32Array([MAGIC, fill.kept.length, b.indexLength, lines.kept.length, lines.remap.length, palette.size]),
    fill.positions,
    lines.positions,
    b.index.slice(0, b.indexLength).map((v) => fill.remap[v]),
    lines.remap,
    new Float32Array(paletteValues),
    Uint8Array.from(fill.kept, (v) => colorOf[v]),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), offset);
    offset += p.byteLength;
  }
  return out;
}

export function decodeBakedScene(buffer: ArrayBuffer): BakedScene {
  const fail = () => new Error("not a baked scene file");
  if (buffer.byteLength < HEADER_WORDS * 4) throw fail();
  const [magic, vertices, indices, linePoints, lineIndices, paletteSize] = new Uint32Array(buffer, 0, HEADER_WORDS);
  const words = HEADER_WORDS + (vertices + linePoints + paletteSize) * 3 + indices + lineIndices;
  if (magic !== MAGIC || buffer.byteLength !== words * 4 + vertices) throw fail();

  let offset = HEADER_WORDS * 4;
  const take = <T,>(type: new (b: ArrayBuffer, o: number, n: number) => T, count: number) => {
    const a = new type(buffer, offset, count);
    offset += count * 4;
    return a;
  };
  const positions = take(Float32Array, vertices * 3);
  const linePositions = take(Float32Array, linePoints * 3);
  const index = take(Uint32Array, indices);
  const lineIndex = take(Uint32Array, lineIndices);
  const palette = take(Float32Array, paletteSize * 3);
  const colorIndex = new Uint8Array(buffer, offset, vertices);
  const colors = new Float32Array(vertices * 3);
  for (let i = 0; i < vertices; i++) {
    colors.set(palette.subarray(colorIndex[i] * 3, colorIndex[i] * 3 + 3), i * 3);
  }
  return { positions, colors, index, linePositions, lineIndex };
}
