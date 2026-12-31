import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
import {TOURS_DEFAULT_BLOCKS} from '@/shared/utils/section-copy';
import {ViewTransition} from 'react';
import { pageMetadata } from '@/config/seo';
export const metadata:Metadata=pageMetadata('/private-gallery-tours','Private Gallery Tours','Discover Montreal’s contemporary art galleries through a private guided tour.');
export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="ed ed-tours"><h1 className="sr-only">Private Gallery Tours</h1><PageBlocks page="private-gallery-tours" defaults={TOURS_DEFAULT_BLOCKS} catalog={sectionCatalog()}/></main></ViewTransition>}
