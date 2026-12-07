import type {Metadata} from 'next';
import {PageBlocks} from '../features/editor/components/page-blocks';
import {sectionCatalog} from '../lib/section-catalog';

export default function Page(){return <main className="v4"><PageBlocks page="home" defaults={["home-1","home-2","home-3","home-4","home-5","home-6","home-7","home-8"]} catalog={sectionCatalog()}/></main>}
