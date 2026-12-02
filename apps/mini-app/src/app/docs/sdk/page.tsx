import type { Metadata } from 'next';
import { routeMetadata } from '@/app/routeMetadata';
import DocsShell from '../DocsShell';
import { legacyDocsDestinations } from '../docsSearch';
import { sdkSections } from './SdkArticle';
import { sdkHref, sdkNavigation } from '../sdkNavigation';
import LegacyDocsRedirect from '../LegacyDocsRedirect';
import DocsTopicIndex from '../DocsTopicIndex';

export const metadata: Metadata = routeMetadata('docsSdk');

export default function SdkPage() {
  return <DocsShell page="SDK reference">
    <LegacyDocsRedirect destinations={legacyDocsDestinations(sdkSections, sdkHref)} />
    <DocsTopicIndex topics={sdkNavigation} href={sdkHref} />
  </DocsShell>;
}
