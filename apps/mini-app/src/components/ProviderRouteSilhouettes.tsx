import { createElement, useEffect, useState, type ReactNode } from 'react';
import type { FxSaveApyResponse } from '@/lib/fxSaveApy';
import { formatVaultUsd } from '@/lib/formatVaultUsd';
import { isLocalForkMode } from '@/lib/fx/config';
import { ArrowDownUp } from 'lucide-react';
import { ActionWorkspace, AccountWorkspace } from './ProductLayout';
import FxLogo from './FxLogo';
import trade from '@/app/trade/TradeWorkspace.module.css';
import trading from './trade-surfaces.module.css';
import chart from './TradeMarketChart.module.css';
import earn from './SavingsWorkspace.module.css';
import borrow from './BorrowWorkspace.module.css';
import move from '@/app/move/Move.module.css';
import positions from '@/app/positions/Positions.module.css';
import positionHead from './PositionsPageHeader.module.css';
import directory from '@/app/more/More.module.css';
import settings from './SettingsWorkspace.module.css';
import account from './AccountControls.module.css';
import transfer from './WalletTransferEntry.module.css';
import qr from './UtilitySurfaces.module.css';
import admission from './admission/AdmissionScreen.module.css';
import product from './ProductUI.module.css';
import amount from './AmountField.module.css';
import historyPlot from './HistoryPlot.module.css';
import historyControls from './HistoryControls.module.css';
import s from './ProviderLoadingState.module.css';

// Only presentation dependencies belong on the provider's first-paint path.
function Bar({ className = '' }: { className?: string }) {
  return <span className={`skeleton ${s.bar} ${className}`} />;
}

function Pair() {
  return <><Bar /><Bar className={s.short} /></>;
}

function Row({ className = '' }: { className?: string }) {
  return <div className={`${s.row} ${className}`}><Pair /></div>;
}

function Ticket({ children }: { children: ReactNode }) {
  return <div className={s.ticket}>{children}<Bar className={s.cta} /></div>;
}

function Amount() {
  return <div className={s.amount}><Bar /><Row /><Bar className={s.short} /></div>;
}

function VaultAmount() {
  return <div className={amount.field} data-amount-field="unified" data-compact data-product-amount>
    <div className={`${amount.surface} amount-control`}>
      <div className={amount.labelRow}><Pair /></div>
      <div className={amount.entryRow}><Bar className={s.amountValue} /><Bar className={s.assetPill} /></div>
      <div className={amount.usd}><Pair /></div>
    </div>
  </div>;
}

export function TradeSilhouette() {
  return <ActionWorkspace className={`${trade.workspace} trade-workspace`} data-continued>
    <header className={`${trade.heading} trade-page-heading ${s.routeTitle}`}><h1>Trade</h1><Bar /></header>
    <div className={trade.layout}>
      <div className={`${trade.market} ${trading.marketColumn}`}>
        <div className={`${chart.marketChart} market-chart-panel`} data-mobile-expanded="false">
          <div className="market-chart-header"><div className={s.instrument}><span className="market-chart-token"><Bar className={s.icon} /></span><Bar /></div>
            <div className={chart.quote}><p className={`text-display ${s.price}`}><Bar /></p><Bar className={s.short} /></div>
          </div>
          <div className="market-chart-market-switch"><div className={s.switches}><Pair /></div></div>
          <span className="market-chart-toggle"><Bar /></span>
          <div className={`market-chart-content ${s.expandedChart}`}><div className={`market-chart-frame skeleton ${s.chartWell}`} />
            <div className="market-chart-footer"><Row /></div>
          </div>
        </div>
      </div>
      <div className={`${trade.order} ${s.tradeTicket}`}><Ticket><Row /><Amount /><Row /><Bar className={s.track} /><Row /></Ticket></div>
      <div className={trade.context}><Row /><Row /></div>
    </div>
  </ActionWorkspace>;
}

function HistoryPanel({ className, tabs }: { className: string; tabs: string[] }) {
  return <div className={className}>
    <div className={product.detailNav}>
      {tabs.map((label, index) => <button key={label} type="button" tabIndex={-1} aria-pressed={index === 0}>{label}</button>)}
    </div>
    <section className={`${historyPlot.card} ${historyControls.card}`}>
      <header className={historyControls.header}><Row /><Row /></header>
      <div className={historyPlot.pendingTrack}><Bar className={`${historyPlot.plotShape} ${s.fullBar}`} /></div>
      <div className={historyPlot.dates}><div className={historyPlot.datePlaceholders}><Pair /></div></div>
      <div className={historyControls.footer}><Pair /></div>
    </section>
  </div>;
}

export function EarnSilhouette() {
  // Server HTML and the hydration render both use the original figure bars.
  const [quote, setQuote] = useState<FxSaveApyResponse | null>(null);
  useEffect(() => {
    if (window.customElements?.get('fx-earn-figure')) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('@/lib/fxSaveMarketSubscription').then(({ subscribeStartupMarket }) => {
      if (active) unsubscribe = subscribeStartupMarket(setQuote);
    }).catch(() => { /* The full page can retry the read. */ });
    return () => { active = false; unsubscribe?.(); };
  }, []);
  return <ActionWorkspace density="compact" className={earn.workspace} data-continued>
    {process.env.NODE_ENV === 'production' && !isLocalForkMode() &&
      <script async fetchPriority="high" src="/earn-market-v1.js" />}
    <div className={earn.vaultLayout} data-review="false">
      <header className={earn.vaultIdentity}>
        <Bar className={`${s.token} ${earn.vaultMark}`} />
        <div className={`${earn.titleRow} ${s.identityTitle}`}>
          <h2>fxSAVE</h2><span className={earn.vaultStandard}>ERC-4626 Vault</span>
        </div>
        <Row className={earn.metadata} />
      </header>
      <div className={earn.summarySlot}>
        <div className={earn.overview}>
          <div className={earn.balanceTop}>
            <div className={earn.rate}><small>Current APY</small><strong>{createElement('fx-earn-figure', { 'data-figure': 'apy' },
              quote ? `${quote.apy.toFixed(2)}%` : <Bar className={s.figure} />)}</strong></div>
            <div className={earn.balanceCopy}><p>Total Deposits</p><h2>{createElement('fx-earn-figure', { 'data-figure': 'tvl' },
              quote?.tvlUsd !== undefined ? formatVaultUsd(quote.tvlUsd) : <Bar className={s.figure} />)}</h2></div>
          </div>
          <dl className={earn.supplyRow}><dt>Total supply</dt><dd><Bar /></dd></dl>
        </div>
      </div>
      <div className={earn.actionColumn}><div className={earn.panel} data-flow-stage="input">
        <div className={earn.actionTabs}><div className={`segmented ${s.tabPair}`}><Pair /></div></div>
        <div className={earn.editor} data-mode="deposit">
          <VaultAmount /><div className={earn.outcome}><div className={earn.outcomeRow}><Pair /></div></div>
        </div>
        <div className="reviewTrigger"><Bar className={s.cta} /></div>
      </div></div>
      <HistoryPanel className={earn.vaultInfo} tabs={['Overview', 'Performance', 'Configuration', 'Activity']} />
    </div>
  </ActionWorkspace>;
}

export function BorrowSilhouette() {
  return <ActionWorkspace className={borrow.workspace} data-view="new" data-continued>
    <div className={borrow.layout} data-review="false">
      <header className={borrow.vaultIdentity}>
        <div className={borrow.identityRow}>
          <div className={borrow.marketTitle}>
            <span className={borrow.marketMarks}><Bar className={s.collateralMark} /><Bar className={s.collateralMark} /></span>
            <span>fxUSD / <Bar className={s.symbol} /></span>
          </div>
          <span className={borrow.positionsAction}>Your positions</span>
        </div>
        <Row />
      </header>
      <div className={borrow.overview}>
        <dl className={borrow.metrics}>
          {['Funding Rate', 'Avg Funding Cost (1Y)'].map((label, index) => <div key={label}>
            <dt className={s.metricTitle}>{label}</dt><dd><Bar className={s.figure} /></dd>{index === 0 && <small><Bar /></small>}
          </div>)}
        </dl>
      </div>
      <div className={borrow.card}>
        <div className={borrow.editor} data-new-position>
          <VaultAmount /><VaultAmount /><div className={borrow.riskSummary}><Row /><Bar className={borrow.awaitingTrack} /></div>
        </div>
        <div className="reviewTrigger"><Bar className={s.cta} /></div>
      </div>
      <HistoryPanel className={borrow.details} tabs={['Market', 'Rates', 'Risk']} />
    </div>
  </ActionWorkspace>;
}

export function MoveSilhouette() {
  return <ActionWorkspace density="compact" className={move.moveWorkspace} data-review="false" data-continued>
    <div className={move.centerStage}><div className={move.moveCard}>
      <div className={move.cardHead}><h2>Bridge</h2><Bar className={s.squareControl} /></div>
      <div className={move.routePair}>
        <div className={move.sourcePanel}>
          <div className={move.sourceHeader}><span className={move.routeNode}>Send <Bar className={s.short} /></span><Bar /></div>
          <div className={move.entryRow}><Bar className={s.amountValue} /><Bar className={s.assetPill} /></div>
          <div className={move.entryFooter}><Pair /></div>
        </div>
        <div className={move.routeSeam}><span className={move.routeSwap}><span className={move.routeSwapFace}><ArrowDownUp size={18} /></span></span></div>
        <div className={move.destinationPanel}>
          <div className={move.routeNode}>Receive <Bar className={s.short} /></div>
          <div className={move.receiveLine}><div className={`${move.receiveValue} ${s.receiveValue}`}><Bar className={s.amountValue} /></div><Bar className={`${move.receiveAsset} ${s.assetPill}`} /></div>
          <div className={move.receiveCaption}><Bar /></div>
        </div>
      </div>
      <div className={move.recipientSection}><div className={move.recipientHeading}>
        <span className={move.recipientMark} /><span className={move.recipientIdentity}>Recipient <Bar /></span>
        <span className={move.recipientChange}><Bar className={s.short} /></span>
      </div></div>
      <div className="reviewTrigger"><Bar className={s.cta} /></div>
    </div></div>
  </ActionWorkspace>;
}

export function PositionsSilhouette() {
  return <div className={`${positions.workspace} ${s.column}`} data-continued>
    <header className={positionHead.header}><nav><span className={positionHead.back}>Trade</span></nav>
      <div className={positionHead.row}><h1>Positions</h1></div><span className={positionHead.network}>Ethereum</span>
    </header>
    <div className={positions.blankState}><Row /><Row /></div>
  </div>;
}

function UtilityHeading({ title, action }: { title: string; action?: string }) {
  return <header className={product.heading}><div><span className={product.iconButton}><Bar className={s.icon} /></span>
    <h1 className={product.visibleTitle}>{title}</h1></div>{action && <span className={transfer.otherTransfer}>{action}</span>}</header>;
}

export function MoreSilhouette() {
  return <AccountWorkspace className={directory.workspace} data-standalone data-continued>
    <div className={directory.directory}>
      <div className={directory.tools}><h1>More</h1><div className={s.search}><Bar /></div></div>
      {['Account', 'Resources'].map(group => <section className={directory.group} key={group}>
        <h2>{group}</h2><div className={directory.links}><Row /><Row /><Row /></div>
      </section>)}
    </div>
  </AccountWorkspace>;
}

export function SettingsSilhouette() {
  return <AccountWorkspace className={`${settings.workspace} ${settings.settingsWorkspace}`} data-continued>
    <UtilityHeading title="Wallet & account" />
    <section className={settings.section}>
      <div className={`${account.account} ${account.loading}`}><Bar className={account.skeletonAvatar} />
        <div className={account.copy}><Bar className={account.skeletonName} /><Bar className={account.skeletonAddress} /></div>
      </div>
      <div className={settings.walletManagement}><Row className={s.listRow} /></div>
      <div className={settings.accountLinks}><Row className={s.listRow} /><Row className={s.listRow} /></div>
    </section>
  </AccountWorkspace>;
}

export function TransferSilhouette({ receive }: { receive: boolean }) {
  return <div className={transfer.workspace} data-transfer-workspace={receive ? 'receive' : 'send'} data-continued>
    <UtilityHeading title={receive ? 'Receive' : 'Send'} action={receive ? 'Send' : 'Receive'} />
    {receive ? <div className={`${qr.utilityWorkspace} ${qr.qrWorkspace}`}>
      <div className={`${qr.receiveCard} ${s.surface}`}>
        <div className={qr.receiveIdentity}><Bar className={qr.avatarPlaceholder} /><Bar /></div>
        <div className={qr.qrTile} data-pending><span className={`skeleton ${qr.qrPlaceholder}`} /></div>
        <div className={qr.addressValue}><Bar /></div><Bar className={s.cta} />
      </div><div className={qr.receiveNotice}><Bar /></div>
    </div> : <div className={transfer.entry} data-transfer-entry="send">
      <p className={transfer.description}>Choose an asset, amount, and recipient.</p>
      <div className={transfer.panel}><Row /><div className={transfer.action}><Bar className={s.cta} /></div></div>
    </div>}
  </div>;
}

export function StandaloneSilhouette({ pathname }: { pathname: string }) {
  const invitation = pathname === '/invite' || pathname === '/wallet-approval';
  return <div role="status" aria-busy="true" aria-label="Loading FxAeon" className={invitation ? admission.screen : s.standalone}>
    {invitation ? <div aria-hidden="true" inert className={admission.panel}>
      <div className={admission.header}><FxLogo size={32} /><strong>FxAeon</strong></div>
      <div className={admission.content}><Row /><Bar /><div className={admission.actions}><Bar className={s.cta} /></div></div>
    </div> : <div aria-hidden="true"><FxLogo size={56} /></div>}
  </div>;
}
