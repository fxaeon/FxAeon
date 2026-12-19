'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpDown } from 'lucide-react';
import shortcutStyles from '@/components/AmountShortcuts.module.css';
import { DecimalInput } from '@/components/DecimalInput';
import { MissingValue } from '@/components/MissingValue';
import { useUsdPrices } from '@/components/PriceProvider';
import type { TokenBalanceView } from '@/components/ProtocolForm';
import { calculateFractionDecimal, compareExactDecimals, decimalInputError, decimalToUnits, formatSignificantDecimal, positiveDecimal, tokenAmountForUsd } from '@/lib/amount';
import { useAmountUnit } from '@/lib/amountUnit';
import { compactAmountEntry } from '@/lib/amountEntryPresentation';
import { freshDisplayPrice } from '@/lib/displayPrices';
import { priceKeyForSymbol } from '@/lib/prices';
import { formatUsdCents } from '@/lib/positionValuation';
import { haptic } from '@/lib/telegram';
import styles from './Move.module.css';

const percentages = [25, 50, 75, 100] as const;

function dollarValue(amount: string, price: number | undefined) {
  if (!amount || /^(?:0+(?:\.0*)?|\.0+)$/.test(amount)) return { entry: amount ? '0' : '', estimate: '$0.00' };
  const units = decimalToUnits(amount, 18);
  if (units === null || price === undefined) return null;

  // Floor the editable cents before formatting. Even one wei below a cent
  // boundary must survive a balance shortcut or a price refresh.
  const [mantissa, exponent = '0'] = String(price).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const scale = 18 + fraction.length - Number(exponent) - 2;
  const numerator = units * BigInt(whole + fraction) * 10n ** BigInt(Math.max(0, -scale));
  const denominator = 10n ** BigInt(Math.max(0, scale));
  const cents = numerator / denominator;
  const remainder = cents % 100n;
  return {
    entry: remainder ? `${cents / 100n}.${String(remainder).padStart(2, '0')}` : String(cents / 100n),
    estimate: cents === 0n ? '<$0.01' : formatUsdCents((numerator + denominator / 2n) / denominator),
  };
}

/** The draft and shortcuts always carry exact token quantities, including in dollar-entry mode. */
export function MoveAmountField({ amount, onChange, symbol, balance, network, asset }: {
  amount: string; onChange: (amount: string) => void; symbol: string; balance?: TokenBalanceView;
  network: ReactNode; asset: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLDivElement>(null);
  const selectOnUnitChange = useRef(false);
  const [unit, toggle] = useAmountUnit();
  useLayoutEffect(() => {
    if (!selectOnUnitChange.current) return;
    selectOnUnitChange.current = false;
    const field = input.current?.querySelector('input');
    field?.focus();
    field?.select();
  }, [unit]);
  const prices = useUsdPrices();
  const key = priceKeyForSymbol(symbol);
  const price = key ? freshDisplayPrice(prices, key) : undefined;
  const worth = dollarValue(amount, price);
  const dollars = unit === 'usd' && price !== undefined && worth !== null;
  const [cash, setCash] = useState<{ raw: string; token: string; price: number; symbol: string } | null>(null);
  const [inputError, setInputError] = useState('');
  const showBalance = balance?.status !== 'disconnected';
  const available = balance?.status === 'ready' ? balance.amount : null;
  const spendable = Boolean(available && positiveDecimal(available, 18));
  const valid = positiveDecimal(amount, 18);
  const issue = inputError || decimalInputError(amount, 18)
    || (available && valid && compareExactDecimals(amount, available, 18) === 1 ? `Amount exceeds your available ${formatSignificantDecimal(available)} ${symbol}.` : '');
  const presets = useMemo(() => percentages.map(pct => {
    const value = calculateFractionDecimal(available, pct, 18);
    return { value, enabled: Boolean(positiveDecimal(value, 18)) };
  }), [available]);
  const selected = valid ? presets.map(preset => compareExactDecimals(preset.value, valid, 18)).lastIndexOf(0) : -1;
  const matchingDraft = cash?.token === amount && cash.price === price && cash.symbol === symbol;
  if (cash && !matchingDraft) setCash(null);
  const shown = dollars ? (matchingDraft ? cash.raw : worth.entry) : amount;
  const preview = dollars ? null : compactAmountEntry(shown, 18);
  const balanceDisplay = available != null ? formatSignificantDecimal(available) : null;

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
    const token = raw ? tokenAmountForUsd(raw, price, 18) : '';
    setCash({ raw, token, price, symbol });
    onChange(token);
  }

  return <div data-amount-field="move" aria-label="Bridge amount">
    <div className={styles.sourceHeader}>
      <label htmlFor={id}>{network}</label>
      <div className={shortcutStyles.shortcuts} role="group" aria-label="Amount shortcuts">
        {percentages.map((pct, index) => <button key={pct} type="button" disabled={!presets[index].enabled}
          aria-pressed={selected === index} aria-label={pct === 100 ? 'Use 100% of available balance' : undefined}
          onClick={() => applyPreset(presets[index].value)}><span>{pct === 100 ? 'Max' : `${pct}%`}</span></button>)}
      </div>
    </div>
    <div className={styles.entryRow}>
      <div ref={input} className={styles.amountEntry} style={{ '--entry-length': Math.max(shown.length, 4) + Number(dollars) } as CSSProperties}>
        {dollars && <span aria-hidden="true">$</span>}
        <DecimalInput id={id} value={shown} onValueChange={edit} onInvalidInput={setInputError}
          placeholder="0.00" autoComplete="off" spellCheck={false} required title={preview ? shown : undefined}
          aria-label={`Amount in ${dollars ? 'US dollars' : symbol}`} aria-invalid={Boolean(issue)}
          aria-describedby={issue ? `${id}-error` : undefined} aria-errormessage={issue ? `${id}-error` : undefined} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
              const action = event.currentTarget.closest('[data-flow-stage]')?.querySelector<HTMLButtonElement>('.reviewTrigger button');
              if (action && !action.disabled) {
                event.preventDefault();
                action.click();
              }
            }
          }} />
        {preview && <span className={styles.entryPreview} aria-hidden="true" style={{ '--entry-length': preview.length } as CSSProperties}>{preview}</span>}
      </div>
      {asset}
    </div>
    <div className={styles.entryFooter}>
      {price !== undefined && worth ? <button type="button" data-unit-swap={dollars ? 'token' : 'usd'} aria-pressed={dollars}
        aria-label={dollars ? `Enter amount in ${symbol}` : 'Enter amount in US dollars'}
        aria-description={dollars ? `${amount || '0'} ${symbol}` : `Estimated value ${worth.estimate}`}
        onClick={() => { haptic('selection'); selectOnUnitChange.current = true; toggle(); }}>
        <span data-amount-usd>{dollars ? `${formatSignificantDecimal(amount || '0')} ${symbol}` : worth.estimate}</span>
        <ArrowUpDown size={12} aria-hidden="true" />
      </button> : <span data-amount-usd>{worth?.estimate ?? <MissingValue width="sm" status={prices.status === 'loading' ? 'loading' : 'unavailable'} label={prices.status === 'loading' ? 'Loading USD value' : 'USD value unavailable'} />}</span>}
      {available != null ? <button className={styles.balanceButton} type="button" disabled={!spendable}
        onClick={() => applyPreset(presets[3].value)} title={`${available} ${symbol} · Use maximum`}>
        <span>Bal: {balanceDisplay} <span className={styles.balanceUnit}>{symbol}</span></span>
      </button> : showBalance && <span className={styles.balanceButton}>
        <MissingValue width="lg" loading={balance?.status === 'loading'} label={balance?.status === 'loading' ? 'Loading balance' : 'Balance unavailable'} />
      </span>}
    </div>
    {issue && <p role="alert" id={`${id}-error`} className={styles.fieldError}>{issue}</p>}
  </div>;
}
