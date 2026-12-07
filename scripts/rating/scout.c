// Optional opening screen for the rare approachable four-suit tail. Execute
// actual face-up hint moves; stop on first deal. No solver or seed in decisions.
#define main ordinary_panel
#include "play.c"
#undef main
int main(int argc, char **argv) {
    if (argc != 3)
        return 2;
    unsigned first = strtoul(argv[1], NULL, 10), count = strtoul(argv[2], NULL, 10);
    for (unsigned offset = 0; offset < count; offset++) {
        unsigned seed = first + offset;
        sp_new(seed, 4);
        int flips = 0;
        for (int turn = 0; turn < 24 && flips < 9; turn++) {
            if (!sp_hints() || sp_hint_part(0, 0) < 0)
                break;
            if (!sp_move(sp_hint_part(0, 0), sp_hint_part(0, 1), sp_hint_part(0, 2)))
                abort();
            flips += sp_last_flips() != 0;
        }
        if (flips < 9)
            continue;
        printf("{\"suits\":4,\"seed\":%u,\"trials\":[", seed);
        trial(seed, 4, 1, 64, 0);
        putchar(',');
        trial(seed, 4, 5, 64, 0);
        puts("]}");
    }
}
