// Input checks and a per-thread LRU of formatters, shared by icu.c and android.c.
// The including file defines Handles and release().
#ifndef GT_BLOOD_BRIDGE_H
#define GT_BLOOD_BRIDGE_H

#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#if !defined(_WIN32)
#include <pthread.h>
#endif

#define LENGTH(a) (sizeof(a) / sizeof((a)[0]))

static int ascii(char *buf, size_t capacity, const uint8_t *src, size_t len) {
    if (len >= capacity) return 0;
    for (size_t i = 0; i < len; ++i) {
        if (!src[i] || src[i] > 127) return 0;
        buf[i] = (char)src[i];
    }
    buf[len] = 0;
    return 1;
}

static int currency_code(char *buf, const uint8_t *code, size_t len) {
    if (len != 3) return 0;
    for (size_t i = 0; i < 3; ++i) {
        uint8_t c = code[i];
        if (c >= 'a' && c <= 'z') c -= 'a' - 'A';
        if (c < 'A' || c > 'Z') return 0;
        buf[i] = (char)c;
    }
    return 1;
}

// ICU can round even a formatted integer above 2^53. CLDR rules for large
// integers depend on decimal suffixes, so keep 15 digits plus a high digit
// in the exact double range. The int64 display path keeps every digit.
static int64_t plural_operand(int64_t integer) {
    const int64_t suffix = 1000000000000000LL;
    if (integer > 9007199254740992LL) return suffix + integer % suffix;
    if (integer < -9007199254740992LL) return -suffix + integer % suffix;
    return integer;
}

// Mutable formatters and result buffers belong to one thread.
// The 16-entry LRU is keyed only by formatting configuration.
enum { CACHE_LIMIT = 16, LOCALE_CAP = 512, STYLE_CAP = 256, ZONE_CAP = 128 };

typedef struct {
    enum { KIND_NUMBER, KIND_DATE, KIND_TIME, KIND_DATETIME, KIND_RELATIVE } kind;
    char locale[LOCALE_CAP], style[STYLE_CAP], detail[ZONE_CAP];
} Key;

typedef struct {
    Key key;
    Handles handles;
} Entry;

typedef struct {
    Entry entries[CACHE_LIMIT];
    Entry *recent[CACHE_LIMIT];
    size_t count;
} Cache;

static void destroy_cache(void *ptr) {
    Cache *c = ptr;
    for (size_t i = 0; i < c->count; ++i) release(&c->entries[i].handles);
    free(c);
}

static int cache_ready;

#if defined(_WIN32)
static DWORD cache_key;
static INIT_ONCE cache_once = INIT_ONCE_STATIC_INIT;

static void NTAPI destroy_fiber_cache(void *ptr) {
    if (ptr) destroy_cache(ptr);
}

static int create_key(void) {
    cache_key = FlsAlloc(destroy_fiber_cache);
    return cache_key != FLS_OUT_OF_INDEXES;
}
static void delete_key(void) { FlsFree(cache_key); }
static void *get_cache(void) { return FlsGetValue(cache_key); }
static int set_cache(void *ptr) { return FlsSetValue(cache_key, ptr) != 0; }
#else
static pthread_key_t cache_key;
static pthread_once_t cache_once = PTHREAD_ONCE_INIT;

static int create_key(void) { return !pthread_key_create(&cache_key, destroy_cache); }
#if !defined(__ANDROID__)
static void delete_key(void) { pthread_key_delete(cache_key); }
#endif
static void *get_cache(void) { return pthread_getspecific(cache_key); }
static int set_cache(void *ptr) { return !pthread_setspecific(cache_key, ptr); }
#endif

#if !defined(__ANDROID__)
// Returning from main bypasses the thread-exit destructors.
static void destroy_current_cache(void) {
    Cache *c = get_cache();
    if (c && set_cache(NULL)) destroy_cache(c);
}
#endif

static void init_cache(void) {
    if (!create_key()) return;
#if !defined(__ANDROID__)
    if (atexit(destroy_current_cache)) {
        delete_key();
        return;
    }
#endif
    cache_ready = 1;
}

#if defined(_WIN32)
static BOOL CALLBACK init_cache_once(PINIT_ONCE once, void *arg, void **out) {
    (void)once, (void)arg, (void)out;
    init_cache();
    return TRUE;
}
static int run_once(void) { return InitOnceExecuteOnce(&cache_once, init_cache_once, NULL, NULL) != 0; }
#else
static int run_once(void) { return !pthread_once(&cache_once, init_cache); }
#endif

static Cache *thread_cache(void) {
    if (!run_once() || !cache_ready) return NULL;
    Cache *c = get_cache();
    if (c) return c;
    c = calloc(1, sizeof(*c));
    if (c && !set_cache(c)) {
        free(c);
        return NULL;
    }
    return c;
}

static void promote(Cache *c, Entry *e, size_t index) {
    if (index) memmove(c->recent + 1, c->recent, index * sizeof(*c->recent));
    c->recent[0] = e;
}

static Handles *find(Cache *c, const Key *k) {
    if (!c) return NULL;
    for (size_t i = 0; i < c->count; ++i) {
        Entry *e = c->recent[i];
        if (e->key.kind != k->kind || strcmp(e->key.locale, k->locale)
            || strcmp(e->key.style, k->style) || strcmp(e->key.detail, k->detail)) continue;
        if (i) promote(c, e, i);
        return &e->handles;
    }
    return NULL;
}

// Only publish fully initialized handles. If thread-local storage failed, the
// caller still owns its temporary handles and releases them after this call.
static Handles *remember(Cache *c, const Key *k, Handles *local) {
    if (!c) return local;
    Entry *e;
    if (c->count < CACHE_LIMIT) {
        e = &c->entries[c->count++];
    } else {
        e = c->recent[CACHE_LIMIT - 1];
        release(&e->handles);
    }
    e->key = *k;
    e->handles = *local;
    promote(c, e, c->count - 1);
    return &e->handles;
}

#endif
