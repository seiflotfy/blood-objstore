// Runs a Blood WebAssembly module with a Worker's R2 bucket binding.
// Copyright 2026 Axiom, Inc. MIT license: https://github.com/seiflotfy/blood-objstore/blob/main/r2/LICENSE

const decoder = new TextDecoder();
const encoder = new TextEncoder();

const BLANK = { error: "", code: 0, missing: false, unchanged: false, etag: "", objects: [], prefixes: [], truncated: false, cursor: "" };

/**
 * Instantiates `module`, whose `r2.Bucket` then uses `bucket`, such as `env.BUCKET`.
 *
 * `call(name, ...args)` runs an exported Blood function and returns a promise of its result.
 */
export async function instantiate(module, bucket, imports = {}) {
  let instance;
  let parts = [];
  const bytes = (at, size) => new Uint8Array(instance.exports.memory.buffer, at >>> 0, size >>> 0);
  instance = await WebAssembly.instantiate(module, {
    ...imports,
    objstore_r2: {
      // Pauses the Blood code until R2 answers. Returns how long the answer is, for `take`.
      call: new WebAssembly.Suspending(async (request, length, data, size) => {
        let answer, body;
        try {
          [answer, body] = await run(bucket, JSON.parse(decoder.decode(bytes(request, length))), bytes(data, size).slice());
        } catch (error) {
          answer = { error: String(error), code: Number.isInteger(error?.code) ? error.code : 0 };
        }
        const head = encoder.encode(JSON.stringify({ ...BLANK, ...answer, size: body?.length ?? 0 }));
        parts = [head, body];
        return head.length;
      }),
      // Copies out the answer, then its body.
      take: (out, size) => bytes(out, size).set(parts.shift()),
    },
  });
  instance.exports.__wasm_call_ctors?.();
  // A paused call keeps its stack in the module's memory, where a second one would overwrite it.
  let last = Promise.resolve();
  const call = (name, ...args) => {
    const run = WebAssembly.promising(instance.exports[name]);
    return (last = last.catch(() => {}).then(() => run(...args)));
  };
  return { exports: instance.exports, call };
}

async function run(bucket, { method, key, keys, offset, length, options }, data) {
  switch (method) {
    case "put":
      return [{ missing: (await bucket.put(key, data, options)) === null }];
    case "delete":
      await bucket.delete(keys);
      return [{}];
    case "list": {
      const page = await bucket.list(options);
      const objects = page.objects.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded?.getTime() ?? 0 }));
      return [{ objects, prefixes: page.delimitedPrefixes, truncated: page.truncated, cursor: page.cursor ?? "" }];
    }
    case "get": {
      if (length) options.range = new Headers({ Range: `bytes=${offset}-${offset + length - 1}` });
      const object = await bucket.get(key, options);
      if (object === null) return [{ missing: true }];
      if (object.body === undefined) return [{ etag: object.etag, unchanged: true }];
      // R2 may ignore a range it can't satisfy or shorten one at the end. Check before reading a whole object.
      if (length && (object.range?.offset !== offset || object.range?.length !== length)) {
        await object.body.cancel().catch(() => {});
        return [{}];
      }
      return [{ etag: object.etag }, new Uint8Array(await object.arrayBuffer())];
    }
  }
}
