'use client';

import { useId } from 'react';
import { AdmissionLayout } from './AdmissionLayout';
import styles from './AdmissionScreen.module.css';

export type AdmissionScreenState =
  | 'intro' | 'full' | 'waiting' | 'alerts-off' | 'email' | 'verify' | 'verified'
  | 'invited' | 'ready' | 'setup-error' | 'join-error';

export type AdmissionAction =
  | 'join' | 'open-web' | 'done' | 'allow-notifications' | 'add-email'
  | 'submit-email' | 'back-to-waitlist' | 'setup-wallet' | 'defer-setup'
  | 'open-app' | 'retry-setup' | 'retry-join' | 'check-email-status' | 'retry-email';

export type AdmissionEmailDelivery = 'unknown' | 'not_requested' | 'pending' | 'accepted' | 'failed' | 'uncertain' | 'expired' | 'verified';

type CommonProps = {
  notificationPermission?: 'granted' | 'denied' | 'unknown';
  emailDelivery?: AdmissionEmailDelivery;
  onAction: (action: AdmissionAction) => void;
  busy?: boolean;
  primaryDisabled?: boolean;
  primaryLabel?: string;
  statusMessage?: string;
  setupHint?: string;
  error?: string;
  supportHref?: string;
};

export type AdmissionScreenProps = CommonProps & (
  | { state: 'email'; email: string; onEmailChange: (email: string) => void }
  | { state: Exclude<AdmissionScreenState, 'email'>; email?: string; onEmailChange?: (email: string) => void }
);

type Action = { label: string; action: AdmissionAction };
type Copy = { title: string; lead: string; primary: Action; secondary?: Action };

const waiting: Copy = {
  title: 'You’re on the waitlist.',
  lead: 'Once you’re approved, open FxAeon in Telegram to find your invite.',
  primary: { label: 'Done', action: 'done' },
};
const web: Action = { label: 'Use FxAeon on the web', action: 'open-web' };
const back: Action = { label: 'Back to the waitlist', action: 'back-to-waitlist' };
const changeEmail: Action = { label: 'Use a different email', action: 'add-email' };

const COPY: Record<AdmissionScreenState, Copy> = {
  intro: {
    title: 'Join early access.', lead: 'Trade, earn and borrow with f(x) from Telegram.',
    primary: { label: 'Join the waitlist', action: 'join' }, secondary: web,
  },
  full: {
    title: 'Early access is full.', lead: 'Join the waitlist for a future opening.',
    primary: { label: 'Join the waitlist', action: 'join' }, secondary: web,
  },
  waiting,
  'alerts-off': waiting,
  verified: { ...waiting, lead: 'Your email is confirmed. Check it for your invite once you’re approved.' },
  email: {
    title: 'Add your email.', lead: 'Confirm an email address to get your invitation there. This is optional.',
    primary: { label: 'Send confirmation link', action: 'submit-email' },
    secondary: { label: 'Skip for now', action: 'back-to-waitlist' },
  },
  verify: {
    title: 'Confirmation requested.', lead: 'Use the confirmation link when your email arrives.',
    primary: { label: 'Check email status', action: 'check-email-status' }, secondary: back,
  },
  invited: {
    title: 'You’re invited.', lead: 'Your place is ready. Set up your wallet with a passkey.',
    primary: { label: 'Set up my wallet', action: 'setup-wallet' },
    secondary: { label: 'Set up later', action: 'defer-setup' },
  },
  ready: {
    title: 'You’re all set.', lead: 'Your wallet is ready.',
    primary: { label: 'Open FxAeon', action: 'open-app' },
  },
  'setup-error': {
    title: 'Check wallet setup.', lead: 'We couldn’t confirm wallet setup. Try again to check its status.',
    primary: { label: 'Try setup again', action: 'retry-setup' },
    secondary: { label: 'Set up later', action: 'defer-setup' },
  },
  'join-error': {
    title: 'Check your access.', lead: 'We couldn’t confirm your place. Try again to check your status.',
    primary: { label: 'Try again', action: 'retry-join' }, secondary: web,
  },
};

const EMAIL_COPY: Record<Exclude<AdmissionEmailDelivery, 'verified'>, Copy> = {
  unknown: COPY.verify,
  pending: { ...COPY.verify, title: 'Email queued.', lead: 'Your confirmation email is waiting to be sent.' },
  accepted: { title: 'Check your inbox.', lead: 'Use the confirmation link to verify your email address.',
    primary: back, secondary: changeEmail },
  failed: { title: 'Email couldn’t be sent.', lead: 'Try again, or use a different email address.',
    primary: { label: 'Try again', action: 'retry-email' }, secondary: changeEmail },
  uncertain: { title: 'Email status unconfirmed.', lead: 'We couldn’t confirm whether your email was sent.',
    primary: { label: 'Request another email', action: 'retry-email' }, secondary: back },
  expired: { title: 'Confirmation link expired.', lead: 'Request a new link to verify your email address.',
    primary: { label: 'Request a new link', action: 'retry-email' }, secondary: changeEmail },
  not_requested: { ...COPY.email, primary: { label: 'Add email', action: 'add-email' }, secondary: back },
};

/** Reflect confirmed preferences. Telegram's permission request is a one-way opt-in. */
function NotificationOptions({ notificationPermission, verified, busy, onAction }: Pick<CommonProps, 'notificationPermission' | 'busy' | 'onAction'> & { verified: boolean }) {
  return (
    <div className={styles.options} role="group" aria-label="Optional notifications">
      <p aria-hidden="true">Optional notifications</p>
      {notificationPermission === 'granted' ? (
        <div className={styles.option}>Telegram messages <span className={styles.enabled}>On</span></div>
      ) : (
        <button className={styles.option} type="button" disabled={busy} aria-label="Allow Telegram messages"
          onClick={() => onAction('allow-notifications')}>Telegram messages <span>Allow</span></button>
      )}
      <button className={styles.option} type="button" disabled={busy} aria-label={verified ? 'Change email address' : 'Add email address'}
        onClick={() => onAction('add-email')}>Email address <span>{verified ? 'Change' : 'Add'}</span></button>
    </div>
  );
}

/** Only the caller performs admission, permission requests and wallet setup. */
export function AdmissionScreen(props: AdmissionScreenProps) {
  const { state, notificationPermission = 'unknown', emailDelivery = 'unknown', busy = false, error, supportHref,
    onAction, primaryDisabled, primaryLabel, statusMessage, setupHint } = props;
  const id = useId();
  let view = state;
  if (view === 'waiting' && notificationPermission === 'denied') view = 'alerts-off';
  if (view === 'verify' && emailDelivery === 'verified') view = 'verified';
  const copy = view === 'verify' && emailDelivery !== 'verified' ? EMAIL_COPY[emailDelivery] : COPY[view];
  const showOptions = view === 'waiting' || view === 'alerts-off' || view === 'verified';
  const lead = view === 'waiting' && notificationPermission === 'granted'
    ? 'Once you’re approved, look for your invite in this Telegram chat.' : copy.lead;
  const mark = view === 'invited' ? 'invite' : view === 'ready' ? 'check' : view === 'setup-error' ? 'key' : 'sealed';

  let context;
  if (showOptions) {
    context = <NotificationOptions verified={view === 'verified'} notificationPermission={notificationPermission} busy={busy} onAction={onAction} />;
  } else if (props.state === 'email') {
    context = (
      <form id={`${id}-email-form`} className={styles.emailForm} aria-label="Invitation email"
        onSubmit={event => {
          event.preventDefault();
          if (!busy && !primaryDisabled) onAction('submit-email');
        }}>
        <label htmlFor={`${id}-email`}>Email address</label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="email"
          inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} required
          placeholder="you@example.com" value={props.email} disabled={busy} aria-describedby={error ? `${id}-error` : undefined}
          onChange={event => props.onEmailChange(event.currentTarget.value)} />
      </form>
    );
  }

  return (
    <AdmissionLayout state={view} mark={mark} titleId={`${id}-title`} title={copy.title} lead={lead}
      context={context} busy={busy} supportHref={supportHref}>
      {view === 'invited' && setupHint && <p className={styles.detail}>{setupHint}</p>}
      {error && <p id={`${id}-error`} role="alert">{error}</p>}
      {statusMessage ? <p role="status">{statusMessage}</p> : busy && <p role="status">One moment…</p>}
      <button className={showOptions ? styles.quiet : styles.primary} type={state === 'email' ? 'submit' : 'button'}
        form={state === 'email' ? `${id}-email-form` : undefined} disabled={busy || primaryDisabled}
        onClick={state === 'email' ? undefined : () => onAction(copy.primary.action)}>
        {primaryLabel ?? copy.primary.label}
      </button>
      {copy.secondary && (
        <button className={styles.secondary} type="button" disabled={busy} onClick={() => onAction(copy.secondary!.action)}>
          {copy.secondary.label}
        </button>
      )}
    </AdmissionLayout>
  );
}

export default AdmissionScreen;
