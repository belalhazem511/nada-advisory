'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useVisual } from '@/shared/context/visual';
import {
  PAGE_LABELS,
  compatibleDestinations,
  effectiveLayout,
  type PageId,
} from '@/shared/utils/section-copy';
import { useModalFocus } from '../use-modal-focus';
import { CopyIcon } from './icons';

const SECTION_LABELS: Record<string, string> = {
  'home-1': 'Entrance',
  'home-2': 'Curated gallery',
  'home-3': 'About glass',
  'home-4': 'Art wall',
  'home-5': 'Service rooms',
  'home-6': 'Artwork walk',
  'home-7': 'Tour invitation',
  'home-8': 'Reviews and contact',
  'about-1': 'About hero',
  'about-2': 'Philosophy',
  'about-3': 'About story',
  'about-4': 'Immersive art',
  'about-5': 'About closing',
  'services-1': 'Services hero',
  'services-2': 'Service navigation',
  'services-3': 'Service details',
  'services-4': 'Services closing',
  'art-perspectives-1': 'Art hero',
  'art-perspectives-2': 'Areas of interest',
  'art-perspectives-3': 'Art collection',
  'art-perspectives-4': 'Art closing',
  'private-gallery-tours-1': 'Tour hero',
  'private-gallery-tours-2': 'Tour story',
  'private-gallery-tours-3': 'Booking form',
  'private-gallery-tours-4': 'Testimonials',
  'private-gallery-tours-5': 'Tour closing',
  'contact-1': 'Contact form',
};

export function CopySection({
  page,
  id,
  type,
}: {
  page: string;
  id: string;
  type: string;
}) {
  const { data, save } = useVisual();
  const destinations = useMemo(() => compatibleDestinations(type), [type]);
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState<PageId>(() =>
    destinations.includes(page as PageId) ? (page as PageId) : destinations[0] ?? 'home',
  );
  const [afterId, setAfterId] = useState('end');
  const [busy, setBusy] = useState(false);
  const [copiedTo, setCopiedTo] = useState<PageId | null>(null);
  const [error, setError] = useState('');
  const ref = useModalFocus(open, () => setOpen(false));

  if (!destinations.length) return null;

  const destinationBlocks = effectiveLayout(data.layouts, destination);
  const destinationHref = copiedTo === 'home' ? '/' : `/${copiedTo}`;

  return (
    <>
      <button
        type="button"
        aria-label="Copy section"
        title="Copy section to a page"
        onClick={() => {
          const initialDest = destinations.includes(page as PageId)
            ? (page as PageId)
            : destinations[0];
          setDestination(initialDest);
          setAfterId('end');
          setCopiedTo(null);
          setError('');
          setOpen(true);
        }}
      >
        <CopyIcon />
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div ref={ref} className="ve-modal" role="dialog" aria-modal="true" aria-label="Copy section">
            <div className="ve-panel">
              <button className="ve-x" aria-label="Close" onClick={() => setOpen(false)}>
                ×
              </button>
              <h2>Copy section</h2>
              <p>
                Copy this section with its saved text, formatting, and images into an independent
                section on a compatible page.
              </p>
              <label>
                Destination page
                <select
                  aria-label="Destination page"
                  value={destination}
                  onChange={(e) => {
                    setDestination(e.target.value as PageId);
                    setAfterId('end');
                    setCopiedTo(null);
                    setError('');
                  }}
                >
                  {destinations.map((p) => (
                    <option key={p} value={p}>
                      {PAGE_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Placement
                <select
                  aria-label="Section placement"
                  value={afterId}
                  onChange={(e) => setAfterId(e.target.value)}
                >
                  <option value="end">At the end of the page</option>
                  <option value="start">At the beginning of the page</option>
                  {destinationBlocks.map((block, index) => (
                    <option key={block.id} value={block.id}>
                      {`After ${index + 1}. ${SECTION_LABELS[block.type] ?? block.type}${block.hidden ? ' (Hidden)' : ''}`}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  setCopiedTo(null);
                  try {
                    await save({
                      action: 'copy-section',
                      page,
                      id,
                      destination,
                      afterId,
                    });
                    setCopiedTo(destination);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Copying…' : 'Copy to page'}
              </button>
              {copiedTo && (
                <p role="status">
                  Section copied to {PAGE_LABELS[copiedTo]}.{' '}
                  <Link href={destinationHref} className="ve-inline-link" onClick={() => setOpen(false)}>
                    Open {PAGE_LABELS[copiedTo]} ↗
                  </Link>
                </p>
              )}
              {error && <p role="alert">{error}</p>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
