'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import FxLogo from '../FxLogo';
import styles from './AdmissionScreen.module.css';

type EnvelopeMark = 'sealed' | 'invite' | 'key' | 'check';

function InvitationEnvelope({ mark }: { mark: EnvelopeMark }) {
  return (
    <div className={styles.art} aria-hidden="true" data-envelope={mark}>
      <svg viewBox="0 0 160 132" fill="none" focusable="false">
        <g transform="rotate(-5 80 76)">
          <rect x="10" y="42" width="140" height="74" rx="7" fill="#235ed3" />
          <path className={styles.back} d="M10 46 75 10q5-3 10 0l65 36z" fill="#123d9b" />
          <g className={styles.paper}>
            <rect x="22" y="37" width="116" height="55" rx="5" fill="#eaf0ff" />
            <g data-symbol="invite" fill="#235ed3">
              <path d="M70 56q0-7 7-7h11l-7 9H71q-1 0-1-2Z" />
              <path d="M90 59q0 7-7 7H72l7-9h10q1 0 1 2Z" />
            </g>
            <g data-symbol="key" transform="translate(-24 -17) scale(1.3)" stroke="#235ed3" strokeWidth="3" strokeLinecap="round">
              <circle cx="76" cy="55" r="5" /><path d="m80 59 7 7m-2-2 3-3" />
            </g>
            <path data-symbol="check" transform="translate(-24 -17) scale(1.3)" d="m72 57 6 6 12-13"
              stroke="#235ed3" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <path d="m10 45 66 36q4 2 8 0l66-36v64q0 7-7 7H17q-7 0-7-7z" fill="#2a64e3" />
          <path d="m13 113 55-37m24 0 55 37" stroke="#1b50c4" strokeWidth="1.6" strokeLinecap="round" />
          <g className={styles.lid}>
            <path d="M12 43h136l-62 42q-6 4-12 0z" fill="#3677f4" />
            <g transform="translate(66 67) scale(.43)" fill="#fff">
              <path d="M8 26.5C8 15.7 16.6 7 27.3 7H48c3.6 0 5.6 4.1 3.4 7L40.7 28.2A16 16 0 0 1 27.9 34H15.5A7.5 7.5 0 0 1 8 26.5Z" />
              <path d="M56 37.5C56 48.3 47.4 57 36.7 57H16c-3.6 0-5.6-4.1-3.4-7l10.7-14.2A16 16 0 0 1 36.1 30h12.4a7.5 7.5 0 0 1 7.5 7.5Z" stroke="#3677f4" strokeWidth="3" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

type Props = {
  state: string;
  mark?: EnvelopeMark;
  titleId: string;
  title: string;
  lead?: string;
  context?: ReactNode;
  children: ReactNode;
  busy?: boolean;
  supportHref?: string;
};

export function AdmissionLayout({ state, mark = 'sealed', titleId, title, lead, context, children, busy, supportHref }: Props) {
  const main = useRef<HTMLElement>(null);
  const previous = useRef(state);

  useEffect(() => {
    const element = main.current;
    const viewport = window.visualViewport;
    if (!element || !viewport) return;
    const resize = () => {
      element.style.setProperty('--admission-viewport', `${Math.round(viewport.height)}px`);
      element.toggleAttribute('data-keyboard-open', viewport.height < window.innerHeight * .82);
    };
    resize();
    viewport.addEventListener('resize', resize);
    return () => viewport.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    const from = previous.current;
    previous.current = state;
    if (from === state) return;
    const waitingStates = ['waiting', 'alerts-off', 'verified'];
    if (waitingStates.includes(from) && waitingStates.includes(state)) return;
    const selector = state === 'email' ? 'input[type=email]'
      : from === 'email' && waitingStates.includes(state) ? '[data-email-option]' : 'h1';
    main.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [state]);

  return (
    <main ref={main} className={styles.screen} data-admission-state={state} aria-labelledby={titleId}>
      <div className={styles.panel}>
        <header className={styles.header}>
          <FxLogo size={25} />
          <div className={styles.brand}>
            <strong aria-hidden="true">FxAeon</strong>
            <span>Early access</span>
          </div>
          <InvitationEnvelope mark={mark} />
        </header>
        <div className={styles.content}>
          <div className={styles.message} aria-live="polite" aria-atomic="true">
            <h1 tabIndex={-1} id={titleId} className={styles.title}>{title}</h1>
            {lead && <p className={styles.lead}>{lead}</p>}
          </div>
          {context && <div className={styles.context}>{context}</div>}
          <div className={styles.actions} aria-busy={busy}>{children}</div>
        </div>
        {supportHref && <footer className={styles.footer}><a href={supportHref}>Feedback &amp; reports</a></footer>}
      </div>
    </main>
  );
}
