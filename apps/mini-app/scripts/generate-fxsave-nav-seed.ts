import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { type PublicClient } from 'viem';
import { getEthereumClient, assertPublicClientChain } from '../src/lib/fx/clients';
import { isLocalForkMode } from '../src/lib/fx/config';
import { FX_SAVE_TOKEN_ADDRESS } from '../src/lib/fxSaveApy';
import { fetchFxSaveShareHistory, protocolReader, HISTORY_DAY_MS, type NavHistoryReader } from '../src/lib/fxSaveShareHistory';
import { seedPath, validateNavSeed } from '../src/lib/fxSaveNavSeed';

async function collectFinalizedSeed() {
  const client = getEthereumClient();
  const readHead = async () => {
    await assertPublicClientChain(client, 1);
    return (client as unknown as PublicClient).getBlock({ blockTag: 'finalized' });
  };
  let finalized: Awaited<ReturnType<typeof readHead>> | undefined;
  const archive = protocolReader();
  // Leave time for Node startup and the atomic write under the workflow's 90s cap.
  const deadline = performance.now() + 80_000;
  let nextSlot = 0;
  let spacing = 60;
  let interrupted = false;
  // Six scan workers share one rate limit. After a failed RPC, allow in-flight
  // successes to reach the scanner's cache and stop scheduling fresh requests.
  async function paced<T>(read: () => Promise<T>): Promise<T> {
    const start = Math.max(nextSlot, performance.now());
    if (interrupted || start >= deadline) throw new Error('Archive pass stopped');
    nextSlot = start + spacing;
    const delay = start - performance.now();
    if (delay > 0) await sleep(delay);
    if (interrupted || performance.now() >= deadline) throw new Error('Archive pass stopped');
    try { return await read(); }
    catch (error) { interrupted = true; throw error; }
  }
  // Reader identity scopes the scanner's verified block, timestamp and NAV
  // caches. Keep it and the finalized head pinned across all passes.
  const reader: NavHistoryReader = {
    head: async () => finalized!.number,
    blockTimestamp: block => paced(() => archive.blockTimestamp(block)),
    sample: async block => {
      const result = await paced(() => archive.sample(block));
      if (block === finalized!.number && (!Array.isArray(result) || result[0] !== finalized!.timestamp)) {
        throw new Error('Finalized block timestamp mismatch');
      }
      return result;
    },
  };
  for (let pass = 0; pass < 3; pass++) {
    if (pass > 0) {
      // The normal transport cools a throttled endpoint down for five seconds.
      const cooldown = pass === 1 ? 5_500 : 7_000;
      if (performance.now() + cooldown >= deadline) break;
      await sleep(cooldown);
      spacing = 90;
      interrupted = false;
    }
    try {
      finalized ??= await paced(readHead);
      const remaining = deadline - performance.now();
      if (remaining <= 0) break;
      const points = await fetchFxSaveShareHistory(undefined, 90, { reader, deadlineMs: remaining });
      const now = Date.now();
      const seed = validateNavSeed({
        version: 1, chainId: 1, contract: FX_SAVE_TOKEN_ADDRESS, generatedAt: now,
        finalized: { number: Number(finalized.number), hash: finalized.hash, timestamp: Number(finalized.timestamp) * 1000 },
        points,
      }, now);
      if (seed) return seed;
    } catch (error) {
      if (!interrupted) throw error;
    }
    if (!interrupted) break;
  }
  throw new Error('Incomplete finalized history');
}

export async function generate(outputDirectory: string) {
  if (isLocalForkMode()) throw new Error('Fixture mode');
  const seed = await collectFinalizedSeed();
  const boundary = Math.floor(seed.finalized.timestamp / HISTORY_DAY_MS) * HISTORY_DAY_MS;
  const output = join(outputDirectory, seedPath(boundary));
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output + '.tmp', JSON.stringify(seed), 'utf8');
  await rename(output + '.tmp', output);
  return boundary;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generate(fileURLToPath(new URL('../public/', import.meta.url))).then(console.log).catch(() => {
    // Provider errors can contain credentials. Only the success path emits a build flag.
    console.error('Optional fxSAVE NAV seed unavailable. The chart will use its live archive reader.');
    process.exitCode = 1;
  });
}
