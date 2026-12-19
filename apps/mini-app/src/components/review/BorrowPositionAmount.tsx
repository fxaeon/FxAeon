import { positionTokenPresentation } from '@/lib/positionPresentation';
import { MissingValue } from '@/components/MissingValue';

/** Noninteractive compact summary for the manager trigger/summary. */
export function BorrowPositionAmount({ raw, decimals, symbol }: { raw: bigint; decimals: number; symbol: string }) {
  const amount = positionTokenPresentation(raw, decimals, true);
  if (amount.exact === null) return <MissingValue width="md" status="unavailable" announce={false} label="Position amount unavailable" />;
  return <span>{amount.text} {symbol}</span>;
}
