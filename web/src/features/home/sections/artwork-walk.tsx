import { EditableFlow } from '@/shared/components/editable-flow';
import Link from 'next/link';
import ArtFilm from '@/features/gallery/components/art-film';
import { Copy } from '@/shared/components/copy';
import { art } from '@/shared/utils/artwork';

// Preserve all seven existing images; introduce existing gallery/studio photography
// to place the work in context. Saved order and removed-photo flags still apply.
const filmSources = [3, 12, 4, 7, 13, 6, 14, 11, 18, 17, 10].map(art);
export function homeArtworkWalk() {
  return <section id="art-perspectives" className="v4-walk discovery-section">
    <ArtFilm original={filmSources}>
      <div className="wrap v4-section-title art-film-title">
        <EditableFlow group="artwork-walk-1">
          <span className="eyebrow"><Copy id="app/page:19">{'04 / ART & PERSPECTIVES'}</Copy></span>
          <h2><Copy id="app.page.extra.13">{'A world of '}</Copy><em><Copy id="app.page.extra.14">{'discovery.'}</Copy></em></h2>
          <Link href="#perspectives-details" className="v4-link"><Copy id="app/page:20">{'Explore perspectives ↗'}</Copy></Link>
        </EditableFlow>
      </div>
    </ArtFilm>
  </section>;
}
