#include <stdio.h>
#include "../../cores/spider.c"
#include "observe.h"
Action challenge(const View *, Policy *);
int main(void) {
    int suits;
    unsigned seed;
    while (scanf("%d %u", &suits, &seed) == 2) {
        int wins = 0;
        for (int variant = 0; variant < 4; variant++) {
            Policy p = {.noise = 0x9e3779b9U * (variant + 1)};
            sp_new(seed, suits);
            for (; p.turn < MAX_TURNS - 3 && !sp_status(); p.turn++) {
                View v;
                observe(&v);
                Action a = challenge(&v, &p);
                if (a.from == -2)
                    break;
                if (!(a.from < 0 ? sp_deal() : sp_move(a.from, a.to, a.count)))
                    return 3;
            }
            wins += sp_status();
        }
        printf("%d,%u,%d\n", suits, seed, wins);
    }
}
