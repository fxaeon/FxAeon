'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { DecimalInput } from '@/components/DecimalInput';
import { MissingValue } from '@/components/MissingValue';
import { useUsdPrices } from '@/components/PriceProvider';
import type { TokenBalanceView } from '@/components/ProtocolForm';
import { calculateFractionDecimal, compareExactDecimals, decimalInputError, formatBalanceDecimal, positiveDecimal, tokenAmountForUsd, usdEntryForToken } from '@/lib/amount';
import { useAmountUnit } from '@/lib/amountUnit';
import { freshDisplayPrices } from '@/lib/displayPrices';
import { priceKeyForSymbol, formatUsd, usdValueForDecimal } from '@/lib/prices';
import { haptic } from '@/lib/telegram';
import styles from './Move.module.css';

const percentages = [25, 50, 75, 100] as const;

/** The draft and shortcuts always carry exact token quantities, including in dollar-entry mode. */
export function MoveAmountField({ amount, onChange, symbol, balance, network, asset }: {
  amount: string; onChange: (amount: string) => void; symbol: string; balance?: TokenBalanceView;
  network: ReactNode; asset: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLDivElement>(null);
  const [unit, toggle] = useAmountUnit();
  const prices = useUsdPrices();
  const key = priceKeyForSymbol(symbol);
  const price = key ? freshDisplayPrices(prices)[key] : undefined;
  const dollars = unit === 'usd' && price !== undefined;
  const [cash, setCash] = useState<{ raw: string; token: string } | null>(null);
  const [inputError, setInputError] = useState('');
  const available = balance?.status === 'ready' ? balance.amount : null;
  const spendable = Boolean(available && positiveDecimal(available, 18));
  const valid = positiveDecimal(amount, 18);
  const issue = inputError || decimalInputError(amount, 18)
    || (available && valid && compareExactDecimals(amount, available, 18) === 1 ? `Amount exceeds your available ${formatBalanceDecimal(available)} ${symbol}.` : '');
  const presets = percentages.map(pct => calculateFractionDecimal(available, pct, 18));
  const selected = valid ? presets.map(preset => compareExactDecimals(preset, valid, 18)).lastIndexOf(0) : -1;
  const shown = dollars ? (cash?.token === amount ? cash.raw : usdEntryForToken(amount, price)) : amount;
  const worth = !amount || /^0*\.?0*$/.test(amount) ? 0 : valid ? usdValueForDecimal(valid, price) : null;

  function applyPreset(value: string) {
    haptic('selection');
    setCash(null);
    setInputError('');
    onChange(value);
  }

  function edit(raw: string) {
    if (!dollars) { setCash(null); onChange(raw); return; }
    // Use the production conversion precision and rounding used by the other action forms.
    if (/\.\d{3,}$/.test(raw)) return;
    const token = raw ? tokenAmountForUsd(raw, price!, 18) : '';
    setCash({ raw, token });
    onChange(token);
  }

  return <div data-amount-field="move" aria-label="Bridge amount">
    <div className={styles.sourceHeader}>
      <label htmlFor={id}>{network}</label>
      <div className={styles.shortcuts} role="group" aria-label="Amount shortcuts">
        {percentages.map((pct, index) => <button key={pct} type="button" disabled={!spendable}
          aria-pressed={selected === index} aria-label={pct === 100 ? 'Use 100% of available balance' : undefined}
          onClick={() => applyPreset(presets[index])}><span>{pct === 100 ? 'Max' : `${pct}%`}</span></button>)}
      </div>
    </div>
    <div className={styles.entryRow}>
      <div ref={input} className={styles.amountEntry}>
        {dollars && <span aria-hidden="true">$</span>}
        <DecimalInput id={id} value={shown} onValueChange={edit} onInvalidInput={setInputError}
          placeholder="0.00" autoComplete="off" spellCheck={false} required data-precise={shown.length >= 13 || undefined}
          aria-label={`Amount in ${dollars ? 'US dollars' : symbol}`} aria-invalid={Boolean(issue)}
          aria-describedby={issue ? `${id}-error` : undefined} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
              event.currentTarget.closest('[data-flow-stage]')?.querySelector<HTMLButtonElement>('.reviewTrigger button:enabled')?.click();
            }
          }} />
      </div>
      {asset}
    </div>
    <div className={styles.entryFooter}>
      {price !== undefined ? <button type="button" data-unit-swap={dollars ? 'token' : 'usd'} aria-pressed={dollars}
        aria-label={dollars ? `Enter amount in ${symbol}` : 'Enter amount in US dollars'}
        onClick={() => { haptic('selection'); setCash(null); toggle(); requestAnimationFrame(() => { const field = input.current?.querySelector('input'); field?.focus(); field?.select(); }); }}>
        {dollars ? `${formatBalanceDecimal(amount || '0')} ${symbol}` : worth === null ? 'USD' : formatUsd(worth)}
        <ArrowLeftRight size={12} aria-hidden="true" />
      </button> : <span>{worth === 0 ? '$0.00' : <MissingValue width="sm" status={prices.status === 'loading' ? 'loading' : 'unavailable'} label="USD value unavailable" />}</span>}
      <button className={styles.balanceButton} type="button" disabled={!spendable} onClick={() => applyPreset(presets[3])}
        title={available != null ? `${available} ${symbol} · Use maximum` : balance?.reason}>
        Bal: {available != null ? `${formatBalanceDecimal(available)} ${symbol}` : balance?.status === 'disconnected' ? '—'
          : <MissingValue width="sm" status={balance?.status === 'loading' ? 'loading' : 'unavailable'} label="Available balance" />}
      </button>
    </div>
    {issue && <p role="alert" id={`${id}-error`} className={styles.fieldError}>{issue}</p>}
  </div>;
}
