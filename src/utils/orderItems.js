import { formatPrice } from './format';

export const toMoneyNumber = (value) => {
  const number = Number(value || 0);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
};

export const normalizeAdditionalOption = (option = {}) => ({
  id: option.id || option.optionId || '',
  name: option.name || option.nombre || '',
  priceExtra: toMoneyNumber(option.priceExtra ?? option.precioExtra ?? option.priceModifier ?? 0),
});

export const normalizeAdditionalOptions = (options = []) =>
  (Array.isArray(options) ? options : [])
    .map(normalizeAdditionalOption)
    .filter((option) => option.id || option.name);

export const getAdditionalOptions = (item = {}) =>
  normalizeAdditionalOptions(item.additionalOptions || item.adicionales || item.additions || []);

export const getAdditionalTotal = (item = {}) => {
  if (item.additionalTotal !== undefined) return toMoneyNumber(item.additionalTotal);
  return getAdditionalOptions(item).reduce((sum, option) => sum + option.priceExtra, 0);
};

export const getBasePrice = (item = {}) => {
  const hasHistoricalBase = item.basePrice !== undefined || item.priceBase !== undefined || item.unitBasePrice !== undefined;
  if (hasHistoricalBase) return toMoneyNumber(item.basePrice ?? item.priceBase ?? item.unitBasePrice);
  return toMoneyNumber(item.unitPrice ?? item.price);
};

export const getUnitPrice = (item = {}) => {
  const hasStructuredAdditions =
    item.basePrice !== undefined ||
    item.additionalOptions !== undefined ||
    item.adicionales !== undefined ||
    item.additions !== undefined;

  if (hasStructuredAdditions) return getBasePrice(item) + getAdditionalTotal(item);
  return toMoneyNumber(item.unitPrice ?? item.price);
};

export const getItemSubtotal = (item = {}) => {
  const quantity = Math.max(1, Number(item.quantity || 1));
  return toMoneyNumber(item.subtotal ?? quantity * getUnitPrice(item));
};

export const formatAdditionalOption = (option = {}) =>
  option.priceExtra > 0 ? `${option.name} +${formatPrice(option.priceExtra)} Gs` : option.name;
