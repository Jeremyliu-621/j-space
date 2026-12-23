import { decodeBakedScene, type BakedScene } from "../batch/bakedScene";
import url from "./arena.bin?url";

let pending: Promise<BakedScene> | undefined;

/** The prebuilt office (see scripts/bake-arena.mjs). Fetched once, kept for remounts. */
export function loadBakedArena(): Promise<BakedScene> {
  pending ??= fetch(url).then(async (res) => {
    if (!res.ok || !res.body) throw new Error(`arena.bin: HTTP ${res.status}`);
    const raw = res.body.pipeThrough(new DecompressionStream("gzip"));
    return decodeBakedScene(await new Response(raw).arrayBuffer());
  });
  return pending;
}
