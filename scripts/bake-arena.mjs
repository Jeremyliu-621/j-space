// Prebuilds the landing page's office: `npm run bake`. Run it after changing
// furniture, layout, colors or the B&W style; `npm test` fails if you forget.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BAKED_FILE = path.join(root, "src/components/arena-3d/landing/arena.bin");

export async function bake() {
  // The furniture loader fetches site-absolute URLs; serve them from public/.
  const realFetch = globalThis.fetch;
  const RealRequest = globalThis.Request;
  globalThis.Request = class extends RealRequest {
    constructor(input, init) {
      super(typeof input === "string" && input.startsWith("/") ? `http://public${input}` : input, init);
    }
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.hostname !== "public") return realFetch(input, init);
    return new Response(await readFile(path.join(root, "public", decodeURIComponent(url.pathname))));
  };
  globalThis.ProgressEvent ??= class extends Event {};
  globalThis.self ??= globalThis;

  // Bundled rather than imported directly so everything shares one copy of
  // three; in Node the React packages would otherwise load a second one, and
  // instanceof checks between the two fail.
  const outDir = await mkdtemp(path.join(root, "node_modules/.bake-"));
  try {
    await build({
      root,
      configFile: false,
      publicDir: false,
      logLevel: "error",
      define: { "process.env.NODE_ENV": '"production"' },
      esbuild: { jsx: "automatic" },
      ssr: { noExternal: true },
      build: { ssr: "scripts/bakeArenaScene.tsx", outDir, rollupOptions: { output: { entryFileNames: "bake.mjs" } } },
    });
    const { bakeArena } = await import(pathToFileURL(path.join(outDir, "bake.mjs")).href);
    return await bakeArena();
  } finally {
    await rm(outDir, { recursive: true, force: true });
    globalThis.fetch = realFetch;
    globalThis.Request = RealRequest;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Compressed here because hosts don't compress unknown file types.
  const bytes = gzipSync(await bake(), { level: 9 });
  await writeFile(BAKED_FILE, bytes);
  console.log(`${path.relative(root, BAKED_FILE)}: ${(bytes.length / 1024).toFixed(0)} KB`);
  process.exit(0);
}
