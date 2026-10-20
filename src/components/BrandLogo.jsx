import React from "react";

export const BRAND_ASSETS = Object.freeze({
  full: "/brand/leadgerix-logo-full.png",
  compact: "/brand/ledgerix-logo-compact.png",
  mark: "/brand/ledgerix-mark.png",
});

const dimensions = {
  full: 240,
  compact: 40,
  mark: 40,
};

export default function BrandLogo({
  variant = "compact",
  className = "",
  alt = "",
  width = dimensions[variant] || dimensions.compact,
  height = dimensions[variant] || dimensions.compact,
  loading = "eager",
}) {
  const asset = BRAND_ASSETS[variant] || BRAND_ASSETS.compact;

  return (
    <img
      className={className}
      src={asset}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      decoding="async"
    />
  );
}
