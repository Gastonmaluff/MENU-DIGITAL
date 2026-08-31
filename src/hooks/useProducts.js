import { useMemo } from 'react';
import { demoProducts } from '../data/demoData';
import { normalizeProductImageFields } from '../utils/productImages';
import { useAsyncCollection } from './useAsyncCollection';

export const useProducts = () => {
  const state = useAsyncCollection('products', demoProducts);
  const items = useMemo(() => state.items.map(normalizeProductImageFields), [state.items]);

  return {
    ...state,
    items,
  };
};
