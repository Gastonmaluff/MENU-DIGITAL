import {
  defaultProductImageTransform,
  normalizeProductImageTransform,
} from './productImageTuning';

export const PRODUCT_DETAIL_IMAGE_TRANSFORM_VERSION = 2;

export const defaultProductDetailImageTransform = {
  ...defaultProductImageTransform,
  version: PRODUCT_DETAIL_IMAGE_TRANSFORM_VERSION,
};

export const normalizeProductDetailImageTransform = (transform = {}) => {
  const isCurrentVersion = Number(transform?.version) === PRODUCT_DETAIL_IMAGE_TRANSFORM_VERSION;
  const normalizedTransform = normalizeProductImageTransform(
    isCurrentVersion ? transform : defaultProductImageTransform,
  );

  return {
    ...normalizedTransform,
    version: PRODUCT_DETAIL_IMAGE_TRANSFORM_VERSION,
  };
};
