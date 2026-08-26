import { X } from 'lucide-react';
import { formatPrice } from '../../utils/format';
import { getProductImageUrl } from '../../utils/productImages';
import ProductDetailImage from './ProductDetailImage';
import ProductOptionIcons from './ProductOptionIcons';
import SuggestedProducts from './SuggestedProducts';

export default function ProductDetailCard({
  product,
  products = [],
  productOptions = [],
  variantGroups = [],
  transform,
  onClose,
  imageStageProps,
  showSuggested = true,
  className = '',
}) {
  if (!product) return null;

  const { className: imageStageClassName, ...imageStageEventProps } = imageStageProps || {};

  return (
    <article className={`product-modal ${className}`.trim()} role="dialog" aria-modal="true">
      <button className="modal-close" type="button" onClick={onClose} aria-label="Cerrar detalle">
        <X size={22} />
      </button>
      <div className="modal-hero">
        <div className={`modal-image-stage ${imageStageClassName || ''}`.trim()} {...imageStageEventProps}>
          <ProductDetailImage
            src={getProductImageUrl(product)}
            alt={product.name}
            transform={transform ?? product.detailImageTransform}
          />
        </div>
        <div>
          <span className="modal-kicker">Detalle del producto</span>
          <h3>{product.name}</h3>
          <strong>{formatPrice(product.price)}</strong>
          <p>{product.description || product.shortDescription}</p>
          <ProductOptionIcons product={product} productOptions={productOptions} variantGroups={variantGroups} size="modal" />
        </div>
      </div>
      {showSuggested && <SuggestedProducts product={product} products={products} />}
    </article>
  );
}
