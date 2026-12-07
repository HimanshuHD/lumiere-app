import logo from '../assets/lumiere-logo.svg?raw';

export function BrandLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`brand-logo ${className}`} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: logo }} />
  );
}

export function HeaderBrand() {
  return (
    <span className="header-brand">
      <BrandLogo className="header-brand-logo" />
      <span className="header-brand-name">Lumiere</span>
    </span>
  );
}
