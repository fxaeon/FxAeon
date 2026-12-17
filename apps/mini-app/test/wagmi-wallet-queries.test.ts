import assert from "node:assert/strict";
import test from "node:test";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeFunctionResult,
  multicall3Abi,
  type Address,
  type Hex,
} from "viem";
import { erc20Abi } from "viem";
import { base, mainnet } from "viem/chains";
import { QueryObserver } from "@tanstack/react-query";
import {
  createWalletDataConfig,
  type WalletDataConfig,
} from "../src/lib/web3/config";
import {
  createWalletQueryClient,
  canonicalWalletAssetQueryOptions,
  fxSaveClaimableQueryKey,
  fxSaveClaimableQueryOptions,
  FX_SAVE_CLAIMABLE_REFETCH_MS,
  FX_SAVE_CLAIMABLE_STALE_MS,
  invalidateWalletQueries,
  moveBalanceQueryOptions,
  readCanonicalWalletAssets,
  readWagmiWalletBalances,
  refreshStaleWalletQueries,
  walletBalanceQueryKey,
  walletBalanceQueryOptions,
  walletQueryResultFresh,
} from "../src/lib/web3/walletQueries";
import { FX_TOKENS } from "../src/lib/fx/tokens";
import { canonicalMoveSourceTokenAddress } from "../src/lib/moveBalances";

const wallet = "0x0000000000000000000000000000000000001234" as Address;
const otherWallet = "0x0000000000000000000000000000000000005678" as Address;

type MockRpcState = {
  remoteChainId: number;
  nativeBalances: Map<string, bigint>;
  tokenBalances: Map<string, bigint>;
  failedTokenAddresses: Set<string>;
  multicallTargets: string[];
  calls: string[];
  delayMs: number;
  failNative: boolean;
  blockNextNative: boolean;
  blockedNativeValue?: bigint;
  releaseBlockedNative?: () => void;
};

function quantity(value: bigint): Hex {
  return `0x${value.toString(16)}` as Hex;
}

function encodedBalance(value: bigint): Hex {
  return encodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", result: value });
}

function createMockClient(state: MockRpcState, chain: typeof mainnet | typeof base = mainnet) {
  const provider = {
    request: async ({ method, params }: { method: string; params?: readonly unknown[] }) => {
      state.calls.push(method);
      if (state.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
      if (method === "eth_chainId") return quantity(BigInt(state.remoteChainId));
      if (method === "eth_getBalance") {
        const address = String(params?.[0] ?? "").toLowerCase();
        const nativeValue = state.nativeBalances.get(address) ?? 0n;
        if (state.failNative) throw new Error("mock native balance unavailable");
        if (state.blockNextNative) {
          state.blockNextNative = false;
          state.blockedNativeValue = nativeValue;
          await new Promise<void>((resolve) => { state.releaseBlockedNative = resolve; });
          return quantity(state.blockedNativeValue ?? nativeValue);
        }
        return quantity(nativeValue);
      }
      if (method === "eth_call") {
        const call = (params?.[0] ?? {}) as { data?: Hex };
        const data = call.data ?? "0x";
        const decoded = decodeFunctionData({ abi: multicall3Abi, data });
        if (decoded.functionName !== "aggregate3") return "0x";
        const calls = decoded.args[0];
        const results = calls.map((item) => {
          const target = item.target.toLowerCase();
          state.multicallTargets.push(target);
          if (state.failedTokenAddresses.has(target)) return { success: false, returnData: "0x" as Hex };
          return {
            success: true,
            returnData: encodedBalance(state.tokenBalances.get(target) ?? 0n),
          };
        });
        return encodeFunctionResult({
          abi: multicall3Abi,
          functionName: "aggregate3",
          result: results,
        });
      }
      throw new Error(`unexpected mock RPC method ${method}`);
    },
  };
  return createPublicClient({ chain, transport: custom(provider) });
}

function makeState(): MockRpcState {
  const tokenBalances = new Map<string, bigint>();
  Object.values(FX_TOKENS).forEach((token, index) => {
    if (!token.native) tokenBalances.set(token.address.toLowerCase(), BigInt(index + 1) * 10n ** 6n);
  });
  return {
    remoteChainId: 1,
    nativeBalances: new Map([[wallet.toLowerCase(), 900719925474099312345678n]]),
    tokenBalances,
    failedTokenAddresses: new Set(),
    multicallTargets: [],
    calls: [],
    delayMs: 0,
    failNative: false,
    blockNextNative: false,
  };
}

function configFor(state: MockRpcState): WalletDataConfig {
  const client = createMockClient(state);
  return createWalletDataConfig(() => client as never);
}

function resultFor(amountWei: bigint) {
  return { balances: [{ key: "ETH" as const, address: FX_TOKENS.ETH.address, decimals: 18, amountWei }], failedTokens: [] };
}

test("wallet data config is read-only and has no connector/discovery/storage surface", () => {
  const config = createWalletDataConfig(() => ({}) as never);
  assert.deepEqual(config.chains.map((chain) => chain.id), [1, 8453]);
  assert.deepEqual(config.connectors, []);
  assert.equal(config.storage, null);
  assert.equal(config._internal.ssr, false);
  assert.equal(config._internal.syncConnectedChain, false);
  assert.equal(config._internal.mipd, undefined);
  assert.equal("connect" in config, false);
  assert.equal("disconnect" in config, false);
  assert.equal(typeof config.getClient, "function");
});

test("reads exact native/ERC20 bigint balances while preserving partial token failures", async () => {
  const state = makeState();
  const usdc = FX_TOKENS.USDC.address.toLowerCase();
  state.tokenBalances.set(usdc, 900719925474099312345678n);
  state.failedTokenAddresses.add(FX_TOKENS.fxUSD.address.toLowerCase());
  const result = await readWagmiWalletBalances(configFor(state), wallet, 1);
  assert.equal(result.balances.find((balance) => balance.key === "ETH")?.amountWei, 900719925474099312345678n);
  assert.equal(result.balances.find((balance) => balance.key === "USDC")?.amountWei, 900719925474099312345678n);
  assert.ok(result.failedTokens.includes("fxUSD"));
  assert.ok(!result.balances.some((balance) => balance.key === "fxUSD"));
  state.failNative = true;
  const partialNative = await readWagmiWalletBalances(configFor(state), wallet, 1);
  assert.ok(partialNative.failedTokens.includes("ETH"));
  assert.ok(partialNative.balances.some((balance) => balance.key === "USDC" && balance.amountWei === 900719925474099312345678n));
});

test("canonical Ethereum reads verify the RPC chain once before reading balances", async () => {
  const state = makeState();
  const snapshot = await readCanonicalWalletAssets(configFor(state), wallet, 1);
  assert.equal(snapshot.chainId, 1);
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 1);
});

test("rejects RPC chain mismatch before any native or ERC20 balance read", async () => {
  const state = makeState();
  state.remoteChainId = 8453;
  await assert.rejects(readWagmiWalletBalances(configFor(state), wallet, 1), /RPC endpoint returned chain 8453/);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance" || method === "eth_call").length, 0);
});

test("blocks unsupported chains before consulting a client", async () => {
  const state = makeState();
  await assert.rejects(readWagmiWalletBalances(configFor(state), wallet, 8453), /available on Ethereum only/);
  assert.deepEqual(state.calls, []);
});

test("deduplicates concurrent observers and direct QueryClient calls by session/address/chain key", async () => {
  const state = makeState();
  state.delayMs = 10;
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const options = walletBalanceQueryOptions(config, "session-a", wallet, 1);
  const observerA = new QueryObserver(queryClient, options);
  const observerB = new QueryObserver(queryClient, options);
  const unsubscribeA = observerA.subscribe(() => undefined);
  const unsubscribeB = observerB.subscribe(() => undefined);
  await Promise.all([
    observerA.refetch(),
    observerB.refetch(),
    queryClient.fetchQuery(options),
  ]);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 1);
  unsubscribeA();
  unsubscribeB();
  const other = await queryClient.fetchQuery(walletBalanceQueryOptions(config, "session-a", otherWallet, 1));
  assert.ok(other.balances.length > 0);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 2);
  assert.notDeepEqual(
    queryClient.getQueryData(walletBalanceQueryKey("session-a", wallet, 1)),
    queryClient.getQueryData(walletBalanceQueryKey("session-a", otherWallet, 1)),
  );
  queryClient.clear();
});

test("shares one Ethereum read between exact and canonical portfolio consumers", async () => {
  const state = makeState();
  const queryClient = createWalletQueryClient();
  const config = configFor(state);
  const exact = new QueryObserver(queryClient, walletBalanceQueryOptions(config, "session-a", wallet, 1));
  const canonical = new QueryObserver(queryClient, canonicalWalletAssetQueryOptions(config, "session-a", wallet, 1));
  const unsubscribeExact = exact.subscribe(() => undefined);
  const unsubscribeCanonical = canonical.subscribe(() => undefined);
  await Promise.all([exact.refetch(), canonical.refetch()]);
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 1);
  assert.deepEqual([...state.multicallTargets].sort(), Object.values(FX_TOKENS).filter((token) => !token.native).map((token) => token.address.toLowerCase()).sort());
  assert.ok(state.multicallTargets.includes(FX_TOKENS.FXN.address.toLowerCase()));
  assert.equal(canonical.getCurrentResult().data?.chainId, 1);
  unsubscribeExact();
  unsubscribeCanonical();
  queryClient.clear();
});

test("block refresh respects query freshness and only refetches stale active reads", async () => {
  const state = makeState();
  const queryClient = createWalletQueryClient();
  const config = configFor(state);
  let claimReads = 0;
  const balanceObserver = new QueryObserver(queryClient, walletBalanceQueryOptions(config, "session-a", wallet, 1));
  const claimOptions = { ...fxSaveClaimableQueryOptions("session-a", wallet, async () => {
    claimReads += 1;
    return { pendingSharesWei: 0n, hasPendingRedeem: false } as never;
  }, async () => undefined), retry: false };
  const claimObserver = new QueryObserver(queryClient, claimOptions);
  const unsubscribeBalance = balanceObserver.subscribe(() => undefined);
  const unsubscribeClaim = claimObserver.subscribe(() => undefined);
  await Promise.all([balanceObserver.refetch(), claimObserver.refetch()]);
  const initialRpcCalls = state.calls.length;
  const initialClaimReads = claimReads;

  await refreshStaleWalletQueries(queryClient, wallet, 1);
  assert.equal(state.calls.length, initialRpcCalls, "a fresh block head refetched wallet RPC data");
  assert.equal(claimReads, initialClaimReads, "a fresh block head refetched claimability");

  const balanceKey = walletBalanceQueryKey("session-a", wallet, 1);
  queryClient.setQueryData(balanceKey, queryClient.getQueryData(balanceKey), { updatedAt: Date.now() - 60_000 });
  await refreshStaleWalletQueries(queryClient, wallet, 1);
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 2);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 2);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 2);
  assert.equal(claimReads, initialClaimReads, "stale balance refresh pulled fresh claimability along with it");
  unsubscribeBalance();
  unsubscribeClaim();
  queryClient.clear();
});

test("reuses a fresh Ethereum read across portfolio/profile navigation without crossing account or chain scope", async () => {
  const state = makeState();
  const queryClient = createWalletQueryClient();
  const config = configFor(state);
  await queryClient.fetchQuery(walletBalanceQueryOptions(config, "session-a", wallet, 1));
  await queryClient.fetchQuery(canonicalWalletAssetQueryOptions(config, "session-a", wallet, 1));
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 1);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 1);

  await queryClient.fetchQuery(walletBalanceQueryOptions(config, "session-a", otherWallet, 1));
  await queryClient.fetchQuery(walletBalanceQueryOptions(config, "session-b", wallet, 1));
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 3);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 3);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 3);

  // A different chain remains an independent snapshot even when the wallet
  // address and session are unchanged.
  state.remoteChainId = 8453;
  const baseConfig = createWalletDataConfig(() => createMockClient(state, base) as never);
  await queryClient.fetchQuery(canonicalWalletAssetQueryOptions(baseConfig, "session-a", wallet, 8453));
  assert.equal(state.calls.filter((method) => method === "eth_chainId").length, 4);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 4);
  assert.equal(state.calls.filter((method) => method === "eth_call").length, 4);
  queryClient.clear();
});

test("shared claim status uses Ethereum time even when the SDK accepts a fast device clock", async () => {
  const queryClient = createWalletQueryClient();
  const claim = { hasPendingRedeem: true, pendingSharesWei: 4n, redeemableAt: 2000, isCooldownComplete: true, cooldownPeriodSeconds: 3600n };
  const read = (timestamp: bigint) => queryClient.fetchQuery({
    ...fxSaveClaimableQueryOptions("session-a", wallet, async () => claim, async () => undefined, async () => timestamp),
    staleTime: 0, retry: false,
  });
  try {
    assert.equal((await read(1999n)).isCooldownComplete, false);
    assert.equal(claim.isCooldownComplete, true);
    await assert.rejects(read(0n), /block time unavailable/);
    assert.equal((await read(2000n)).isCooldownComplete, true);
  } finally {
    queryClient.clear();
  }
});

test("fxSAVE claimability is shared, receipt-invalidated, and isolated by session", async () => {
  const queryClient = createWalletQueryClient();
  let reads = 0;
  let amount = 4n;
  let fail = false;
  const options = { ...fxSaveClaimableQueryOptions("session-a", wallet, async (address) => {
    reads += 1;
    assert.equal(address.toLowerCase(), wallet.toLowerCase());
    if (fail) throw new Error("claim read unavailable");
    return { pendingSharesWei: amount, hasPendingRedeem: amount > 0n } as never;
  }, async () => undefined), retry: false };
  const observerA = new QueryObserver(queryClient, options);
  const observerB = new QueryObserver(queryClient, options);
  const unsubscribeA = observerA.subscribe(() => undefined);
  const unsubscribeB = observerB.subscribe(() => undefined);
  await Promise.all([observerA.refetch(), observerB.refetch()]);
  assert.equal(reads, 1, "two consumers issued duplicate claim reads");
  assert.equal(queryClient.getQueryData<{ pendingSharesWei: bigint }>(fxSaveClaimableQueryKey("session-a", wallet))?.pendingSharesWei, 4n);

  amount = 0n;
  await invalidateWalletQueries(queryClient, wallet, 1);
  assert.equal(reads, 2, "receipt invalidation did not refresh the active claim query");
  assert.equal(queryClient.getQueryData<{ pendingSharesWei: bigint }>(options.queryKey)?.pendingSharesWei, 0n);

  const nextSessionOptions = fxSaveClaimableQueryOptions("session-b", wallet, async () => {
    reads += 1;
    return { pendingSharesWei: 9n, hasPendingRedeem: true } as never;
  }, async () => undefined);
  assert.notDeepEqual(options.queryKey, nextSessionOptions.queryKey);
  await queryClient.fetchQuery(nextSessionOptions);
  assert.equal(queryClient.getQueryData<{ pendingSharesWei: bigint }>(fxSaveClaimableQueryKey("session-b", wallet))?.pendingSharesWei, 9n);
  assert.equal(queryClient.getQueryData<{ pendingSharesWei: bigint }>(fxSaveClaimableQueryKey("session-a", wallet))?.pendingSharesWei, 0n);

  fail = true;
  await invalidateWalletQueries(queryClient, wallet, 1);
  assert.equal(queryClient.getQueryState(options.queryKey)?.status, "error");

  unsubscribeA();
  unsubscribeB();
  queryClient.clear();
});

test("claim freshness outlasts its polling interval and expires before stale data can authorize", () => {
  const now = 100_000;
  assert.ok(FX_SAVE_CLAIMABLE_REFETCH_MS < FX_SAVE_CLAIMABLE_STALE_MS);
  assert.equal(walletQueryResultFresh(now - FX_SAVE_CLAIMABLE_REFETCH_MS, false, false, now, FX_SAVE_CLAIMABLE_STALE_MS), true);
  assert.equal(walletQueryResultFresh(now - FX_SAVE_CLAIMABLE_STALE_MS + 1, false, false, now, FX_SAVE_CLAIMABLE_STALE_MS), true);
  assert.equal(walletQueryResultFresh(now - FX_SAVE_CLAIMABLE_STALE_MS, false, false, now, FX_SAVE_CLAIMABLE_STALE_MS), false);
  assert.equal(walletQueryResultFresh(now, true, false, now, FX_SAVE_CLAIMABLE_STALE_MS), false);
  assert.equal(walletQueryResultFresh(now, false, true, now, FX_SAVE_CLAIMABLE_STALE_MS), false);
  assert.equal(walletQueryResultFresh(0, false, false, now, FX_SAVE_CLAIMABLE_STALE_MS), false);
});

test("expires stale wallet data and retries a previously failed query", async () => {
  const state = makeState();
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const options = walletBalanceQueryOptions(config, "session-a", wallet, 1);
  await queryClient.fetchQuery({ ...options, staleTime: 10 });
  const callsAfterFirstRead = state.calls.length;
  await queryClient.fetchQuery({ ...options, staleTime: 10 });
  assert.equal(state.calls.length, callsAfterFirstRead, "fresh balance query unexpectedly refetched");
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queryClient.fetchQuery({ ...options, staleTime: 10 });
  assert.ok(state.calls.length > callsAfterFirstRead, "stale balance query did not refetch");

  state.failNative = true;
  state.failedTokenAddresses = new Set(Object.values(FX_TOKENS).filter((token) => !token.native).map((token) => token.address.toLowerCase()));
  const failedOptions = { ...options, queryKey: walletBalanceQueryKey("session-failed", wallet, 1), retry: false };
  await assert.rejects(queryClient.fetchQuery(failedOptions), /temporarily unavailable/);
  state.failNative = false;
  state.failedTokenAddresses.clear();
  const recovered = await queryClient.fetchQuery(failedOptions);
  assert.ok(recovered.balances.length > 0, "failed wallet query did not retry after recovery");
  queryClient.clear();
});

test("isolates session and network cache entries and invalidates only the requested wallet/chain", async () => {
  const queryClient = createWalletQueryClient();
  const target = walletBalanceQueryKey("session-a", wallet, 1);
  const otherSession = walletBalanceQueryKey("session-b", wallet, 1);
  const otherAddress = walletBalanceQueryKey("session-a", otherWallet, 1);
  const otherChain = walletBalanceQueryKey("session-a", wallet, 8453);
  for (const key of [target, otherSession, otherAddress, otherChain]) queryClient.setQueryData(key, resultFor(1n));
  await invalidateWalletQueries(queryClient, wallet, 1);
  assert.equal(queryClient.getQueryState(target)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(otherSession)?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(otherAddress)?.isInvalidated, false);
  assert.equal(queryClient.getQueryState(otherChain)?.isInvalidated, false);
  queryClient.clear();
});

test("move balance queries read canonical source token addresses on Ethereum and Base", async () => {
  const state = makeState();
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  state.multicallTargets = [];
  state.remoteChainId = 1;
  await queryClient.fetchQuery(moveBalanceQueryOptions(config, "session-a", wallet, 1));
  assert.deepEqual(
    [...new Set(state.multicallTargets)].sort(),
    ["fxUSD", "fxSAVE"].map((token) => canonicalMoveSourceTokenAddress(token as "fxUSD" | "fxSAVE", 1).toLowerCase()).sort(),
  );
  state.multicallTargets = [];
  state.remoteChainId = 8453;
  await queryClient.fetchQuery(moveBalanceQueryOptions(config, "session-a", wallet, 8453));
  assert.deepEqual(
    [...new Set(state.multicallTargets)].sort(),
    ["fxUSD", "fxSAVE"].map((token) => canonicalMoveSourceTokenAddress(token as "fxUSD" | "fxSAVE", 8453).toLowerCase()).sort(),
  );
  queryClient.clear();
});

test("in-flight pre-receipt reads are canceled before active refresh can replace them", async () => {
  const state = makeState();
  state.blockNextNative = true;
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const options = walletBalanceQueryOptions(config, "session-a", wallet, 1);
  const observer = new QueryObserver(queryClient, options);
  const unsubscribe = observer.subscribe(() => undefined);
  const oldRead = observer.refetch();
  while (!state.releaseBlockedNative) await new Promise((resolve) => setTimeout(resolve, 1));
  state.nativeBalances.set(wallet.toLowerCase(), 777n);
  const refresh = invalidateWalletQueries(queryClient, wallet, 1);
  state.releaseBlockedNative();
  await refresh;
  await oldRead.catch(() => undefined);
  const current = queryClient.getQueryData(options.queryKey);
  assert.equal(current?.balances.find((balance) => balance.key === "ETH")?.amountWei, 777n);
  unsubscribe();
  queryClient.clear();
});

test("overlapping manual wallet refreshes join one actual network read", async () => {
  const state = makeState();
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const options = walletBalanceQueryOptions(config, "session-a", wallet, 1);
  const observer = new QueryObserver(queryClient, options);
  const unsubscribe = observer.subscribe(() => undefined);
  await observer.refetch();
  state.calls = [];
  state.delayMs = 15;
  const first = invalidateWalletQueries(queryClient, wallet, 1);
  while (state.calls.filter((method) => method === "eth_getBalance").length < 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const second = invalidateWalletQueries(queryClient, wallet, 1);
  await Promise.all([first, second]);
  assert.equal(state.calls.filter((method) => method === "eth_getBalance").length, 1, "duplicate manual refresh issued another read");
  assert.equal(queryClient.getQueryState(options.queryKey)?.status, "success");
  unsubscribe();
  queryClient.clear();
});

test("a later receipt refresh during an earlier read gets a trailing network read", async () => {
  const state = makeState();
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const options = walletBalanceQueryOptions(config, "session-a", wallet, 1);
  const observer = new QueryObserver(queryClient, options);
  const unsubscribe = observer.subscribe(() => undefined);
  await observer.refetch();
  state.calls = [];
  state.delayMs = 15;
  const firstRefresh = invalidateWalletQueries(queryClient, wallet, 1);
  while (state.calls.filter((method) => method === "eth_getBalance").length < 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  state.nativeBalances.set(wallet.toLowerCase(), 777n);
  const trailingRefresh = invalidateWalletQueries(queryClient, wallet, 1, { afterReceipt: true });
  await Promise.all([firstRefresh, trailingRefresh]);
  const current = queryClient.getQueryData(options.queryKey);
  assert.equal(current?.balances.find((balance) => balance.key === "ETH")?.amountWei, 777n);
  assert.ok(state.calls.filter((method) => method === "eth_getBalance").length >= 2, "trailing refresh did not issue a second network read");
  unsubscribe();
  queryClient.clear();
});

test("canceled old balance reads cannot repopulate the current cache", async () => {
  const state = makeState();
  state.blockNextNative = true;
  const config = configFor(state);
  const queryClient = createWalletQueryClient();
  const key = walletBalanceQueryKey("session-a", wallet, 1);
  const oldQuery = queryClient.fetchQuery({
    ...walletBalanceQueryOptions(config, "session-a", wallet, 1),
    queryKey: key,
  });
  while (!state.releaseBlockedNative) await new Promise((resolve) => setTimeout(resolve, 1));
  await queryClient.cancelQueries({ queryKey: key });
  state.releaseBlockedNative();
  await assert.rejects(oldQuery);
  assert.equal(queryClient.getQueryData(key), undefined);
  const current = await queryClient.fetchQuery(walletBalanceQueryOptions(config, "session-b", wallet, 1));
  assert.ok(current.balances.length > 0);
  assert.equal(queryClient.getQueryData(key), undefined);
  queryClient.clear();
});
