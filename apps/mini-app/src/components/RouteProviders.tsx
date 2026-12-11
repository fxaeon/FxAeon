'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { ProviderLoadingState } from '@/components/ProviderLoadingState';

const ProductProviders = dynamic(() => {
  // Discover wallet chunks alongside the product wrapper, rather than after
  // its download/evaluation. The existing boundary still owns mounting and
  // auth selection; a failed warm load must not become an unhandled rejection.
  void import('@/components/ClientWalletProvider').catch(() => {});
  return import('@/components/ProductProviders');
}, {
  // Export one full loading shell; nested wallet boundaries mount in the browser.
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
