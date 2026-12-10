import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
import {ViewTransition} from 'react';
export const metadata:Metadata={title:'Private Gallery Tours | Nada Advisory',description:'Discover Montreal�?Ts contemporary art galleries through a private guided tour.'};
export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="ed ed-tours"><PageBlocks page="private-gallery-tours" defaults={["private-gallery-tours-1","private-gallery-tours-2","private-gallery-tours-3","private-gallery-tours-4","private-gallery-tours-5"]} catalog={sectionCatalog()}/></main></ViewTransition>}
