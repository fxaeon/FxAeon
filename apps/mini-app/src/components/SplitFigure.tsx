import styles from './SplitFigure.module.css';

/** Keep the formatted value selectable as one number, with quieter cents. */
export function SplitFigure({ value, fractionClassName = styles.fraction }: { value: string; fractionClassName?: string }) {
  const decimal = value.lastIndexOf('.');
  if (decimal < 0) return <span>{value}</span>;
  return <span>{value.slice(0, decimal)}<span className={fractionClassName}>{value.slice(decimal)}</span></span>;
}
