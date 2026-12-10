// Dev server for the sync tests: Firebase Auth and Firestore are swapped for a shared in-memory fake.
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import base from './vite.config';
import { fileURLToPath } from 'node:url';

const cloud = new Map<string, { seq: number; data: unknown }>();
let seq = 0;
const fakeCloud: Plugin = {
  name: 'fake-cloud',
  configureServer(server) {
    server.middlewares.use('/__fake/', (req, res) => {
      const url = new URL(req.url ?? '', 'http://x');
      if (url.pathname === '/batch') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          for (const [col, id, data] of JSON.parse(body)) cloud.set(`${col}/${id}`, { seq: ++seq, data });
          res.end('{}');
        });
        return;
      }
      if (url.pathname === '/reset') { cloud.clear(); res.end('{}'); return; }
      const col = url.searchParams.get('col') ?? '';
      const since = Number(url.searchParams.get('since') ?? 0);
      const docs = [...cloud].filter(([k, v]) => k.startsWith(col + '/') && v.seq > since).map(([k, v]) => ({ id: k.slice(col.length + 1), data: v.data }));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ seq, docs }));
    });
  },
};

export default mergeConfig(base, defineConfig({
  plugins: [fakeCloud],
  resolve: { alias: {
    'firebase/firestore': fileURLToPath(new URL('./tests/fake/firestore.ts', import.meta.url)),
    'firebase/auth': fileURLToPath(new URL('./tests/fake/auth.ts', import.meta.url)),
  } },
  server: { port: 5191 },
}));
