'use client';

import { useContext, type ComponentPropsWithoutRef } from 'react';
import { Copy } from '@/shared/components/copy';
import { Scope, useVisual } from '@/shared/context/visual';

const COPY_ID = 'app/art-perspectives/page:4';
const DEFAULT_LABEL = 'Take a closer look';

export function CollectionHint({
  className,
  ...props
}: ComponentPropsWithoutRef<'p'>) {
  const { data, editing } = useVisual();
  const scope = useContext(Scope);
  const key = `${scope}/${COPY_ID}`;
  const raw =
    data.visualCopy[key] ??
    (data.restoredPages[scope.split('/')[0]] ? undefined : data.copy[COPY_ID]) ??
    DEFAULT_LABEL;
  const label = raw.replace(/[\s↗↘↓↑]+$/, '') || DEFAULT_LABEL;
  const mergedClassName = className
    ? `ed-collection-hint ${className}`
    : 'ed-collection-hint';

  return (
    <p {...props} className={mergedClassName}>
      <span>
        {editing ? <Copy id={COPY_ID}>{DEFAULT_LABEL}</Copy> : label}
      </span>
      <span className="ed-collection-hint-arrow" aria-hidden="true">
        ↗
      </span>
    </p>
  );
}
