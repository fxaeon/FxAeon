import { normalizeFxProtocolError } from './fx/errorNormalization';

/** Small, protocol-agnostic state helpers for the fxSAVE surface. */

export type EarnReadGuard = ReturnType<typeof createEarnReadGuard>;

/** Scope reads to the currently selected wallet and discard superseded work. */
export function createEarnReadGuard() {
  let active = true;
  let generation = 0;
  let pending = false;

  return {
    begin(force = false): number | null {
      if (!active || (pending && !force)) return null;
      if (force && pending) generation += 1;
      pending = true;
      return ++generation;
    },
    isCurrent(request: number): boolean {
      return active && request === generation;
    },
    finish(request: number): void {
      if (active && request === generation) pending = false;
    },
    invalidate(): void {
      active = false;
      pending = false;
      generation += 1;
    },
    activate(): void {
      if (active) return;
      active = true;
      pending = false;
      generation += 1;
    },
  };
}

export type ClaimableLike = {
  hasPendingRedeem: boolean;
  pendingSharesWei: bigint;
  isCooldownComplete: boolean;
  redeemableAt: number | null;
};

export type ClaimAvailability =
  | { status: 'unavailable'; canReview: false; message: string }
  | { status: 'empty'; canReview: false; message: string }
  | { status: 'cooldown'; canReview: false; message: string }
  | { status: 'ready'; canReview: true; message: string };

/** A true pending request always has a positive share amount. */
export function claimAvailability(claimable: ClaimableLike | null | undefined): ClaimAvailability {
  if (!claimable) return { status: 'unavailable', canReview: false, message: 'Claim status is unavailable. Refresh to try again.' };
  if (!claimable.hasPendingRedeem || claimable.pendingSharesWei <= 0n) {
    return { status: 'empty', canReview: false, message: 'No queued redemption is available to claim.' };
  }
  if (!claimable.isCooldownComplete) {
    return {
      status: 'cooldown',
      canReview: false,
      message: claimable.redeemableAt
        ? `Available after ${new Date(claimable.redeemableAt * 1000).toLocaleString()}.`
        : 'Available after the cooldown completes.',
    };
  }
  return { status: 'ready', canReview: true, message: 'Ready to claim.' };
}

/**
 * Foreground polling is deliberately bounded. The SDK remains authoritative
 * for completion; this only chooses when to ask it again near unlock time.
 */
export function cooldownRefreshDelayMs(redeemableAt: number | null, nowMs = Date.now()): number | null {
  if (redeemableAt == null) return null;
  const remaining = redeemableAt * 1000 - nowMs;
  return Math.min(15_000, Math.max(1_000, remaining + 250));
}

/** Only for reads and checks known to have stopped before the wallet send request. */
export function earnCheckFailure(cause: unknown): string {
  const reason = normalizeFxProtocolError(cause, 'The vault check could not finish.');
  let detail = reason;
  if (reason === 'fxSAVE deposit preview must be positive') {
    detail = 'The deposit preview returned zero fxSP. Check the deposit amount.';
  } else if (/^(?:failed to fetch|network request failed|fetch failed)$/i.test(reason)) {
    detail = 'The vault check could not reach the network.';
  } else if (/^(?:insufficient balance|transfer amount exceeds balance)\.?$/i.test(reason)) {
    detail = 'The amount exceeds the available balance. Check the amount or fund the wallet.';
  }
  return `No transaction was sent. ${detail}`;
}

/** Routed deposits encode percentage tolerance to six decimal places. */
export function earnSlippageBlocker(value: number, deposit: boolean, maxPercent: number): string | null {
  if (!Number.isFinite(value) || value <= 0 || value > maxPercent) return `Set slippage above 0% and at most ${maxPercent}%`;
  const scaled = value * 1_000_000;
  if (deposit && (scaled < 1 || Math.abs(scaled - Math.round(scaled)) > 1e-5)) return 'Use up to six decimals for slippage';
  return null;
}
