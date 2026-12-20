'use client';

import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { scrollToSection } from '@/shared/utils/smooth-scroll';

export function EntranceScrollLink({
  href = '#exhibition',
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (document.documentElement.hasAttribute('data-editing')) return;
    const hash = href.startsWith('#') ? href.slice(1) : '';
    if (!hash) return;
    const section = event.currentTarget.closest('section');
    const fallback =
      section?.parentElement?.nextElementSibling?.querySelector('section') ??
      section?.nextElementSibling;
    if (scrollToSection(hash, fallback)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return <a href={href} onClick={handleClick} {...props} />;
}
