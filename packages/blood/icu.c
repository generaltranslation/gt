#include <pthread.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <unicode/ustring.h>

#if defined(__APPLE__) && !__has_include(<unicode/unumberformatter.h>)
// macOS provides ICU's stable C symbols in libicucore but ships only the common headers.
typedef struct UNumberFormatter UNumberFormatter;
typedef struct UFormattedNumber UFormattedNumber;
typedef struct UPluralRules UPluralRules;
typedef void *UDateFormat;
typedef void *UDateTimePatternGenerator;
enum { UDAT_PATTERN = -2, UDAT_NONE = -1, UDAT_FULL, UDAT_LONG, UDAT_MEDIUM, UDAT_SHORT };
enum { UPLURAL_TYPE_CARDINAL, UPLURAL_TYPE_ORDINAL };
extern UNumberFormatter *unumf_openForSkeletonAndLocale(const UChar *, int32_t, const char *, UErrorCode *);
extern UFormattedNumber *unumf_openResult(UErrorCode *);
extern void unumf_formatInt(const UNumberFormatter *, int64_t, UFormattedNumber *, UErrorCode *);
extern void unumf_formatDouble(const UNumberFormatter *, double, UFormattedNumber *, UErrorCode *);
extern int32_t unumf_resultToString(const UFormattedNumber *, UChar *, int32_t, UErrorCode *);
extern void unumf_close(UNumberFormatter *);
extern void unumf_closeResult(UFormattedNumber *);
extern int32_t ucurr_forLocale(const char *, UChar *, int32_t, UErrorCode *);
extern UPluralRules *uplrules_openForType(const char *, int32_t, UErrorCode *);
extern const char *uloc_getDefault(void);
extern int32_t uloc_toLanguageTag(const char *, char *, int32_t, UBool, UErrorCode *);
extern int32_t ucal_getDefaultTimeZone(UChar *, int32_t, UErrorCode *);
extern int32_t uplrules_select(const UPluralRules *, double, UChar *, int32_t, UErrorCode *);
extern int32_t uplrules_selectFormatted(const UPluralRules *, const UFormattedNumber *, UChar *, int32_t, UErrorCode *);
extern void uplrules_close(UPluralRules *);
extern UDateFormat *udat_open(int32_t, int32_t, const char *, const UChar *, int32_t, const UChar *, int32_t, UErrorCode *);
extern int32_t udat_format(const UDateFormat *, UDate, UChar *, int32_t, void *, UErrorCode *);
extern void udat_close(UDateFormat *);
extern UDateTimePatternGenerator *udatpg_open(const char *, UErrorCode *);
extern int32_t udatpg_getBestPattern(UDateTimePatternGenerator *, const UChar *, int32_t, UChar *, int32_t, UErrorCode *);
extern void udatpg_close(UDateTimePatternGenerator *);
extern int32_t ucal_getCanonicalTimeZoneID(const UChar *, int32_t, UChar *, int32_t, UBool *, UErrorCode *);
typedef struct URelativeDateTimeFormatter URelativeDateTimeFormatter;
enum { UDAT_STYLE_LONG = 0, UDISPCTX_CAPITALIZATION_NONE = 1 << 8 };
enum {
    UDAT_REL_UNIT_YEAR, UDAT_REL_UNIT_QUARTER, UDAT_REL_UNIT_MONTH, UDAT_REL_UNIT_WEEK,
    UDAT_REL_UNIT_DAY, UDAT_REL_UNIT_HOUR, UDAT_REL_UNIT_MINUTE, UDAT_REL_UNIT_SECOND
};
extern URelativeDateTimeFormatter *ureldatefmt_open(const char *, void *, int32_t, int32_t, UErrorCode *);
extern int32_t ureldatefmt_format(const URelativeDateTimeFormatter *, double, int32_t, UChar *, int32_t, UErrorCode *);
extern void ureldatefmt_close(URelativeDateTimeFormatter *);
#else
#include <unicode/uloc.h>
#include <unicode/ureldatefmt.h>
#include <unicode/ucal.h>
#include <unicode/ucurr.h>
#include <unicode/udat.h>
#include <unicode/udatpg.h>
#include <unicode/unumberformatter.h>
#include <unicode/upluralrules.h>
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

static uint64_t utf8(uint8_t *out, size_t cap, const UChar *text, int32_t len, UErrorCode status) {
    if (U_FAILURE(status) || len < 1 || cap > INT32_MAX) return 0;
    int32_t n = 0;
    u_strToUTF8((char *)out, (int32_t)cap, &n, text, len, &status);
    return U_SUCCESS(status) ? (uint64_t)n : 0;
}


// Mutable ICU handles and result buffers belong to one thread.
// The 16-entry LRU is keyed only by formatting configuration.
enum { CACHE_LIMIT = 16, LOCALE_CAP = 512, STYLE_CAP = 256, ZONE_CAP = 128 };

typedef struct {
    UNumberFormatter *number;
    UFormattedNumber *result;
    UPluralRules *rules;
    UDateFormat *date;
    URelativeDateTimeFormatter *relative;
} Handles;

typedef struct {
    enum { NUMBER, DATE, TIME, DATETIME, RELATIVE } kind;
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

static void release(Handles *h) {
    if (h->result) unumf_closeResult(h->result);
    if (h->number) unumf_close(h->number);
    if (h->rules) uplrules_close(h->rules);
    if (h->date) udat_close(h->date);
    if (h->relative) ureldatefmt_close(h->relative);
}

static pthread_key_t cache_key;
static pthread_once_t cache_once = PTHREAD_ONCE_INIT;
static int cache_ready;

static void destroy_cache(void *ptr) {
    Cache *c = ptr;
    for (size_t i = 0; i < c->count; ++i) release(&c->entries[i].handles);
    free(c);
}

// Returning from main bypasses pthread's thread-exit destructors.
static void destroy_current_cache(void) {
    Cache *c = pthread_getspecific(cache_key);
    if (c && !pthread_setspecific(cache_key, NULL)) destroy_cache(c);
}

static void init_cache(void) {
    if (pthread_key_create(&cache_key, destroy_cache)) return;
    if (atexit(destroy_current_cache)) {
        pthread_key_delete(cache_key);
        return;
    }
    cache_ready = 1;
}

static Cache *thread_cache(void) {
    if (pthread_once(&cache_once, init_cache) || !cache_ready) return NULL;
    Cache *c = pthread_getspecific(cache_key);
    if (c) return c;
    c = calloc(1, sizeof(*c));
    if (c && pthread_setspecific(cache_key, c)) {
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

uint64_t gt_icu_system_locale(uint8_t *out, size_t cap) {
    if (!cap || cap > INT32_MAX) return 0;
    UErrorCode status = U_ZERO_ERROR;
    int32_t len = uloc_toLanguageTag(uloc_getDefault(), (char *)out, (int32_t)cap, 0, &status);
    return U_SUCCESS(status) && len > 0 ? (uint64_t)len : 0;
}

static int copy_locale(Key *k, const uint8_t *tag, size_t len) {
    if (!len) {
        const char *id = uloc_getDefault();
        if (!id) return 0;
        tag = (const uint8_t *)id;
        len = strlen(id);
    }
    return ascii(k->locale, sizeof k->locale, tag, len);
}

static int open_number(Handles *h, const Key *k) {
    const char *options = ".### rounding-mode-half-up";
    if (k->style[0] == ':' && k->style[1] == ':') {
        options = k->style + 2;
        if (!*options) return 0;
    } else if (!strcmp(k->style, "integer")) {
        options = "precision-integer rounding-mode-half-up";
    } else if (!strcmp(k->style, "percent")) {
        options = "percent scale/100 precision-integer rounding-mode-half-up";
    } else if (!strcmp(k->style, "currency")) {
        options = "rounding-mode-half-up currency/";
    }
    UChar skeleton[STYLE_CAP];
    int32_t size = (int32_t)strlen(options);
    u_uastrncpy(skeleton, options, size);
    UErrorCode status = U_ZERO_ERROR;
    if (!strcmp(k->style, "currency")) {
        if (*k->detail) u_uastrncpy(skeleton + size, k->detail, 3);
        else if (ucurr_forLocale(k->locale, skeleton + size, 4, &status) != 3 || U_FAILURE(status)) return 0;
        size += 3;
    }
    UNumberFormatter *number = unumf_openForSkeletonAndLocale(skeleton, size, k->locale, &status);
    UFormattedNumber *result = unumf_openResult(&status);
    if (U_FAILURE(status) || !number || !result) {
        if (number) unumf_close(number);
        if (result) unumf_closeResult(result);
        return 0;
    }
    h->number = number;
    h->result = result;
    return 1;
}

// The cached formatter accepts either integer or floating-point input.
// Keep the input type separate from the style, including for custom skeletons.
static uint64_t format_number(const uint8_t *tag, size_t tag_len, int64_t integer, double value,
                              const uint8_t *mode, size_t mode_len, const uint8_t *code, size_t code_len,
                              uint8_t *out, size_t cap, int use_integer) {
    Key k = {.kind = NUMBER};
    if (!copy_locale(&k, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)) return 0;
    if (!strcmp(k.style, "currency") && code_len) {
        if (code_len != 3) return 0;
        for (size_t i = 0; i < 3; ++i) {
            uint8_t c = code[i];
            if (c >= 'a' && c <= 'z') c -= 'a' - 'A';
            if (c < 'A' || c > 'Z') return 0;
            k.detail[i] = (char)c;
        }
    }

    UErrorCode status = U_ZERO_ERROR;
    int ordinal = !strcmp(k.style, "ordinal");
    int fractional = !strcmp(k.style, "fractional");
    int plural = ordinal || fractional || !strcmp(k.style, "cardinal");
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) {
        if (plural) {
            local.rules = uplrules_openForType(k.locale, ordinal ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL, &status);
            if (!local.rules || U_FAILURE(status)) { release(&local); return 0; }
        }
        if ((!plural || fractional) && !open_number(&local, &k)) {
            release(&local);
            return 0;
        }
        h = remember(cache, &k, &local);
    }

    UChar text[1024];
    int32_t n = 0;
    if (plural && !fractional) {
        // ICU can round even a formatted integer above 2^53. CLDR rules for large
        // integers depend on decimal suffixes, so keep 15 digits plus a high digit
        // in the exact double range. The int64 display path keeps every digit.
        const int64_t suffix = 1000000000000000LL;
        if (integer > 9007199254740992LL) integer = suffix + integer % suffix;
        else if (integer < -9007199254740992LL) integer = -suffix + integer % suffix;
        n = uplrules_select(h->rules, (double)integer, text, LENGTH(text), &status);
    } else {
        if (use_integer) unumf_formatInt(h->number, integer, h->result, &status);
        else unumf_formatDouble(h->number, value, h->result, &status);
        if (fractional) n = uplrules_selectFormatted(h->rules, h->result, text, LENGTH(text), &status);
        else n = unumf_resultToString(h->result, text, LENGTH(text), &status);
    }
    if (h == &local) release(h);
    return utf8(out, cap, text, n, status);
}

uint64_t gt_icu_number(const uint8_t *tag, size_t tag_len, int64_t integer, double value,
                       const uint8_t *mode, size_t mode_len, const uint8_t *code, size_t code_len,
                       uint8_t *out, size_t cap) {
    return format_number(tag, tag_len, integer, value, mode, mode_len, code, code_len, out, cap, 0);
}

uint64_t gt_icu_integer(const uint8_t *tag, size_t tag_len, int64_t value,
                        const uint8_t *mode, size_t mode_len, uint8_t *out, size_t cap) {
    return format_number(tag, tag_len, value, 0, mode, mode_len, NULL, 0, out, cap, 1);
}

static UDateFormat *open_date(const Key *k) {
    UErrorCode status = U_ZERO_ERROR;
    UChar tz[ZONE_CAP], canonical[ZONE_CAP];
    int32_t zone_len = (int32_t)strlen(k->detail);
    u_uastrncpy(tz, k->detail, zone_len);
    // ICU silently uses GMT for unknown zones unless the ID is checked first.
    ucal_getCanonicalTimeZoneID(tz, zone_len, canonical, LENGTH(canonical), NULL, &status);
    if (U_FAILURE(status)) return NULL;

    int length = UDAT_MEDIUM;
    if (!strcmp(k->style, "short")) length = UDAT_SHORT;
    if (!strcmp(k->style, "long")) length = UDAT_LONG;
    if (!strcmp(k->style, "full")) length = UDAT_FULL;
    int date_style = k->kind == TIME ? UDAT_NONE : length;
    int time_style = k->kind == DATE ? UDAT_NONE : length;
    UChar pattern[512];
    int32_t pattern_len = 0;
    if (k->style[0] == ':' && k->style[1] == ':') {
        UChar skeleton[STYLE_CAP];
        int32_t size = (int32_t)strlen(k->style + 2);
        if (!size) return NULL;
        u_uastrncpy(skeleton, k->style + 2, size);
        UDateTimePatternGenerator *generator = udatpg_open(k->locale, &status);
        if (!generator) return NULL;
        pattern_len = udatpg_getBestPattern(generator, skeleton, size, pattern, LENGTH(pattern), &status);
        udatpg_close(generator);
        if (U_FAILURE(status) || !pattern_len) return NULL;
        date_style = time_style = UDAT_PATTERN;
    }
    UDateFormat *fmt = udat_open(time_style, date_style, k->locale, tz, zone_len,
                                 pattern_len ? pattern : NULL, pattern_len, &status);
    if (fmt && U_FAILURE(status)) { udat_close(fmt); return NULL; }
    return fmt;
}

uint64_t gt_icu_datetime(const uint8_t *tag, size_t tag_len, int64_t unix_ms,
                         const uint8_t *kind, size_t kind_len, const uint8_t *mode, size_t mode_len,
                         const uint8_t *zone, size_t zone_len, uint8_t *out, size_t cap) {
    Key k = {.kind = DATETIME};
    char part[16];
    if (!copy_locale(&k, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)
        || !ascii(part, sizeof part, kind, kind_len) || !ascii(k.detail, sizeof k.detail, zone, zone_len)) return 0;
    if (!strcmp(part, "time")) k.kind = TIME;
    if (!strcmp(part, "date")) k.kind = DATE;
    UErrorCode status = U_ZERO_ERROR;
    // Include ICU's current default in the key so a local-time change can't reuse stale dates.
    if (!zone_len) {
        UChar id[ZONE_CAP];
        int32_t n = ucal_getDefaultTimeZone(id, LENGTH(id), &status);
        if (U_FAILURE(status) || n < 1 || n >= ZONE_CAP) return 0;
        u_austrncpy(k.detail, id, n);
    }
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) {
        local.date = open_date(&k);
        if (!local.date) return 0;
        h = remember(cache, &k, &local);
    }
    UChar text[1024];
    int32_t n = udat_format(h->date, (UDate)unix_ms, text, LENGTH(text), NULL, &status);
    if (h == &local) release(h);
    return utf8(out, cap, text, n, status);
}

uint64_t gt_icu_relative(const uint8_t *tag, size_t tag_len, double value,
                         const uint8_t *unit, size_t unit_len, uint8_t *out, size_t cap) {
    Key k = {.kind = RELATIVE};
    char name[16];
    if (!copy_locale(&k, tag, tag_len) || !ascii(name, sizeof name, unit, unit_len)) return 0;
    if (unit_len && name[unit_len - 1] == 's') name[unit_len - 1] = 0;
    static const struct { const char *name; int unit; } units[] = {
        {"year", UDAT_REL_UNIT_YEAR}, {"quarter", UDAT_REL_UNIT_QUARTER},
        {"month", UDAT_REL_UNIT_MONTH}, {"week", UDAT_REL_UNIT_WEEK},
        {"day", UDAT_REL_UNIT_DAY}, {"hour", UDAT_REL_UNIT_HOUR},
        {"minute", UDAT_REL_UNIT_MINUTE}, {"second", UDAT_REL_UNIT_SECOND}
    };
    int field = -1;
    for (size_t i = 0; i < LENGTH(units); ++i) {
        if (!strcmp(name, units[i].name)) field = units[i].unit;
    }
    if (field < 0) return 0;
    UErrorCode status = U_ZERO_ERROR;
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) {
        local.relative = ureldatefmt_open(k.locale, NULL, UDAT_STYLE_LONG, UDISPCTX_CAPITALIZATION_NONE, &status);
        if (!local.relative || U_FAILURE(status)) { release(&local); return 0; }
        h = remember(cache, &k, &local);
    }
    UChar text[1024];
    int32_t n = ureldatefmt_format(h->relative, value, field, text, LENGTH(text), &status);
    if (h == &local) release(h);
    return utf8(out, cap, text, n, status);
}
