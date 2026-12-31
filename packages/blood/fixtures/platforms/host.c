// Prints the platform check from a Blood static library, as an Apple app would link it.
#include <stdint.h>
#include <stdio.h>

extern uint64_t gt_check(uint8_t *out, size_t cap);
extern int32_t blood_last_trap_code(void);

int main(void) {
    static uint8_t report[16384];
    uint64_t length = gt_check(report, sizeof report);
    if (length > sizeof report) length = sizeof report;
    if (blood_last_trap_code()) puts("Blood trapped");
    else if (!length) puts("ok");
    fwrite(report, 1, (size_t)length, stdout);
    return length || blood_last_trap_code() ? 1 : 0;
}
