import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
import {ViewTransition} from 'react';
import { pageMetadata } from '@/config/seo';
export const metadata:Metadata=pageMetadata('/about','About','Learn about the independent art advisory practice in Montreal.');
export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="ed ed-about"><PageBlocks page="about" defaults={["about-1","about-2","about-3","about-4","about-5"]} catalog={sectionCatalog()}/></main></ViewTransition>}
