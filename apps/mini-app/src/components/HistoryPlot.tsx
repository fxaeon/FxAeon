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

/** The slider and its measured container share a coordinate system. Tick
 * labels occupy a separate column, even when the selected unit changes. */
export function HistoryPlot({ plotRef, width, ticks, dates, slider, children }: Props) {
  const notchId = useId();
  return <div className={styles.axes}>
    <div ref={plotRef} className={styles.track} style={{ '--date-notch': `url(#${notchId})` } as CSSProperties}>
      <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0} {...slider}>
        {[14, 70, 126].map(y => <line key={y} x1={8} x2={width - 8} y1={y} y2={y} className={styles.rule} />)}
        {children}
        <defs aria-hidden="true">
          <marker id={notchId} markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="15" refX="6" refY="0">
            <polyline className={styles.notch} points="1,13 6,6 11,13" />
          </marker>
        </defs>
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
