# Credits

Third-party pieces in the Corner Desk dashboard, with their sources and licenses.

| What | Where it is used | Source | License |
|---|---|---|---|
| Motion, mini `animate` (v15.0.2) | The print choreography: a new cycle ticket drops from the rail, the cycle's posts feed out of the printer one after another, the reviewer's stamp comes down, new lessons print onto the roll. Bundled to `public/vendor/motion-mini.js` (about 3 KB gzipped) by `pnpm vendor`. | https://motion.dev | MIT |
| nnnoise grain | The thermal-paper grain on every ticket (`--grain` in `public/index.html`): the generator's SVG filter output, recoloured to the ticket ink at 8% opacity. | https://www.fffuel.co/nnnoise/ | fffuel license (https://www.fffuel.co/license/): free for personal and commercial use, no attribution required |
| Lucide icons (flame, receipt, save) | Inlined SVG symbols on the buttons and the app label. | https://lucide.dev | ISC |
| Bricolage Grotesque | Headings and interface text, self-hosted from `@fontsource-variable/bricolage-grotesque`. | https://fonts.google.com/specimen/Bricolage+Grotesque | SIL Open Font License 1.1 |
| IBM Plex Mono | The ticket text, self-hosted from `@fontsource/ibm-plex-mono`. | https://fonts.google.com/specimen/IBM+Plex+Mono | SIL Open Font License 1.1 |
