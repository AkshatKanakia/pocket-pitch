import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Stores career saves as JSON files in ./saves while the game runs through `npm run dev` or `npm run preview`,
 * so progress survives browser restarts and cleared site data. A static build (e.g. GitHub Pages) has no
 * /api/saves endpoint, and the game falls back to browser storage plus manual export/import.
 */
function saveFiles(): Plugin {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'saves');
  const file = (slot: number, kind: 'world' | 'meta') => path.join(dir, `slot-${slot + 1}${kind === 'meta' ? '.meta' : ''}.json`);
  const send = (res: ServerResponse, code: number, body: string, type = 'application/json') => {
    res.statusCode = code; res.setHeader('Content-Type', type); res.setHeader('Cache-Control', 'no-store'); res.end(body);
  };
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const m = /^\/?(\d)?\/?$/.exec((req.url ?? '/').split('?')[0]);
    if (!m) return send(res, 404, '{"error":"not found"}');
    const slot = m[1] != null ? Number(m[1]) : null;
    if (slot != null && (slot < 0 || slot > 2)) return send(res, 400, '{"error":"bad slot"}');
    fs.mkdirSync(dir, { recursive: true });
    try {
      if (req.method === 'GET' && slot == null) {
        const metas = [0, 1, 2].map(s => (fs.existsSync(file(s, 'meta')) ? JSON.parse(fs.readFileSync(file(s, 'meta'), 'utf8')) : null));
        return send(res, 200, JSON.stringify(metas));
      }
      if (slot == null) return send(res, 405, '{"error":"method not allowed"}');
      if (req.method === 'GET') {
        if (!fs.existsSync(file(slot, 'world'))) return send(res, 404, '{"error":"empty slot"}');
        return send(res, 200, fs.readFileSync(file(slot, 'world'), 'utf8'));
      }
      if (req.method === 'DELETE') {
        for (const k of ['world', 'meta'] as const) if (fs.existsSync(file(slot, k))) fs.unlinkSync(file(slot, k));
        return send(res, 200, '{"ok":true}');
      }
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', c => chunks.push(c as Buffer));
        req.on('end', () => {
          try {
            const { meta, world } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (!world || !meta) return send(res, 400, '{"error":"missing world or meta"}');
            // write to a temp file first so a crash mid-write can't corrupt the save
            const tmp = file(slot, 'world') + '.tmp';
            fs.writeFileSync(tmp, JSON.stringify(world));
            fs.renameSync(tmp, file(slot, 'world'));
            fs.writeFileSync(file(slot, 'meta'), JSON.stringify(meta));
            send(res, 200, '{"ok":true}');
          } catch (e) { send(res, 500, JSON.stringify({ error: String(e) })); }
        });
        return;
      }
      send(res, 405, '{"error":"method not allowed"}');
    } catch (e) { send(res, 500, JSON.stringify({ error: String(e) })); }
  };
  return {
    name: 'pocket-pitch-saves',
    configureServer(server) { server.middlewares.use('/api/saves', handler); },
    configurePreviewServer(server) { server.middlewares.use('/api/saves', handler); },
  };
}

export default defineConfig({
  base: './', // relative asset paths, so the build also works from a sub-folder such as GitHub Pages
  plugins: [saveFiles()],
});
