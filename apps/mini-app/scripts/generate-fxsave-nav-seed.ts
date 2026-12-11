import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PublicClient } from 'viem';
import { getEthereumClient, assertPublicClientChain } from '../src/lib/fx/clients';
import { isLocalForkMode } from '../src/lib/fx/config';
import { FX_SAVE_TOKEN_ADDRESS } from '../src/lib/fxSaveApy';
import { fetchFxSaveShareHistory, protocolReader, HISTORY_DAY_MS } from '../src/lib/fxSaveShareHistory';
import { seedPath, validateNavSeed } from '../src/lib/fxSaveNavSeed';

export async function generate(outputDirectory: string) {
  if (isLocalForkMode()) throw new Error('Fixture mode');
  const client = getEthereumClient();
  await assertPublicClientChain(client, 1);
  const finalized = await (client as unknown as PublicClient).getBlock({ blockTag: 'finalized' });
  const archive = protocolReader();
  const points = await fetchFxSaveShareHistory(undefined, 90, {
    deadlineMs: 45_000,
    reader: {
      ...archive, head: async () => finalized.number,
      sample: async number => {
        const result = await archive.sample(number);
        if (number === finalized.number && (!Array.isArray(result) || result[0] !== finalized.timestamp)) {
          throw new Error('Finalized block timestamp mismatch');
        }
        return result;
      },
    },
  });
  const now = Date.now();
  const seed = validateNavSeed({
    version: 1, chainId: 1, contract: FX_SAVE_TOKEN_ADDRESS, generatedAt: now,
    finalized: { number: Number(finalized.number), hash: finalized.hash, timestamp: Number(finalized.timestamp) * 1000 },
    points,
  }, now);
  if (!seed) throw new Error('Incomplete finalized history');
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
