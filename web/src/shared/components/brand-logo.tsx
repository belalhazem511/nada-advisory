'use client';
import {Scope} from '../context/visual';
import {EditableImage} from './editable-image';
export function BrandLogo({ onDark = false, decorative = false }: { onDark?: boolean; decorative?: boolean }) {
  const sizes = decorative ? '(max-width: 700px) 300px, 500px' : '(max-width: 700px) 180px, 230px';
  return <Scope.Provider value="global"><span className={`brand-logo${onDark ? ' brand-logo-on-dark' : ''}`}>
    <EditableImage field="brand.logo.light" className="brand-logo-light" src="/brand/nada-logo-light.png" alt={decorative ? '' : 'Nada Advisory'} width={2048} height={341} sizes={sizes} />
    <EditableImage field="brand.logo.dark" className="brand-logo-dark" src="/brand/nada-logo-dark.png" alt={decorative ? '' : 'Nada Advisory'} width={2048} height={341} sizes={sizes} />
  </span></Scope.Provider>;
}
