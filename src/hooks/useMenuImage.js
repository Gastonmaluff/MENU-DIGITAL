import { createContext, useContext } from 'react';
import { resolveAssetUrl } from '../utils/assets';

// Editors keep using originals when they render shared image components.
export const MenuImageContext = createContext(null);

export const useMenuImage = (source) => {
  const resolveImage = useContext(MenuImageContext);
  return {
    preferredSrc: resolveAssetUrl(resolveImage ? resolveImage(source) : source),
    originalSrc: resolveAssetUrl(source),
  };
};
