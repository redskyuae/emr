export type BrandLogoVariant = 'dhathri-ayurvedic' | 'dhathri-gram' | 'none';

export const brandLogos = {
  'dhathri-ayurvedic': {
    name: 'Dhathri Ayurvedic',
    subtitle: 'Medical Centre',
    wordmarkSrc: '/brand/dhathri-ayurvedic-transparent.png',
    wordmarkAlt: 'Dhathri Ayurvedic Medical Centre',
    wordmarkWidth: 2036,
    wordmarkHeight: 772,
    markSrc: '/brand/dhathri-ayurvedic-mark.png',
  },
  'dhathri-gram': {
    name: 'Dhathri Gram',
    subtitle: 'Ayurveda Medical Centre',
    wordmarkSrc: '/brand/dhathri-gram-transparent.png',
    wordmarkAlt: 'Dhathri Gram Ayurveda Medical Centre',
    wordmarkWidth: 1313,
    wordmarkHeight: 1198,
    markSrc: '/brand/dhathri-gram-mark.png',
  },
} as const;

export const ayurCodexBrand = {
  name: 'CODEX',
  subtitle: null,
  markSrc: '/brand/codex-mark.png',
  wordmarkAlt: 'CODEX',
  wordmarkSrc: '/brand/codex-transparent.png',
  wordmarkWidth: 1906,
  wordmarkHeight: 714,
} as const;

/**
 * The product brand on app chrome (sign-in, loading screens, sidebar): CODEX in place of
 * Dhathri Ayurvedic. Patient documents, letterheads and exports keep `brandLogos`, the hospital's
 * own brand. `null` is the Medical EMR.
 */
export function getAppBrand(variant: BrandLogoVariant) {
  if (variant === 'none') {
    return null;
  }

  return variant === 'dhathri-ayurvedic' ? ayurCodexBrand : brandLogos[variant];
}

/** Dhathri deployments practise Ayurveda; `none` is the general Medical EMR. */
export function isAyurvedaBrand(variant: BrandLogoVariant) {
  return variant !== 'none';
}

/** A missing or unrecognised `LOGIN_LOGO_VARIANT` falls back to `dhathri-ayurvedic`. */
export function resolveBrandLogoVariant(value: string | undefined): BrandLogoVariant {
  if (value === 'dhathri-gram' || value === 'none') {
    return value;
  }

  return 'dhathri-ayurvedic';
}

/** Server only: client components get the variant from `BrandProvider`, not the environment. */
export function getConfiguredBrandLogoVariant(): BrandLogoVariant {
  return resolveBrandLogoVariant(process.env.LOGIN_LOGO_VARIANT);
}
