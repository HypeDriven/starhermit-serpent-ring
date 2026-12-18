// Native playtest runner: plays tests/playtest/<persona>.play through the
// real UI with the engine's render check and leaves every `save NAME` frame in
// out/playtest/<persona>/NAME.png. Used where the browser's canvas capture is
// blank. `node tools/playtest-native.mjs <persona>` (run it on the cluster:
// k3s-game.sh serpent-ring --cmd 'node tools/playtest-native.mjs <persona>' --fetch out/playtest/<persona>).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const persona = process.argv[2];
if (!persona || !/^[a-z0-9-]+$/.test(persona)) { console.error('usage: node tools/playtest-native.mjs <persona>'); process.exit(2); }
const fallback = join(homedir(), 'sh/runtime/1.72.0/starhermit-1.72.0-linux-x86_64/starhermit');
const exe = process.env.STARHERMIT || (existsSync(fallback) ? fallback : null);
if (!exe) { console.error('no StarHermit runtime found'); process.exit(2); }
const out = join(root, 'out', 'playtest', persona);
mkdirSync(out, { recursive: true });
const script = join('tests', 'playtest', `${persona}.play`);
try {
  const text = execFileSync(exe, ['.', '--render-check', '--no-motion-blur', '--guest', '--script', script], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, STARHERMIT_RENDER_CHECK_PNG: out },
  });
  console.log(text.trim().split('\n').slice(-5).join('\n'));
  console.log(`ok - ${persona} played; frames in out/playtest/${persona}`);
} catch (e) {
  console.log(`not ok - ${persona}\n${String(e.stderr || e.stdout || e.message || e).trim()}`);
  process.exit(1);
}
