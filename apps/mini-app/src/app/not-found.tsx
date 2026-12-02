import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { FxLogo } from '@/components/FxLogo';
import styles from '@/components/UtilitySurfaces.module.css';

export default function NotFound() {
  return (
    <main className={`${styles.authStage} utility-stage mx-auto w-full max-w-[460px]`}>
      <span className={styles.authHalo} aria-hidden="true"><FxLogo size={44} /></span>
      <h1 className={styles.authTitle}>Page not found</h1>

      <div className={styles.authActions}>
        <Link href="/" className="button button-primary glass-press flex min-h-12 w-full items-center justify-center gap-2 px-4 py-3 font-semibold">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Portfolio
        </Link>
      </div>
    </main>
  );
}
