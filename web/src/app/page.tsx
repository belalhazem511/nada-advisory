import {PageBlocks} from '../features/editor/components/page-blocks';
import {HOME_DEFAULTS} from '@/shared/constants/home-layout';
import {sectionCatalog} from '../lib/section-catalog';
import {ViewTransition} from 'react';

export default function Page(){return <ViewTransition enter="room-enter" exit="room-exit"><main className="v4"><PageBlocks page="home" defaults={HOME_DEFAULTS} catalog={sectionCatalog()}/></main></ViewTransition>}
