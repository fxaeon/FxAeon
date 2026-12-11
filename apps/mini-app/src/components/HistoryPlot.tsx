import { useId, type CSSProperties, type ReactNode, type Ref, type SVGProps } from 'react';
import styles from './HistoryPlot.module.css';

type Props = {
  plotRef: Ref<HTMLDivElement>;
  width: number;
  ticks: [string, string, string];
  dates: string[];
  slider: SVGProps<SVGSVGElement>;
  children: ReactNode;
};

/** The 148-unit SVG is centered in the 152px well. Keep the badge 5px
 * clear of its guide, flipping below it when there is no room above. */
export function HistoryAverage({ y, children }: { y?: number; children: ReactNode }) {
  const side = y === undefined ? undefined : y < 23 ? 'below' : 'above';
  return <div className={styles.averageLabel} data-side={side} style={{ top: y === undefined ? undefined : y + 2 }}>
    {children}
  </div>;
}

/** The slider and its measured container share a coordinate system. */
export function HistoryPlot({ plotRef, width, ticks, dates, slider, children }: Props) {
  const notchId = useId();
  return <div className={styles.axes}>
    <div ref={plotRef} className={styles.track} style={{ '--date-notch': `url(#${notchId})` } as CSSProperties}>
      <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0} {...slider}>
        <g aria-hidden="true" className={styles.grid}>
          {[14, 70, 126].map(y => <line key={y} x1={8} x2={width - 8} y1={y} y2={y} />)}
          {dates.map((_, index) => {
            const x = 8 + (width - 16) * index / Math.max(1, dates.length - 1);
            return <line key={`date-${index}`} x1={x} x2={x} y1={126} y2={130} />;
          })}
        </g>
        {children}
        <defs aria-hidden="true">
          <marker id={notchId} markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="15" refX="6" refY="0">
            <polygon className={styles.notch} points="2,9 6,3 10,9" />
          </marker>
        </defs>
      </svg>
    </div>
    <div className={styles.scale} role="group" aria-label="Value axis">
      {ticks.map((tick, index) => <span key={index}>{tick}</span>)}
    </div>
    <div className={styles.dates} role="group" aria-label="Chart dates">
      <div className={styles.dateTicks}>
        {dates.map((tick, index) => <span key={index}>{tick}</span>)}
      </div>
    </div>
  </div>;
}
