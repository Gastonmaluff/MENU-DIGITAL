import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { resolveAssetUrl } from '../../utils/assets';
import { formatPrice } from '../../utils/format';
import {
  defaultProductDetailImageTransform,
  normalizeProductDetailImageTransform,
} from '../../utils/productDetailImageTuning';
import {
  defaultProductImageTransform,
  getProductImageTransformStyle,
  normalizeProductImageTransform,
  productImageTransformLimits,
} from '../../utils/productImageTuning';
import { getProductFeaturedImageUrl, getProductImageUrl } from '../../utils/productImages';
import ProductDetailImage from '../public/ProductDetailImage';
import ProductImage from '../public/ProductImage';

const stepTransform = (transform, changes, normalizeTransform) =>
  normalizeTransform({
    ...transform,
    ...Object.fromEntries(
      Object.entries(changes).map(([key, value]) => [key, Number(transform[key] || 0) + value]),
    ),
  });

export default function ProductImageCardAdjuster({
  product,
  value,
  onChange,
  onSave,
  variant = 'card',
}) {
  const isDetail = variant === 'detail';
  const normalizeTransform = isDetail
    ? normalizeProductDetailImageTransform
    : normalizeProductImageTransform;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => normalizeTransform(value));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const dragRef = useRef(null);
  const imageUrl = isDetail
    ? getProductFeaturedImageUrl(product) || getProductImageUrl(product)
    : getProductImageUrl(product);
  const canAdjust = Boolean(resolveAssetUrl(imageUrl));
  const buttonLabel = isDetail ? 'Ajustar foto en el detalle' : 'Ajustar foto en la card';
  const title = buttonLabel;
  const emptyMessage = isDetail
    ? 'Cargá una imagen principal o destacada para ajustar su encuadre.'
    : 'Cargá una imagen principal para ajustar su encuadre.';

  useEffect(() => {
    if (!open) setDraft(normalizeTransform(value));
  }, [open, normalizeTransform, value]);

  const updateDraft = (nextTransform) => {
    setDraft(normalizeTransform(nextTransform));
  };

  const move = (offsetX, offsetY) => {
    updateDraft(stepTransform(draft, { offsetX, offsetY }, normalizeTransform));
  };

  const reset = () => {
    updateDraft(isDetail ? defaultProductDetailImageTransform : defaultProductImageTransform);
  };

  const startDrag = (event) => {
    if (!canAdjust) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: draft.offsetX,
      offsetY: draft.offsetY,
    };
  };

  const drag = (event) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    updateDraft({
      ...draft,
      offsetX: dragRef.current.offsetX + event.clientX - dragRef.current.startX,
      offsetY: dragRef.current.offsetY + event.clientY - dragRef.current.startY,
    });
  };

  const stopDrag = (event) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const openEditor = () => {
    setSaveError('');
    setOpen(true);
  };

  const save = async () => {
    const normalizedDraft = normalizeTransform(draft);
    setSaving(true);
    setSaveError('');
    try {
      if (onSave) await onSave(normalizedDraft);
      onChange(normalizedDraft);
      setOpen(false);
    } catch (error) {
      setSaveError(error.message || 'No se pudo guardar el ajuste. Intentá nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="image-card-adjuster">
      <button
        className="admin-secondary-button image-card-adjuster-trigger"
        type="button"
        onClick={openEditor}
        disabled={!canAdjust}
      >
        <SlidersHorizontal size={17} /> {buttonLabel}
      </button>
      {!canAdjust && <small className="admin-warning-text">{emptyMessage}</small>}

      {open && (
        <div className="image-adjust-modal-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <section className="image-adjust-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <header className="image-adjust-header">
              <div>
                <span>Encuadre visual</span>
                <h2>{title}</h2>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar editor"><X size={20} /></button>
            </header>

            <div className="image-adjust-body">
              <div className="image-adjust-preview-wrap">
                {isDetail ? (
                  <article className="product-modal image-adjust-preview-detail">
                    <button className="modal-close" type="button" aria-label="Cerrar detalle"><X size={18} /></button>
                    <div className="modal-hero">
                      <div
                        className="modal-image-stage image-adjust-drag-area"
                        onPointerDown={startDrag}
                        onPointerMove={drag}
                        onPointerUp={stopDrag}
                        onPointerCancel={stopDrag}
                      >
                        <ProductDetailImage
                          src={imageUrl}
                          alt={product.name || 'Producto'}
                          transform={draft}
                        />
                      </div>
                      <div>
                        <span className="modal-kicker">Detalle del producto</span>
                        <h3>{product.name || 'Producto'}</h3>
                        <strong>{formatPrice(product.price)}</strong>
                        <p>{product.description || product.shortDescription || 'Vista previa del detalle del producto.'}</p>
                      </div>
                    </div>
                  </article>
                ) : (
                  <div
                    className="product-card floating-product image-adjust-preview-card"
                    style={getProductImageTransformStyle(draft)}
                  >
                    <div
                      className="product-card-image-area image-adjust-drag-area"
                      onPointerDown={startDrag}
                      onPointerMove={drag}
                      onPointerUp={stopDrag}
                      onPointerCancel={stopDrag}
                    >
                      <ProductImage size="small" src={imageUrl} alt={product.name || 'Producto'} loading="eager" />
                    </div>
                    <div className="product-card-content">
                      <div className="product-card-copy">
                        <h3>{product.name || 'Producto'}</h3>
                        <p>{product.shortDescription || product.description || 'Vista previa del catálogo'}</p>
                      </div>
                    </div>
                    <div className="product-card-footer">
                      <strong>{formatPrice(product.price)}</strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="image-adjust-controls">
                <label>
                  Zoom / escala
                  <input
                    type="range"
                    min={productImageTransformLimits.scale.min}
                    max={productImageTransformLimits.scale.max}
                    step="0.01"
                    value={draft.scale}
                    onChange={(event) => updateDraft({ ...draft, scale: event.target.value })}
                  />
                  <span>{Math.round(draft.scale * 100)}%</span>
                </label>

                <div className="image-adjust-nudge" aria-label="Mover imagen">
                  <button type="button" onClick={() => move(0, -4)} aria-label="Mover arriba"><ArrowUp size={18} /></button>
                  <button type="button" onClick={() => move(-4, 0)} aria-label="Mover izquierda"><ArrowLeft size={18} /></button>
                  <button type="button" onClick={() => move(4, 0)} aria-label="Mover derecha"><ArrowRight size={18} /></button>
                  <button type="button" onClick={() => move(0, 4)} aria-label="Mover abajo"><ArrowDown size={18} /></button>
                </div>

                <div className="image-adjust-axis">
                  <label>
                    Horizontal
                    <input
                      type="range"
                      min={productImageTransformLimits.offsetX.min}
                      max={productImageTransformLimits.offsetX.max}
                      step="1"
                      value={draft.offsetX}
                      onChange={(event) => updateDraft({ ...draft, offsetX: event.target.value })}
                    />
                    <span>{draft.offsetX}px</span>
                  </label>
                  <label>
                    Vertical
                    <input
                      type="range"
                      min={productImageTransformLimits.offsetY.min}
                      max={productImageTransformLimits.offsetY.max}
                      step="1"
                      value={draft.offsetY}
                      onChange={(event) => updateDraft({ ...draft, offsetY: event.target.value })}
                    />
                    <span>{draft.offsetY}px</span>
                  </label>
                </div>

                <button className="admin-secondary-button" type="button" onClick={reset}>
                  <RotateCcw size={17} /> Resetear
                </button>
              </div>
            </div>

            <div className="image-adjust-actions">
              {saveError && <small className="admin-error-text" role="alert">{saveError}</small>}
              <button className="admin-secondary-button" type="button" onClick={() => setOpen(false)} disabled={saving}>Cancelar</button>
              <button className="admin-primary-button" type="button" onClick={save} disabled={saving}>
                {saving ? 'Guardando...' : onSave ? 'Guardar ajuste' : 'Aplicar ajuste'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
