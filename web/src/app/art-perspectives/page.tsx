import type {Metadata} from 'next';
import {PageBlocks} from '../../features/editor/components/page-blocks';
import {sectionCatalog} from '../../lib/section-catalog';
export const metadata:Metadata={title:'Art & Perspectives | Nada Advisory',description:'Explore areas of interest across contemporary artistic practices.'};
export default function Page(){return <main className="ed ed-perspectives"><PageBlocks page="art-perspectives" defaults={["art-perspectives-1","art-perspectives-2","art-perspectives-3","art-perspectives-4"]} catalog={sectionCatalog()}/></main>}
