// Runs the exports of worker/worker.blood. Ported from https://github.com/axiomhq/objstore at 375518b.
import { instantiate } from "./r2.mjs";
import module from "./test.wasm";

const rejection = async (key) => {
  const [code, shape] = key.split("/");
  const error = new Error(shape === "code" ? "R2 rejection" : `R2 rejection (${code})`);
  if (shape === "code") error.code = Number(code);
  throw error;
};

/** The real binding, with the methods in `changed` instead of its own. */
const but = (bucket, changed) => ({
  get: (...args) => bucket.get(...args),
  put: (...args) => bucket.put(...args),
  list: (...args) => bucket.list(...args),
  delete: (...args) => bucket.delete(...args),
  ...changed,
});

const bindings = {
  "conformance": (b) => b,
  "write outcome unknown": (b) => but(b, {
    async put(key, data, options) {
      const object = await b.put(key, data, options);
      if (options.onlyIf) throw new Error("lost reply after commit");
      return object;
    },
  }),
  "binding exception": (b) => but(b, { get() { throw new Error("binding exception"); } }),
  "binding rejection": () => ({
    get: rejection, put: rejection, list: ({ prefix }) => rejection(prefix), delete: ([key]) => rejection(key),
  }),
  "exact range": (b) => b,
  "list prefixes after": (b) => b,
  "delete many batches": (b) => b,
  "delete many lost reply": (b) => but(b, {
    async delete(keys) {
      await b.delete(keys);
      throw new Error("lost delete reply");
    },
  }),
  "unsupported operations": (b) => b,
  "round trips": (b) => b,
};

async function run(name, bucket) {
  const { exports, call } = await instantiate(module, bucket);
  const text = new TextEncoder().encode(name);
  const at = exports.blood_alloc(4096, 16) >>> 0;
  new Uint8Array(exports.memory.buffer, at, text.length).set(text);
  const size = await call("test_run", at, text.length, at + 1024, 3072);
  return new TextDecoder().decode(new Uint8Array(exports.memory.buffer, at + 1024, size));
}

/** Two calls at once on one instance must not disturb each other. */
async function overlap(bucket) {
  const { exports, call } = await instantiate(module, bucket);
  const text = new TextEncoder().encode("round trips");
  const at = exports.blood_alloc(4096, 16) >>> 0;
  new Uint8Array(exports.memory.buffer, at, text.length).set(text);
  const sizes = await Promise.all([1, 2, 3].map(() => call("test_run", at, text.length, at + 1024, 3072)));
  return sizes.some((n) => n !== 0) ? "a call failed" : "";
}

export default {
  async fetch(request, env) {
    const results = {};
    for (const [name, wrap] of Object.entries(bindings)) {
      results[name] = await run(name, wrap(env.BUCKET)).catch(String);
    }
    results["overlapping calls"] = await overlap(env.BUCKET).catch(String);
    return Response.json(results);
  },
};
