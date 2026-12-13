// Rebuilds public/vendor/motion-mini.js: Motion's mini animate (motion.dev, MIT), about 3 KB gzipped.
//   pnpm vendor
import { build } from 'esbuild';

await build({
  stdin: { contents: "export { animate } from 'motion/mini';", resolveDir: process.cwd() },
  bundle: true,
  minify: true,
  format: 'esm',
  legalComments: 'none',
  banner: { js: '/*! Motion (https://motion.dev) mini animate, MIT License, Copyright (c) 2024 Motion B.V. */' },
  outfile: 'public/vendor/motion-mini.js',
});
console.log('Wrote public/vendor/motion-mini.js');
