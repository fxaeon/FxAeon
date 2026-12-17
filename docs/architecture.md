# Architecture

FxAeon has two independently deployed applications: a static financial client for web and Telegram, and a static marketing site. Read-only Pages Functions provide gas and landing market data. The server-only `server/miniapp-access` package owns Telegram admission, verified notification contacts, passkey challenges, and forwarding user-authorized requests to Privy. It stores public keys and transaction status, never wallet private keys. Protocol planning and simulation remain in the financial client.

## System map

```mermaid
flowchart LR
  Web[Browser] --> App[Static financial app]
  TG[Telegram Mini App] --> App
  App --> SDK[Locked f x SDK]
  App --> RPC[Ethereum and Base RPC]
  App --> Data[Display feeds and indexes]
  App --> Wallet[Selected user wallet]
  Wallet --> ETH[Ethereum]
  Wallet --> Base[Base]
  ETH <--> LZ[LayerZero delivery]
  Base <--> LZ
  App --> Gas[Optional read-only gas function]
  Landing[Independent landing site] --> Market[Read-only market-data function]
```

Ethereum is authoritative for positions, borrowing, and fxSAVE accounting. Move supports reviewed fxUSD/fxSAVE transfers between Ethereum and Base. Base is not a second positions or vault ledger.

## Ownership and entry points

Paths below are relative to `apps/mini-app/src/`.

| Responsibility | Owning code | Boundary |
| --- | --- | --- |
| Route-level provider loading | [RouteProviders](../apps/mini-app/src/components/RouteProviders.tsx), [RoutePriceProvider](../apps/mini-app/src/components/RoutePriceProvider.tsx), [ClientWalletProvider](../apps/mini-app/src/components/ClientWalletProvider.tsx) | A docs-only visit can avoid the product provider graph |
| Wallet-mode selection | [ClientWalletProvider](../apps/mini-app/src/components/ClientWalletProvider.tsx) | Stable document choice; host signals are UX hints, not authentication |
| Ordinary-web signing session | [usePrivyWallet](../apps/mini-app/src/lib/wallet/usePrivyWallet.ts) | Browser-only Wagmi owner; explicitly accepted injected provider |
| Telegram wallet boundary | [TelegramPasskeyProvider](../apps/mini-app/src/components/admission/TelegramPasskeyProvider.tsx), [miniapp-access](../server/miniapp-access/index.ts) | Verified Telegram identity, permanent approval seat, passkey-owned Privy wallet and durable dispatch recovery; disabled Telegram configuration fails closed |
| Public wallet data | [WalletDataProvider](../apps/mini-app/src/components/WalletDataProvider.tsx), [web3](../apps/mini-app/src/lib/web3) | Session/chain/address-scoped reads; data clients do not sign |
| SDK adaptation and plans | [fx/sdk](../apps/mini-app/src/lib/fx/sdk.ts), [fx/service](../apps/mini-app/src/lib/fx/service.ts), [read facade](../apps/mini-app/src/lib/fx/readFacade.ts) | Locked official SDK surface with reviewed local patch |
| Review preparation and presentation | [ActionReview](../apps/mini-app/src/components/ActionReview.tsx), [review components](../apps/mini-app/src/components/review) | Accepted intent, amount provenance, exact values, and explicit decision |
| Transaction validation and execution | [policy](../apps/mini-app/src/lib/fx/policy.ts), [runner](../apps/mini-app/src/lib/fx/runner.ts) | Exact policy, simulation, wallet dispatch, transaction and receipt checks |
| Recovery | [journal](../apps/mini-app/src/lib/fx/journal.ts), [drafts](../apps/mini-app/src/lib/fx/drafts.ts), [recovery](../apps/mini-app/src/lib/fx/recovery.ts) | Scoped hints and reconciliation; never automatic resubmission |
| Bridge verification | [bridge proof](../apps/mini-app/src/lib/fx/bridgeProof.ts), [delivery](../apps/mini-app/src/lib/fx/bridgeDelivery.ts) | Source receipt and destination delivery remain distinct |
| Native/token wallet transfers | [Send route](../apps/mini-app/src/app/send/page.tsx), [walletSend](../apps/mini-app/src/lib/walletSend.ts) | Separate transfer preparation; no additional f(x) SDK method or automatic resend |
| Responsive shell navigation | [AppShell](../apps/mini-app/src/components/ui.tsx), [WorkspaceNavigation](../apps/mini-app/src/components/WorkspaceNavigation.tsx) | Mobile bottom tabs and More dialog below 840px; centered product navigation, workspace search and More in the desktop header |

[SDK scope](sdk-scope.md) is the detailed method and patch reference. [Product behavior](product-behavior.md) describes what these boundaries mean in the interface.

Desktop navigation is a vertical rail. It uses icons only from 840px through
1199px; at 1200px and wider it is expanded by default and can collapse to the
icon rail. The choice is stored for the browser session. Pointer hover and visible
keyboard focus can transiently reveal a collapsed rail without changing that
preference or the content inset. On mobile, the bottom
tabs remain and More opens a modal directory while the current page is kept
mounted behind it. The directory heading is visually hidden but remains in the
accessible heading tree.

## Wallet selection

Ordinary browsers use the browser signing adapter even if a Privy ID is configured. An explicit catalog choice binds one announced provider; discovery metadata does not prove authenticity. A wallet-browser handoff navigates to a separate context and is not a connection approval.

Telegram launch data or a recognized Telegram host selects the Telegram boundary. A configured host waits for the bridge when needed; host signals choose UX and never authenticate a user. `NEXT_PUBLIC_TELEGRAM_WALLET_MODE=passkey` plus the public Privy app ID selects `TelegramPasskeyProvider`: server-verified Telegram identity, approval-gated enrollment, and a user passkey controlling a Privy wallet. Disabled or incomplete Telegram configuration shows an unavailable screen without native login or browser-wallet fallback. Provider selection stays fixed during that document. See [deployment](deployment.md#telegram-admission-and-waitlist) for activation requirements.

Browser wallets retain explicit connection and dispatch authority. Telegram retains server REST custody and passkey approval; the native React-auth provider, login, export and bridge are removed. The public Privy app ID still binds the browser's canonical signing-request verification. Read [wallet ownership](privy-wallet-ownership.md) and [browser handoff](mobile-wallet-browser-handoff.md) before changing those lifecycles.

Application read failover does not replace a wallet's internal RPC routing. External-wallet sends use the selected provider; Telegram sends require the passkey-authorized canonical request.

## Transaction lifecycle

The following describes SDK-backed protocol actions. Send uses its own reviewed
native/token-transfer path: it rebuilds from immutable accepted inputs, checks
expiry and increased network costs, holds the wallet/chain lock, then dispatches
through the same selected-wallet boundary. Its returned hash is journaled as
submitted; the route does not present that hash as confirmation.

1. **Enter an intent.** The form owns its amount, asset, route, and recipient. Input or wallet changes invalidate matching previews.
2. **Prepare the route.** The SDK builds ordered requests. The app checks policy, simulates, and derives exact review facts and gas information.
3. **Accept a current review.** Reviews are usable for up to 30 seconds and are bound to signing-relevant inputs and the wallet session. Expiry or changed intent requires refresh and acceptance.
4. **Revalidate before dispatch.** The runner checks policy and simulation again. The wallet bridge validates the current owner, provider, account, and chain at dispatch.
5. **Request approval.** Each transaction requires wallet approval. Approval transactions and protocol actions stay distinguishable.
6. **Verify the result.** The returned transaction and canonical receipt must match the plan. Dependent steps wait for their verified predecessor. Rejection, revert, timeout, reorg, or nonce/receipt mismatch stops the route.
7. **Reconcile display state.** Receipt-proven amounts and costs drive results. Active reads refresh after inclusion; refresh completion is not transaction proof.

The action executes the displayed accepted route. There is no hidden confirm-time substitution. A recorded wallet-request hint is not proof that signing occurred; a transaction hash is not proof of confirmation; source confirmation is not proof of bridge delivery.

Reviews retain full source values and caveats through direct disclosures. USD equivalents and shortened figures are presentation only. See [security](security.md) for the controls around these transitions.

## Data authority and freshness

| Data | Authority |
| --- | --- |
| Position ownership, collateral, debt, leverage | Ethereum through the official SDK and required canonical reads |
| fxSAVE balance, cooldown, claimability | Ethereum through the SDK and identity-scoped fresh reads |
| Bridge settlement | Source/destination receipts and matching LayerZero events |
| Signing identity and consent | Current accepted wallet, fresh account/network checks, and wallet approval |
| Supported wallet asset balances | Chain-probed canonical RPC reads |
| Expanded token discovery | Partial display discovery, reconciled with canonical balances |
| USD prices | f(x)'s own sources first: its pool oracles, vault NAVs and Chainlink feeds read on-chain at one block, and its price service for FXN and fxUSD; CoinGecko fills missing supported prices. No DefiLlama calls. Display only; never transaction inputs |
| Charts | Validated display feeds; never transaction inputs |
| Indexed position activity | Bounded discovery plus successful receipt/router-event verification |
| Drafts and recovery records | Local hints that require authoritative reconciliation |

Queries are scoped by wallet session, normalized address, and chain. Generation guards prevent old responses from replacing a newer wallet view. Invalidation cancels/refetches active reads; overlapping invalidations coalesce and later receipts schedule a trailing refresh.

Claimability must be fresh, match the current wallet, and not be fetching or failed before it can enable a claim. A cache entry does not grant transaction authority. Detailed freshness windows belong with their owning query policies and tests.

Disconnected forms may publish public outcome facts while keeping connection
as the action. Trade's isolated planner adapter returns only facts and expiry,
never the placeholder account's unsigned route; Earn uses the pool and vault
deposit previews; canonical Move reads messaging fees and OFT receipt amounts.
Their public state stays outside wallet-scoped route caches and execution.
Connecting preserves the ticket but rebuilds the account-specific review.

Portfolio preserves known holdings during refresh and distinguishes zero, partial, stale, and unavailable data. A headline total requires complete applicable valuation. Position value is collateral value minus debt when validated inputs exist; it is not P&L, ROI, health, or liquidation value.

### Product analytics

[`fxSaveShareHistory`](../apps/mini-app/src/lib/fxSaveShareHistory.ts) reads
fxSAVE NAV and the block timestamp together through historical Ethereum
multicalls. Requests start near the viewport and require a finalized head no
older than 30 minutes. The 30D/90D views request up to 61/121 daily observations:
30/90 days plus 30 days of warmup and both endpoints, with at most 31/91 plotted
points. UTC timestamp targets resolve to blocks at or before the target within
60 seconds, using at most eight block probes per target; block spacing is only
an initial estimate and subsequent probes use observed timestamps. Up to 31/91
additional anchor resolutions recover full trailing windows when missed slots
make a daily anchor too recent. These reads are additional to the finalized-head
NAV read. Six workers per request stop queuing on cancellation or a 30-second
deadline; already-started RPCs retain the public client's transport timeout.
Missing archive states remain gaps, without interpolation or invented returns.

Finalized observations are cached per reader by block, with timestamp-to-block
target lookups shared across ranges. Before each fetch, entries older than 123
days are pruned and caches are reset if they exceed 4,096 block timestamps or
1,024 NAV samples or target mappings. These are between-fetch reset thresholds,
not per-insertion hard caps. Query results are stale after one hour and retained
for two hours when inactive. Each mounted metric requires six valid points and
expires three days after its own latest observation, independently of the other.
[`fxSavePerformance`](../apps/mini-app/src/lib/fxSavePerformance.ts) computes the
Yield view's **Annualized return** from a full 30-day NAV interval, allowing at
most 60 extra seconds and using the actual elapsed time with a 365-day year.
Negative returns are valid; valuation changes are included. The live quoted
f(x) APY remains separate, and neither history metric supplies transaction
inputs. A non-annualized period return appears only when the plotted endpoints
cover the selected range. Touch selection persists and keyboard inspection
exposes the same observations. Reduced motion disables readout animation.
USD prices no longer depend on DefiLlama:
[`fxProtocolPrices`](../apps/mini-app/src/lib/fxProtocolPrices.ts) reads f(x)'s
stETH, wstETH and WBTC oracles, the fxSAVE and fxSP NAVs and Chainlink's ETH,
USDC and USDT feeds in one multicall, stamped with that block's time. A feed
older than its heartbeat, an oracle answer outside its own bounds, a NAV far
from a dollar or a lagging block leaves that token out. FXN and fxUSD come from
f(x)'s price service, which publishes no source time and is stamped on receipt;
its stablecoin entries are fixed at 1 and are never used. The fxSAVE chart also reads on-chain NAV.

[`BorrowSensitivity`](../apps/mini-app/src/components/BorrowSensitivity.tsx)
uses entered debt and current display collateral value. Integer arithmetic
rounds illustrated LTV upward to a basis point. It owns only the scenario slider;
it has no planner, wallet, or form setter. The dashed borrowing guard does not
represent a liquidation threshold. Both analytics use small responsive SVGs,
with no chart-library dependency or animation loop.

## Bounded performance work

Performance changes must preserve the financial and ownership boundaries:

- [Trade warm-up](../apps/mini-app/src/lib/fx/routePrefetch.ts) holds one
  in-memory exact-input route for its configured lifetime, keyed by wallet
  session, networks, market/side, token, amount, leverage, slippage, bounds,
  and block. Reuse still checks the descriptor and current block. Logical
  invalidation does not cancel an RPC already in flight or authorize signing.
- [RPC endpoint proof](../apps/mini-app/src/lib/fx/clients.ts) can use a
  caller's explicit chain-ID request as the cold endpoint proof. The endpoint
  verification window does not cache later guard answers or any financial
  reads. Wrong-chain, failed, malformed, or aborted proof cannot unlock reads.
- [Position discovery](../apps/mini-app/src/app/trade/directPositionDiscovery.ts)
  batches initial pool counts while retaining per-pool failure handling,
  bounded fallback, canonical ownership/state checks, and final count checks.
  A failed slot is not an authoritative empty pool.
- [Wallet data](../apps/mini-app/src/components/WalletDataProvider.tsx)
  opens Base subscriptions only for expanded-asset consumers. Both chains
  pause subscriptions while hidden or offline; manual and receipt-driven
  reconciliation retain their own paths. Market snapshots preserve identity
  for unchanged instruments while still publishing freshness transitions.

SDK view-read concurrency and converter isolation are specified in
[SDK scope](sdk-scope.md#pool-read-scheduling). No request-count reduction
establishes live latency, provider-billing, or battery savings by itself.
Use the [testing guide](testing.md#performance-verification) to reproduce
controlled checks for the source under review.

## Position presentation and activity

Borrow funding history uses the public f(x) Goldsky funding index, independently
of live on-chain funding reads. History queries are keyed by collateral market
and period (1M/3M/6M/1Y/All, default 1Y), with block-pinned pagination and a
pre-period baseline. The annualized average integrates each rate across its
duration and stops at the verified index block. All starts at the first indexed
observation; missing pre-index records are not synthesized. A history sample is
never substituted for the current funding rate. The displayed history is a gross
collateral charge, not an earned yield or a debt-based APR.

Naming and units are shared across rows, reviews, and History. ETH long pool collateral is expressed in stETH accounting; wstETH backing requires a live conversion where relevant. Position brake reads pool ratios, thresholds, and oracle price for display. None of these presentation helpers plans or signs.

Activity discovery uses the same four market indexes as the SDK, associates orders by position entity ID, then verifies successful Ethereum receipts and router events. Index ownership association is incomplete historical attribution: transferred-out positions may disappear from a previous owner's activity, and the older ETH-short index lacks a real-owner field. Local recovery records and indexed activity remain separate sources.

Entry prices and estimated PnL read an already verified position's complete order record from the indexes the official f(x) app uses (`PositionCostBasisProvider`), block-pinned and then incrementally, plus each shown market's SDK mid price through the canonical reader. A figure needs the index's record to match the position's on-chain collateral and debt within 1e10. Reads run only while a figure is on screen and reset with the wallet; see [position cost basis](sdk-scope.md#position-cost-basis).

## Static builds and read-only functions

| Artifact | Build/output | Runtime support |
| --- | --- | --- |
| Financial app | Next.js static export in `apps/mini-app/dist/` | Optional root [`/api/gas`](../functions/api/gas.ts), fixed read-only Ethereum gas oracle; [`/api/telegram-admission`](../functions/api/telegram-admission.ts), Telegram admission and waitlist (D1) |
| Landing | Independent static build in `apps/landing/dist/` | Landing [`/api/market-data`](../apps/landing/functions/api/market-data.ts), fixed public display feeds |

The landing does not initialize wallets or the SDK. Its calculator produces scenarios, not executable quotes, balances, borrowing limits, or liquidation estimates. Its original WebGL sculpture has static fallbacks and does not gate entry controls.

Both applications use generated security policies and deployment-specific configuration. Follow [deployment](deployment.md) rather than serving a local artifact as proof of a configured production release.

## Development fixtures

The [UI state lab](ui-state-lab.md) runs only on loopback and is excluded from production output. Isolated browser harnesses use real components/controllers with deterministic leaves. Built-route fixtures intentionally omit production credentials. Their boundaries and commands are in [testing](testing.md) and [browser gates](browser-test-gates.md).
