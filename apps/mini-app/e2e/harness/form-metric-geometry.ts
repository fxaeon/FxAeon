import { writeFile } from 'node:fs/promises';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** Record the same controls in one mounted form while a read settles or retries. */
export function trackFormLandmarks(page: Page, info: TestInfo, landmarks: Record<string, Locator>) {
  type Box = { x: number; y: number; width: number; height: number };
  const phases: Record<string, Record<string, Box>> = {};
  let baseline: Record<string, Box> | undefined;
  return async (phase: 'ready' | 'loading' | 'stale' | 'failed' | 'retry' | 'recovered') => {
    const boxes: Record<string, Box> = {};
    for (const [name, locator] of Object.entries(landmarks)) {
      boxes[name] = await locator.evaluate(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        // Product shells can scroll inside the viewport when a retry takes focus.
        let left = x, top = y;
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          left += parent.scrollLeft;
          top += parent.scrollTop;
        }
        return { x: left, y: top, width, height };
      });
    }
    phases[phase] = boxes;
    baseline ??= boxes;
    await page.screenshot({ path: info.outputPath(phase + '.png'), animations: 'disabled' });
    await writeFile(info.outputPath('landmarks.json'), JSON.stringify(phases, null, 2));
    for (const [name, box] of Object.entries(boxes)) {
      expect(box.width, name).toBeGreaterThan(0);
      expect(box.height, name).toBeGreaterThan(0);
      for (const dimension of ['x', 'y', 'width', 'height'] as const) {
        expect.soft(Math.abs(box[dimension] - baseline[name][dimension]), phase + ' ' + name + ' ' + dimension).toBeLessThanOrEqual(1);
      }
    }
  };
}

/** The actions and metadata must share a row and remain separate touch targets. */
export async function expectMetadataRow(items: Locator[]) {
  const boxes = await Promise.all(items.map(item => item.evaluate(element => {
    const box = element.getBoundingClientRect();
    return { x: box.x, right: box.right, middle: box.y + box.height / 2, width: box.width, height: box.height,
      control: element.matches('a,button'), viewport: innerWidth };
  })));
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBeGreaterThan(0);
    expect(Math.abs(box.middle - boxes[0].middle)).toBeLessThan(2);
    expect(box.x).toBeGreaterThanOrEqual(index ? boxes[index - 1].right - 1 : 0);
    expect(box.right).toBeLessThanOrEqual(box.viewport);
    if (box.control) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  }
}

/** Check real dt/dd rows after their source data has settled. */
export async function expectFormMetricRows(rows: Locator, options: { allowStacked?: boolean } = {}) {
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  const heights: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    await row.scrollIntoViewIfNeeded();
    const geometry = await row.evaluate(element => {
      const label = element.querySelector('dt')!.getBoundingClientRect();
      const value = element.querySelector('dd')!.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const controls = [...element.querySelectorAll<HTMLElement>('button,summary')].map(control => {
        const box = control.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { width: box.width, height: box.height, minHeight: Number.parseFloat(getComputedStyle(control).minHeight),
          hit: hit === control || Boolean(hit && control.contains(hit)) };
      });
      return { text: element.textContent, labelRight: label.right, valueLeft: value.left, labelBottom: label.bottom, valueTop: value.top, left: rect.left, right: rect.right,
        height: rect.height, overflow: element.scrollWidth - element.clientWidth, controls };
    });
    expect(geometry.labelRight <= geometry.valueLeft + 1 || Boolean(options.allowStacked && geometry.labelBottom <= geometry.valueTop + 1), `Metric labels and values remain separate horizontally or after accessible reflow: ${JSON.stringify(geometry)}`).toBe(true);
    expect(geometry.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.right).toBeLessThanOrEqual(await row.page().evaluate(() => innerWidth) + 1);
    expect(geometry.overflow, 'Wrapped metrics must remain within their row').toBeLessThanOrEqual(1);
    for (const control of geometry.controls) {
      expect(control.width).toBeGreaterThanOrEqual(24);
      expect(control.height).toBeGreaterThanOrEqual(24);
      expect(control.minHeight, 'Global 44px rules must not expand compact inline controls').toBeLessThanOrEqual(24);
      expect(control.hit, 'Compact metric controls retain an unobscured center').toBe(true);
    }
    heights.push(geometry.height);
  }
  return heights;
}

/** Model text enlargement without changing accepted amounts or label content. */
export async function enlargeFormText(page: Page) {
  await page.evaluate(() => {
    const text = [...document.querySelectorAll<HTMLElement>('body *')].filter(element => !element.closest('svg')
      && [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
      .map(element => ({ element, size: Number.parseFloat(getComputedStyle(element).fontSize) }));
    for (const { element, size } of text) element.style.setProperty('font-size', `${size * 2}px`, 'important');
  });
}
