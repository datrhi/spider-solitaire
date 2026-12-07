// Adapter linked only into the referee, never into policy.c.
#include "policy.h"
static void observe(View *v) {
    *v = (View){.stock = sp_stock(), .runs = sp_completed()};
    for (int i = 0; i < COLS; i++) {
        Column *c = &v->col[i];
        c->down = sp_column_down(i);
        for (int j = c->down; j < sp_column_length(i); j++)
            c->face[c->n++] = sp_card_face(sp_column_card(i, j));
    }
}
