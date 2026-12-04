/**
 * Keep useful protocol validation messages while preventing RPC URLs, public
 * API keys, request bodies, or multiline provider diagnostics from being
 * painted into the Telegram UI.
 */
export function userSafeError(cause: unknown, fallback: string): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const message = raw.replace(/\s+/g, ' ').trim();
  if ((cause instanceof Error && /^(AbortError|TimeoutError)$/.test(cause.name))
    || /^(?:signal is aborted without reason|the operation was aborted\.?|the user aborted a request\.?)$/i.test(message)) {
    return 'The request timed out or was interrupted. Try again.';
  }
  if (
    !message
    || message.length > 280
    || /\bNEXT_PUBLIC_[A-Z0-9_]+\b/.test(message)
    || /(?:https?|wss?):\/\//i.test(message)
    || /(?:request body|authorization|api[-_ ]?key|stack trace)/i.test(message)
    // Bare codes such as "network_error" or "ACTION_REJECTED" are diagnostics, not sentences.
    || /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)$/.test(message)
  ) {
    return fallback;
  }
  if (/^Your [xs]POSITION leverage is higher than the maximum leverage allowed, please lower your leverage level\.$/.test(message)) {
    return 'Lower the target leverage for this amount.';
  }
  if (/^Your [xs]POSITION leverage is lower than the minimum leverage required, please increase your leverage level\.$/.test(message)) {
    return 'Increase the target leverage for this amount.';
  }
  return message;
}

/** Only for a bridge check that stopped before the first wallet request. */
export function unsignedBridgeCheckError(cause: unknown): string {
  const unavailable = 'We couldn’t check this transfer.';
  const detail = userSafeError(cause, unavailable)
    .replace(/^The (?:updated )?transaction could not be simulated:\s*/i, '')
    .replace(/^route:\s*/i, '');
  const reason = !detail || detail === 'Transaction simulation is unavailable. Try again.'
    || detail === 'simulation failed' ? unavailable : detail;
  return `Nothing was sent. ${reason}`;
}
