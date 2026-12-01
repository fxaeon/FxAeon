'use client';

import Link from 'next/link';
import { ChevronRight, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import TokenIcon, { ChainIcon } from './TokenIcon';
import styles from './PortfolioExplore.module.css';

type Props = { markets: ReactNode; apy?: string; maxLtv?: string };

export function PortfolioExploreView({ markets, apy, maxLtv }: Props) {
  const products = [
    { href: '/earn', label: 'Earn', detail: 'fxSAVE vault', metric: apy, icon: <TokenIcon symbol="fxSAVE" size={32} /> },
    { href: '/borrow', label: 'Borrow', detail: 'fxUSD against collateral', metric: maxLtv, icon: <TokenIcon symbol="fxUSD" size={32} /> },
    { href: '/move', label: 'Move', detail: 'Ethereum ↔ Base', icon: <ChainIcon chainId={8453} size={32} /> },
  ];
  return <div id="overview" data-portfolio-explore className={styles.explore}>
    <header className={styles.intro}>
      <h1 id="portfolio-explore-heading" data-page-heading>Portfolio</h1>
      <span className={styles.walletState}><Wallet size={16} aria-hidden="true" />Wallet disconnected</span>
    </header>
    <section className={styles.markets} aria-labelledby="portfolio-markets-heading">
      <div className={styles.sectionHeading}>
        <h2 id="portfolio-markets-heading">Markets</h2>
        <span>24h change</span>
      </div>
      <div className={styles.quotes}>{markets}</div>
    </section>
    <section className={styles.products} aria-labelledby="portfolio-products-heading">
      <h2 id="portfolio-products-heading">Explore</h2>
      <div className={styles.destinations}>
        {products.map(({ href, label, detail, metric, icon }) => <Link key={href} href={href} className={styles.product} data-product={label.toLowerCase()}>
          <span aria-hidden="true">{icon}</span>
          <span className={styles.identity}><strong>{label}</strong><small>{detail}</small></span>
          {metric && <span className={styles.metric}>{metric}</span>}
          <ChevronRight className={styles.arrow} size={16} aria-hidden="true" />
        </Link>)}
      </div>
    </section>
  </div>;
}
