'use client';

import { useId, type ReactNode } from 'react';
import { AdmissionEmailForm } from './AdmissionEmailForm';
import { AdmissionLayout } from './AdmissionLayout';
import styles from './AdmissionScreen.module.css';

export type AdmissionScreenState =
  | 'intro' | 'full' | 'waiting' | 'alerts-off' | 'email' | 'verify' | 'verified'
  | 'invited' | 'deferred' | 'passkey' | 'ready' | 'setup-error' | 'join-error';

export type AdmissionAction =
  | 'join' | 'open-web' | 'done' | 'allow-notifications' | 'add-email'
  | 'submit-email' | 'back-to-waitlist' | 'setup-wallet' | 'defer-setup'
  | 'back-to-invitation' | 'check-invitation' | 'disable-notifications'
  | 'open-app' | 'retry-setup' | 'retry-join' | 'check-email-status' | 'retry-email';

export type AdmissionEmailDelivery = 'unknown' | 'not_requested' | 'pending' | 'accepted' | 'failed' | 'uncertain' | 'expired' | 'verified';

type CommonProps = {
  notificationPermission?: 'granted' | 'denied' | 'unknown';
  lastRequestedEmail?: string;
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
  | { state: 'passkey'; credentialRegistered: boolean; children: ReactNode }
  | { state: Exclude<AdmissionScreenState, 'email' | 'passkey'>; email?: string; onEmailChange?: (email: string) => void }
);

type Action = { label: string; action: AdmissionAction };
type Copy = { title: string; lead: string; primary: Action; secondary?: Action };

const waiting: Copy = {
  title: 'You’re on the waitlist.',
  lead: 'Once you’re approved, open FxAeon in Telegram to find your invite.',
  primary: { label: 'Check invitation status', action: 'check-invitation' },
  secondary: { label: 'Done', action: 'done' },
};
const web: Action = { label: 'Use FxAeon on the web', action: 'open-web' };
const back: Action = { label: 'Back to the waitlist', action: 'back-to-waitlist' };
const changeEmail: Action = { label: 'Use a different email', action: 'add-email' };

const COPY: Record<Exclude<AdmissionScreenState, 'passkey'>, Copy> = {
  intro: {
    title: 'Join early access.', lead: 'Trade, earn and borrow with f(x) from Telegram.',
    primary: { label: 'Join the waitlist', action: 'join' }, secondary: web,
  },
  full: {
    title: 'Early access is full.', lead: 'Join the waitlist for the next available place.',
    primary: { label: 'Join the waitlist', action: 'join' }, secondary: web,
  },
  waiting,
  'alerts-off': waiting,
  verified: { ...waiting, lead: 'Your email is confirmed. Check it for your invite once you’re approved.' },
  email: {
    title: 'Add your email.', lead: '',
    primary: { label: 'Send confirmation link', action: 'submit-email' },
    secondary: { label: 'Back', action: 'back-to-waitlist' },
  },
  verify: {
    title: 'Confirmation requested.', lead: 'Use the confirmation link when your email arrives.',
    primary: { label: 'Check email status', action: 'check-email-status' }, secondary: back,
  },
  invited: {
    title: 'You’re invited.', lead: 'Your place is ready. Set up your wallet with a passkey.',
    primary: { label: 'Set up my wallet', action: 'setup-wallet' },
    secondary: { label: 'Do this later', action: 'defer-setup' },
  },
  deferred: {
    title: 'Your invite is saved.', lead: 'You can set up your wallet whenever you’re ready.',
    primary: { label: 'Return to invitation', action: 'back-to-invitation' }, secondary: web,
  },
  ready: {
    title: 'You’re all set.', lead: 'Your wallet is ready.',
    primary: { label: 'Open FxAeon', action: 'open-app' },
  },
  'setup-error': {
    title: 'Setup interrupted.', lead: 'Try again to check your wallet setup.',
    primary: { label: 'Try again', action: 'retry-setup' },
    secondary: { label: 'Set up later', action: 'defer-setup' },
  },
  'join-error': {
    title: 'Check your access.', lead: 'We couldn’t confirm your waitlist status.',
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

/** The switch reflects the server's invitation preference, including after a denied prompt. */
function NotificationOptions({ enabled, hasEmail, lastRequestedEmail, busy, onAction }: {
  enabled: boolean; hasEmail: boolean; lastRequestedEmail?: string; busy: boolean; onAction: CommonProps['onAction'];
}) {
  const id = useId();
  return (
    <div className={styles.options} role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`}>Optional notifications</p>
      <button className={styles.option} type="button" role="switch" aria-checked={enabled}
        disabled={busy} onClick={() => onAction(enabled ? 'disable-notifications' : 'allow-notifications')}>
        Telegram messages <span className={styles.track} aria-hidden="true" />
      </button>
      <button className={styles.option} type="button" disabled={busy} data-email-option=""
        aria-label={hasEmail ? 'Edit email address' : 'Add email address'}
        aria-describedby={lastRequestedEmail ? `${id}-requested` : undefined} onClick={() => onAction('add-email')}>
        <span className={styles.optionCopy}>Email address
          {lastRequestedEmail && <small id={`${id}-requested`}>Last requested for {lastRequestedEmail}</small>}
        </span>
        <span className={styles.optionAction}>{hasEmail ? 'Edit' : 'Add'}</span>
      </button>
    </div>
  );
}

/** Only the caller performs admission, permission requests and wallet setup. */
export function AdmissionScreen(props: AdmissionScreenProps) {
  const { state, notificationPermission = 'unknown', emailDelivery = 'unknown', busy = false, error, supportHref,
    onAction, primaryDisabled, primaryLabel, statusMessage, setupHint } = props;
  const id = useId();
  if (props.state === 'passkey') return (
    <AdmissionLayout state="passkey" mark="key" titleId={`${id}-title`} title="Secure your wallet." busy={busy}
      lead={props.credentialRegistered ? 'Your passkey is registered. Finish setting up your wallet.'
        : 'Use your device’s fingerprint, face recognition or screen lock to approve wallet actions.'}>
      {props.children}
    </AdmissionLayout>
  );
  let view = props.state;
  if (view === 'waiting' && notificationPermission === 'denied') view = 'alerts-off';
  if (view === 'verify' && emailDelivery === 'verified') view = 'verified';
  const copy = view === 'verify' && emailDelivery !== 'verified' ? EMAIL_COPY[emailDelivery] : COPY[view];
  const showOptions = view === 'waiting' || view === 'alerts-off' || view === 'verified';
  const lead = view === 'waiting' && notificationPermission === 'granted'
    ? 'Once you’re approved, look for your invite in this Telegram chat.' : copy.lead;
  const mark = view === 'invited' || view === 'deferred' ? 'invite' : view === 'ready' ? 'check' : view === 'setup-error' ? 'key' : 'sealed';

  const hasEmail = Boolean(props.lastRequestedEmail) || view === 'verified' || (emailDelivery !== 'unknown' && emailDelivery !== 'not_requested');
  const emailChanged = props.state === 'email' && props.email !== (props.lastRequestedEmail ?? '');
  let context;
  if (showOptions) {
    context = <NotificationOptions enabled={notificationPermission === 'granted'} hasEmail={hasEmail}
      lastRequestedEmail={props.lastRequestedEmail} busy={busy} onAction={onAction} />;
  } else if (props.state === 'email') {
    context = <AdmissionEmailForm id={id} email={props.email} disabled={busy || Boolean(primaryDisabled)}
      errorId={error ? `${id}-error` : undefined} onChange={props.onEmailChange} onSubmit={() => onAction('submit-email')} />;
  }

  return (
    <AdmissionLayout state={view} mark={mark} titleId={`${id}-title`} title={view === 'email' && hasEmail ? 'Edit your email.' : copy.title} lead={lead}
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
        <button className={showOptions ? styles.quiet : styles.secondary} type="button" disabled={busy} onClick={() => onAction(copy.secondary!.action)}>
          {emailChanged ? 'Discard changes' : copy.secondary.label}
        </button>
      )}
    </AdmissionLayout>
  );
}

export default AdmissionScreen;
