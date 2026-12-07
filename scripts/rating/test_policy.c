// Mutate every source of privileged information while keeping the same public
// observation. The referee may read these fields; the linked policy cannot.
#include <assert.h>
#include <string.h>
#include "../../cores/spider.c"
#include "observe.h"

int main(void) {
    for (int suits = 1; suits <= 4; suits *= 2) {
        for (unsigned seed = 1; seed <= 64; seed++) {
            sp_new(seed, suits);
            for (int i = 0; i < seed % 5; i++)
                if (sp_hints() && sp_hint_part(0, 0) >= 0)
                    sp_move(sp_hint_part(0, 0), sp_hint_part(0, 1), sp_hint_part(0, 2));
            View before, after;
            observe(&before);
            // Exchange genuine unknown UIDs, preserving the deck multiset.
            for (int i = 0; i < 10; i++)
                for (int j = 0; j < position.down[i]; j++) {
                    int k = (i * 7 + j) % position.stock_length;
                    int tmp = position.cards[i][j];
                    position.cards[i][j] = position.stock[k];
                    position.stock[k] = tmp;
                }
            game_seed ^= 0xffff;
            rng_state ^= 0xabcd;
            observe(&after);
            assert(!memcmp(&before, &after, sizeof(before)));
            for (int bot = 0; bot < 8; bot++) {
                Policy a = {.bot = bot, .noise = seed * 17}, b = a;
                Decision x = {0}, y = {0};
                Action m = choose(&before, &a, &x), n = choose(&after, &b, &y);
                assert(!memcmp(&m, &n, sizeof(m)) && !memcmp(&x, &y, sizeof(x)));
            }
        }
    }
}
