import { readFile } from 'node:fs/promises';
import { expect, type Locator } from '@playwright/test';

export async function downloadChart(region: Locator) {
  const trigger = region.getByRole('button', { name: 'Download chart', exact: true });
  const [file] = await Promise.all([region.page().waitForEvent('download'), trigger.click()]);
  const bytes = await readFile((await file.path())!);
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1440, 810]);
  return { name: file.suggestedFilename(), bytes };
}
