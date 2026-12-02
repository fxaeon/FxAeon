'use client';

import { useEffect, useRef, useState } from 'react';
import { AdmissionLayout } from '@/components/admission/AdmissionLayout';
import { consumeAccessToken, forgetAccessToken, miniappAccess, accessErrorMessage, telegramReturnUrl } from '@/lib/miniappAccess';
import styles from '@/components/admission/AdmissionScreen.module.css';

export default function InvitePage() {
  const token = useRef('');
  const controller = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    token.current = consumeAccessToken(); setAvailable(Boolean(token.current));
    if (!token.current) setError('Open the full confirmation link from your email.');
    return () => { generation.current += 1; controller.current?.abort(); };
  }, []);
  const confirm = async () => {
    if (!token.current || busyRef.current || verified) return;
    busyRef.current = true; setBusy(true); setError('');
    const version = generation.current;
    const abort = new AbortController(); controller.current = abort;
    try {
      await miniappAccess('email/confirm', { token: token.current }, { signal: abort.signal });
      if (generation.current !== version || abort.signal.aborted) return;
      token.current = ''; forgetAccessToken(); setVerified(true);
    } catch (cause) { if (generation.current === version) setError(accessErrorMessage(cause)); }
    finally { if (generation.current === version) { busyRef.current = false; setBusy(false); } }
  };
  return <AdmissionLayout state={verified ? 'verified' : 'verify'} mark={verified ? 'check' : 'sealed'} titleId="invite-title" busy={busy}
    title={verified ? 'Email confirmed.' : !available && error ? 'Confirmation link missing.' : 'Confirm your email.'}
    lead={verified ? 'Check this email address for your invitation once you’re approved.'
      : available ? 'Confirm this address for your FxAeon invitation.' : undefined}>
    {error && <p role="alert">{error}</p>}
    {available && !verified && <button className={styles.primary} disabled={busy} onClick={() => void confirm()}>{busy ? 'Confirming…' : 'Confirm email'}</button>}
    <a className={verified || !available ? styles.primary : styles.secondary} href={telegramReturnUrl()} referrerPolicy="no-referrer">Return to Telegram</a>
  </AdmissionLayout>;
}
