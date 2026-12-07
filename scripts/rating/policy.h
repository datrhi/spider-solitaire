// The only interface available to the policy. Face codes are suit * 13 + rank.
#ifndef SPIDER_POLICY_H
#define SPIDER_POLICY_H
#include <stdint.h>
#define COLS 10
#define UNKNOWN 52
#define MAX_TURNS 256
typedef struct {
    unsigned char face[104], n, down;
} Column;
typedef struct {
    Column col[COLS];
    int stock, runs;
} View;
typedef struct {
    int from, to, count;
} Action;
typedef struct {
    int choices, split, tempting, perturbed, legal;
} Decision;
typedef struct {
    uint64_t visited[MAX_TURNS];
    int turn, bot, variant, intervention, applied;
    unsigned noise;
} Policy;
Action choose(const View *view, Policy *player, Decision *decision);
#endif
