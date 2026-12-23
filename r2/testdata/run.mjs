// Builds worker/ and runs it in a local Worker with an R2 bucket: `npm ci && npm test`.
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const root = dirname(fileURLToPath(import.meta.url));
const work = await mkdtemp(join(tmpdir(), "blood-r2-"));
let mf;
try {
  // Blood finds a package by its path only inside a workspace, which this repository isn't.
  await writeFile(join(work, "workspace.blood"), 'Workspace { members: ["r2", "worker"] }\n');
  for (const file of ["package.blood", "r2.blood", "r2.c"]) await cp(join(root, "..", file), join(work, "r2", file));
  await cp(join(root, "worker"), join(work, "worker"), { recursive: true });
  const wasm = join(work, "test.wasm");
  const blood = (...args) => execFileSync("blood", args, { cwd: work, stdio: ["ignore", "ignore", "inherit"] });
  blood("pkg", "lock");
  blood("build", "worker", "--target", "wasm32-unknown-unknown", "--emit", "cdylib", "-o", wasm);

  mf = new Miniflare({
    cf: false,
    workers: [{ config: {
      name: "blood-r2-test",
      compatibilityDate: "2026-11-01",
      manifest: {
        mainModule: "worker.mjs",
        modulesRoot: root,
        modules: {
          "worker.mjs": { type: "esm", contents: await readFile(join(root, "worker.mjs"), "utf8") },
          "r2.mjs": { type: "esm", contents: await readFile(join(root, "../r2.mjs"), "utf8") },
          "test.wasm": { type: "wasm", contents: await readFile(wasm) },
        },
      },
      env: { BUCKET: { type: "r2", name: "blood-r2-test" } },
    } }],
  });
  const response = await mf.dispatchFetch("http://localhost/", { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(await response.text());
  for (const [name, wrong] of Object.entries(await response.json())) {
    console.log(wrong ? `FAIL ${name}: ${wrong}` : `ok   ${name}`);
    if (wrong) process.exitCode = 1;
  }
} finally {
  await mf?.dispose();
  await rm(work, { recursive: true, force: true });
}
