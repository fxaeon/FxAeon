import Link from 'next/link';
import DocsIcon from './DocsIcon';
import DocsShell from './DocsShell';
import { productSections } from './ProductArticle';
import { legacyDocsDestinations } from './docsSearch';
import LegacyDocsRedirect from './LegacyDocsRedirect';
import { productHref } from './productNavigation';
import { ExternalLink } from './ExternalLink';
import styles from './Docs.module.css';

export default function DocsPage() {
  return <DocsShell page="Product guide" home>
    <LegacyDocsRedirect destinations={legacyDocsDestinations(productSections, productHref)} />
    <Link href={productHref('getting-started')} className={styles.startGuide}>
      <span><strong>Your first transaction</strong><small>From wallet setup to receipt.</small></span>
      <DocsIcon name="ArrowRight" size={22} />
    </Link>
    <h2 id="use-fxaeon">Use FxAeon</h2>
    <div className={styles.productGuides}>
      {[
        { id: 'trade', title: 'Trade', icon: 'CandlestickChart' as const, text: 'Go long or short on ETH or BTC.', network: 'Ethereum' },
        { id: 'earn', title: 'Earn', icon: 'PiggyBank' as const, text: 'Earn yield with fxSAVE.', network: 'Ethereum' },
        { id: 'borrow', title: 'Borrow', icon: 'CircleDollarSign' as const, text: 'Borrow fxUSD against collateral.', network: 'Ethereum' },
        { id: 'move', title: 'Move', icon: 'ArrowLeftRight' as const, text: 'Bridge fxUSD or fxSAVE.', network: 'Ethereum ↔ Base' },
      ].map(({ id, title, icon, text, network }) => <Link prefetch={false} key={id} href={productHref(id)}>
        <DocsIcon name={icon} size={20} />
        <span><span className={styles.guideTitle}><strong>{title}</strong><small>{network}</small></span>
          <span className={styles.guideDescription}>{text}</span></span>
        <DocsIcon name="ArrowRight" />
      </Link>)}
    </div>
    <h2 id="understand-your-action">Transactions & risks</h2>
    <div className={styles.resourceLinks}>
      {[
        ['review', 'Reviews & receipts'],
        ['fees', 'Fees & slippage'],
        ['risks', 'Risks & rebalancing'],
        ['history', 'Track or recover a transaction'],
        ['troubleshooting', 'Troubleshooting'],
        ['glossary', 'Glossary'],
      ].map(([id, title]) => <Link prefetch={false} key={id} href={productHref(id)}>{title}<DocsIcon name="ArrowRight" size={16} /></Link>)}
    </div>
    <h2 id="for-developers">For developers</h2>
    <div className={styles.productGuides}>
      <Link prefetch={false} href="/docs/sdk/setup">
        <DocsIcon name="Code2" size={20} />
        <span><span className={styles.guideTitle}><strong>Read-only quickstart</strong></span>
          <span className={styles.guideDescription}>Working examples and units in TypeScript · SDK 1.0.5</span></span>
        <DocsIcon name="ArrowRight" />
      </Link>
      <Link prefetch={false} href="/docs/sdk/overview">
        <DocsIcon name="BookOpen" size={20} />
        <span><span className={styles.guideTitle}><strong>SDK reference</strong></span>
          <span className={styles.guideDescription}>15 supported methods, execution rules, and reviewed patches.</span></span>
        <DocsIcon name="ArrowRight" />
      </Link>
    </div>
    <p>FxAeon is an independent interface for f(x) Protocol. For the protocol’s own tools and rules, see the <ExternalLink href="https://fx.aladdin.club/">official f(x) app</ExternalLink> and <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs">protocol documentation</ExternalLink>.</p>
  </DocsShell>;
}
