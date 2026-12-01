import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';

// A separate project/config prevents test resets from targeting the developer's stack.
const root = resolve(import.meta.dirname, '..');
const target = resolve(root, '.test-stack');
mkdirSync(resolve(target, 'supabase'), { recursive: true });
let config = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');
const projectId = `lumiere-quality-test-${randomUUID().slice(0, 12)}`;
config = config.replace(/^project_id = .*/m, `project_id = "${projectId}"`);
const portPattern = /\b(?:5432[0-9]|8083)\b/g;
const ports = [...new Set(config.match(portPattern))];
const listeners = [];
try {
  // Hold all candidate sockets until each port is assigned, so this stack never reuses a port.
  for (const port of ports) {
    const server = createServer();
    listeners.push(server);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen({ port: 0, host: '0.0.0.0', exclusive: true }, resolve);
    });
  }
  const replacements = new Map(ports.map((port, index) => [port, listeners[index].address().port]));
  config = config.replace(portPattern, port => String(replacements.get(port)));
} finally {
  await Promise.all(listeners.filter(server => server.listening)
    .map(server => new Promise(resolve => server.close(resolve))));
}
config = config.replace(/\[auth.external.google\][\s\S]*?(?=\n\[)/, '[auth.external.google]\nenabled = false\nclient_id = ""\nsecret = ""\n');
// Synthetic credentials only; production OAuth is not part of the routine suite.
writeFileSync(resolve(target, 'supabase/config.toml'), config);
for (const directory of ['migrations', 'functions']) {
  cpSync(resolve(root, 'supabase', directory), resolve(target, 'supabase', directory), { recursive: true });
}
// Server validation still imports the existing pure validation/domain contracts from src.
cpSync(resolve(root, 'src'), resolve(target, 'src'), { recursive: true });
cpSync(resolve(root, 'supabase/tests'), resolve(target, 'supabase/tests'), { recursive: true });
// pg_prove mounts the tests directory only. Embed the exact committed migration on preparation,
// rather than maintaining a second migration implementation or relying on container host paths.
for (const name of readdirSync(resolve(target, 'supabase/tests'))) {
  if (!name.endsWith('.sql')) continue;
  const path = resolve(target, 'supabase/tests', name);
  const sql = readFileSync(path, 'utf8').replace(/^\\ir \.\.\/migrations\/([a-zA-Z0-9_.-]+\.sql)\s*$/gm,
    (_, migration) => readFileSync(resolve(root, 'supabase/migrations', migration), 'utf8'));
  writeFileSync(path, sql);
}
console.log(`Prepared disposable ${projectId} stack in .test-stack.`);
