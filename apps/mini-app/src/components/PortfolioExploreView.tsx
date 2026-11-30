'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import TokenIcon, { ChainIcon } from './TokenIcon';
import styles from './PortfolioExplore.module.css';

type Props = { connect: ReactNode; markets: ReactNode; apy?: string; maxLtv?: string };

export function PortfolioExploreView({ connect, markets, apy, maxLtv }: Props) {
  const products = [
    { href: '/earn', label: 'Earn', detail: 'fxSAVE vault', metric: apy, icon: <TokenIcon symbol="fxSAVE" size={32} /> },
    { href: '/borrow', label: 'Borrow', detail: 'fxUSD loans', metric: maxLtv, icon: <TokenIcon symbol="fxUSD" size={32} /> },
    { href: '/move', label: 'Move', detail: 'Bridge assets', metric: 'Ethereum ↔ Base', icon: <ChainIcon chainId={8453} size={32} /> },
  ];
  return <div id="overview" data-portfolio-explore className={styles.explore}>
    <section className={styles.intro} aria-labelledby="portfolio-explore-heading">
      <h1 id="portfolio-explore-heading" data-page-heading>Portfolio</h1>
      <p>Connect your wallet to see your balances and positions.</p>
      {connect}
    </section>
    <section className={styles.markets} aria-labelledby="portfolio-markets-heading">
      <h2 id="portfolio-markets-heading">Markets</h2>
      <div className={styles.columnLabels} aria-hidden="true"><span>Asset</span><span>Price</span><span>24h change</span></div>
      {markets}
    </section>
    <section className={styles.products} aria-labelledby="portfolio-products-heading">
      <h2 id="portfolio-products-heading">Explore</h2>
      {products.map(({ href, label, detail, metric, icon }) => <Link key={href} href={href} className={styles.product} data-product={label.toLowerCase()}>
        <span aria-hidden="true">{icon}</span>
        <span className={styles.identity}><strong>{label}</strong><small>{detail}</small></span>
        {metric && <span className={styles.metric}>{metric}</span>}
      </Link>)}
    </section>
  </div>;
}
