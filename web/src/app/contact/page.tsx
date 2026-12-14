import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
import {ViewTransition} from 'react';
import { pageMetadata } from '@/config/seo';
export const metadata:Metadata=pageMetadata('/contact','Contact','Get in touch with Nada Advisory about contemporary art.');
export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="ed ed-contact"><PageBlocks page="contact" defaults={["contact-1"]} catalog={sectionCatalog()}/></main></ViewTransition>}
