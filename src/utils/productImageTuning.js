const normalize = (value = '') =>
  value
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const icedCoffeeCardTuning = [
  {
    match: ['iced coffee expresso', 'iced coffee espresso', 'iced espresso'],
    scale: 0.72,
    y: '-16px',
  },
  {
    match: ['iced latte'],
    scale: 0.76,
    y: '-22px',
  },
  {
    match: ['latte caramel', 'iced caramel latte', 'iced caramel'],
    scale: 0.76,
    y: '-32px',
  },
  {
    match: ['tonic coffee'],
    scale: 1,
    y: '-42px',
  },
];

const icedCoffeeFeaturedTuning = [
  {
    match: ['iced coffee expresso', 'iced coffee espresso', 'iced espresso'],
    scale: 0.72,
    y: '0px',
  },
];

const findTuning = (product, entries) => {
  const name = normalize(product?.name);
  if (normalize(product?.categoryId) !== 'iced-coffee') return null;
  return entries.find((entry) => entry.match.some((value) => name.includes(value)));
};

const getTuningTransform = (product, placement = 'card') => {
  const tuning = findTuning(product, placement === 'featured' ? icedCoffeeFeaturedTuning : icedCoffeeCardTuning);
  if (!tuning) return null;

  return {
    scale: tuning.scale,
    offsetX: Number.parseFloat(tuning.x || '0') || 0,
    offsetY: Number.parseFloat(tuning.y || '0') || 0,
  };
};

export const defaultProductImageTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

export const productImageTransformLimits = {
  // Keep extra room to enlarge while avoiding the oversized 300% state that
  // could make a card image cover the whole public page.
  scale: { min: 0.25, max: 2.2 },
  offsetX: { min: -240, max: 240 },
  offsetY: { min: -240, max: 240 },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const toNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export const normalizeProductImageTransform = (transform = {}) => ({
  scale: clamp(
    toNumber(transform.scale, defaultProductImageTransform.scale),
    productImageTransformLimits.scale.min,
    productImageTransformLimits.scale.max,
  ),
  offsetX: clamp(
    toNumber(transform.offsetX, defaultProductImageTransform.offsetX),
    productImageTransformLimits.offsetX.min,
    productImageTransformLimits.offsetX.max,
  ),
  offsetY: clamp(
    toNumber(transform.offsetY, defaultProductImageTransform.offsetY),
    productImageTransformLimits.offsetY.min,
    productImageTransformLimits.offsetY.max,
  ),
});

export const hasCustomProductImageTransform = (transform = {}) => {
  const normalizedTransform = normalizeProductImageTransform(transform);
  return (
    normalizedTransform.scale !== defaultProductImageTransform.scale ||
    normalizedTransform.offsetX !== defaultProductImageTransform.offsetX ||
    normalizedTransform.offsetY !== defaultProductImageTransform.offsetY
  );
};

// Automatic tunings are also the starting point for the editor. This keeps a
// one-step adjustment gradual for products whose default scale is smaller.
export const getProductImageTransformForPlacement = (product, transform = {}, placement = 'card') => {
  const normalizedTransform = normalizeProductImageTransform(transform);
  if (hasCustomProductImageTransform(transform)) return normalizedTransform;

  const tuning = getTuningTransform(product, placement);
  return tuning
    ? normalizeProductImageTransform({ ...defaultProductImageTransform, ...tuning })
    : normalizedTransform;
};

export const getProductImageTransformStyle = (transform = {}) => {
  const normalizedTransform = normalizeProductImageTransform(transform);
  return {
    '--product-image-scale': normalizedTransform.scale,
    '--product-image-x': `${normalizedTransform.offsetX}px`,
    '--product-image-y': `${normalizedTransform.offsetY}px`,
  };
};

export const getProductImageTuningStyle = (product, placement = 'card') => {
  if (hasCustomProductImageTransform(product?.imageTransform)) {
    return getProductImageTransformStyle(product.imageTransform);
  }

  const tuning = getTuningTransform(product, placement);
  if (!tuning) return undefined;

  return getProductImageTransformStyle(tuning);
};
