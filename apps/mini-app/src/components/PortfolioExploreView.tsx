'use client';

import Link from 'next/link';
import { ChevronRight, Wallet } from 'lucide-react';
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import TokenIcon, { ChainIcon } from './TokenIcon';
import styles from './PortfolioExplore.module.css';

type Props = { markets: ReactNode; apy?: ReactNode };

export function PortfolioExploreView({ markets, apy }: Props) {
  const touch = useRef<{ link: HTMLAnchorElement; x: number; y: number; timer: number } | null>(null);

  function clearTouch() {
    if (!touch.current) return;
    window.clearTimeout(touch.current.timer);
    touch.current.link.removeAttribute('data-touch-press');
    touch.current = null;
  }
  useEffect(() => clearTouch, []);

  // Briefly holding a link identifies it. A tap follows the native link, and a drag stays a scroll.
  function beginTouch(event: PointerEvent<HTMLDivElement>) {
    clearTouch();
    if (event.pointerType !== 'touch' || !event.isPrimary || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;
    const timer = window.setTimeout(() => link.setAttribute('data-touch-press', ''), 90);
    touch.current = { link, x: event.clientX, y: event.clientY, timer };
  }
  function moveTouch(event: PointerEvent<HTMLDivElement>) {
    const press = touch.current;
    if (press && event.pointerType === 'touch' && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) clearTouch();
  }
  const products = [
    { href: '/earn', label: 'Earn', detail: 'fxSAVE vault', metric: apy, icon: <TokenIcon symbol="fxSAVE" size={38} /> },
    { href: '/borrow', label: 'Borrow', detail: 'Borrow fxUSD at 0% interest', icon: <TokenIcon symbol="fxUSD" size={38} /> },
    { href: '/move', label: 'Move', detail: 'Ethereum ↔ Base', icon: <span className={styles.networkPair}><ChainIcon chainId={1} size={24} /><ChainIcon chainId={8453} size={24} /></span> },
  ];
  return <div id="overview" data-portfolio-explore className={styles.explore}
    onPointerDown={beginTouch} onPointerMove={moveTouch} onPointerUp={clearTouch}
    onPointerCancel={clearTouch} onLostPointerCapture={clearTouch} onContextMenu={clearTouch}>
    <header className={styles.intro}>
      <h1 id="portfolio-explore-heading" data-page-heading>Portfolio</h1>
      <span className={styles.walletState}><Wallet size={16} aria-hidden="true" />Wallet disconnected</span>
    </header>
    <div className={styles.discoveryBody}>
      <section className={styles.markets} aria-labelledby="portfolio-markets-heading">
        <div className={styles.marketHeading}>
          <h2 id="portfolio-markets-heading">Markets</h2>
          <span>24h</span>
        </div>
        <div className={styles.quotes}>{markets}</div>
      </section>
      <section className={styles.products} aria-labelledby="portfolio-products-heading">
        <h2 id="portfolio-products-heading">Explore</h2>
        <div className={styles.destinations}>
          {products.map(({ href, label, detail, metric, icon }) => <Link key={href} href={href} prefetch={false} className={styles.product} data-product={label.toLowerCase()}>
            <span aria-hidden="true">{icon}</span>
            <span className={styles.identity}>
              <span className={styles.productName}>{label}</span>
              <small>{detail}</small>
              {metric && <span className={styles.metric}>{metric}</span>}
            </span>
            <ChevronRight className={styles.arrow} size={16} aria-hidden="true" />
          </Link>)}
        </div>
      </section>
    </div>
  </div>;
}
