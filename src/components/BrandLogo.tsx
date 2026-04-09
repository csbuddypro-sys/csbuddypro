type BrandLogoProps = {
  className?: string;
  alt?: string;
  showWordmark?: boolean;
};

export const BRAND_LOGO_URL = 'https://freeimage.host/i/qbsoTN4';
export const BRAND_NAME = 'CSBuddyPro';

export default function BrandLogo({
  className = 'h-10 w-auto object-contain',
  alt = BRAND_NAME,
  showWordmark = false,
}: BrandLogoProps) {
  return (
    <div className="flex items-center gap-3">
      <img
        src={BRAND_LOGO_URL}
        alt={alt}
        className={className}
      />
      {showWordmark && (
        <div className="leading-tight">
          <p className="text-sm font-semibold text-zinc-500">Customer Success</p>
          <p className="text-lg font-bold tracking-tight text-zinc-900">{BRAND_NAME}</p>
        </div>
      )}
    </div>
  );
}
