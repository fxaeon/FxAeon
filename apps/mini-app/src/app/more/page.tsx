'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/ui';
import WorkspaceDirectory from '@/components/WorkspaceDirectory';

function MoreDirectory() {
  const openSettings = useSearchParams().get('panel') === 'transaction';
  useEffect(() => {
    if (!openSettings) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('panel');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [openSettings]);
  return <WorkspaceDirectory standalone openSettings={openSettings} />;
}

export default function MorePage() {
  return <AppShell><Suspense fallback={<WorkspaceDirectory standalone />}><MoreDirectory /></Suspense></AppShell>;
}
