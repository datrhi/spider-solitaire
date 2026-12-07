// Pure observation-based policy. This translation unit has no game-core dependency.
#include "policy.h"
#include <limits.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    int link, reveal, empty, length, split, stock, noise;
} Weights;
static const Weights weights[] = {{70, 35, 32, 2, 44, -20, 5}, {36, 100, 40, 1, 42, -25, 6},
                                  {32, 48, 95, 2, 38, -20, 8}, {33, 35, 35, 9, 50, -30, 5},
                                  {42, 55, 55, 3, 42, -8, 8},  {54, 68, 64, 4, 44, -24, 9},
                                  {54, 68, 64, 4, 44, -24, 6}, {45, 55, 50, 3, 38, -15, 50}};
static int rank(int face) { return face < UNKNOWN ? face % 13 : -10; }
static int run(const Column *c) {
    int n = c->n;
    if (!n || c->face[n - 1] == UNKNOWN)
        return 0;
    int i = n - 1;
    while (i && c->face[i - 1] < UNKNOWN && rank(c->face[i]) < 12 &&
           c->face[i - 1] == c->face[i] + 1)
        i--;
    return n - i;
}
static unsigned mix(unsigned n) {
    n ^= n >> 16;
    n *= 0x7feb352d;
    n ^= n >> 15;
    n *= 0x846ca68b;
    return n ^ (n >> 16);
}
static uint64_t col_key(const Column *c, int i) {
    uint64_t h = 1009 + c->down;
    for (int j = 0; j < c->n; j++)
        h = (h ^ (1 + c->face[j])) * 1099511628211ULL;
    return (h ^ (h >> 29)) * 0x9e3779b97f4a7c15ULL;
}
static void flip(Column *c) {
    if (!c->n && c->down) {
        c->down--;
        c->face[c->n++] = UNKNOWN;
    }
}
typedef struct {
    Action a;
    int score, split, gain;
    uint64_t next;
} Option;
// A stock row and a flipped card end the known part of that branch. Never
// invent a face for an unknown card or pass a shadow move to the live game.
static int simulate(Column *src, Column *dst, int k) {
    src->n -= k;
    memcpy(dst->face + dst->n, src->face + src->n, k);
    dst->n += k;
    flip(src);
    if (run(dst) == 13) {
        dst->n -= 13;
        flip(dst);
        return 1;
    }
    return 0;
}
#define MAX_OPTIONS 1180
static int options(const View *v, const Weights *w, Option *out, int *legal) {
    int runs[COLS], empty = 0, n = 0;
    for (int i = 0; i < COLS; i++) {
        runs[i] = run(&v->col[i]);
        empty += !v->col[i].n;
    }
    for (int i = 0; i < COLS; i++) {
        const Column *src = &v->col[i];
        for (int j = 0; j < COLS; j++) {
            if (i == j)
                continue;
            const Column *dst = &v->col[j];
            int top = dst->n ? dst->face[dst->n - 1] : -1;
            for (int k = 1; k <= runs[i]; k++) {
                int left = src->n - k, face = src->face[left];
                if (top >= 0 && rank(top) != rank(face) + 1)
                    continue;
                (*legal)++;
                if (!left && !src->down && top < 0)
                    continue;
                int split = k < runs[i], join = top >= 0 && face / 13 == top / 13;
                int built = join ? k + runs[j] : 0;
                int frees = !left && !src->down, reveal = !left && src->down;
                int gain = join * w->link + reveal * w->reveal + frees * w->empty +
                           built * w->length + (built == 13) * 400;
                int score = gain - split * (w->split + w->link) - (top < 0) * w->empty;
                if (split && join)
                    score -= built * w->length;
                if (split && !reveal && !frees)
                    score -= 30;
                if (left && !split)
                    score += 15;
                if (reveal)
                    score += 12 - 2 * src->down;
                if (top >= 0 && !join)
                    score -= 12;
                if (left && rank(src->face[left - 1]) == rank(face) + 1 && !split)
                    score -= 20;
                if (top < 0 && empty == 1 && v->stock && !reveal)
                    score += 12;
                out[n++] = (Option){{i, j, k}, score, split, gain, 0};
            }
        }
    }
    if (!empty && v->stock) {
        (*legal)++;
        out[n++] = (Option){{-1, -1, 0}, w->stock, 0, 0, 0};
    }
    return n;
}
static int future(const View *v, Action a, const Weights *w) {
    if (a.from < 0)
        return 0;
    View copy = *v;
    simulate(&copy.col[a.from], &copy.col[a.to], a.count);
    Option opts[MAX_OPTIONS];
    int legal = 0, n = options(&copy, w, opts, &legal), best = -35;
    for (int j = 0; j < n; j++) {
        if (opts[j].a.from == a.to && opts[j].a.to == a.from)
            continue;
        if (opts[j].score > best)
            best = opts[j].score;
    }
    return best;
}
Action choose(const View *v, Policy *p, Decision *d) {
    const Weights *w = &weights[p->bot];
    Option opts[MAX_OPTIONS];
    int n = options(v, w, opts, &d->legal);
    if (!n)
        return (Action){-2, 0, 0};
    uint64_t cols[COLS], key = (v->stock + 1) * 313ULL + v->runs;
    for (int i = 0; i < COLS; i++) {
        cols[i] = col_key(&v->col[i], i);
        key += cols[i];
    }
    p->visited[p->turn] = key;
    int viable = 0;
    for (int j = 0; j < n; j++) {
        Option *o = &opts[j];
        Action a = o->a;
        if (a.from >= 0) {
            Column src = v->col[a.from], dst = v->col[a.to];
            int collected = simulate(&src, &dst, a.count);
            o->next = key - cols[a.from] - cols[a.to] + col_key(&src, a.from) + col_key(&dst, a.to);
            if (!collected)
                for (int t = 0; t <= p->turn; t++)
                    if (p->visited[t] == o->next) {
                        o->score -= 1000;
                        break;
                    }
        }
        unsigned roll = mix((unsigned)key ^ p->noise ^ mix(j + 1));
        o->score += roll % (unsigned)w->noise;
        if (o->score >= 20 && a.from >= 0)
            viable++;
    }
    d->choices = viable;
    int best = -1, second = -1;
    for (int j = 0; j < n; j++) {
        Option *o = &opts[j];
        if (p->bot == 6 && o->score >= -100)
            o->score += future(v, o->a, w) / 2;
        if (best < 0 || o->score > opts[best].score) {
            second = best;
            best = j;
        } else if (second < 0 || o->score > opts[second].score)
            second = j;
    }
    // Paired one-time interventions share the control's tie breaker.
    if (!p->applied && p->turn >= 3 && second >= 0 && viable >= 2) {
        if (p->intervention == 1 && opts[second].a.from >= 0 && opts[best].a.from >= 0) {
            best = second;
            p->applied = 1;
        }
        if (p->intervention == 2 && opts[n - 1].a.from < 0 && opts[best].a.from >= 0) {
            best = n - 1;
            p->applied = 1;
        }
    }
    d->split = opts[best].split;
    d->tempting = opts[best].gain > 0;
    d->perturbed = p->applied;
    if (opts[best].score < -600)
        return (Action){-2, 0, 0};
    return opts[best].a;
}
