#if defined(__ANDROID__)
#include <jni.h>
#include <stdint.h>
#include <string.h>

extern uint64_t gt_check(uint8_t *out, size_t cap);
extern int32_t blood_last_trap_code(void);

uint64_t gt_check_report(uint64_t env_address) {
    JNIEnv *env = (JNIEnv *)(uintptr_t)env_address;
    static uint8_t text[16384];
    uint64_t length = gt_check(text, sizeof text);
    if (length > sizeof text) length = sizeof text;
    if (blood_last_trap_code()) {
        static const char trapped[] = "Blood trapped";
        length = sizeof trapped - 1;
        memcpy(text, trapped, length);
    }
    jbyteArray bytes = (*env)->NewByteArray(env, (jsize)length);
    if (bytes) (*env)->SetByteArrayRegion(env, bytes, 0, (jsize)length, (const jbyte *)text);
    return (uint64_t)(uintptr_t)bytes;
}
#else
// Blood links every export on every target.
unsigned long long gt_check_report(unsigned long long env) { (void)env; return 0; }
#endif
