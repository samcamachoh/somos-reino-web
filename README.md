# somos-reino-web

Static site for Somos Reino Church, deployed on Vercel.

- The pages at the root are Spanish. Put the English next to it in `data-en` (text), `data-en-label` (aria-label), `data-en-alt` (alt) or `data-en-title` (title).
- `scripts/build-en.cjs` builds the English pages in `en/` from those attributes on every deploy. Don't edit `en/`. English page titles, descriptions and event descriptions live in that script.
- New dated event: add the row to `index.html` and `events.html`, an `Event` to the structured data in `events.html`, and its English description to `scripts/build-en.cjs`.
- Tests: `node --test tests/*.cjs`
