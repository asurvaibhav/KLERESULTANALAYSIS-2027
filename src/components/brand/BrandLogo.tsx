import React from 'react';
import { Link } from 'react-router-dom';
import {
  LOGO_ASPECT,
  LOGO_INCLUDES_TEXT,
  logoIconUrl,
  logoUrl,
} from '@/src/assets/brand';

const LOGO_HEIGHTS = {
  xs: 20,
  sm: 28,
  md: 36,
  lg: 48,
  xl: 64,
  '2xl': 88,
} as const;

export interface BrandLogoProps {
  size?: keyof typeof LOGO_HEIGHTS;
  variant?: 'full' | 'icon';
  showText?: boolean;
  to?: string;
  align?: 'left' | 'center' | 'right';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  variant = 'full',
  showText = !LOGO_INCLUDES_TEXT,
  to,
  align = 'left',
}) => {
  const height = LOGO_HEIGHTS[size];
  const isIcon = variant === 'icon';
  const hasIconAsset = Boolean(logoIconUrl);
  const source = isIcon && hasIconAsset ? logoIconUrl : logoUrl;
  const isCroppedFallback = isIcon && !hasIconAsset;

  const image = (
    <span
      className={isIcon ? 'block shrink-0 overflow-hidden' : 'block shrink-0'}
      style={
        isIcon
          ? {
              width: height,
              height,
              textAlign: 'left',
            }
          : undefined
      }
    >
      <img
        src={source}
        srcSet={`${source} ${isIcon && hasIconAsset ? height : 1900}w`}
        sizes={`${Math.ceil(height * (isIcon ? 1 : LOGO_ASPECT))}px`}
        alt="KLE College logo"
        draggable={false}
        style={{
          display: 'block',
          height,
          width: 'auto',
          maxWidth: '100%',
          objectFit: isCroppedFallback ? 'cover' : 'contain',
          objectPosition: isCroppedFallback ? 'left center' : undefined,
        }}
      />
    </span>
  );

  const content = (
    <div
      className="flex items-center gap-3"
      style={{
        justifyContent:
          align === 'center'
            ? 'center'
            : align === 'right'
              ? 'flex-end'
              : 'flex-start',
        textAlign: align,
      }}
    >
      {image}
      {showText && (
        <span className="block min-w-0 font-sans text-current">
          <span className="block text-[15px] font-extrabold leading-tight">
            KLE College
          </span>
          <span className="block text-[12px] font-normal leading-tight text-current/60">
            Belagavi
          </span>
        </span>
      )}
    </div>
  );

  return to ? (
    <Link
      to={to}
      aria-label="Go to dashboard"
      className="inline-flex max-w-full rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
    >
      {content}
    </Link>
  ) : (
    content
  );
};
