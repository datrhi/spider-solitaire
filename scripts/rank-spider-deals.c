/* Offline-only catalog search. Uses the exact game core; never shipped to phones.
 * gcc -O3 -fno-builtin scripts/rank-spider-deals.c -o /tmp/rank-spider-deals
 * Arguments: suits first-seed seed-count search-budget [beam]. JSONL contains wins only.
 * Every emitted witness is replayed again with the shipped WASM by the JS builder.
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include "../cores/spider.c"

#define DEPTH_LIMIT 3000
typedef struct { int from, to, count; } Move;
typedef struct { Move choices[MAX_HINTS]; int length, next; } Frame;
static Frame frames[DEPTH_LIMIT + 1];
static Move path[DEPTH_LIMIT + 1], greedy_path[DEPTH_LIMIT + 1];
static uint64_t *seen;
static size_t seen_size;

static uint64_t position_key(void) { return (((uint64_t)sp_hash(0) << 21) | (sp_hash(0x9e3779b9U) & 0x1fffffU)) + 1; }
static int remember_in(uint64_t *set, size_t size, int insert) {
    uint64_t key = position_key();
    size_t at = (size_t)((key ^ (key >> 27)) * 11400714819323198485ULL) & (size - 1);
    while (set[at] && set[at] != key) at = (at + 1) & (size - 1);
    if (set[at] == key) return 0;
    if (insert) set[at] = key; return 1;
}
static int remember(void) { return remember_in(seen, seen_size, 1); }
static void choices(Frame *frame) {
    frame->length = sp_hints(); frame->next = 0;
    for (int i = 0; i < frame->length; i++) frame->choices[i] = (Move){sp_hint_part(i, 0), sp_hint_part(i, 1), sp_hint_part(i, 2)};
}
static int apply(Move move) { return move.from < 0 ? sp_deal() : sp_move(move.from, move.to, move.count); }
static void reset_seen(void) { memset(seen, 0, seen_size * sizeof(*seen)); remember(); }
static int greedy(uint32_t seed, int suits, int budget, int *depth_out, int *work_out) {
    sp_new(seed, suits); reset_seen(); int depth = 0, work = 0;
    while (sp_status() != 1 && work < budget && depth < DEPTH_LIMIT) {
        Frame options; choices(&options); int moved = 0;
        for (int i = 0; i < options.length; i++) {
            Move move = options.choices[i];
            if (!apply(move)) abort(); work++;
            if (remember()) { greedy_path[depth++] = move; moved = 1; break; }
            if (!sp_undo()) abort();
        }
        if (!moved) break;
    }
    *depth_out = depth; *work_out = work; return sp_status() == 1;
}
static int search(uint32_t seed, int suits, int budget, int *depth_out, int *work_out) {
    sp_new(seed, suits); reset_seen(); int depth = 0, work = 0; choices(&frames[0]);
    while (work < budget && sp_status() != 1) {
        Frame *frame = &frames[depth];
        if (frame->next >= frame->length || depth >= DEPTH_LIMIT) {
            if (!depth) break;
            depth--; if (!sp_undo()) abort(); continue;
        }
        Move move = frame->choices[frame->next++];
        if (!apply(move)) abort(); work++;
        if (!remember()) { if (!sp_undo()) abort(); continue; }
        path[depth++] = move; choices(&frames[depth]);
    }
    *depth_out = depth; *work_out = work; return sp_status() == 1;
}
static void witness(Move *moves, int depth) {
    const char *alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    putchar('"');
    for (int i = 0; i < depth; i++) {
        Move move = moves[i];
        unsigned code = move.from < 0 ? 0xa00 : (unsigned)((move.from << 8) | (move.to << 4) | move.count);
        putchar(alphabet[code >> 6]); putchar(alphabet[code & 63]);
    }
    putchar('"');
}
typedef struct { Position state; Move move; int parent, path_id, score; } BeamNode;
typedef struct { Move move; int parent; } PathNode;
static int grade(void) {
    int hidden = 0, empty = 0, links = 0, chains = 0, bad = 0;
    for (int c = 0; c < COLUMNS; c++) {
        hidden += position.down[c];
        if (!position.length[c]) { empty++; continue; }
        int chain = 1;
        for (int i = position.down[c] + 1; i < position.length[c]; i++) {
            int below = position.cards[c][i - 1], above = position.cards[c][i];
            if (rank_of(below) == rank_of(above) + 1 && suit_of(below) == suit_of(above)) { links++; chain++; }
            else { chains += chain * chain; chain = 1; bad += rank_of(below) == rank_of(above) + 1 ? 1 : 2; }
        }
        chains += chain * chain;
    }
    return position.runs * 10000 - hidden * 150 + empty * 90 + links * 35 + chains * 2 - position.stock_length * 3 - bad * 4;
}
static void beam_choices(Frame *frame) {
    choices(frame);
    for (int from = 0; from < COLUMNS; from++) for (int to = 0; to < COLUMNS; to++) if (from != to) {
        for (int count = 1; count <= 13; count++) {
            if (!sp_can_move(from, to, count)) continue;
            int present = 0;
            for (int i = 0; i < frame->length; i++) if (frame->choices[i].from == from && frame->choices[i].to == to && frame->choices[i].count == count) { present = 1; break; }
            if (!present && frame->length < MAX_HINTS) frame->choices[frame->length++] = (Move){from, to, count};
        }
    }
}
static void heap_offer(BeamNode *heap, int *size, int width, BeamNode node) {
    int at;
    if (*size < width) { at = (*size)++; heap[at] = node; }
    else {
        if (node.score <= heap[0].score) return;
        heap[0] = node; at = 0;
        for (;;) {
            int child = at * 2 + 1;
            if (child >= *size) break;
            if (child + 1 < *size && heap[child + 1].score < heap[child].score) child++;
            if (heap[at].score <= heap[child].score) break;
            BeamNode swap = heap[at]; heap[at] = heap[child]; heap[child] = swap; at = child;
        }
        return;
    }
    while (at) {
        int parent = (at - 1) / 2;
        if (heap[parent].score <= heap[at].score) break;
        BeamNode swap = heap[parent]; heap[parent] = heap[at]; heap[at] = swap; at = parent;
    }
}
static int beam_search(uint32_t seed, int suits, int budget, int *depth_out, int *work_out) {
    const int width = 160, levels = 420;
    BeamNode *front = calloc(width, sizeof(*front)), *next = calloc(width, sizeof(*next));
    PathNode *parents = calloc((size_t)width * levels + 1, sizeof(*parents));
    size_t layer_size = 131072; uint64_t *layer_seen = calloc(layer_size, sizeof(*layer_seen));
    if (!front || !next || !parents || !layer_seen) abort();
    sp_new(seed, suits); reset_seen(); front[0].state = position; front[0].path_id = -1;
    int length = 1, parent_count = 0, work = 0, won = 0, depth = 0, last_level = 0, max_runs = 0;
    for (int level = 0; level < levels && length && work < budget && !won; level++) {
        last_level = level;
        memset(layer_seen, 0, layer_size * sizeof(*layer_seen));
        int next_length = 0;
        for (int i = 0; i < length && work < budget && !won; i++) {
            position = front[i].state;
            if (level && !remember()) continue;
            Frame options; beam_choices(&options);
            for (int m = 0; m < options.length && work < budget; m++) {
                position = front[i].state; history_head = history_count = 0;
                Move move = options.choices[m]; if (!apply(move)) abort(); work++;
                if (position.runs > max_runs) max_runs = position.runs;
                if (!remember_in(seen, seen_size, 0) || !remember_in(layer_seen, layer_size, 1)) continue;
                if (sp_status() == 1) {
                    Move backwards[DEPTH_LIMIT]; depth = 0; backwards[depth++] = move;
                    for (int at = front[i].path_id; at >= 0; at = parents[at].parent) backwards[depth++] = parents[at].move;
                    for (int p = 0; p < depth; p++) path[p] = backwards[depth - 1 - p];
                    won = 1; break;
                }
                BeamNode node = { .state = position, .move = move, .parent = front[i].path_id, .score = grade() };
                heap_offer(next, &next_length, width, node);
            }
        }
        for (int i = 0; i < next_length; i++) {
            parents[parent_count] = (PathNode){ .move = next[i].move, .parent = next[i].parent };
            next[i].path_id = parent_count++;
        }
        BeamNode *swap = front; front = next; next = swap; length = next_length;
    }
    *depth_out = depth; *work_out = work;
    if (seed <= 3) fprintf(stderr, "beam seed=%u work=%d level=%d runs=%d won=%d\n", seed, work, last_level, max_runs, won);
    free(front); free(next); free(parents); free(layer_seen); return won;
}
int main(int argc, char **argv) {
    if (argc != 5 && argc != 6) return 2;
    int suits = atoi(argv[1]), count = atoi(argv[3]), budget = atoi(argv[4]);
    uint32_t first = (uint32_t)strtoul(argv[2], NULL, 10);
    if ((suits != 1 && suits != 2 && suits != 4) || count < 1 || budget < 100) return 2;
    // Beam search inserts only expanded nodes (160 per level), not every child.
    // Keep the table below 25% occupancy without scaling it by the child budget.
    size_t visited_limit = argc == 6 ? (size_t)160 * 420 : (size_t)budget;
    // The greedy baseline shares the same table and can visit up to 5000 nodes.
    if (visited_limit < 5001) visited_limit = 5001;
    seen_size = 1; while (seen_size < visited_limit * 4) seen_size <<= 1;
    seen = calloc(seen_size, sizeof(*seen)); if (!seen) return 3;
    int wins = 0;
    for (int offset = 0; offset < count; offset++) {
        uint32_t seed = first + (uint32_t)offset; int gd, gw, depth, work;
        int simple = greedy(seed, suits, 5000, &gd, &gw);
        int won = argc == 6 ? beam_search(seed, suits, budget, &depth, &work) : search(seed, suits, budget, &depth, &work);
        if (!won && !simple) continue;
        if (!won) { depth = gd; work = budget; }
        printf("{\"seed\":%u,\"suits\":%d,\"greedy\":%s,\"work\":%d,\"moves\":%d,\"path\":", seed, suits, simple ? "true" : "false", work, depth);
        witness(won ? path : greedy_path, depth); puts("}"); wins++;
        fflush(stdout);
    }
    fprintf(stderr, "suits=%d scanned=%d budget=%d verified-candidates=%d\n", suits, count, budget, wins);
    free(seen); return 0;
}
