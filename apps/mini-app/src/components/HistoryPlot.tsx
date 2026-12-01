import type { ReactNode, Ref, SVGProps } from 'react';
import styles from './HistoryPlot.module.css';

type Props = {
  plotRef: Ref<HTMLDivElement>;
  width: number;
  ticks: [string, string, string];
  dates: string[];
  slider: SVGProps<SVGSVGElement>;
  children: ReactNode;
};

/** The slider and its measured container share a coordinate system. Tick
 * labels occupy a separate column, even when the selected unit changes. */
export function HistoryPlot({ plotRef, width, ticks, dates, slider, children }: Props) {
  return <div className={styles.axes}>
    <div ref={plotRef} className={styles.track}>
      <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0} {...slider}>
        {[14, 70, 126].map(y => <line key={y} x1={8} x2={width - 8} y1={y} y2={y} className={styles.rule} />)}
        {children}
      </svg>
    </div>
    <div className={styles.scale} role="group" aria-label="Value axis">
      {ticks.map((tick, index) => <span key={index}>{tick}</span>)}
    </div>
    <div className={styles.dates} role="group" aria-label="Chart dates">
      {dates.map((tick, index) => <span key={index}>{tick}</span>)}
    </div>
  </div>;
}
