// WebAssembly has no ICU. The JavaScript host formats with Intl, see host/intl.mjs.
#if defined(__wasm__)

// Freestanding WebAssembly builds have no system headers.
typedef __UINT8_TYPE__ uint8_t;
typedef __INT64_TYPE__ int64_t;
typedef __UINT64_TYPE__ uint64_t;
typedef __SIZE_TYPE__ size_t;

#define HOST(name) __attribute__((import_module("gt"), import_name(name))) extern uint64_t

HOST("system_locale") host_system_locale(uint8_t *, size_t);
HOST("number") host_number(const uint8_t *, size_t, int64_t, double, const uint8_t *, size_t,
                           const uint8_t *, size_t, uint8_t *, size_t);
HOST("integer") host_integer(const uint8_t *, size_t, int64_t, const uint8_t *, size_t, uint8_t *, size_t);
HOST("datetime") host_datetime(const uint8_t *, size_t, int64_t, const uint8_t *, size_t,
                               const uint8_t *, size_t, const uint8_t *, size_t, uint8_t *, size_t);
HOST("relative") host_relative(const uint8_t *, size_t, double, const uint8_t *, size_t, uint8_t *, size_t);

uint64_t gt_icu_system_locale(uint8_t *out, size_t cap) { return host_system_locale(out, cap); }

uint64_t gt_icu_number(const uint8_t *tag, size_t tag_len, int64_t integer, double value,
                       const uint8_t *mode, size_t mode_len, const uint8_t *code, size_t code_len,
                       uint8_t *out, size_t cap) {
    return host_number(tag, tag_len, integer, value, mode, mode_len, code, code_len, out, cap);
}

uint64_t gt_icu_integer(const uint8_t *tag, size_t tag_len, int64_t value,
                        const uint8_t *mode, size_t mode_len, uint8_t *out, size_t cap) {
    return host_integer(tag, tag_len, value, mode, mode_len, out, cap);
}

uint64_t gt_icu_datetime(const uint8_t *tag, size_t tag_len, int64_t unix_ms,
                         const uint8_t *kind, size_t kind_len, const uint8_t *mode, size_t mode_len,
                         const uint8_t *zone, size_t zone_len, uint8_t *out, size_t cap) {
    return host_datetime(tag, tag_len, unix_ms, kind, kind_len, mode, mode_len, zone, zone_len, out, cap);
}

uint64_t gt_icu_relative(const uint8_t *tag, size_t tag_len, double value,
                         const uint8_t *unit, size_t unit_len, uint8_t *out, size_t cap) {
    return host_relative(tag, tag_len, value, unit, unit_len, out, cap);
}

void gt_android_set_vm(uint64_t vm) { (void)vm; }

#endif
