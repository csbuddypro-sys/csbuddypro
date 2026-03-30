export const BRAND_NAME = 'CSBuddyPro';

type BrandLogoProps = {
  className?: string;
  alt?: string;
};

export default function BrandLogo({ 
  className = 'h-10 w-auto object-contain', 
  alt = '' // Empty alt = decorative (no text visible on load)
}: BrandLogoProps) {
  return (
    <img
      src="/CSBuddyPro.png"
      alt={alt}
      className={className}
    />
  );
}
