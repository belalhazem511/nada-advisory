export function BrandLogo({ onDark = false, decorative = false }: { onDark?: boolean; decorative?: boolean }) {
  return <span className={`brand-logo${onDark ? ' brand-logo-on-dark' : ''}`}>
    <img className="brand-logo-light" src="/brand/nada-logo-light.png" alt={decorative ? '' : 'Nada Advisory'} width={2048} height={341} />
    <img className="brand-logo-dark" src="/brand/nada-logo-dark.png" alt={decorative ? '' : 'Nada Advisory'} width={2048} height={341} />
  </span>;
}
