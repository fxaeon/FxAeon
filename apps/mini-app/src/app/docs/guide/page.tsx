import type { Metadata } from 'next';
import { routeMetadata } from '@/app/routeMetadata';
import DocsShell from '../DocsShell';
import { productSections } from '../ProductArticle';
import { legacyDocsDestinations } from '../docsSearch';
import { productHref, productNavigation } from '../productNavigation';
import LegacyDocsRedirect from '../LegacyDocsRedirect';
import DocsTopicIndex from '../DocsTopicIndex';

export const metadata: Metadata = routeMetadata('docsGuide');

export default function GuidePage() {
  return <DocsShell page="Product guide">
    <LegacyDocsRedirect destinations={legacyDocsDestinations(productSections, productHref)} />
    <DocsTopicIndex topics={productNavigation} href={productHref} />
  </DocsShell>;
}
