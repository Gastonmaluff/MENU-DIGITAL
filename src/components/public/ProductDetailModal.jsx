import ProductDetailCard from './ProductDetailCard';

export default function ProductDetailModal({ product, products, productOptions, variantGroups, onClose }) {
  if (!product) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()}>
        <ProductDetailCard
          product={product}
          products={products}
          productOptions={productOptions}
          variantGroups={variantGroups}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
