// Independent, validation-only three-ply visible-tableau planner. A flip or
// stock move is an information frontier. No determinization or game callbacks.
#include "policy.h"
#include <stdint.h>
#include <string.h>
#define WIDTH 3
typedef struct {
    Action action;
    View board;
    int score, frontier;
    uint64_t key;
} Branch;
static int same(int a, int b) { return a / 13 == b / 13 && a % 13 == b % 13 + 1; }
static int sequence(const Column *c) {
    int k = 0;
    while (k < c->n && c->face[c->n - k - 1] != UNKNOWN &&
           (!k || same(c->face[c->n - k - 1], c->face[c->n - k])))
        k++;
    return k;
}
static uint64_t key_of(const View *v) {
    uint64_t key = v->stock + v->runs * 101;
    for (int i = 0; i < COLS; i++) {
        const Column *c = &v->col[i];
        uint64_t h = 37 + c->down;
        for (int j = 0; j < c->n; j++)
            h = (h ^ c->face[j]) * 1099511628211ULL;
        key += (h ^ (h >> 29)) * 0x9e3779b97f4a7c15ULL;
    }
    return key;
}
static int value(const View *v) {
    int score = 1000 * v->runs;
    for (int i = 0; i < COLS; i++) {
        const Column *c = &v->col[i];
        score -= 45 * c->down;
        if (!c->n) {
            score += 68;
            continue;
        }
        int joined = 0;
        for (int j = 1; j < c->n; j++) {
            int below = c->face[j - 1], above = c->face[j];
            if (above == UNKNOWN || below == UNKNOWN)
                continue;
            if (same(below, above)) {
                joined++;
                score += 23 + 2 * joined;
            } else {
                joined = 0;
                score -= below % 13 == above % 13 + 1 ? 1 : 8;
            }
        }
        score += sequence(c) * 2;
        if (c->down && c->n == 1)
            score += 7;
    }
    return score;
}
static int reveal(Column *c) {
    if (c->n || !c->down)
        return 0;
    c->down--;
    c->face[c->n++] = UNKNOWN;
    return 1;
}
static int move(View *v, Action a) {
    Column *src = &v->col[a.from], *dst = &v->col[a.to];
    src->n -= a.count;
    memcpy(dst->face + dst->n, src->face + src->n, a.count);
    dst->n += a.count;
    int frontier = reveal(src);
    if (sequence(dst) == 13) {
        dst->n -= 13;
        v->runs++;
        frontier |= reveal(dst);
    }
    return frontier;
}
static void offer(Branch *beam, int *size, Branch candidate) {
    for (int i = 0; i < *size; i++)
        if (beam[i].key == candidate.key)
            return;
    int at = *size;
    while (at && beam[at - 1].score < candidate.score)
        at--;
    if (at >= WIDTH)
        return;
    if (*size < WIDTH)
        (*size)++;
    for (int i = *size - 1; i > at; i--)
        beam[i] = beam[i - 1];
    beam[at] = candidate;
}
static int plan(const View *v, Policy *p, int depth, Action *choice) {
    Branch beam[WIDTH];
    int size = 0, base = value(v), empty = 0;
    for (int i = 0; i < COLS; i++) {
        const Column *src = &v->col[i];
        empty += !src->n;
        int run = sequence(src);
        for (int j = 0; j < COLS; j++) {
            const Column *dst = &v->col[j];
            if (i == j)
                continue;
            for (int k = 1; k <= run; k++) {
                if (!dst->n && k == src->n && !src->down)
                    continue;
                int face = src->face[src->n - k];
                if (dst->n && dst->face[dst->n - 1] % 13 != face % 13 + 1)
                    continue;
                Branch child = {.action = {i, j, k}, .board = *v};
                child.frontier = move(&child.board, child.action);
                child.key = key_of(&child.board);
                int seen = 0;
                for (int t = 0; t <= p->turn + 3 - depth; t++)
                    if (p->visited[t] == child.key) {
                        seen = 1;
                        break;
                    }
                if (seen)
                    continue;
                uint64_t noise = (child.key ^ p->noise) * 0x9e3779b97f4a7c15ULL;
                child.score = value(&child.board) + (int)(noise >> 61);
                offer(beam, &size, child);
            }
        }
    }
    int best = !empty && v->stock ? base - 16 : -100000;
    *choice = (Action){best == -100000 ? -2 : -1, 0, 0};
    for (int i = 0; i < size; i++) {
        int score = beam[i].score;
        if (depth > 1 && !beam[i].frontier) {
            Action ignored;
            p->visited[p->turn + 4 - depth] = beam[i].key;
            int follow = plan(&beam[i].board, p, depth - 1, &ignored);
            if (follow > -100000)
                score += (follow - score) / 2;
        }
        if (score > best) {
            best = score;
            *choice = beam[i].action;
        }
    }
    return best;
}
Action challenge(const View *v, Policy *p) {
    Action result;
    p->visited[p->turn] = key_of(v);
    plan(v, p, 3, &result);
    return result;
}
