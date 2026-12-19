'use client';

import Link from 'next/link';
import Image from 'next/image';

import { brandLogos, getAppBrand } from '@/components/brand/brand-config';
import { useBrandLogoVariant } from '@/components/brand/brand-provider';
import { cn } from '@/lib/utils';

function BrandMarkImage({ src, className }: { src: string; className?: string }) {
  return (
    <span className={cn('relative flex size-7 shrink-0', className)} aria-hidden="true">
      <Image src={src} alt="" fill sizes="64px" className="object-contain" />
    </span>
  );
}

function MedicalEmrMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md',
        className
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4.5">
        <path
          d="M2.5 12.5h4l2.5-6 4 11 3-7.5 1.5 2.5h4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** The hospital's mark, for patient documents, letterheads and receipts. */
export function LogoMark({ className }: { className?: string }) {
  const variant = useBrandLogoVariant();

  if (variant !== 'none') {
    return <BrandMarkImage src={brandLogos[variant].markSrc} className={className} />;
  }

  return <MedicalEmrMark className={className} />;
}

/** The product's mark, for app chrome: sign-in, loading screens and the sidebar. */
export function AppLogoMark({ className }: { className?: string }) {
  const brand = getAppBrand(useBrandLogoVariant());

  if (brand) {
    return <BrandMarkImage src={brand.markSrc} className={className} />;
  }

  return <MedicalEmrMark className={className} />;
}

export function Logo({
  className,
  href = '/',
  size = 'default',
  inverted = false,
  showCompany = false,
}: {
  className?: string;
  href?: string;
  size?: 'default' | 'lg';
  inverted?: boolean;
  showCompany?: boolean;
}) {
  const brand = getAppBrand(useBrandLogoVariant());
  const large = size === 'lg';

  return (
    <Link
      href={href}
      className={cn(
        'flex items-center outline-none focus-visible:opacity-80',
        large ? 'gap-3.5' : 'gap-2.5',
        className
      )}
    >
      <AppLogoMark
        className={cn(large && 'size-12 xl:size-14', inverted && !brand && 'text-primary bg-white')}
      />
      <span className="flex flex-col">
        {brand ? (
          <>
            <span
              className={cn(
                'font-heading leading-none font-semibold tracking-tight',
                large ? 'text-2xl xl:text-3xl' : 'text-lg'
              )}
            >
              {brand.name}
            </span>
            {brand.subtitle ? (
              <span
                className={cn(
                  'mt-1 text-xs leading-none',
                  inverted ? 'text-white/70' : 'text-muted-foreground'
                )}
              >
                {brand.subtitle}
              </span>
            ) : null}
          </>
        ) : (
          <span className="font-heading text-lg leading-none font-semibold tracking-tight">
            Medical
            <span className={inverted ? 'text-white/60' : 'text-muted-foreground'}> EMR</span>
          </span>
        )}
        {showCompany ? (
          <span
            className={cn(
              'mt-1 text-xs leading-none font-medium tracking-wide',
              inverted ? 'text-white/55' : 'text-muted-foreground'
            )}
          >
            by Redsky Consultancy
          </span>
        ) : null}
      </span>
    </Link>
  );
}
