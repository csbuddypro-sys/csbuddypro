type BrandLogoProps = {
  className?: string;
  alt?: string;
};

export const BRAND_LOGO_URL = 'https://i.postimg.cc/PJ9NGTMR/CSBuddy-Pro-(1).png';
export const BRAND_NAME = 'CSBuddyPro';

export default function BrandLogo({ className = 'h-10 w-auto object-contain', alt = BRAND_NAME }: BrandLogoProps) {
  return (
    <img
      src={BRAND_LOGO_URL}
      alt={alt}
      className={className}
    />
  );
}
