// Host imports for WebAssembly, which r2.mjs provides. Elsewhere there is no binding to call.
#include <stddef.h>
#include <stdint.h>

#ifdef __wasm__
__attribute__((import_module("objstore_r2"), import_name("call")))
uint32_t host_call(const uint8_t *request, size_t length, const uint8_t *data, size_t size);
__attribute__((import_module("objstore_r2"), import_name("take")))
void host_take(uint8_t *out, size_t size);
#else
#include <stdlib.h>
static uint32_t host_call(const uint8_t *request, size_t length, const uint8_t *data, size_t size) { abort(); }
static void host_take(uint8_t *out, size_t size) { abort(); }
#endif

uint32_t objstore_r2_call(const uint8_t *request, size_t length, const uint8_t *data, size_t size) {
    return host_call(request, length, data, size);
}

void objstore_r2_take(uint8_t *out, size_t size) { host_take(out, size); }
