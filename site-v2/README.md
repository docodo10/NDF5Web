# NDF5 home page, version 2 (work in progress)

A redesign of the www.ndf5.com home page ("Home page v2, film studio"), imported on 2026-12-23 from the design canvas "NDF5 hero options".

- `index.html`: the v2 home page. Plain HTML and CSS, no build step. Open it in a browser. Opened straight from disk, the hero uses its simpler opening, because browsers block the magnifier effect there; use a local server (`python3 -m http.server`) to see all of it.
- `motion.css` and `motion.js`: the animation layer. No library. `index.html` turns it on only when the device allows motion, so the page is complete without it (reduced motion, JavaScript off, or a failed download).
- `assets/`: the images it uses. Photos are the site's own full-colour originals from `locations-L2-assets/images/`. `jet-sea.webp` and `jet-plane.webp` are `tdi-jet-view.webp` split in two so the jet can fly. `hero-family.webp` and `char-lenny-white.webp` are drawn from the cut-outs in `assets/characters/`. `hero-eye.webp` is only for the opening: a grey sheet with the portrait's tones, Domenico's eye in detail and the word DRAGO; `motion.js` turns it into dots.
- `design-source/`: the original canvas files, unchanged, for reference: the first home page (red poster), five hero options and three character layouts. Their images (`/_blob/...`) are stored in the canvas, so these files do not display on their own.

## Not done yet

- Only the home page exists in the new design. Links to the inside pages open the current site.
- English only. The French, Spanish, Italian and Japanese links open the current site.

The live site is published from `main`. Merging this folder into `main` would make it reachable at www.ndf5.com/site-v2/.
