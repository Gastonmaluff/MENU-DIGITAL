import { ImagePlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMenuImage } from '../../hooks/useMenuImage';

export default function ProductImage({ src, alt, size = 'medium', loading = 'lazy' }) {
  const { preferredSrc, originalSrc } = useMenuImage(src);
  const [failedSources, setFailedSources] = useState([]);
  const imageSrc = [preferredSrc, originalSrc].find((url) => url && !failedSources.includes(url));

  useEffect(() => {
    setFailedSources([]);
  }, [preferredSrc, originalSrc]);

  return (
    <div className={`product-image-frame product-image-frame--${size}`}>
      {imageSrc ? (
        <img
          key={imageSrc}
          className={`product-image product-image--${size}`}
          src={imageSrc}
          alt={alt}
          loading={loading}
          decoding="async"
          onError={() => setFailedSources((current) => [...current, imageSrc])}
        />
      ) : (
        <div className="product-image-placeholder" aria-label={alt}>
          <ImagePlus size={38} strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
}
