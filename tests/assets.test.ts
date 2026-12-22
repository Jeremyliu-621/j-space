import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { projects } from "../src/lib/content.ts";

// Referenced by the Win98 window code but never in the repo's public/ on main;
// the browser falls back to its native cursors. Delete entries as they're fixed.
const KNOWN_MISSING = ["move", "ns-resize", "ew-resize", "nesw-resize", "nwse-resize"].map((n) => `/cursors/${n}.svg`);

const read = (f: string) => readFileSync(f, "utf8");
const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => read(`src/${f}`))
  .join("\n");

test("every absolute asset path in the source exists in public/", () => {
  const paths = [...sources.matchAll(/["'](\/(?:projects|me|art|sports|cursors|office-assets)\/[^"'$]+\.\w+)["']/g)].map((m) => m[1]);
  assert.ok(paths.length > 10);
  assert.deepEqual([...new Set(paths)].filter((p) => !existsSync(`public${p}`)).sort(), [...KNOWN_MISSING].sort());
});

test("every image listed for the browser tabs exists", () => {
  const list = (file: string) => [...read(file).matchAll(/file: "([^"]+)"/g)].map((m) => m[1]);
  const files = [...list("src/components/PseudoBrowser/index.tsx"), ...list("src/components/PseudoBrowser/tabs/ArtTab.tsx")];
  assert.ok(files.length > 20);
  const missing = files.filter((f) => !["me", "art", "sports"].some((dir) => existsSync(`public/${dir}/${f}`)));
  assert.deepEqual(missing, []);
});

test("every project image resolves to a file", () => {
  const assets = readdirSync("src/assets").map((f) => f.toLowerCase());
  const mapped = sources.match(/const PROJECT_IMAGE_SRC[^}]+}/)?.[0] ?? "";
  const missing = projects
    .map((p) => p.image)
    .filter((slug): slug is string => !!slug)
    .filter((slug) => !mapped.includes(slug) && !assets.some((a) => a.includes(slug.toLowerCase())));
  assert.deepEqual(missing, []);
});

test("preloaded furniture is exactly the furniture the arenas load", () => {
  const preloaded = read("src/main.tsx").match(/GLB_FILES = \[([^\]]+)\]/)![1].match(/\w+/g)!;
  const used = [...read("src/components/arena-3d/objects/FurnitureModel.tsx").matchAll(/furniture\/(\w+)\.glb/g)].map((m) => m[1]);
  assert.deepEqual(new Set(preloaded), new Set(used));
});
