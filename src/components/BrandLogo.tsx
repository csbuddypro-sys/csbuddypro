import { useEffect, useState } from 'react';

type BrandLogoProps = {
  className?: string;
  alt?: string;
  showWordmark?: boolean;
  showPowered?: boolean;
};

type Branding = {
  companyName: string;
  logoUrl: string;
};

export const DEFAULT_BRAND_LOGO_URL = '/csbuddypro.svg';
export const BRAND_LOGO_URL = DEFAULT_BRAND_LOGO_URL;
export const BRAND_NAME = 'CSBuddyPro';

const defaultBranding: Branding = {
  companyName: BRAND_NAME,
  logoUrl: DEFAULT_BRAND_LOGO_URL,
};

const loadBranding = async (): Promise<Branding> => {
  const res = await fetch('/api/branding');
  const data = await res.json().catch(() => defaultBranding);
  if (!res.ok) return defaultBranding;
  return {
    companyName: data?.companyName || BRAND_NAME,
    logoUrl: data?.logoUrl || DEFAULT_BRAND_LOGO_URL,
  };
};

export default function BrandLogo({
  className = 'h-10 w-auto object-contain',
  alt,
  showWordmark = false,
  showPowered = false,
}: BrandLogoProps) {
  const [branding, setBranding] = useState<Branding>(defaultBranding);

  useEffect(() => {
    let mounted = true;
    loadBranding().then((next) => { if (mounted) setBranding(next); }).catch(() => undefined);
    const handler = (event: Event) => {
      const next = (event as CustomEvent<Branding>).detail;
      if (next?.logoUrl) setBranding({ companyName: next.companyName || BRAND_NAME, logoUrl: next.logoUrl });
      else loadBranding().then(setBranding).catch(() => undefined);
    };
    window.addEventListener('branding-updated', handler as EventListener);
    return () => {
      mounted = false;
      window.removeEventListener('branding-updated', handler as EventListener);
    };
  }, []);

  return (
    <div className="flex items-center gap-3">
      <img
        src={branding.logoUrl || DEFAULT_BRAND_LOGO_URL}
        alt={alt || branding.companyName || BRAND_NAME}
        className={className}
        onError={(event) => { event.currentTarget.src = DEFAULT_BRAND_LOGO_URL; }}
      />
      {(showWordmark || showPowered) && (
        <div className="leading-tight">
          {showWordmark && <p className="text-lg font-bold tracking-tight text-zinc-900">{branding.companyName || BRAND_NAME}</p>}
          {showPowered && <p className="text-xs font-medium text-zinc-400">Powered by CSBuddyPro</p>}
        </div>
      )}
    </div>
  );
}
