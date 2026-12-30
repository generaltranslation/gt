// Android and WebAssembly have their own bridges in android.c and wasm.c.
#if !defined(__ANDROID__) && !defined(__wasm__)

#include <math.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <icu.h>
#else
#include <unicode/ustring.h>
#endif

#if defined(_WIN32)
// icu.h declares the whole C API that Windows ships in icu.dll.
#elif defined(__APPLE__) && !__has_include(<unicode/unumberformatter.h>)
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

static uint64_t utf8(uint8_t *out, size_t cap, const UChar *text, int32_t len, UErrorCode status) {
    if (U_FAILURE(status) || len < 1 || cap > INT32_MAX) return 0;
    int32_t n = 0;
    u_strToUTF8((char *)out, (int32_t)cap, &n, text, len, &status);
    return U_SUCCESS(status) ? (uint64_t)n : 0;
}

typedef struct {
    UNumberFormatter *number;
    UFormattedNumber *result;
    UPluralRules *rules;
#if defined(_WIN32)
    UMessageFormat *message;
#endif
    UDateFormat *date;
    URelativeDateTimeFormatter *relative;
} Handles;

static void release(Handles *h) {
    if (h->result) unumf_closeResult(h->result);
    if (h->number) unumf_close(h->number);
    if (h->rules) uplrules_close(h->rules);
#if defined(_WIN32)
    if (h->message) umsg_close(h->message);
#endif
    if (h->date) udat_close(h->date);
    if (h->relative) ureldatefmt_close(h->relative);
}

#include "bridge.h"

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
    } else if (!strcmp(k->style, "fractional")) {
        options = ".### rounding-mode-half-up group-off latin";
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

#if defined(_WIN32)
// Windows 10 lacks uplrules_selectFormatted, and uplrules_select miscounts the decimals of some
// doubles. A plural message counts them exactly, so give it the value the formatter rounded.
static UMessageFormat *open_plural_message(const char *locale) {
    static const char pattern[] =
        "{0,plural,zero{zero}one{one}two{two}few{few}many{many}other{other}}";
    UChar text[sizeof pattern];
    u_uastrncpy(text, pattern, LENGTH(text));
    UErrorCode status = U_ZERO_ERROR;
    UMessageFormat *message = umsg_open(text, LENGTH(text) - 1, locale, NULL, &status);
    if (U_SUCCESS(status)) return message;
    if (message) umsg_close(message);
    return NULL;
}

// Plural rules ignore the sign and treat every non-finite value alike.
static double visible_value(const UChar *text, int32_t len) {
    double digits = 0, scale = 1;
    int seen = 0, fraction = 0;
    for (int32_t i = 0; i < len; i++) {
        if (text[i] >= '0' && text[i] <= '9') {
            digits = digits * 10 + (text[i] - '0');
            if (fraction) scale *= 10;
            seen = 1;
        } else if (seen) fraction = 1;
    }
    return seen ? digits / scale : INFINITY;
}
#endif

static int32_t select_visible(const Handles *h, UChar *text, int32_t cap, UErrorCode *status) {
#if defined(_WIN32)
    int32_t n = unumf_resultToString(h->result, text, cap, status);
    if (U_FAILURE(*status)) return 0;
    return umsg_format(h->message, text, cap, status, visible_value(text, n));
#else
    return uplrules_selectFormatted(h->rules, h->result, text, cap, status);
#endif
}

// The cached formatter accepts either integer or floating-point input.
// Keep the input type separate from the style, including for custom skeletons.
static uint64_t format_number(const uint8_t *tag, size_t tag_len, int64_t integer, double value,
                              const uint8_t *mode, size_t mode_len, const uint8_t *code, size_t code_len,
                              uint8_t *out, size_t cap, int use_integer) {
    Key k = {.kind = KIND_NUMBER};
    if (!copy_locale(&k, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)) return 0;
    if (!strcmp(k.style, "currency") && code_len && !currency_code(k.detail, code, code_len)) return 0;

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
#if defined(_WIN32)
        if (fractional && !(local.message = open_plural_message(k.locale))) {
            release(&local);
            return 0;
        }
#endif
        h = remember(cache, &k, &local);
    }

    UChar text[1024];
    int32_t n = 0;
    if (plural && (!fractional || use_integer)) {
        n = uplrules_select(h->rules, (double)plural_operand(integer), text, LENGTH(text), &status);
    } else {
        if (use_integer) unumf_formatInt(h->number, integer, h->result, &status);
        else unumf_formatDouble(h->number, value, h->result, &status);
        if (fractional) n = select_visible(h, text, LENGTH(text), &status);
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
    int date_style = k->kind == KIND_TIME ? UDAT_NONE : length;
    int time_style = k->kind == KIND_DATE ? UDAT_NONE : length;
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
    Key k = {.kind = KIND_DATETIME};
    char part[16];
    if (!copy_locale(&k, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)
        || !ascii(part, sizeof part, kind, kind_len) || !ascii(k.detail, sizeof k.detail, zone, zone_len)) return 0;
    if (!strcmp(part, "time")) k.kind = KIND_TIME;
    if (!strcmp(part, "date")) k.kind = KIND_DATE;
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
    Key k = {.kind = KIND_RELATIVE};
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

// Lets one codebase call gt.Android on every platform.
void gt_android_set_vm(uint64_t vm) { (void)vm; }

#endif
