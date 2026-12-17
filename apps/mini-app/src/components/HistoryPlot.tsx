import { memo, type CSSProperties, type ReactNode, type Ref, type SVGProps } from 'react';
import { useChartInspection } from './useChartInspection';
import styles from './HistoryPlot.module.css';

const fractions = [0, .25, .5, .75, 1];

type AxisProps = {
  ticks: [string, string, string];
  startMs: number;
  endMs: number;
  dateFormat: Intl.DateTimeFormat;
};

type Props = AxisProps & {
  id: string;
  plotRef: Ref<HTMLDivElement>;
  width: number;
  slider: SVGProps<SVGSVGElement>;
  children: ReactNode;
};

// Keep frequent pointer and keyboard updates below the queries, controls and
// export actions. Only the plot and its selected observation depend on them.
type InspectorProps = Parameters<typeof useChartInspection>[0] & {
  children: (inspection: ReturnType<typeof useChartInspection>) => ReactNode;
};

export function HistoryInspector({ children, ...options }: InspectorProps) {
  const inspection = useChartInspection(options);
  return children(inspection);
}

const Axes = memo(function Axes({ ticks, startMs, endMs, dateFormat }: AxisProps) {
  return <>
    <div className={styles.scale} role="group" aria-label="Value axis">
      {ticks.map((tick, index) => <span key={index}>{tick}</span>)}
    </div>
    <div className={styles.dates} role="group" aria-label="Chart dates">
      <div className={styles.dateTicks}>
        {fractions.map(fraction => <span key={fraction}>{dateFormat.format(startMs + (endMs - startMs) * fraction)}</span>)}
      </div>
    </div>
  </>;
});

const Grid = memo(function Grid({ id, width }: { id: string; width: number }) {
  return <>
    <defs aria-hidden="true">
      <linearGradient id={id + '-fill'} x1="0" y1="14" x2="0" y2="126" gradientUnits="userSpaceOnUse">
        <stop stopColor="currentColor" stopOpacity=".16" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
      <marker id={id + '-notch'} markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="15" refX="6" refY="0">
        <polygon className={styles.notch} points="2,9 6,3 10,9" />
      </marker>
    </defs>
    <g aria-hidden="true" className={styles.grid}>
      {fractions.map(fraction => {
        const x = 8 + (width - 16) * fraction;
        return <line key={fraction} x1={x} x2={x} y1={136} y2={140} />;
      })}
    </g>
  </>;
});

/** The slider and its measured container share a coordinate system. */
export function HistoryPlot({ id, plotRef, width, slider, children, ...axes }: Props) {
  return <div className={styles.axes}>
    <div ref={plotRef} className={styles.track} style={{ '--date-notch': `url(#${id}-notch)` } as CSSProperties}>
      <svg className={styles.plot} viewBox={`0 0 ${width} 148`} role="slider" tabIndex={0} aria-describedby={id + '-hint'} {...slider}>
        <Grid id={id} width={width} />
        {children}
      </svg>
    </div>
    <Axes {...axes} />
    <span id={id + '-hint'} className="sr-only">Drag horizontally or use arrow keys to inspect observations. Swipe vertically to scroll. Home and End select the first and last observations. Escape clears the selection. Dates are UTC.</span>
  </div>;
}
