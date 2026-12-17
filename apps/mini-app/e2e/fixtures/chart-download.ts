import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';

export async function downloadChart(region: Locator) {
  const trigger = region.getByRole('button', { name: 'Download chart', exact: true });
  const page = region.page();
  const capture = await page.evaluateHandle(() => {
    const labels: string[] = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.width === 1440 && this.canvas.height === 810) labels.push(args[0]);
      return original.apply(this, args);
    };
    return { labels, restore: () => { CanvasRenderingContext2D.prototype.fillText = original; } };
  });
  try {
    const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()]);
    const name = file.suggestedFilename();
    const bytes = await readFile((await file.path())!);
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1440, 810]);
    await test.info().attach(name, { body: bytes, contentType: 'image/png' });
    const labels = await capture.evaluate(state => state.labels);
    // Only the title, unit, selected period and two brand labels accompany the axes.
    const axisLabel = /^[+-]?\d[\d,]*(?:\.\d+)?(?:E[+-]?\d+|[smhd])?$/;
    const headings = labels.filter(label => !axisLabel.test(label));
    expect(headings).toEqual(expect.arrayContaining(['FxAeon', 'fxaeon.com']));
    expect(headings).toHaveLength(5);
    return { name, bytes, labels };
  } finally {
    await capture.evaluate(state => state.restore());
    await capture.dispose();
  }
}
