// Full-information proof audit, in a separate executable from every policy.
// Each fork starts on a known winning witness. A loss certificate exhausts
// every legal forward action (including rearrangements omitted by hints).
#include <string.h>
// Keep the core's freestanding memory routines distinct from fortified libc.
#define memcpy spider_copy_bytes
#define memset spider_fill_bytes
#define main solver_main
#include "../rank-spider-deals.c"
#undef main
#undef memcpy
#undef memset

static int forced_loss(int depth) {
    if (sp_status())
        return 0;
    int count = 0;
    Move only = {0};
    if (sp_can_deal()) {
        count++;
        only = (Move){-1, -1, 0};
    }
    for (int from = 0; from < 10; from++)
        for (int to = 0; to < 10; to++) {
            if (from == to)
                continue;
            int run = sp_run_length(from);
            for (int k = 1; k <= run; k++)
                if (sp_can_move(from, to, k)) {
                    if (++count > 1)
                        return 0;
                    only = (Move){from, to, k};
                }
        }
    if (!count)
        return 1;
    if (!depth)
        return 0;
    if (!apply(only))
        abort();
    int lost = forced_loss(depth - 1);
    if (!sp_undo())
        abort();
    return lost;
}
// Complete small forward components, including cycles. UIDs, stock order
// and face-down boundaries compare exactly. Overflow is always unknown.
static int closed_loss(void) {
    if (sp_can_deal())
        return 0;
    for (int c = 0; c < COLUMNS; c++)
        if (!position.length[c])
            return 0;
    Snapshot queue[24] = {0};
    save_snapshot();
    queue[0] = history[(history_head + UNDO_LIMIT - 1) % UNDO_LIMIT];
    int length = 1;
    for (int at = 0; at < length; at++) {
        load_snapshot(&queue[at]);
        for (int i = 0; i < COLUMNS; i++)
            for (int j = 0; j < COLUMNS; j++) {
                int r = sp_run_length(i);
                for (int k = 1; k <= r; k++) {
                    if (!sp_can_move(i, j, k))
                        continue;
                    sp_move(i, j, k);
                    if (sp_status() || sp_can_deal())
                        return 0;
                    save_snapshot();
                    Snapshot next = history[(history_head + UNDO_LIMIT - 1) % UNDO_LIMIT];
                    int known = 0;
                    for (int x = 0; x < length; x++)
                        if (!memcmp(&queue[x], &next, sizeof(next))) {
                            known = 1;
                            break;
                        }
                    if (!known) {
                        if (length == 24)
                            return 0;
                        queue[length++] = next;
                    }
                    load_snapshot(&queue[at]);
                }
            }
    }
    return 1;
}
static int bounded_recovery(int budget) {
    reset_seen();
    int depth = 0;
    choices(&frames[0]);
    for (int work = 0; work < budget;) {
        if (sp_status())
            return 1;
        Frame *f = &frames[depth];
        if (f->next == f->length) {
            if (!depth)
                return 0;
            depth--;
            if (!sp_undo())
                abort();
            continue;
        }
        if (!apply(f->choices[f->next++]))
            abort();
        work++;
        if (!remember()) {
            if (!sp_undo())
                abort();
            continue;
        }
        choices(&frames[++depth]);
    }
    return sp_status();
}
int main(int argc, char **argv) {
    if (argc != 4)
        return 2;
    const char *abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const char *p = argv[3];
    if (!sp_new(strtoul(argv[2], NULL, 10), atoi(argv[1])))
        return 2;
    seen_size = 1024;
    seen = calloc(seen_size, sizeof(*seen));
    int forks = 0, losses = 0, recovered = 0, splits = 0, stockTraps = 0, early = 0;
    while (*p) {
        const char *hi = strchr(abc, *p++);
        if (!*p)
            return 2;
        const char *lo = strchr(abc, *p++);
        if (!hi || !lo)
            return 2;
        int code = (int)(hi - abc) * 64 + (int)(lo - abc);
        Move best =
            code == 0xa00 ? (Move){-1, -1, 0} : (Move){code >> 8, (code >> 4) & 15, code & 15};
        Frame f;
        choices(&f);
        Position original = position;
        early += best.from < 0 && f.length > 1;
        for (int i = 0; i < f.length; i++) {
            Move m = f.choices[i];
            if (i >= 2 && m.from >= 0)
                continue;
            if (m.from == best.from && m.to == best.to && m.count == best.count)
                continue;
            if (!apply(m))
                abort();
            forks++;
            Position alternative = position;
            if (forced_loss(8) || closed_loss()) {
                losses++;
                stockTraps += m.from < 0;
            } else {
                position = alternative;
                history_head = history_count = 0;
                recovered += bounded_recovery(96);
            }
            position = original;
            history_head = history_count = 0;
        }
        if (best.from >= 0 && best.count < sp_run_length(best.from))
            splits++;
        if (!apply(best))
            return 3;
    }
    if (!sp_status())
        return 4;
    printf("{\"forks\":%d,\"provenLoss\":%d,\"foundRecovery\":%d,\"stockTraps\":%d,"
           "\"witnessSplits\":%d,\"earlyStock\":%d}\n",
           forks, losses, recovered, stockTraps, splits, early);
    free(seen);
}
