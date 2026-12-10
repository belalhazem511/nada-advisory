import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
import {ViewTransition} from 'react';
export const metadata:Metadata={title:'Services | Nada Advisory',description:'Art procurement for businesses, curation for interior projects and private collection advisory.'};
export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="ed ed-services"><PageBlocks page="services" defaults={["services-1","services-2","services-3","services-4"]} catalog={sectionCatalog()}/></main></ViewTransition>}
