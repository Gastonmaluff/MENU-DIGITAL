const normalize = (value = '') =>
  value
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const icedCoffeeCardTuning = [
  {
    match: ['iced coffee expresso', 'iced espresso'],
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
    match: ['iced coffee expresso', 'iced espresso'],
    scale: 0.72,
    y: '0px',
  },
];

const findTuning = (product, entries) => {
  const name = normalize(product?.name);
  if (normalize(product?.categoryId) !== 'iced-coffee') return null;
  return entries.find((entry) => entry.match.some((value) => name.includes(value)));
};

export const defaultProductImageTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const toNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export const normalizeProductImageTransform = (transform = {}) => ({
  scale: clamp(toNumber(transform.scale, defaultProductImageTransform.scale), 0.55, 1.8),
  offsetX: clamp(toNumber(transform.offsetX, defaultProductImageTransform.offsetX), -120, 120),
  offsetY: clamp(toNumber(transform.offsetY, defaultProductImageTransform.offsetY), -120, 120),
});

export const hasCustomProductImageTransform = (transform = {}) => {
  const normalizedTransform = normalizeProductImageTransform(transform);
  return (
    normalizedTransform.scale !== defaultProductImageTransform.scale ||
    normalizedTransform.offsetX !== defaultProductImageTransform.offsetX ||
    normalizedTransform.offsetY !== defaultProductImageTransform.offsetY
  );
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

  const tuning = findTuning(product, placement === 'featured' ? icedCoffeeFeaturedTuning : icedCoffeeCardTuning);
  if (!tuning) return undefined;

  return {
    '--product-image-scale': tuning.scale,
    '--product-image-x': tuning.x || '0px',
    '--product-image-y': tuning.y || '0px',
  };
};
