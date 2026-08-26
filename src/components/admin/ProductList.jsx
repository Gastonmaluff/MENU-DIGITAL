import { Edit3, Plus, Star, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useCategories } from '../../hooks/useCategories';
import { useProducts } from '../../hooks/useProducts';
import { useVariantGroups } from '../../hooks/useVariantGroups';
import { productService } from '../../services/productService';
import { formatFirebaseWriteError } from '../../utils/firebaseErrors';
import { formatPrice } from '../../utils/format';
import ImageUploader from './ImageUploader';
import ProductImageCardAdjuster from './ProductImageCardAdjuster';
import ProductThumbnail from './ProductThumbnail';

const emptyProduct = {
  name: '',
  categoryId: '',
  price: 0,
  shortDescription: '',
  description: '',
  imageUrl: '',
  featuredImageUrl: '',
  tags: [],
  active: true,
  featured: false,
  sortOrder: 1,
  variantGroupIds: [],
  suggestedProductIds: [],
};

export default function ProductList() {
  const { items: products, syncing, error, reload } = useProducts();
  const { items: categories } = useCategories();
  const { items: variantGroups } = useVariantGroups();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const save = async (payload) => {
    setSaving(true);
    setFeedback('');
    try {
      if (payload.id) await productService.update(payload.id, payload);
      else await productService.create(payload);
      setEditing(null);
      setFeedback('Producto guardado.');
      await reload();
    } catch (err) {
      console.error('Error guardando producto', err);
      setFeedback(formatFirebaseWriteError(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (product) => {
    if (!confirm(`Eliminar producto "${product.name}"?`)) return;
    try {
      await productService.remove(product.id);
      setFeedback('Producto eliminado.');
      reload();
    } catch (err) {
      console.error('Error eliminando producto', err);
      setFeedback(formatFirebaseWriteError(err));
    }
  };

  const saveImageTransform = async (productId, field, transform) => {
    await productService.updateImageTransform(productId, field, transform);
    setFeedback('Ajuste de imagen guardado.');
  };

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div><span>CRUD</span><h1>Productos</h1></div>
        <button className="admin-primary-button" type="button" onClick={() => setEditing({ ...emptyProduct, categoryId: categories[0]?.id || '' })}>
          <Plus size={18} /> Nuevo producto
        </button>
      </div>
      {syncing && <div className="admin-inline-sync"><span /> Sincronizando productos...</div>}
      {error && <div className="admin-error">{error}</div>}
      {feedback && <div className="admin-feedback">{feedback}</div>}
      {editing && (
        <ProductForm
          key={editing.id || 'new-product'}
          product={editing}
          products={products}
          categories={categories}
          variantGroups={variantGroups}
          saving={saving}
          onImageTransformSave={saveImageTransform}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      )}
      <section className="admin-card-grid">
        {products.map((product) => (
          <article className="admin-product-card" key={product.id}>
            <ProductThumbnail product={product} />
            <div>
              <strong>{product.name}</strong>
              <span>{categories.find((category) => category.id === product.categoryId)?.name || 'Sin categoría'}</span>
              <b>{formatPrice(product.price)}</b>
            </div>
            {product.featured && <span className="admin-mini-badge"><Star size={14} /> destacado</span>}
            <div className="admin-actions">
              <button type="button" onClick={() => setEditing(product)}><Edit3 size={17} /></button>
              <button type="button" onClick={() => remove(product)}><Trash2 size={17} /></button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

function ProductForm({ product, products, categories, variantGroups, saving, onImageTransformSave, onCancel, onSave }) {
  const [pendingUploads, setPendingUploads] = useState(0);
  const [imageUploadError, setImageUploadError] = useState('');
  const [form, setForm] = useState({
    ...product,
    tags: Array.isArray(product.tags) ? product.tags.join(', ') : product.tags || '',
  });

  const toggleArray = (field, id) => {
    const list = form[field] || [];
    setForm({
      ...form,
      [field]: list.includes(id) ? list.filter((item) => item !== id) : [...list, id],
    });
  };

  const submit = (event) => {
    event.preventDefault();
    if (pendingUploads > 0 || imageUploadError) return;
    onSave(form);
  };

  const setUploadActive = useCallback((active) => {
    setPendingUploads((count) => Math.max(0, count + (active ? 1 : -1)));
  }, []);

  const updateImageField = (field, url) => {
    setImageUploadError('');
    setForm({ ...form, [field]: url });
  };

  return (
    <form className="admin-panel admin-form" onSubmit={submit}>
      <div className="form-grid">
        <label>Nombre<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        <label>Categoría<select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })} required>
          <option value="">Seleccionar</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>
        <label>Precio<input type="number" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
        <label>Orden<input type="number" value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: event.target.value })} /></label>
      </div>
      <label>Descripción corta<input value={form.shortDescription} onChange={(event) => setForm({ ...form, shortDescription: event.target.value })} /></label>
      <label>Descripción completa<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      <label>Tags separados por coma<input value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} /></label>
      <ImageUploader
        label="Imagen principal"
        value={form.imageUrl}
        onChange={(url) => updateImageField('imageUrl', url)}
        onUploadingChange={setUploadActive}
        onError={(error) => setImageUploadError(error.message)}
      />
      <ProductImageCardAdjuster
        product={form}
        value={form.detailImageTransform}
        variant="detail"
        onChange={(detailImageTransform) => setForm((current) => ({ ...current, detailImageTransform }))}
        onSave={form.id
          ? (detailImageTransform) => onImageTransformSave(form.id, 'detailImageTransform', detailImageTransform)
          : undefined}
      />
      <ProductImageCardAdjuster
        product={form}
        value={form.imageTransform}
        onChange={(imageTransform) => setForm((current) => ({ ...current, imageTransform }))}
        onSave={form.id
          ? (imageTransform) => onImageTransformSave(form.id, 'imageTransform', imageTransform)
          : undefined}
      />
      <ImageUploader
        label="Imagen destacada opcional (solo portada)"
        value={form.featuredImageUrl}
        onChange={(url) => updateImageField('featuredImageUrl', url)}
        onUploadingChange={setUploadActive}
        onError={(error) => setImageUploadError(error.message)}
      />
      {imageUploadError && <small className="admin-error-text">{imageUploadError}</small>}
      <div className="admin-switch-row">
        <label className="admin-checkbox"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Activo</label>
        <label className="admin-checkbox"><input type="checkbox" checked={form.featured} onChange={(event) => setForm({ ...form, featured: event.target.checked })} /> Destacado</label>
      </div>
      <fieldset>
        <legend>Variantes asociadas</legend>
        <div className="admin-chip-list">
          {variantGroups.map((group) => (
            <label key={group.id}><input type="checkbox" checked={(form.variantGroupIds || []).includes(group.id)} onChange={() => toggleArray('variantGroupIds', group.id)} /> {group.name}</label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Productos sugeridos</legend>
        <div className="admin-chip-list">
          {products.filter((item) => item.id !== form.id).map((item) => (
            <label key={item.id}><input type="checkbox" checked={(form.suggestedProductIds || []).includes(item.id)} onChange={() => toggleArray('suggestedProductIds', item.id)} /> {item.name}</label>
          ))}
        </div>
      </fieldset>
      <div className="admin-form-actions">
        <button className="admin-secondary-button" type="button" onClick={onCancel}>Cancelar</button>
        <button className="admin-primary-button" type="submit" disabled={saving || pendingUploads > 0 || Boolean(imageUploadError)}>
          {pendingUploads > 0 ? 'Subiendo imagen...' : saving ? 'Guardando...' : 'Guardar producto'}
        </button>
      </div>
    </form>
  );
}
