import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function readTestStackStatus() {
  const workdir = '.test-stack';
  const toml = readFileSync(`${workdir}/supabase/config.toml`, 'utf8');
  const projectId = toml.match(/^project_id = "(lumiere-quality-test-[a-f0-9-]+)"$/m);
  const apiPort = toml.match(/^\[api\][^[]*?^port = (\d+)$/m)?.[1];
  if (!projectId || !apiPort || apiPort === '54321') throw new Error('Unexpected test stack configuration.');

  const windows = process.platform === 'win32';
  const status = spawnSync(windows ? 'npx.cmd' : 'npx', ['supabase', 'status', '--workdir', workdir, '-o', 'json'], {
    encoding: 'utf8',
    shell: windows,
  });
  if (status.status !== 0) throw new Error('Start the disposable test stack first.');
  const config = JSON.parse(status.stdout);
  if (config.API_URL !== `http://127.0.0.1:${apiPort}`) throw new Error('Unexpected test backend.');
  return config;
}
