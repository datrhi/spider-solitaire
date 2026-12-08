// One-suit recovery experiment. All attempts make legal moves on the real core.
// After a stall the player can undo up to six actual moves, three times. Only
// actions are remembered across a rewind. The policy sees the redacted View.
#include <stdio.h>
#include <stdlib.h>
#include "../../cores/spider.c"
#include "observe.h"

static int equal_action(Action a, Action b) {
    return a.from == b.from && a.to == b.to && a.count == b.count;
}

static Action alternative(Action original, unsigned variant) {
    Action options[MAX_HINTS];
    int count = 0, hints = sp_hints();
    for (int i = 0; i < hints; i++) {
        Action a = {sp_hint_part(i, 0), sp_hint_part(i, 1), sp_hint_part(i, 2)};
        if (a.from < 0 && original.from < 0) continue;
        if (!equal_action(a, original)) options[count++] = a;
    }
    if (!count) return (Action){-2, 0, 0};
    // Try a different high-ranked, publicly visible suggestion.
    return options[variant % (count < 3 ? count : 3)];
}

static int play(unsigned seed, unsigned variant, int retries) {
    Policy policy = {.bot = variant % 8, .noise = (variant + 301U) * 2654435761U};
    Action history[MAX_TURNS];
    int depth = 0, stale = 0, best_progress = -1;
    sp_new(seed, 1);
    for (int step = 0; step < MAX_TURNS; step++) {
        if (sp_status()) return 1;
        View view;
        observe(&view);
        int hidden = 0, cards = 0;
        for (int i = 0; i < COLS; i++) {
            hidden += view.col[i].down;
            cards += view.col[i].down + view.col[i].n;
        }
        int progress = 44 - hidden + 13 * view.runs + 50 - view.stock;
        stale = progress > best_progress ? 0 : stale + 1;
        if (progress > best_progress) best_progress = progress;
        policy.turn = depth;
        Decision decision = {0};
        Action a = choose(&view, &policy, &decision);
        if (a.from == -2 || (view.stock && cards < COLS) || stale >= 24) {
            if (!retries-- || !depth) break;
            a = (Action){-2, 0, 0};
            for (int back = 0; back < 6 && depth && a.from == -2; back++) {
                if (!sp_undo()) abort();
                a = alternative(history[--depth], variant + retries);
            }
            stale = 0;
            if (a.from == -2) continue;
        }
        if (!(a.from < 0 ? sp_deal() : sp_move(a.from, a.to, a.count))) abort();
        history[depth++] = a;
    }
    return sp_status();
}

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    unsigned offset = strtoul(argv[1], NULL, 10), seed;
    while (scanf("%u", &seed) == 1) {
        int straight = 0, recovered = 0;
        for (unsigned i = offset; i < offset + 32; i++) {
            if (play(seed, i, 0)) straight++;
            else recovered += play(seed, i, 3);
        }
        printf("%u,%d,%d\n", seed, straight, recovered);
    }
}
