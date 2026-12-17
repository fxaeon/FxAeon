import type { ReactNode } from 'react';
import DocsIcon from './DocsIcon';
import styles from './Docs.module.css';
import { ExternalLink } from './ExternalLink';

// Materialized content is shared by the articles, legacy guide and local search.
const topicCards = <div className={styles.topicGrid}>
  {[
    { href: '/docs/guide/trade', title: 'Trade & positions', description: 'Open an ETH or BTC position and understand its exposure.', icon: 'CandlestickChart' as const },
    { href: '/docs/guide/earn', title: 'Earn with fxSAVE', description: 'Deposit, choose a withdrawal route, and claim queued assets.', icon: 'PiggyBank' as const },
    { href: '/docs/guide/borrow', title: 'Borrow fxUSD', description: 'Use collateral to borrow, then manage debt and withdrawals.', icon: 'CircleDollarSign' as const },
    { href: '/docs/guide/move', title: 'Move between chains', description: 'Bridge fxUSD or fxSAVE between Ethereum and Base.', icon: 'ArrowLeftRight' as const },
  ].map(({ href, title, description, icon }) => <a key={href} href={href} className={styles.topicCard}>
    <span className={styles.topicIcon}><DocsIcon name={icon} size={19} /><DocsIcon name="ArrowRight" size={15} /></span>
    <strong>{title}</strong><span>{description}</span>
  </a>)}
</div>;

export const productSections: { id: string; title: string; aliases?: string[]; content: ReactNode }[] = [
  { id: 'overview', title: 'Overview', content: <>
    <p>FxAeon is an independent interface for f(x) Protocol. These guides describe the FxAeon web app and Telegram Mini App. The <ExternalLink href="https://fx.aladdin.club/">official f(x) interface</ExternalLink> has its own controls and supported routes. You authorize each transaction in your selected wallet.</p>
    <h3 id="overview-networks">Choose the right network</h3>
    <p>The asset’s name is not enough to identify where it can be used. Check its network before funding an action.</p>
    <div className={styles.referenceTable}><table>
      <thead><tr><th>Action</th><th>Network</th><th>What you use</th></tr></thead>
      <tbody>
        <tr><td>Trade</td><td>Ethereum</td><td>ETH or BTC exposure through a long (xPOSITION) or short (sPOSITION).</td></tr>
        <tr><td>Earn</td><td>Ethereum</td><td>fxSAVE deposits, withdrawals, and claims. Deposit assets include fxUSD, USDC, and fxSP.</td></tr>
        <tr><td>Borrow</td><td>Ethereum</td><td>Mint fxUSD against ETH or BTC collateral through fxMINT.</td></tr>
        <tr><td>Move</td><td>Ethereum ↔ Base</td><td>fxUSD and fxSAVE, with ETH on the source network for fees.</td></tr>
      </tbody>
    </table></div>
    <p>Earn uses the Ethereum vault. To redeem fxSAVE held on Base, bridge the shares back to Ethereum first.</p>
    <h3 id="overview-assets">Understand the assets</h3>
    <ul>
      <li><strong>fxUSD</strong> is the protocol’s USD-pegged asset. Its market value can differ from one dollar.</li>
      <li><strong>fxSP</strong> is a Stability Pool share. It is distinct from fxUSD and fxSAVE.</li>
      <li><strong>fxSAVE</strong> is an ERC-4626 vault share that compounds Stability Pool rewards. A share balance and its underlying asset value are different quantities.</li>
    </ul>
    <p>The <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/stability-pool">protocol’s Stability Pool documentation</ExternalLink> explains the underlying pool and vault. The <a href="/docs/guide/glossary">glossary</a> explains the names used in FxAeon.</p>
    <h3 id="overview-products">Find your guide</h3>
    {topicCards}
    <p>New to the app? Start with <a href="/docs/guide/getting-started">your first transaction</a>. For the app’s supported SDK methods and local integration, see the <a href="/docs/sdk/overview">developer documentation</a>.</p>
  </> },
  { id: 'getting-started', title: 'Getting started', content: <>
    <p>Start with the wallet, asset, and network you intend to use. You can explore FxAeon before connecting; submitting an action requires a wallet and a fresh review.</p>
    <ol className={styles.steps}>
      <li><h3 id="start-open">Open FxAeon</h3><p>Launch <ExternalLink href="https://t.me/FxAeonBot">@FxAeonBot</ExternalLink> in Telegram or open the <a href="/">web app</a>. Portfolio is the starting point; a product link can open a particular screen directly.</p></li>
      <li><h3 id="start-wallet">Choose your wallet</h3><p>In a browser, choose <strong>Connect wallet</strong> and select your existing wallet. Inside Telegram, choose <strong>Set up my wallet</strong> when a place is available, or join the waitlist. Check the selected address before adding funds. See <a href="/docs/guide/access">Browser &amp; Telegram</a> for the two connection paths.</p></li>
      <li><h3 id="start-fund">Add funds on the right network</h3><p>Open <a href="/qr">Receive</a> to inspect and copy the complete address or scan its QR code. Send an asset supported by your chosen action on the required network. Keep ETH there for transaction fees: ETH on Base cannot pay an Ethereum fee.</p></li>
      <li><h3 id="start-review">Build and review the action</h3><p>Choose a product, enter an amount, and read the action button if something is missing. Open the review and check amounts, assets, networks, fees, limits, and any recipient. The <a href="/docs/guide/review">review guide</a> explains estimates and exact values.</p></li>
      <li><h3 id="start-confirm">Confirm and follow the result</h3><p>Confirm the request shown by your wallet. An approval can come before the action, so one review may involve several wallet requests. Wait for the result and its receipt link. A submitted bridge also needs destination delivery verification.</p></li>
    </ol>
    <h3 id="start-next">What next?</h3>
    {topicCards}
    <h3 id="start-stuck">If something stops</h3>
    <p>A rejected request is different from a submitted transaction. If you have a transaction hash, open <a href="/history">History</a> and check its status before sending again. A missing hash does not prove that nothing was sent: if the result is unknown, follow <a href="/docs/guide/history#history-telegram">Telegram wallet recovery</a> before trying again. Once you have confirmed that nothing was submitted, correct the input or connection and start a fresh review.</p>
  </> },
  { id: 'access', title: 'Browser & Telegram', content: <>
    <p>Both entry points offer the same supported products. The connection experience depends on whether you open FxAeon in a browser or inside Telegram.</p>
    <h3 id="access-telegram">Sign in through Telegram</h3>
    <ol>
      <li>Open <ExternalLink href="https://t.me/FxAeonBot">@FxAeonBot</ExternalLink> and launch its Mini App.</li>
      <li>Choose <strong>Set up my wallet</strong> when a place is available. If access is full or paused, join the waitlist and allow Telegram invitations or verify an optional email address.</li>
      <li>Create a synced passkey for your Privy wallet. Your phone may open its browser to complete this step. Keep access to both your Telegram account and the password manager that stores the passkey.</li>
      <li>Check the selected wallet address before adding funds. A passkey approval is required for each transaction.</li>
    </ol>
    <p>With wallet setup enabled, a verified Telegram launch automatically reserves a place while admission is open. The hard cap is <strong>480 places in total</strong>, including legacy users and reserved places whose wallet setup is unfinished. By default admission is open below that count; access can be paused or limited earlier. A reserved place still needs passkey and wallet setup. Joining the waitlist or verifying an invitation email does not grant wallet access.</p>
    <p>Telegram provides native Back navigation, sizing, and haptics. Signing in does not approve a token or submit an onchain action.</p>
    <h3 id="access-recovery">Keep access to your passkey</h3>
    <p>Use a synced or backed-up passkey. FxAeon currently has no passkey reset, replacement-key enrollment, or email-based wallet recovery. Recover a synced passkey through its password manager or passkey provider. Losing access to your Telegram account or passkey can prevent wallet access; an optional invitation email is not a recovery key.</p>
    <h3 id="access-browser">Use your browser wallet</h3>
    <ol>
      <li>Open the <a href="/">web app</a> and choose <strong>Connect wallet</strong>.</li>
      <li>Select a wallet and approve its connection request.</li>
      <li>Check the account and network. On a phone, return to the same FxAeon browser tab after your wallet opens.</li>
    </ol>
    <p>Connecting shares the selected public account with the app. Each later approval or transaction still needs its own wallet confirmation. The <a href="/docs/guide/wallets">wallet guide</a> explains those requests.</p>
    <h3 id="access-return">When you come back</h3>
    <p>Check the selected wallet again, especially after changing accounts or networks. Reconnect if the app cannot establish the current session. Saved inputs and recovery records do not authorize signing, and reopening the app does not resend an action.</p>
    <p>If a sign-in or wallet connection is unavailable, use <a href="/docs/guide/troubleshooting#help-wallet">wallet troubleshooting</a>. For what connection and sign-in share, read <a href="/docs/guide/privacy">Privacy &amp; data</a>.</p>
  </> },
  { id: 'wallets', title: 'Wallets & signing', content: <>
    <p>The selected wallet is the sender for an action. Confirm its address before funding it, reviewing a transaction, or continuing a saved draft.</p>
    <h3 id="wallet-account">Check the selected account</h3>
    <p>Open the wallet control or <strong>More → Wallet &amp; account</strong> to inspect the account. Use <a href="/qr">Receive</a> when you need the full address and QR code. Balances and positions are scoped to the selected account and network.</p>
    <p>FxAeon does not ask you to enter a seed phrase or private key. A wallet connection gives access to public account information; it is not permission to move funds.</p>
    <h3 id="wallet-requests">Understand the requests</h3>
    <ul>
      <li><strong>Connection</strong> lets the app use the selected wallet account.</li>
      <li><strong>Token approval</strong> grants a specified contract an allowance to spend a token. It may be required before the action itself.</li>
      <li><strong>Position approval</strong> lets the reviewed contract act on an existing position. Check its position number and contract separately from any token allowance.</li>
      <li><strong>Wallet confirmation</strong> authorizes the current step. Check its transaction hash and network receipt to see whether it succeeded.</li>
    </ul>
    <p>Each approval and the action itself can require separate confirmations and network fees. In Telegram, use your wallet passkey for each transaction. With a browser wallet, check each prompt and return to the same FxAeon tab.</p>
    <div className={styles.callout}><p>Check the network, contract, asset, amount, recipient where applicable, and allowance in the wallet prompt. Disconnecting a wallet does not revoke an onchain token approval.</p></div>
    <h3 id="wallet-disconnect">Disconnect and reconnect</h3>
    <p>Choose <strong>Disconnect wallet</strong> in the wallet controls to stop using the selected account. In Telegram, the app remembers that choice for that Telegram identity on this browser when site storage is available, and keeps public routes browsable. Choose <strong>Sign in</strong> in the header or a product’s <strong>Connect wallet</strong> action to reconnect; reopening alone does not override the saved disconnect choice. Disconnecting does not delete the wallet, release its reserved place, or resolve a transaction whose result is unknown.</p>
    <h3 id="wallet-send">Send to another wallet</h3>
    <p>Open <a href="/send">Send</a> to transfer ETH or a supported token shown in the asset picker on Ethereum or Base. Check the asset’s network, enter the amount and complete recipient address, then review the transfer and network fee before confirming in your wallet. Keep ETH on that same network for fees.</p>
    <p>Send keeps the asset on its selected network. To transfer fxUSD or fxSAVE between Ethereum and Base, use <a href="/docs/guide/move">Move</a> instead. A transaction hash means <strong>Submitted</strong>, not confirmed. Follow its status in <a href="/history">History</a> and inspect the network explorer link before trying again.</p>
    <h3 id="wallet-changes">If your account or network changes</h3>
    <p>A review is bound to its signing account and chain. If either changes, return to the intended account and review again. FxAeon does not automatically retry a rejected request or continue with a different sender.</p>
    <p>If an earlier step already submitted, inspect it in <a href="/history">History</a> before restarting. Read <a href="/docs/guide/review">Review &amp; confirmation</a> for changed quotes, sequential requests, and completed results.</p>
  </> },
  { id: 'trade', title: 'Trade & leverage', content: <>
    <p><a href="/trade">Trade</a> opens leveraged ETH or BTC positions on Ethereum. A long gains when the market rises and a short gains when it falls, before costs. Leverage magnifies losses as well as gains.</p>
    <h3 id="trade-before">Before you start</h3>
    <p>Connect the wallet that will own the position. Hold an input asset offered by the form and ETH on Ethereum for fees. Read <a href="/docs/guide/risks">Risks &amp; rebalancing</a> before choosing leverage.</p>
    <h3 id="trade-steps">Open a position</h3>
    <ol>
      <li><strong>Choose the market and side.</strong> Select ETH or BTC, then Long (xPOSITION) or Short (sPOSITION).</li>
      <li><strong>Choose the input and amount.</strong> The asset picker lists the supported inputs. Max accounts for the route’s requirements where a spendable maximum can be checked.</li>
      <li><strong>Set leverage.</strong> Choose a preset or use the slider. If pool limits change, check the updated target before reviewing again. Costs and rounding can change effective leverage.</li>
      <li><strong>Review and confirm.</strong> Compare the estimated execution price, collateral, debt, conversion minimums and fees. Check how far the market can move before rebalancing, then confirm each step in your wallet.</li>
    </ol>
    <h3 id="trade-example">How leverage changes your equity</h3>
    <p>Equity is collateral value minus debt. With $100 of equity, a 3× target gives about $300 of market exposure. The two sides reach that exposure differently.</p>
    <ul>
      <li><strong>Long.</strong> A position with $300 of wstETH or WBTC backing owes $200 in fxUSD. A 10% fall in the collateral price leaves $70 of equity.</li>
      <li><strong>Short.</strong> A position with $400 in fxUSD collateral owes $300 worth of wstETH or WBTC. A 10% rise in the borrowed asset’s price leaves $70 of equity.</li>
    </ul>
    <p>Both examples assume fxUSD stays at $1 and exclude fees, funding and rebalancing. On an ETH short, the stETH value of wstETH debt can also grow as staking rewards accrue.</p>
    <h3 id="trade-rebalancing">Rebalance price and Liquidation Brake</h3>
    <p>The ticket’s <strong>Rebalance price</strong> appears as <strong>Liquidation Brake</strong> in review. At this estimated threshold, f(x) can use part of the collateral to repay debt. The smaller position gains less if the market recovers. A fast move can still reach the separate liquidation threshold. Read <a href="/docs/guide/risks#risks-rebalancing">how rebalancing works</a>.</p>
    <h3 id="trade-costs">Fees and funding</h3>
    <p>The <strong>f(x) fee</strong> can apply to the collateral or debt you add or remove. With leverage, the amount subject to fees can exceed your deposit. Check the quoted token amounts when opening, adjusting or closing. Ethereum gas is separate. See <a href="/docs/guide/fees">Fees &amp; slippage</a>.</p>
    <p><strong>Market conditions</strong> shows the pool’s gross funding charge on collateral per eight hours. <strong>Off</strong> means the current charge is zero. When FxAeon verifies the opposite pool’s earnings offset and prices, review can show a net rate. A negative net rate indicates earnings. Rates can change while you hold the position.</p>
    <h3 id="trade-questions">After submission</h3>
    <p>A confirmed result identifies the action and links its transaction. Choose <strong>View position</strong> to inspect the position; it may need a fresh chain read before its current values appear. Later changes belong in <a href="/positions">Positions</a>, with a separate review for each action.</p>
    <p>If the wallet rejects, the quote changes, or a step fails, read the status before retrying. Use <a href="/docs/guide/history">History &amp; recovery</a> when a hash already exists.</p>
  </> },
  { id: 'positions', title: 'Position management', content: <>
    <p>Open <a href="/positions">Positions</a> to inspect and manage the selected wallet’s Ethereum positions. The current chain read supplies the position; a past receipt describes an earlier action.</p>
    <h3 id="positions-read">Read a position</h3>
    <p>A row identifies the market, side, leverage, position number, and estimated value. Its split bar shows debt and equity. When fresh inputs are available, the risk line estimates how far the price can move before rebalancing; a separate threshold concerns liquidation.</p>
    <p>Open the row for collateral, debt, market price, and debt as a share of collateral. Position value is an estimate, not the amount a close will necessarily return. Missing data stays unavailable rather than becoming zero.</p>
    <h3 id="positions-units">Keep the units in view</h3>
    <p>ETH longs use stETH accounting for displayed collateral. Their backing and some signed conversion minimums use wstETH. FxAeon keeps a signed minimum in its original token, with an estimated stETH equivalent where available. BTC longs use WBTC accounting; shorts use fxUSD collateral. Do not compare two figures without checking their units.</p>
    <h3 id="positions-actions">Change a position</h3>
    <ol>
      <li>Open the position you intend to change. On a phone, <strong>All positions</strong> or Back returns to the list; wide screens keep the list beside the selected position.</li>
      <li>Choose <strong>Add</strong>, <strong>Reduce</strong>, <strong>Leverage</strong>, or <strong>Close</strong>. A long also offers <strong>Borrow against this position</strong>.</li>
      <li>Enter the requested inputs. Review the current and estimated resulting position, amounts, costs, and limits before confirming.</li>
    </ol>
    <p>Reducing equity, adding debt, or withdrawing collateral can change the risk margin. A leverage target is a requested outcome; effective leverage can differ after costs and rounding.</p>
    <h3 id="positions-after">After a change</h3>
    <p>FxAeon rereads the position after confirmation. If the read is delayed, keep the receipt as evidence of the completed transaction and wait for current position values. Do not treat the earlier review’s estimates as a verified updated position.</p>
    <p>For borrowing actions, use <a href="/docs/guide/borrow">Borrow fxUSD</a>. For a partial or unclear result, use <a href="/docs/guide/history">History &amp; recovery</a>.</p>
  </> },
  { id: 'earn', title: 'Earn with fxSAVE', content: <>
    <p><a href="/earn">Earn</a> uses the fxSAVE auto-compounding vault on Ethereum. The vault reinvests rewards from the fxUSD/USDC Stability Pool. The value of each share can change even when your fxSAVE balance stays the same.</p>
    <h3 id="earn-before">Before you start</h3>
    <p>Use the wallet that owns your assets and keep ETH on Ethereum for fees. Deposits support fxUSD, USDC, and fxSP. Withdrawals spend fxSAVE shares, not the displayed USD estimate of those shares.</p>
    <h3 id="earn-steps">Deposit into fxSAVE</h3>
    <ol>
      <li>Select <strong>Deposit</strong> and choose fxUSD, USDC, or fxSP in the asset picker.</li>
      <li>Enter an amount within the selected wallet’s available balance.</li>
      <li>Open <strong>Review deposit</strong>. Check the input, estimated fxSAVE output where available, fees, and the route’s actual minimum.</li>
      <li>Confirm any token approval, then the deposit. After confirmation, inspect the receipt and refreshed fxSAVE balance.</li>
    </ol>
    <h3 id="earn-deposit-protection">Understand the deposit minimum</h3>
    <p>For routed fxUSD and USDC deposits, your selected slippage sets a minimum checked in <strong>fxSP base-pool-share units</strong>. It is not a separately enforced final fxSAVE minimum. A direct fxSP deposit has no routed minimum-output floor.</p>
    <h3 id="earn-withdraw">Choose a withdrawal route</h3>
    <p>Select <strong>Withdraw</strong>, enter the number of fxSAVE shares to redeem and choose a method. Check the current cooldown and instant fee beside the options.</p>
    <div className={styles.referenceTable}><table>
      <thead><tr><th>Route</th><th>Result</th><th>What to check</th></tr></thead>
      <tbody>
        <tr><td>After cooldown</td><td>Request now and claim later. The payout can include both fxUSD and USDC.</td><td>You avoid the instant fee. Both transactions require ETH for gas.</td></tr>
        <tr><td>Instant</td><td>Choose fxUSD or USDC. Receive it on confirmation.</td><td>The pool deducts the instant fee before conversion. Review the payout estimate and conversion limits.</td></tr>
        <tr><td>fxSP</td><td>Receive Stability Pool shares directly.</td><td>No cooldown or later claim. You still hold pool shares and pay gas.</td></tr>
      </tbody>
    </table></div>
    <h3 id="earn-claim">Claim a queued withdrawal</h3>
    <p>After the request confirms, the pending amount is recorded in fxSP. Return with the same wallet and check Earn or Portfolio. When the withdrawal is ready, review the estimated fxUSD and USDC amounts and confirm the separate claim. Check the receipt for the actual payout. See the <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/developers/integrating-fxsave">fxSAVE redemption methods</ExternalLink>.</p>
    <h3 id="earn-questions">Read APY and share value</h3>
    <p><strong>Current APY</strong> is the variable annual yield estimate quoted by f(x) Protocol, not a guaranteed return. <strong>Share value</strong> shows the USD value of one fxSAVE share over time.</p>
    <p>Each historical <strong>APY</strong> point compounds the preceding 30 days of share value changes over a 365-day year. The 30D and 90D controls change how much history you see. <strong>APY Breakdown</strong> averages daily APYs over 7, 30 and 90 days. A missing day leaves that average unavailable.</p>
    <h3 id="earn-activity">Read Recent Vault Activity</h3>
    <p>Each row covers one finalized Ethereum transaction across the whole vault. <strong>Net (fxSAVE)</strong> measures shares. Mint (+) and Burn (−) show the net change in supply. When supply stays flat, Transfer adds up each recipient’s net gain once, so routing the same shares through several addresses counts once.</p>
    <p>Open the transaction hash for the events on Etherscan. Use <a href="/history">History</a> for your own wallet’s activity.</p>
  </> },
  { id: 'borrow', title: 'Borrow fxUSD', content: <>
    <p><a href="/borrow">Borrow</a> uses f(x) Protocol’s fxMINT to mint fxUSD against ETH or BTC collateral on Ethereum. The protocol quotes <strong>0% annual interest</strong> on the loan. Opening, repayment, funding and network fees can still apply.</p>
    <h3 id="borrow-before">Before you start</h3>
    <p>Connect the wallet that will own the position. The form accepts ETH, WETH, stETH, wstETH, or WBTC as offered for the selected market, and ETH on Ethereum pays network fees. Read <a href="/docs/guide/risks">Risks &amp; rebalancing</a> before adding debt.</p>
    <h3 id="borrow-steps">Open a loan</h3>
    <ol>
      <li><strong>Choose collateral.</strong> Select the asset and enter the amount to deposit.</li>
      <li><strong>Enter fxUSD to borrow.</strong> Enter an amount or choose a target loan-to-value (LTV), the ratio of debt to collateral value. Max includes a buffer below the pool limit.</li>
      <li><strong>Review the loan.</strong> Check collateral, net fxUSD received, debt added, resulting LTV, fees, and any available risk estimates.</li>
      <li><strong>Confirm the requests.</strong> A token approval may precede the borrowing transaction. Inspect the confirmed result and refreshed position afterward.</li>
    </ol>
    <h3 id="borrow-questions">What can a 0% interest loan cost?</h3>
    <p>The opening fee reduces the fxUSD you receive, so <strong>Debt added</strong> can exceed your payout. A closing fee applies to the debt you repay.</p>
    <p>Under certain market conditions, f(x) can apply temporary funding charges to the <strong>entire collateral</strong>. For example, a $1 charge on $400 of collateral is 0.25% of collateral. If you borrowed $100, that same charge is 1% of your debt.</p>
    <ul>
      <li><strong>Funding Rate</strong> shows the current charge per eight hours. Open its info icon to check the basis. FxAeon shows gross funding unless it verifies that the short-pool offset is zero. An unavailable rate means the cost is unknown.</li>
      <li><strong>Avg Funding Cost (1Y)</strong> shows the time-weighted gross APR on collateral for the 365 days ending at the latest indexed block. It includes periods at 0% and excludes fees and short-pool offsets. The average on f(x) Advanced can differ because it includes earlier history. In <strong>Rates</strong>, choose a period and switch between APR and the eight-hour rate.</li>
    </ul>
    <p>Funding can change while the loan is open. Check the current review and the <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/fxmint-borrowing-fxusd-against-your-btc-and-eth">fxMINT borrowing rules</ExternalLink>.</p>
    <h3 id="borrow-manage">Manage collateral and debt</h3>
    <p>Open <strong>Your positions</strong> and select a loan. Repay debt with <strong>Repay</strong> or increase collateral with <strong>Add</strong> to lower LTV. Choosing <strong>Borrow</strong> or <strong>Withdraw</strong> can raise LTV and move the position closer to rebalancing.</p>
    <p>To combine changes, choose <strong>Repay and withdraw together</strong> or <strong>Add collateral and borrow together</strong>. Review the resulting debt and LTV. A falling collateral price can trigger the same <a href="/docs/guide/risks#risks-rebalancing">Liquidation Brake</a> as a leveraged long.</p>
    <h3 id="borrow-after">After confirmation</h3>
    <p>Wait for the position to refresh before checking your updated debt and collateral. If a request fails after approval, check <a href="/docs/guide/history">History &amp; recovery</a> before starting over.</p>
  </> },
  { id: 'move', title: 'Move between chains', content: <>
    <p><a href="/move">Move</a> bridges fxUSD or fxSAVE between Ethereum and Base through LayerZero. For a transfer on the same network, use <a href="/send">Send</a>.</p>
    <h3 id="move-before">Before you start</h3>
    <p>Keep ETH on the sending network for both the quoted <strong>Bridge fee</strong> and source network gas. The recipient will need ETH on the destination network to send the tokens onward.</p>
    <h3 id="move-steps">Send assets to the other chain</h3>
    <ol>
      <li><strong>Choose the direction.</strong> The Send and Receive panels name the two networks. Use the direction control between them to reverse the route.</li>
      <li><strong>Choose asset and amount.</strong> Enter fxUSD or fxSAVE. Compare the estimated receipt with <strong>Minimum received</strong>. FxAeon rounds the requested amount down to four decimals for this minimum. For example, 1.23456 fxUSD sets a floor of 1.2345 fxUSD.</li>
      <li><strong>Check the recipient.</strong> The bridge defaults to your connected wallet. Choose <strong>Set recipient</strong>, enter the destination address, and select <strong>Save address</strong>. To restore your connected address, reopen the editor and choose <strong>Use your wallet</strong>.</li>
      <li><strong>Review and send.</strong> Check both networks, token identity, full recipient, amount, minimum, bridge fee, and network fee. Confirm any required token approval, then the send.</li>
    </ol>
    <h3 id="move-delivery">Follow delivery</h3>
    <p><strong>Source confirmed</strong> means the source transaction succeeded. FxAeon verifies destination delivery separately by matching the bridge message, recipient and amount to a receive event on the other network.</p>
    <p>If delivery is delayed, keep the transaction hash and check both networks in <a href="/history">History</a>. Sending again can create a second transfer. See <a href="/docs/guide/troubleshooting#help-delivery">Sent but not received</a>.</p>
    <h3 id="move-questions">Custom bridge contracts</h3>
    <p>Standard routes supply the contracts. <strong>Expert mode · custom contracts</strong> lets you enter both OFT contracts and, for some Ethereum routes, the underlying token to approve. Verify each address independently. Even a contract that passes the peer and quote checks can put approved funds at risk.</p>
  </> },
  { id: 'review', title: 'Review & confirmation', content: <>
    <p>Opening a review prepares the quote. You can go back to edit the form before signing. Once a request opens in your wallet, accept or decline it there.</p>
    <h3 id="review-amounts">Read the amount first</h3>
    <p>The main rows show the assets and amounts at stake. Their secondary line identifies the role—such as Deposit, Estimated, or Received—and the relevant network or USD estimate. An expected output, a minimum, and debt added answer different questions.</p>
    <ul>
      <li><strong>Estimated</strong> describes a quote or projected result. It can change before execution.</li>
      <li><strong>Minimum received</strong> is a quoted limit where that route enforces one. It is not the expected payout.</li>
      <li><strong>Debt added</strong> is the increase in debt, which may exceed net tokens received.</li>
    </ul>
    <p>Read the token unit beside each amount. Estimated collateral is the amount backing the position, and its dollar equivalent uses a display price. For example, an fxSP deposit floor is not a final fxSAVE minimum.</p>
    <h3 id="review-terms">Check terms and exact evidence</h3>
    <p>Fees, slippage, price impact, LTV, and available risk estimates appear beside their values. The small circled info controls explain terms: tap them, focus them with the keyboard, or hover with a pointer. Escape or an outside tap dismisses the explanation. Definitions do not replace the visible signing terms.</p>
    <p>Review the amounts, fees, recipient, and risk before confirming. An unavailable term means its value has not been established.</p>
    <h3 id="review-requests">Confirm sequential wallet requests</h3>
    <ol>
      <li>Check the sender, network, amounts, recipient, limits and fees. Decline any wallet prompt that differs from the review.</li>
      <li>If the first request is an approval, verify the contract and token allowance or position number. The approval gives that contract permission to act.</li>
      <li>After an approval confirms, check the next request separately. The trade, deposit, loan or bridge still needs its own confirmation.</li>
    </ol>
    <p>If the quote expires or terms change, review the new amounts. If you stop after approval, the allowance can remain active. Check the receipts first. When FxAeon offers <strong>Continue action</strong>, return to the form and prepare a fresh review.</p>
    <h3 id="review-result">Distinguish a quote from a receipt</h3>
    <p><strong>Submitted</strong> means the wallet returned a transaction hash. <strong>Confirmed</strong> means FxAeon verified a successful receipt for that step. Check the action receipt for token movements. Position values may still be refreshing, and Move tracks destination delivery separately.</p>
    <p>USD amounts use current display prices. A dollar figure shown now beside a receipt is not a price recorded at the time of that transaction. Exact token amounts and network fees are the evidence to inspect.</p>
    <p>Use <a href="/docs/guide/history">History &amp; recovery</a> for a saved or partially completed action, and <a href="/docs/guide/fees">Fees &amp; slippage</a> for cost and limit definitions.</p>
  </> },
  { id: 'fees', title: 'Fees & slippage', content: <>
    <p>Separate the cost of the protocol action from the cost of putting it onchain. Review each in its own unit; a USD estimate is a display aid.</p>
    <h3 id="fees-types">Separate the costs</h3>
    <ul>
      <li><strong>Network fee</strong> pays for transaction execution. Both supported networks use ETH for these fees. Base can include L1 data and operator fees.</li>
      <li><strong>f(x) fee</strong> is the protocol’s charge for the action, such as opening, closing, or instant redemption.</li>
      <li><strong>Bridge fee</strong> pays for the cross-chain messaging route and is quoted separately from source transaction gas.</li>
      <li><strong>Funding or borrowing cost</strong> can affect positions over time. A missing current rate is not a zero rate.</li>
    </ul>
    <p>Governance can change protocol rates. Check the current review for your quoted amounts. A failed onchain transaction can still incur a network fee.</p>
    <h3 id="fees-gas">Keep enough ETH on the source network</h3>
    <p>A network fee marked <strong>max</strong> is a reviewed upper amount rather than the amount already charged. Inspect the exact native fee value as well as its USD estimate. You also need any ETH sent by the action itself and, for Move, its bridge fee.</p>
    <p>If ETH is short, the review identifies the network and the amount to add when it can establish one. <strong>Receive ETH</strong> opens the funding path. Add funds on that network and prepare a fresh review. A verified receipt supplies the actual charged network fee after execution.</p>
    <h3 id="fees-slippage">Set the applicable slippage limit</h3>
    <p>Max slippage limits the adverse price movement you accept between quote and execution. A tighter limit can cause a revert. A wider one permits worse execution. The <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/fees">f(x) fee schedule</ExternalLink> says the protocol can retain unused trading slippage for Stability Pool incentives.</p>
    <p>The gear on Trade, position actions, routed fxSAVE deposits, and applicable instant fxSAVE withdrawals offers 0.1%, 0.5%, 1%, 2%, or a custom value from <strong>0.1% to 2%</strong> in 0.01 percentage-point increments. The default is 0.5%. Routed fxSAVE deposits apply slippage to the <a href="/docs/guide/earn#earn-deposit-protection">base-pool-share minimum</a>, not a final fxSAVE minimum. Borrow and Move retain their action-specific limits.</p>
    <h3 id="fees-settings">Wallet and saved settings</h3>
    <p>Network speed applies to the built-in wallet. An external wallet controls its own gas settings, so a form with only gas settings can hide the gear for that wallet. Settings are saved on this device and update open forms. Always read the wallet prompt and the current review before confirming.</p>
    <p>See <a href="/docs/guide/review">Review &amp; confirmation</a> for exact fees, changed terms, and receipts.</p>
  </> },
  { id: 'risks', title: 'Risks & rebalancing', content: <>
    <p>FxAeon’s checks help match a transaction to its review. They do not remove the economic, contract, token, wallet, bridge, or network risks of the underlying action.</p>
    <h3 id="risks-leverage">Leverage and collateral prices</h3>
    <p>Leverage increases sensitivity to price changes. A falling collateral value can raise a long or borrowing position’s LTV; a price rise can hurt a short. Fees, funding, and position changes also affect the margin. Use the current pool and position data rather than a fixed percentage from an example.</p>
    <h3 id="risks-rebalancing">Rebalancing is distinct from liquidation</h3>
    <p>At the rebalance threshold, a keeper can trigger the Liquidation Brake. For a long or fxMINT loan, the protocol uses collateral to reduce fxUSD debt. For a short, a keeper repays part of the borrowed asset and receives fxUSD collateral. A keeper reward can further reduce equity.</p>
    <p>Rebalancing can happen repeatedly. If prices move too fast or keepers cannot act in time, liquidation can consume the remaining equity. The estimated threshold offers no guaranteed exit price.</p>
    <p>FxAeon’s rebalance and liquidation prices are estimates where fresh inputs are available. They use the pool’s accounting asset, which may differ from the wallet token you deposited. Read the <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/f-x-protocol-mechanisms/rebalancing-the-position-liquidation-brake">rebalancing mechanism</ExternalLink> and <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/risk-management/risk-parameters">current protocol risk parameters</ExternalLink>.</p>
    <h3 id="risks-protocol">Protocol-wide conditions</h3>
    <p>The protocol’s risk framework includes rebalancing, liquidation, reserves, bad-debt redistribution, and recapitalization. If reserves cannot cover bad debt, losses can reach other leveraged positions. Severe insolvency can restrict operations or halt new positions. These mechanisms do not guarantee principal.</p>
    <p>The <ExternalLink href="https://fxprotocol.gitbook.io/fx-docs/risk-management/risk-framework">official risk framework</ExternalLink> is the source for those system-wide rules.</p>
    <h3 id="risks-other-assets">Vaults, stablecoins, and bridges</h3>
    <p>fxUSD or USDC can trade below $1. A loss in the Stability Pool can reduce the value of fxSAVE shares. Smart contract failures, incorrect oracle prices and bridge exploits can cause losses. A network outage can delay a repayment, withdrawal or delivery when you need it most.</p>
    <h3 id="risks-checks">Use the information available</h3>
    <ul>
      <li>Inspect the current position, token units, fees, and limits before signing.</li>
      <li>Treat stale or unavailable data as unknown, rather than assuming a safe value.</li>
      <li>Check the selected wallet, networks, recipient, and contract in the review and wallet prompt.</li>
      <li>Follow a submitted transaction’s receipt and, for Move, destination delivery before considering another send.</li>
    </ul>
    <p>See <a href="/docs/guide/positions">Position management</a>, <a href="/docs/guide/earn">Earn with fxSAVE</a>, and <a href="/docs/guide/move">Move between chains</a> for the relevant workflow.</p>
  </> },
  { id: 'glossary', title: 'Glossary', content: <>
    <p>These definitions describe the terms used in FxAeon. Product guides and the current transaction review supply the action-specific context.</p>
    <h3 id="glossary-assets">Assets and shares</h3>
    <dl>
      <dt>fxUSD</dt><dd>The protocol’s USD-pegged token. Its market price can differ from one dollar.</dd>
      <dt>fxSP</dt><dd>A share of the f(x) Stability Pool. The app’s SDK also calls it a base-pool share.</dd>
      <dt>fxSAVE</dt><dd>A share of the auto-compounding savings vault. Share quantity and underlying asset value are different.</dd>
      <dt>stETH and wstETH</dt><dd>Related staking assets with different token units. FxAeon displays ETH-long collateral in stETH accounting while some signed limits remain in wstETH.</dd>
      <dt>WBTC</dt><dd>The wrapped BTC token used for the supported BTC collateral market on Ethereum.</dd>
    </dl>
    <h3 id="glossary-positions">Positions and risk</h3>
    <dl>
      <dt>Collateral</dt><dd>The assets backing a position’s debt.</dd>
      <dt>Debt</dt><dd>The obligation recorded for the position. Debt added can exceed the net tokens received.</dd>
      <dt>Equity or position value</dt><dd>The estimated value remaining after debt, in the position’s valuation context. It is not a close quote.</dd>
      <dt>Leverage</dt><dd>Exposure relative to equity. A requested target and quoted effective leverage can differ after costs.</dd>
      <dt>xPOSITION and sPOSITION</dt><dd>The f(x) names for a leveraged long and short, respectively. A long owes fxUSD. A short owes the borrowed market asset.</dd>
      <dt>fxMINT</dt><dd>The f(x) borrowing mechanism behind Borrow. A collateral deposit backs newly minted fxUSD debt.</dd>
      <dt>Funding</dt><dd>A variable charge on collateral. A net rate accounts for earnings from the opposite pool.</dd>
      <dt>Loan-to-value (LTV)</dt><dd>Debt divided by collateral value, expressed as a percentage.</dd>
      <dt>Liquidation Brake</dt><dd>The estimated pool price at which rebalancing can reduce collateral and debt. The review shows the separate liquidation price when available.</dd>
      <dt>Liquidation</dt><dd>A protocol process for handling a position under its liquidation conditions, which can cause losses.</dd>
    </dl>
    <h3 id="glossary-transactions">Quotes and transactions</h3>
    <dl>
      <dt>Slippage</dt><dd>The adverse price movement permitted by the applicable execution limit.</dd>
      <dt>Price impact</dt><dd>The estimated effect of an action on its execution price, separate from slippage tolerance.</dd>
      <dt>Minimum received</dt><dd>A quoted lower limit where the route enforces one, rather than the expected output.</dd>
      <dt>Approval</dt><dd>Permission for a contract to act on an asset. A token approval grants an allowance; a position approval concerns the selected position.</dd>
      <dt>Network fee or gas</dt><dd>The cost of executing a transaction on its chain, paid in ETH on the supported networks.</dd>
      <dt>Receipt</dt><dd>The chain’s record of an included transaction and its execution outcome.</dd>
      <dt>APY</dt><dd>An annualized estimate of variable yield, not a guaranteed return or earnings to date.</dd>
      <dt>Cooldown</dt><dd>The waiting period before a queued redemption can become claimable.</dd>
      <dt>OFT</dt><dd>A LayerZero token interface used by the bridge. Custom OFT addresses still need independent verification.</dd>
    </dl>
    <p>Continue with <a href="/docs/guide/review">Review &amp; confirmation</a> or <a href="/docs/guide/risks">Risks &amp; rebalancing</a>.</p>
  </> },
  { id: 'history', title: 'History & recovery', aliases: ['recovery'], content: <>
    <p><a href="/history">History</a> helps you follow submitted transactions and return to saved actions on this device. It is not a complete blockchain history, and it does not resend transactions automatically.</p>
    <h3 id="history-drafts">Continue a saved draft</h3>
    <p>A draft can be saved before the wallet returns a transaction hash. It does not prove a prompt opened or a transaction was submitted. <strong>Continue</strong> restores the saved form into a fresh review for the matching wallet and network; the app rebuilds and checks the route rather than reusing an executable transaction.</p>
    <p>Check your wallet’s activity as well. If it already shows a submitted transaction, resolve that transaction before starting another action from the draft.</p>
    <h3 id="history-submitted">Inspect a submitted transaction</h3>
    <ol>
      <li>Open the entry for the action and check its wallet, chain, and transaction hash.</li>
      <li>Follow the receipt link to inspect the corresponding network record.</li>
      <li>Read whether the transaction is pending, confirmed, failed, or needs attention. A bridge additionally tracks destination delivery.</li>
    </ol>
    <p>Confirmed action amounts come from verified evidence.</p>
    <h3 id="history-partial">If only part of the action completed</h3>
    <p>An approval may succeed before a later action fails or is rejected. Read which steps have hashes and which have confirmed receipts. Do not mistake an approval for the intended action, or an unverified bridge delivery for a failed source send.</p>
    <p>Return to the product and prepare a fresh review only after understanding the earlier transaction’s status. Reconnecting, refreshing, or reopening FxAeon does not by itself submit another transaction.</p>
    <h3 id="history-telegram">An unknown Telegram wallet result</h3>
    <p>If the wallet shows <strong>Check your transaction.</strong>, use <strong>Check status</strong>. A request can have reached the wallet service even when no hash was returned. FxAeon checks the stored operation and blocks new signing while its result remains unresolved; it does not resend that operation.</p>
    <p>If a hash is recovered, inspect it on its network before choosing <strong>I’ve reviewed this transaction</strong>. That acknowledgement clears the wallet recovery prompt; it does not establish chain confirmation or bridge delivery. If no hash can be established, the block can remain. Disconnecting or clearing local records is not a way to establish that nothing was sent.</p>
    <h3 id="history-storage">Know what the record can restore</h3>
    <p>Drafts and local history hints depend on this browser’s site data. Another device or cleared storage may not contain them, while submitted transactions remain onchain. The Telegram wallet also checks server-stored operation status on reconnection; this does not restore every local draft or history entry. Keep important transaction hashes. See <a href="/docs/guide/access#access-recovery">passkey access limits</a>, <a href="/docs/guide/privacy">Privacy &amp; data</a>, and <a href="/docs/guide/troubleshooting">Troubleshooting</a>.</p>
  </> },
  { id: 'privacy', title: 'Privacy & risks', content: <>
    <p>Read <a href="/privacy">How FxAeon handles your data</a> for the privacy disclosure. This guide explains the practical difference between local records, wallet information, and public chain data.</p>
    <h3 id="privacy-device">Records on this device</h3>
    <p>FxAeon uses browser storage for transaction settings, wallet preferences, display caches, draft inputs, and recovery records. They help restore the workspace; they do not authorize a transaction. Clearing site data can remove those local records.</p>
    <h3 id="privacy-wallet">Wallets and sign-in</h3>
    <p>Connecting a wallet shares its public address and selected network with the app. Telegram access stores your enrollment, passkey public key, wallet address and approval records in Cloudflare. Privy provides the wallet; your passkey authorizes transactions. Optional email addresses are verified through Resend and used for admission invitations. FxAeon does not ask you to enter a seed phrase or private key.</p>
    <p>Disconnecting stops use of the selected wallet. It does not erase blockchain records or revoke token approvals already granted onchain.</p>
    <h3 id="privacy-services">Public records and external services</h3>
    <p>Reading balances, positions, prices, and transaction status involves blockchain and data providers. Requests can include public wallet addresses and transaction hashes. Hosting and service providers also receive ordinary connection information when your browser contacts them.</p>
    <p>Transactions on public blockchains are publicly visible. A local History record is separate from that public record; deleting one does not delete the other. Consult the privacy disclosure and the policies of the wallet, authentication, and network services you use.</p>
    <h3 id="privacy-safety">Protect the action you sign</h3>
    <p>Check the full address, network, asset, contract, amount, and recipient when relevant. Read <a href="/docs/guide/wallets">Wallets &amp; signing</a> for requests and allowances. For economic and protocol risks, use the separate <a href="/docs/guide/risks">Risks &amp; rebalancing</a> guide.</p>
  </> },
  { id: 'troubleshooting', title: 'Troubleshooting', content: <>
    <p>Start with the status shown by the app. Establish whether a transaction was submitted before trying the action again.</p>
    <h3 id="help-wallet">Wallet is not available</h3>
    <p>Wait for connection to finish. If the app reports a timeout, reload or reopen the Mini App through the Telegram bot. In a browser, reconnect the intended wallet and return to the same FxAeon tab after approving the connection. Check the account and network before continuing.</p>
    <h3 id="help-disabled">The action button is disabled</h3>
    <p>The button names the missing requirement, such as an amount, balance, or valid address. Check that the amount uses the selected token’s precision and fits the available balance or position limit. Keep leverage and slippage within the displayed bounds. An unavailable balance is unknown, not zero.</p>
    <h3 id="help-data">Balances, prices, or risk estimates are unavailable</h3>
    <p>Retry or refresh the relevant read and check your connection. A display price is separate from an executable quote, and a missing risk estimate is not proof that a position is safe. Do not substitute an earlier wallet’s values or assume a loading placeholder is an amount.</p>
    <h3 id="help-gas">The review asks for more ETH</h3>
    <p>Add ETH on the network named by the review. Use <strong>Receive ETH</strong> where offered, then prepare a fresh review. Move also needs its quoted bridge fee on the source network. Assets on Base cannot cover an Ethereum gas shortfall.</p>
    <h3 id="help-quote">The quote expired or changed</h3>
    <p>Refresh the quote or return to a fresh review. Read the updated output, limits, and fees before choosing the action again. Changing an amount, asset, recipient, wallet, or network can invalidate the earlier quote.</p>
    <h3 id="help-receipt">The action stopped or a receipt is unclear</h3>
    <p>Check the wallet’s activity and the <a href="/history">History</a> entry. A rejection, failed transaction, timeout, or receipt mismatch can stop later requests. If a hash exists, inspect it on its network before submitting again. If the Telegram wallet reports an unknown result without a hash, use <a href="/docs/guide/history#history-telegram">Check status and the recovery prompt</a>. Earlier approved or confirmed steps do not disappear when a later step stops.</p>
    <h3 id="help-delivery">Sent but not received</h3>
    <p>A source confirmation can precede bridge delivery. Keep the History entry and inspect both network receipt links where available. If destination delivery remains unverified, do not repeat the transfer. See <a href="/docs/guide/move#move-delivery">Follow delivery</a>.</p>
    <h3 id="help-claim">A withdrawal is not ready to claim</h3>
    <p>Read Earn’s live claim status and the available time. A queued request is not an immediate payout, and a fresh read is needed before claim review. Direct redemption to fxSP is a different route with no queued claim.</p>
    <h3 id="help-support">Find help with a specific transaction</h3>
    <p>For feedback or transaction reports, email <a href="mailto:support@fxaeon.com">support@fxaeon.com</a>. Include the network, public wallet address, transaction hash if available, and displayed status. Never share a seed phrase, private key, or passkey.</p>
  </> },
];
