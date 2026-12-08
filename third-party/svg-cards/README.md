# SVG-cards portraits

Artwork by David Bellot, Huub de Beer and SVG-cards contributors, LGPL-2.1.
Upstream: https://github.com/htdebeer/SVG-cards (version 4.0.2).

`source.svg` is the original editable vector source. `png/` contains the original
2x court-card renders. `scripts/build-court-art.py` extracts and resizes the upper
portrait panels and embeds WebP images in `modern/court-art.js`. Regenerate with
Python 3 and Pillow. The surrounding card face and rank are drawn by our UI.
