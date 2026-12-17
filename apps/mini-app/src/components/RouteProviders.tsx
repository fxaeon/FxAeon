'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';

// Only app routes need the product silhouettes and their styles on first paint.
const ProviderLoadingState = dynamic(() => import('@/components/ProviderLoadingState')
  .then(({ ProviderLoadingState }) => ({ default: ProviderLoadingState })));

// Fetch both branches in parallel and reveal them together. Nesting another
// dynamic boundary inside this one mounted a second loading shell on startup.
const ProductProviders = dynamic(async () => {
  const [{ default: RoutePriceProvider }, { default: ClientWalletProvider }] = await Promise.all([
    import('@/components/RoutePriceProvider'),
    import('@/components/ClientWalletProvider'),
  ]);
  function ProductRoot({ children }: { children: React.ReactNode }) {
    return <RoutePriceProvider><ClientWalletProvider>{children}</ClientWalletProvider></RoutePriceProvider>;
  }
  return { default: ProductRoot };
}, {
  ssr: false,
  loading: () => <ProviderLoadingState />,
});

/** A docs visit needs no wallet graph. Once opened, keep the product providers
 * mounted across docs navigation so the selected wallet and caches survive. */
export default function RouteProviders({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const docs = pathname === '/docs' || pathname.startsWith('/docs/');
  const [productVisited, setProductVisited] = useState(!docs);
  useEffect(() => { if (!docs) setProductVisited(true); }, [docs]);
  useEffect(() => {
    if (!/^\/earn\/?$/.test(pathname) || document.visibilityState !== 'visible' || !navigator.onLine) return;
    const controller = new AbortController();
    void import('@/lib/fxSaveHistoryQuery').then(({ warmEarnHistory }) => warmEarnHistory(controller.signal)).catch(() => {});
    return () => controller.abort();
  }, [pathname]);
  if (docs && !productVisited) return <>{children}</>;
  return <ProductProviders>{children}</ProductProviders>;
}
