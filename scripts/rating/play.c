// One JSON row per seed. The policy receives only observe() and attempt noise.
#include <stdio.h>
#include <stdlib.h>
#include "../../cores/spider.c"
#include "observe.h"
static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static void trial(unsigned seed, int suits, int bot, int variant, int intervention) {
    Policy p = {.bot = bot,
                .variant = variant,
                .intervention = intervention,
                .noise = 0x9e3779b9U * (variant + 1)};
    int decisions = 0, splits = 0, dead = 0, hidden = 44, first_empty = MAX_TURNS, tempting = 0;
    char path[MAX_TURNS * 2 + 1] = {0};
    sp_new(seed, suits);
    for (; p.turn < MAX_TURNS && !sp_status(); p.turn++) {
        View v;
        observe(&v);
        Decision d = {0};
        Action a = choose(&v, &p, &d);
        if (a.from == -2) {
            dead = !d.legal;
            break;
        }
        decisions += d.choices >= 2;
        splits += d.split;
        if (intervention && !tempting && p.applied)
            tempting = d.tempting ? 1 : -1;
        int code = a.from < 0 ? 0xa00 : (a.from << 8) | (a.to << 4) | a.count;
        path[p.turn * 2] = alphabet[code >> 6];
        path[p.turn * 2 + 1] = alphabet[code & 63];
        if (!(a.from < 0 ? sp_deal() : sp_move(a.from, a.to, a.count)))
            abort();
        hidden = 0;
        for (int c = 0; c < COLS; c++) {
            hidden += sp_column_down(c);
            if (!sp_column_length(c) && first_empty == MAX_TURNS)
                first_empty = p.turn + 1;
        }
    }
    printf("[%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,\"%s\"]", bot, variant, intervention, sp_status(),
           dead, p.turn, hidden, first_empty, decisions, splits, p.applied, tempting,
           sp_status() ? path : "");
}
int main(int argc, char **argv) {
    if (argc != 6)
        return 2;
    int suits = atoi(argv[1]), seeds = atoi(argv[3]), attempts = atoi(argv[4]),
        start = atoi(argv[5]);
    unsigned first = strtoul(argv[2], NULL, 10);
    for (int s = 0; s < seeds; s++) {
        printf("{\"seed\":%u,\"suits\":%d,\"trials\":[", first + s, suits);
        int n = 0;
        for (int v = start; v < start + abs(attempts); v++)
            for (int b = 0; b < 8; b++) {
                if (attempts < 0 && b != 1 && b != 5)
                    continue;
                for (int x = 0; x <= (b == 5 && attempts > 0 ? 2 : 0); x++) {
                    if (n++)
                        putchar(',');
                    trial(first + s, suits, b, v, x);
                }
            }
        puts("]}");
        fflush(stdout);
    }
}
