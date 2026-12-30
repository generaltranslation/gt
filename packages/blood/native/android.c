// Formats with android.icu through JNI, because the NDK's ICU has no number or date formatters.
#if defined(__ANDROID__)

#include <dlfcn.h>
#include <jni.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>

typedef struct { jobject format; } Handles;

static void release(Handles *h);

#include "bridge.h"

enum { TEXT_CAP = 1024 };

static _Atomic(JavaVM *) java_vm;
static pthread_key_t attach_key;
static pthread_once_t java_once = PTHREAD_ONCE_INIT;
static int java_ready;

static struct {
    jclass object, number_long, number_double, message, date, relative, locale, zone, currency, unit;
    jmethodID format, long_of, double_of, message_new, date_of, time_of, datetime_of, skeleton_of, set_zone;
    jmethodID relative_of, relative_format, locale_new, locale_default, locale_tag;
    jmethodID zone_of, zone_default, zone_id, zone_canonical, currency_of, currency_code, unit_of;
} java;

/// Apps on Android 10 and 11 call this once from JNI_OnLoad. Later versions find the VM themselves.
void gt_android_set_vm(uint64_t vm) { atomic_store(&java_vm, (JavaVM *)(uintptr_t)vm); }

static JavaVM *find_vm(void) {
    JavaVM *vm = atomic_load(&java_vm);
    if (vm) return vm;
    void *lib = dlopen("libnativehelper.so", RTLD_NOW);
    if (!lib) return NULL;
    jint (*created)(JavaVM **, jsize, jsize *) = NULL;
    *(void **)&created = dlsym(lib, "JNI_GetCreatedJavaVMs");
    jsize n = 0;
    if (!created || created(&vm, 1, &n) != JNI_OK || n < 1) return NULL;
    atomic_store(&java_vm, vm);
    return vm;
}

static void detach(void *vm) { (*(JavaVM *)vm)->DetachCurrentThread(vm); }

static int failed(JNIEnv *env) {
    if (!(*env)->ExceptionCheck(env)) return 0;
    (*env)->ExceptionClear(env);
    return 1;
}

static JNIEnv *current_env(JavaVM *vm) {
    JNIEnv *env = NULL;
    if ((*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6) == JNI_OK) return env;
    return NULL;
}

static jclass find_class(JNIEnv *env, const char *name) {
    jclass local = (*env)->FindClass(env, name);
    if (failed(env) || !local) return NULL;
    jclass global = (*env)->NewGlobalRef(env, local);
    (*env)->DeleteLocalRef(env, local);
    return global;
}

static void init_java(void) {
    JNIEnv *env = current_env(atomic_load(&java_vm));
    if (!env || pthread_key_create(&attach_key, detach)) return;
    struct { jclass *out; const char *name; } classes[] = {
        {&java.object, "java/lang/Object"}, {&java.number_long, "java/lang/Long"},
        {&java.number_double, "java/lang/Double"}, {&java.message, "android/icu/text/MessageFormat"},
        {&java.date, "android/icu/text/DateFormat"}, {&java.relative, "android/icu/text/RelativeDateTimeFormatter"},
        {&java.locale, "android/icu/util/ULocale"}, {&java.zone, "android/icu/util/TimeZone"},
        {&java.currency, "android/icu/util/Currency"},
        {&java.unit, "android/icu/text/RelativeDateTimeFormatter$RelativeDateTimeUnit"},
    };
    for (size_t i = 0; i < LENGTH(classes); ++i) {
        if (!(*classes[i].out = find_class(env, classes[i].name))) return;
    }
    jclass format = find_class(env, "java/text/Format");
    if (!format) return;
#define UL "Landroid/icu/util/ULocale;"
#define TZ "Landroid/icu/util/TimeZone;"
#define DF "Landroid/icu/text/DateFormat;"
#define RF "Landroid/icu/text/RelativeDateTimeFormatter"
#define STR "Ljava/lang/String;"
    struct { jmethodID *out; jclass owner; int is_static; const char *name, *type; } methods[] = {
        {&java.format, format, 0, "format", "(Ljava/lang/Object;)" STR},
        {&java.long_of, java.number_long, 1, "valueOf", "(J)Ljava/lang/Long;"},
        {&java.double_of, java.number_double, 1, "valueOf", "(D)Ljava/lang/Double;"},
        {&java.message_new, java.message, 0, "<init>", "(" STR UL ")V"},
        {&java.date_of, java.date, 1, "getDateInstance", "(I" UL ")" DF},
        {&java.time_of, java.date, 1, "getTimeInstance", "(I" UL ")" DF},
        {&java.datetime_of, java.date, 1, "getDateTimeInstance", "(II" UL ")" DF},
        {&java.skeleton_of, java.date, 1, "getInstanceForSkeleton", "(" STR UL ")" DF},
        {&java.set_zone, java.date, 0, "setTimeZone", "(" TZ ")V"},
        {&java.relative_of, java.relative, 1, "getInstance", "(" UL ")" RF ";"},
        {&java.relative_format, java.relative, 0, "format", "(D" RF "$RelativeDateTimeUnit;)" STR},
        {&java.locale_new, java.locale, 0, "<init>", "(" STR ")V"},
        {&java.locale_default, java.locale, 1, "getDefault", "()" UL},
        {&java.locale_tag, java.locale, 0, "toLanguageTag", "()" STR},
        {&java.zone_of, java.zone, 1, "getTimeZone", "(" STR ")" TZ},
        {&java.zone_default, java.zone, 1, "getDefault", "()" TZ},
        {&java.zone_id, java.zone, 0, "getID", "()" STR},
        {&java.zone_canonical, java.zone, 1, "getCanonicalID", "(" STR ")" STR},
        {&java.currency_of, java.currency, 1, "getInstance", "(" UL ")Landroid/icu/util/Currency;"},
        {&java.currency_code, java.currency, 0, "getCurrencyCode", "()" STR},
        {&java.unit_of, java.unit, 1, "valueOf", "(" STR ")" RF "$RelativeDateTimeUnit;"},
    };
    for (size_t i = 0; i < LENGTH(methods); ++i) {
        *methods[i].out = methods[i].is_static
            ? (*env)->GetStaticMethodID(env, methods[i].owner, methods[i].name, methods[i].type)
            : (*env)->GetMethodID(env, methods[i].owner, methods[i].name, methods[i].type);
        if (failed(env) || !*methods[i].out) return;
    }
    java_ready = 1;
}

// Every successful call pairs with leave(), which frees the local references.
static JNIEnv *enter(void) {
    JavaVM *vm = find_vm();
    if (!vm) return NULL;
    JNIEnv *env = current_env(vm);
    int attached = 0;
    if (!env) {
        if ((*vm)->AttachCurrentThread(vm, &env, NULL) != JNI_OK) return NULL;
        attached = 1;
    }
    // A pending exception belongs to the caller, and most JNI calls are invalid until it is handled.
    int usable = !(*env)->ExceptionCheck(env) && !pthread_once(&java_once, init_java) && java_ready;
    if (attached && (!usable || pthread_setspecific(attach_key, vm))) {
        (*vm)->DetachCurrentThread(vm);
        return NULL;
    }
    if (!usable) return NULL;
    if ((*env)->PushLocalFrame(env, 16)) {
        failed(env);
        return NULL;
    }
    return env;
}

static uint64_t leave(JNIEnv *env, uint64_t result) {
    failed(env);
    (*env)->PopLocalFrame(env, NULL);
    return result;
}

static void release(Handles *h) {
    JavaVM *vm = atomic_load(&java_vm);
    if (!h->format || !vm) return;
    JNIEnv *env = current_env(vm);
    int attached = !env && (*vm)->AttachCurrentThread(vm, &env, NULL) == JNI_OK;
    if (env) (*env)->DeleteGlobalRef(env, h->format);
    if (attached) (*vm)->DetachCurrentThread(vm);
}

static uint64_t copy_string(JNIEnv *env, jstring text, uint8_t *out, size_t cap) {
    if (failed(env) || !text) return 0;
    jchar units[TEXT_CAP];
    jsize len = (*env)->GetStringLength(env, text);
    if (len < 1 || len > TEXT_CAP) return 0;
    (*env)->GetStringRegion(env, text, 0, len, units);
    size_t n = 0;
    for (jsize i = 0; i < len; ++i) {
        uint32_t c = units[i];
        if (c >= 0xd800 && c < 0xe000) {
            if (c >= 0xdc00 || i + 1 == len || units[i + 1] < 0xdc00 || units[i + 1] >= 0xe000) return 0;
            c = 0x10000 + ((c - 0xd800) << 10) + (units[++i] - 0xdc00u);
        }
        size_t size = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
        if (cap - n < size) return 0;
        static const uint8_t lead[] = {0, 0, 0xc0, 0xe0, 0xf0};
        for (size_t k = size - 1; k; --k, c >>= 6) out[n + k] = (uint8_t)(0x80 | (c & 0x3f));
        out[n] = (uint8_t)(lead[size] | c);
        n += size;
    }
    return n;
}

static uint64_t default_locale(JNIEnv *env, uint8_t *out, size_t cap) {
    jobject locale = (*env)->CallStaticObjectMethod(env, java.locale, java.locale_default);
    if (failed(env) || !locale) return 0;
    return copy_string(env, (*env)->CallObjectMethod(env, locale, java.locale_tag), out, cap);
}

// Keys hold the resolved default, so a changed system language never reuses a stale formatter.
static int fill_locale(JNIEnv *env, Key *k) {
    return *k->locale || default_locale(env, (uint8_t *)k->locale, sizeof k->locale - 1);
}

static jobject make_locale(JNIEnv *env, const char *tag) {
    jstring text = (*env)->NewStringUTF(env, tag);
    return text ? (*env)->NewObject(env, java.locale, java.locale_new, text) : NULL;
}

static Handles *keep(JNIEnv *env, Cache *cache, const Key *k, jobject format, Handles *local) {
    if (failed(env) || !format) return NULL;
    local->format = (*env)->NewGlobalRef(env, format);
    return local->format ? remember(cache, k, local) : NULL;
}

static jobject new_message(JNIEnv *env, const char *pattern, jobject locale) {
    jstring text = (*env)->NewStringUTF(env, pattern);
    jobject format = text ? (*env)->NewObject(env, java.message, java.message_new, text, locale) : NULL;
    return failed(env) ? NULL : format;
}

// MessageFormat is the only public android.icu class that reads number skeletons.
static jobject open_message(JNIEnv *env, const Key *k) {
    static const char categories[] = "zero{zero}one{one}two{two}few{few}many{many}other{other}}";
    char pattern[STYLE_CAP + 64];
    char code[8] = "";
    const char *skeleton = ".### rounding-mode-half-up";
    jobject locale = make_locale(env, k->locale);
    if (failed(env) || !locale) return NULL;
    if (!strcmp(k->style, "cardinal") || !strcmp(k->style, "fractional")) {
        snprintf(pattern, sizeof pattern, "{0,plural,%s", categories);
    } else if (!strcmp(k->style, "ordinal")) {
        snprintf(pattern, sizeof pattern, "{0,selectordinal,%s", categories);
    } else {
        if (k->style[0] == ':' && k->style[1] == ':') {
            skeleton = k->style + 2;
            if (!*skeleton || strpbrk(skeleton, "{}'")) return NULL;
        } else if (!strcmp(k->style, "integer")) {
            skeleton = "precision-integer rounding-mode-half-up";
        } else if (!strcmp(k->style, "percent")) {
            skeleton = "percent scale/100 precision-integer rounding-mode-half-up";
        } else if (!strcmp(k->style, "currency")) {
            skeleton = "rounding-mode-half-up currency/";
            if (*k->detail) memcpy(code, k->detail, 4);
            else {
                jobject currency = (*env)->CallStaticObjectMethod(env, java.currency, java.currency_of, locale);
                if (failed(env) || !currency) return NULL;
                jstring text = (*env)->CallObjectMethod(env, currency, java.currency_code);
                if (copy_string(env, text, (uint8_t *)code, sizeof code - 1) != 3) return NULL;
            }
        }
        snprintf(pattern, sizeof pattern, "{0,number,::%s%s}", skeleton, code);
    }
    jobject format = new_message(env, pattern, locale);
    char legacy[STYLE_CAP];
    if (format || skeleton != k->style + 2 || !legacy_skeleton(legacy, sizeof legacy, skeleton)) return format;
    snprintf(pattern, sizeof pattern, "{0,number,::%s}", legacy);
    return new_message(env, pattern, locale);
}

static uint64_t format_number(const uint8_t *tag, size_t tag_len, int64_t integer, double value,
                              const uint8_t *mode, size_t mode_len, const uint8_t *code, size_t code_len,
                              uint8_t *out, size_t cap, int use_integer) {
    Key k = {.kind = KIND_NUMBER};
    if (!ascii(k.locale, sizeof k.locale, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)) return 0;
    if (!strcmp(k.style, "currency") && code_len && !currency_code(k.detail, code, code_len)) return 0;
    if (!strcmp(k.style, "cardinal") || !strcmp(k.style, "ordinal")) {
        integer = plural_operand(integer);
        use_integer = 1;
    }
    if (!strcmp(k.style, "fractional") && !use_integer) value = visible_value(value);
    JNIEnv *env = enter();
    if (!env) return 0;
    if (!fill_locale(env, &k)) return leave(env, 0);
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) h = keep(env, cache, &k, open_message(env, &k), &local);
    if (!h) return leave(env, 0);
    jobject number = use_integer
        ? (*env)->CallStaticObjectMethod(env, java.number_long, java.long_of, (jlong)integer)
        : (*env)->CallStaticObjectMethod(env, java.number_double, java.double_of, value);
    jobjectArray args = failed(env) ? NULL : (*env)->NewObjectArray(env, 1, java.object, number);
    uint64_t n = args ? copy_string(env, (*env)->CallObjectMethod(env, h->format, java.format, args), out, cap) : 0;
    if (h == &local) release(h);
    return leave(env, n);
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

uint64_t gt_icu_system_locale(uint8_t *out, size_t cap) {
    JNIEnv *env = enter();
    if (!env) return 0;
    return leave(env, default_locale(env, out, cap));
}

static jobject open_date(JNIEnv *env, const Key *k) {
    jstring id = (*env)->NewStringUTF(env, k->detail);
    // An unknown zone would otherwise format silently as GMT.
    jobject canonical = id ? (*env)->CallStaticObjectMethod(env, java.zone, java.zone_canonical, id) : NULL;
    if (failed(env) || !canonical) return NULL;
    jobject zone = (*env)->CallStaticObjectMethod(env, java.zone, java.zone_of, id);
    jobject locale = failed(env) ? NULL : make_locale(env, k->locale);
    if (failed(env) || !zone || !locale) return NULL;
    // DateFormat.FULL, LONG, MEDIUM and SHORT are 0 to 3.
    jint length = !strcmp(k->style, "full") ? 0 : !strcmp(k->style, "long") ? 1 : !strcmp(k->style, "short") ? 3 : 2;
    jobject format;
    if (k->style[0] == ':' && k->style[1] == ':') {
        if (!k->style[2]) return NULL;
        jstring skeleton = (*env)->NewStringUTF(env, k->style + 2);
        if (!skeleton) return NULL;
        format = (*env)->CallStaticObjectMethod(env, java.date, java.skeleton_of, skeleton, locale);
    } else if (k->kind == KIND_DATE) {
        format = (*env)->CallStaticObjectMethod(env, java.date, java.date_of, length, locale);
    } else if (k->kind == KIND_TIME) {
        format = (*env)->CallStaticObjectMethod(env, java.date, java.time_of, length, locale);
    } else {
        format = (*env)->CallStaticObjectMethod(env, java.date, java.datetime_of, length, length, locale);
    }
    if (failed(env) || !format) return NULL;
    (*env)->CallVoidMethod(env, format, java.set_zone, zone);
    return format;
}

uint64_t gt_icu_datetime(const uint8_t *tag, size_t tag_len, int64_t unix_ms,
                         const uint8_t *kind, size_t kind_len, const uint8_t *mode, size_t mode_len,
                         const uint8_t *zone, size_t zone_len, uint8_t *out, size_t cap) {
    Key k = {.kind = KIND_DATETIME};
    char part[16];
    if (!ascii(k.locale, sizeof k.locale, tag, tag_len) || !ascii(k.style, sizeof k.style, mode, mode_len)
        || !ascii(part, sizeof part, kind, kind_len) || !ascii(k.detail, sizeof k.detail, zone, zone_len)) return 0;
    if (!strcmp(part, "time")) k.kind = KIND_TIME;
    if (!strcmp(part, "date")) k.kind = KIND_DATE;
    JNIEnv *env = enter();
    if (!env) return 0;
    if (!fill_locale(env, &k)) return leave(env, 0);
    if (!zone_len) {
        jobject current = (*env)->CallStaticObjectMethod(env, java.zone, java.zone_default);
        if (failed(env) || !current) return leave(env, 0);
        jstring id = (*env)->CallObjectMethod(env, current, java.zone_id);
        if (!copy_string(env, id, (uint8_t *)k.detail, sizeof k.detail - 1)) return leave(env, 0);
    }
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) h = keep(env, cache, &k, open_date(env, &k), &local);
    if (!h) return leave(env, 0);
    jobject time = (*env)->CallStaticObjectMethod(env, java.number_long, java.long_of, (jlong)unix_ms);
    uint64_t n = failed(env) ? 0
        : copy_string(env, (*env)->CallObjectMethod(env, h->format, java.format, time), out, cap);
    if (h == &local) release(h);
    return leave(env, n);
}

uint64_t gt_icu_relative(const uint8_t *tag, size_t tag_len, double value,
                         const uint8_t *unit, size_t unit_len, uint8_t *out, size_t cap) {
    Key k = {.kind = KIND_RELATIVE};
    char name[16];
    if (!ascii(k.locale, sizeof k.locale, tag, tag_len) || !ascii(name, sizeof name, unit, unit_len)) return 0;
    if (unit_len && name[unit_len - 1] == 's') name[unit_len - 1] = 0;
    static const char *const units[] = {"year", "quarter", "month", "week", "day", "hour", "minute", "second"};
    int known = 0;
    for (size_t i = 0; i < LENGTH(units); ++i) known |= !strcmp(name, units[i]);
    if (!known) return 0;
    for (char *c = name; *c; ++c) *c -= 'a' - 'A';
    JNIEnv *env = enter();
    if (!env) return 0;
    if (!fill_locale(env, &k)) return leave(env, 0);
    Cache *cache = thread_cache();
    Handles local = {0}, *h = find(cache, &k);
    if (!h) {
        jobject locale = make_locale(env, k.locale);
        jobject format = failed(env) || !locale ? NULL
            : (*env)->CallStaticObjectMethod(env, java.relative, java.relative_of, locale);
        h = keep(env, cache, &k, format, &local);
    }
    if (!h) return leave(env, 0);
    jstring id = (*env)->NewStringUTF(env, name);
    jobject field = id ? (*env)->CallStaticObjectMethod(env, java.unit, java.unit_of, id) : NULL;
    uint64_t n = failed(env) || !field ? 0
        : copy_string(env, (*env)->CallObjectMethod(env, h->format, java.relative_format, value, field), out, cap);
    if (h == &local) release(h);
    return leave(env, n);
}

#endif
