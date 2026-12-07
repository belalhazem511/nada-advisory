import {EditableFlow} from '@/shared/components/editable-flow';
// service-rooms section. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {RoomsV4} from '@/features/gallery/components/gallery-v4';

export function homeServiceRooms(){return <section className="v4-services wrap"><div className="v4-section-title"><EditableFlow group="service-rooms-1"><span className="eyebrow"><Copy id="app/page:15">{"03 / THE ADVISORY"}</Copy></span><h2><Copy id="app/page:16">{"Three ways to"}</Copy><br/><em><Copy id="app/page:17">{"live with art."}</Copy></em></h2><p><Copy id="app/page:18">{"Art advisory and procurement for professional environments and private collections."}</Copy></p></EditableFlow></div><RoomsV4/></section>}
