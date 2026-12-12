import { defineConfig } from 'vite';
import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default defineConfig({
  root: 'web',
  publicDir: '../.generated',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:38411', ws: true } } },
  plugins: [{
    name: 'precompress-js', apply: 'build',
    writeBundle(options) {
      // 写盘后再压缩，确保包含 Vite 最终替换的动态导入地址。
      const dir = join(options.dir!, 'assets');
      for (const name of readdirSync(dir)) {
        if (name.endsWith('.js')) writeFileSync(join(dir, name + '.gz'), gzipSync(readFileSync(join(dir, name))));
      }
    }
  }]
});
