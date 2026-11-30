import { useRef, useState } from 'react';
import styles from './AdmissionScreen.module.css';

type Props = {
  id: string;
  email: string;
  disabled: boolean;
  errorId?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
};

// Accept addresses the production email service can process.
function validAddress(value: string) {
  const [local, domain, extra] = value.trim().split('@');
  if (!local || !domain || extra !== undefined || local.length > 64 || value.trim().length > 254) return false;
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)) return false;
  const labels = domain.split('.');
  return labels.length > 1 && labels.every(label =>
    label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));
}

export function AdmissionEmailForm({ id, email, disabled, errorId, onChange, onSubmit }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const hintId = `${id}-hint`;
  const change = (value: string) => { setInvalid(false); onChange(value); };
  return (
    <form id={`${id}-email-form`} className={styles.emailForm} aria-label="Invitation email" noValidate
      onSubmit={event => {
        event.preventDefault();
        if (disabled) return;
        if (validAddress(email)) onSubmit();
        else { setInvalid(true); field.current?.focus(); }
      }}>
      <label htmlFor={`${id}-email`}>Email address</label>
      <div className={styles.inputWrap}>
        <input ref={field} id={`${id}-email`} name="email" type="email" autoComplete="email"
          inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} required
          placeholder="you@example.com" disabled={disabled} value={email} aria-invalid={invalid || undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(' ')}
          onChange={event => change(event.currentTarget.value)} />
        {email.length > 0 && <button type="button" className={styles.clear} disabled={disabled}
          aria-label="Clear email address" onClick={() => { change(''); field.current?.focus(); }}>×</button>}
      </div>
      <p id={hintId} className={styles.hint} role="status">{invalid
        ? 'Enter a valid email address, such as you@example.com.'
        : 'Optional. Request a confirmation link to receive your invitation by email.'}</p>
    </form>
  );
}
