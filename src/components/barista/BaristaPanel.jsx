import { CheckCircle2, ClipboardList, Loader2, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '../../hooks/useCategories';
import { useProductOptions } from '../../hooks/useProductOptions';
import { useProducts } from '../../hooks/useProducts';
import { useSettings } from '../../hooks/useSettings';
import { orderService } from '../../services/orderService';
import { resolveAssetUrl } from '../../utils/assets';
import { formatPrice } from '../../utils/format';
import { buildOrderWhatsAppUrl, normalizeWhatsAppNumber } from '../../utils/orderWhatsApp';
import { formatAdditionalOption, normalizeAdditionalOption } from '../../utils/orderItems';
import { getProductImageUrl } from '../../utils/productImages';
import { getEnabledProductOptions } from '../../utils/productOptions';
import ThemeWrapper from '../public/ThemeWrapper';

const CATEGORY_TARGETS = [
  { key: 'cafes', label: 'Cafés' },
  { key: 'iced-coffee', label: 'Iced Coffee' },
  { key: 'salados', label: 'Salados' },
  { key: 'dulces', label: 'Dulces' },
  { key: 'no-coffee', label: 'No Coffee' },
];

const QUICK_INDICATIONS = [
  'Sin azúcar',
  'Con azúcar',
  'Sin hielo',
  'Extra hielo',
];

const MODIFIER_CATEGORY_KEYS = ['cafes', 'iced-coffee'];

const normalizeText = (value = '') =>
  value
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');

const findCategoryForTarget = (categories, target) =>
  categories.find((category) => {
    const candidates = [category.id, category.slug, category.name].map(normalizeText);
    return candidates.includes(target.key) || candidates.includes(normalizeText(target.label));
  });

const getSelectedAdditionalOptions = (product, selectedOptionIds, productOptions) => {
  const availableOptions = getEnabledProductOptions(product, productOptions);
  return availableOptions
    .filter((option) => selectedOptionIds.includes(option.id))
    .map((option) => normalizeAdditionalOption({
      id: option.id,
      name: option.nombre,
      priceExtra: option.precioExtra,
    }));
};

const createCartItem = ({
  product,
  category,
  cartKey,
  quantity = 1,
  additionalOptions = [],
  modifiers = [],
  note = '',
  acceptsModifiers = false,
}) => {
  const basePrice = Number(product.price || 0);
  const additionalTotal = additionalOptions.reduce((sum, option) => sum + Number(option.priceExtra || 0), 0);
  const unitPrice = basePrice + additionalTotal;
  const normalizedQuantity = Math.max(1, Number(quantity || 1));

  return {
    cartKey,
    productId: product.id,
    name: product.name,
    category,
    quantity: normalizedQuantity,
    basePrice,
    additionalOptions,
    additionalTotal,
    unitPrice,
    subtotal: normalizedQuantity * unitPrice,
    modifiers,
    note,
    acceptsModifiers,
  };
};

export default function BaristaPanel() {
  const { settings, syncing: syncingSettings } = useSettings();
  const { items: categories, syncing: syncingCategories, error: categoriesError } = useCategories();
  const {
    items: products,
    syncing: syncingProducts,
    error: productsError,
    usingDemo: usingDemoProducts,
  } = useProducts();
  const {
    items: productOptions,
    syncing: syncingProductOptions,
    error: productOptionsError,
    usingDemo: usingDemoProductOptions,
  } = useProductOptions();
  const [activeCategoryKey, setActiveCategoryKey] = useState(CATEGORY_TARGETS[0].key);
  const [cartItems, setCartItems] = useState([]);
  const [orderNote, setOrderNote] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [takeAway, setTakeAway] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [modifierSheet, setModifierSheet] = useState(null);

  const fixedCategories = CATEGORY_TARGETS.map((target) => ({
    ...target,
    category: findCategoryForTarget(categories, target),
  }));

  const activeCategory = fixedCategories.find((category) => category.key === activeCategoryKey);
  const activeCategoryId = activeCategory?.category?.id || '';
  const activeCategoryName = activeCategory?.category?.name || activeCategory?.label || '';
  const effectiveProductOptions = usingDemoProductOptions && !usingDemoProducts ? [] : productOptions;
  const activeProducts = activeCategoryId
    ? products.filter((product) => product.active && product.categoryId === activeCategoryId)
    : [];
  const activeCategoryAcceptsModifiers = MODIFIER_CATEGORY_KEYS.includes(activeCategoryKey);

  const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const total = cartItems.reduce((sum, item) => sum + item.subtotal, 0);
  const syncing = syncingCategories || syncingProducts || syncingProductOptions || syncingSettings;
  const error = categoriesError || productsError || productOptionsError;

  const addProduct = (product) => {
    setFeedback(null);
    const cartKey = `base-${product.id}`;
    setCartItems((current) => {
      const existing = current.find((item) => item.cartKey === cartKey);
      if (existing) {
        return current.map((item) =>
          item.cartKey === cartKey
            ? {
                ...item,
                quantity: item.quantity + 1,
                subtotal: (item.quantity + 1) * item.unitPrice,
              }
            : item,
        );
      }

      return [
        ...current,
        createCartItem({
          product,
          category: activeCategoryName,
          cartKey,
          additionalOptions: [],
          modifiers: [],
          note: '',
          acceptsModifiers: activeCategoryAcceptsModifiers,
        }),
      ];
    });
  };

  const openNewModifierSheet = (product) => {
    setFeedback(null);
    setModifierSheet({
      mode: 'new',
      product,
      category: activeCategoryName,
      acceptsModifiers: activeCategoryAcceptsModifiers,
      selectedOptionIds: [],
      modifiers: [],
      note: '',
      quantity: 1,
    });
  };

  const openEditModifierSheet = (item) => {
    setFeedback(null);
    const currentProduct = products.find((product) => product.id === item.productId);
    const product = {
      ...(currentProduct || { id: item.productId, name: item.name }),
      name: item.name,
      price: item.basePrice ?? currentProduct?.price ?? item.unitPrice,
    };
    setModifierSheet({
      mode: 'edit',
      cartKey: item.cartKey,
      product,
      category: item.category,
      acceptsModifiers: item.acceptsModifiers,
      selectedOptionIds: (item.additionalOptions || []).map((option) => option.id).filter(Boolean),
      modifiers: item.modifiers || [],
      note: item.note || '',
      quantity: item.quantity || 1,
    });
  };

  const toggleSheetModifier = (modifier) => {
    setModifierSheet((current) => {
      if (!current) return current;
      const modifiers = current.modifiers.includes(modifier)
        ? current.modifiers.filter((item) => item !== modifier)
        : [...current.modifiers, modifier];
      return { ...current, modifiers };
    });
  };

  const toggleSheetAdditionalOption = (optionId) => {
    setModifierSheet((current) => {
      if (!current) return current;
      const selectedOptionIds = current.selectedOptionIds || [];
      return {
        ...current,
        selectedOptionIds: selectedOptionIds.includes(optionId)
          ? selectedOptionIds.filter((id) => id !== optionId)
          : [...selectedOptionIds, optionId],
      };
    });
  };

  const updateSheetQuantity = (quantity) => {
    setModifierSheet((current) =>
      current ? { ...current, quantity: Math.max(1, Number(quantity || 1)) } : current,
    );
  };

  const saveModifierSheet = () => {
    if (!modifierSheet) return;
    const additionalOptions = getSelectedAdditionalOptions(
      modifierSheet.product,
      modifierSheet.selectedOptionIds || [],
      effectiveProductOptions,
    );

    if (modifierSheet.mode === 'new') {
      const cartKey = `${modifierSheet.product.id}-${Date.now()}`;
      setCartItems((current) => [
        ...current,
        createCartItem({
          product: modifierSheet.product,
          category: modifierSheet.category,
          cartKey,
          quantity: modifierSheet.quantity,
          additionalOptions,
          modifiers: modifierSheet.modifiers,
          note: modifierSheet.note.trim(),
          acceptsModifiers: modifierSheet.acceptsModifiers,
        }),
      ]);
    } else {
      setCartItems((current) =>
        current.map((item) =>
          item.cartKey === modifierSheet.cartKey
            ? createCartItem({
                product: modifierSheet.product,
                category: modifierSheet.category,
                cartKey: item.cartKey,
                quantity: modifierSheet.quantity,
                additionalOptions,
                modifiers: modifierSheet.modifiers,
                note: modifierSheet.note.trim(),
                acceptsModifiers: modifierSheet.acceptsModifiers,
              })
            : item,
        ),
      );
    }

    setModifierSheet(null);
  };

  const updateQuantity = (cartKey, nextQuantity) => {
    setCartItems((current) =>
      current
        .map((item) => {
          if (item.cartKey !== cartKey) return item;
          const quantity = Math.max(0, nextQuantity);
          return {
            ...item,
            quantity,
            subtotal: quantity * item.unitPrice,
          };
        })
        .filter((item) => item.quantity > 0),
    );
  };

  const clearCart = () => {
    setCartItems([]);
    setOrderNote('');
    setCustomerName('');
    setTakeAway(false);
    setFeedback(null);
  };

  const confirmOrder = async () => {
    if (cartItems.length === 0 || saving) return;
    const whatsappNumber = normalizeWhatsAppNumber(settings.whatsappOrderNumber);
    const whatsappWindow = whatsappNumber ? window.open('', '_blank') : null;
    setSaving(true);
    setFeedback(null);

    try {
      const normalizedCustomerName = customerName.trim();
      const normalizedNote = orderNote.trim();
      const items = cartItems.map((item) => ({
        productId: item.productId,
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        basePrice: item.basePrice,
        additionalOptions: item.additionalOptions || [],
        additionalTotal: item.additionalTotal || 0,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        modifiers: item.modifiers,
        note: item.note,
      }));
      const result = await orderService.create({
        status: 'pendiente_pago',
        paymentStatus: 'pendiente',
        paymentMethod: null,
        customerName: normalizedCustomerName,
        takeAway,
        items,
        total,
        note: normalizedNote,
        createdBy: 'barista',
        source: 'barista_panel',
      });

      const whatsappUrl = buildOrderWhatsAppUrl(whatsappNumber, {
        orderNumber: result.orderNumber,
        customerName: normalizedCustomerName,
        takeAway,
        items,
        total,
        note: normalizedNote,
      });

      if (whatsappUrl && whatsappWindow) {
        whatsappWindow.location.href = whatsappUrl;
      } else if (whatsappWindow) {
        whatsappWindow.close();
      }

      setFeedback({
        type: 'success',
        orderNumber: result.orderNumber,
        customerName: normalizedCustomerName,
        takeAway,
        whatsappConfigured: Boolean(whatsappUrl),
        whatsappOpened: Boolean(whatsappUrl && whatsappWindow),
        whatsappUrl,
      });
      setCartItems([]);
      setOrderNote('');
      setCustomerName('');
      setTakeAway(false);
    } catch (err) {
      whatsappWindow?.close();
      console.error('Error creando pedido', err);
      setFeedback({ type: 'error', message: err.message || 'No se pudo crear el pedido.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ThemeWrapper settings={settings}>
      <main className="barista-page">
        <header className="barista-header">
          <div>
            <span>Nirvana</span>
            <h1>Barista</h1>
          </div>
          <div className="barista-header-actions">
            <Link className="barista-icon-link" to="/barista/orders" title="Ver pedidos" aria-label="Ver pedidos">
              <ClipboardList size={20} />
            </Link>
            <div className="barista-live-total" aria-label="Total actual">
              <ShoppingBag size={18} />
              <strong>{formatPrice(total)}</strong>
            </div>
          </div>
        </header>

        {feedback?.type === 'success' && (
          <section className="barista-confirmation" aria-live="polite">
            <CheckCircle2 size={20} />
            <span>
              Pedido #{feedback.orderNumber}{feedback.customerName ? ` · ${feedback.customerName}` : ''} creado
              {feedback.takeAway && <b>Para llevar</b>}
              {!feedback.whatsappConfigured && <small>No hay WhatsApp configurado para avisos.</small>}
              {feedback.whatsappConfigured && !feedback.whatsappOpened && feedback.whatsappUrl && (
                <a href={feedback.whatsappUrl} target="_blank" rel="noreferrer">Abrir WhatsApp</a>
              )}
            </span>
          </section>
        )}

        {feedback?.type === 'error' && (
          <section className="barista-error" aria-live="polite">
            {feedback.message}
          </section>
        )}

        {error && <section className="barista-error">No se pudo sincronizar el menú.</section>}
        {syncing && (
          <section className="barista-sync">
            <Loader2 size={18} />
            <span>Sincronizando menú...</span>
          </section>
        )}

        <nav className="barista-categories" aria-label="Categorías">
          {fixedCategories.map(({ key, label, category }) => (
            <button
              className={`barista-category ${activeCategoryKey === key ? 'is-active' : ''}`}
              type="button"
              key={key}
              disabled={!category}
              onClick={() => setActiveCategoryKey(key)}
            >
              {label}
            </button>
          ))}
        </nav>

        <section className="barista-products" aria-label={`Productos de ${activeCategory?.label || 'categoría'}`}>
          {activeProducts.map((product) => (
            <ProductQuickCard
              key={product.id}
              product={product}
              onAdd={() => addProduct(product)}
              onCustomize={() => openNewModifierSheet(product)}
            />
          ))}
          {!syncing && activeProducts.length === 0 && (
            <div className="barista-empty">No hay productos activos en esta categoría.</div>
          )}
        </section>

        <section className="barista-note">
          <label>
            Observación
            <textarea
              value={orderNote}
              onChange={(event) => setOrderNote(event.target.value)}
              placeholder="Ej: sin azúcar, separar bebidas"
            />
          </label>
        </section>

        <aside className="barista-cart" aria-label="Pedido actual">
          <div className="barista-cart-head">
            <div>
              <span>{itemCount} productos</span>
              <strong>{formatPrice(total)}</strong>
            </div>
            <button className="barista-clear" type="button" onClick={clearCart} disabled={cartItems.length === 0 || saving}>
              <Trash2 size={17} />
              Limpiar
            </button>
          </div>

          <div className="barista-order-options">
            <label className="barista-order-name">
              Nombre
              <input
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Juan, Mesa 2"
                maxLength={40}
              />
            </label>
            <button
              className={`barista-takeaway ${takeAway ? 'is-active' : ''}`}
              type="button"
              aria-pressed={takeAway}
              onClick={() => setTakeAway((value) => !value)}
            >
              Para llevar
            </button>
          </div>

          {cartItems.length > 0 && (
            <div className="barista-cart-items">
              {cartItems.map((item) => (
                <article className="barista-cart-item" key={item.cartKey}>
                  <div>
                    <strong>{item.name}</strong>
                    <span>{formatPrice(item.subtotal)}</span>
                    {((item.additionalOptions || []).length > 0 || item.modifiers.length > 0 || item.note) && (
                      <small>
                        {[
                          ...(item.additionalOptions || []).map(formatAdditionalOption),
                          ...item.modifiers,
                          item.note,
                        ].filter(Boolean).join(' · ')}
                      </small>
                    )}
                  </div>
                  <button className="barista-options" type="button" onClick={() => openEditModifierSheet(item)}>
                    Opciones
                  </button>
                  <QuantityStepper
                    quantity={item.quantity}
                    onDecrease={() => updateQuantity(item.cartKey, item.quantity - 1)}
                    onIncrease={() => updateQuantity(item.cartKey, item.quantity + 1)}
                  />
                </article>
              ))}
            </div>
          )}

          <button
            className="barista-confirm"
            type="button"
            onClick={confirmOrder}
            disabled={cartItems.length === 0 || saving || syncingSettings}
          >
            {saving ? (
              <>
                <Loader2 size={19} />
                Confirmando...
              </>
            ) : (
              <>
                <CheckCircle2 size={19} />
                Confirmar pedido
              </>
            )}
          </button>
        </aside>

        {modifierSheet && (
          <ModifierSheet
            sheet={modifierSheet}
            productOptions={effectiveProductOptions}
            onClose={() => setModifierSheet(null)}
            onToggleAdditionalOption={toggleSheetAdditionalOption}
            onToggleModifier={toggleSheetModifier}
            onNoteChange={(note) => setModifierSheet((current) => ({ ...current, note }))}
            onQuantityChange={updateSheetQuantity}
            onSave={saveModifierSheet}
          />
        )}
      </main>
    </ThemeWrapper>
  );
}

function ProductQuickCard({ product, onAdd, onCustomize }) {
  const imageUrl = resolveAssetUrl(getProductImageUrl(product));

  return (
    <article className="barista-product-card">
      <button className="barista-product-main" type="button" onClick={onCustomize}>
        <span className="barista-product-image">
          {imageUrl ? <img src={imageUrl} alt="" loading="lazy" /> : <ShoppingBag size={22} />}
        </span>
        <span className="barista-product-copy">
          <strong>{product.name}</strong>
          <span>{formatPrice(product.price)}</span>
          <small>Ajustar</small>
        </span>
      </button>
      <button
        className="barista-add"
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onAdd();
        }}
        aria-label={`Agregar ${product.name}`}
      >
        <Plus size={26} />
      </button>
    </article>
  );
}

function QuantityStepper({ quantity, onDecrease, onIncrease }) {
  return (
    <div className="barista-stepper">
      <button type="button" onClick={onDecrease} aria-label="Disminuir cantidad">
        <Minus size={18} />
      </button>
      <strong>{quantity}</strong>
      <button type="button" onClick={onIncrease} aria-label="Aumentar cantidad">
        <Plus size={18} />
      </button>
    </div>
  );
}

function ModifierSheet({
  sheet,
  productOptions,
  onClose,
  onToggleAdditionalOption,
  onToggleModifier,
  onNoteChange,
  onQuantityChange,
  onSave,
}) {
  const availableOptions = useMemo(
    () => getEnabledProductOptions(sheet.product, productOptions),
    [sheet.product, productOptions],
  );
  const selectedAdditionalOptions = getSelectedAdditionalOptions(
    sheet.product,
    sheet.selectedOptionIds || [],
    productOptions,
  );
  const basePrice = Number(sheet.product.price || 0);
  const additionalTotal = selectedAdditionalOptions.reduce((sum, option) => sum + option.priceExtra, 0);
  const unitSubtotal = basePrice + additionalTotal;
  const quantity = Math.max(1, Number(sheet.quantity || 1));
  const lineSubtotal = unitSubtotal * quantity;

  return (
    <div className="barista-modifier-backdrop" role="presentation" onClick={onClose}>
      <section className="barista-modifier-sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="barista-modifier-head">
          <div>
            <span>{sheet.mode === 'new' ? 'Agregar con opciones' : 'Opciones del item'}</span>
            <h2>{sheet.product.name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar opciones">
            <X size={20} />
          </button>
        </div>

        {availableOptions.length > 0 && (
          <section className="barista-modifier-section">
            <strong>Adicionales</strong>
            <div className="barista-modifier-chips" aria-label="Adicionales">
              {availableOptions.map((option) => {
                const isActive = (sheet.selectedOptionIds || []).includes(option.id);

                return (
                  <button
                    className={isActive ? 'is-active' : ''}
                    type="button"
                    key={option.id}
                    aria-pressed={isActive}
                    onClick={() => onToggleAdditionalOption(option.id)}
                  >
                    {option.nombre}
                    {option.precioExtra > 0 && <span>+{formatPrice(option.precioExtra)} Gs</span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {sheet.acceptsModifiers && (
          <section className="barista-modifier-section">
            <strong>Indicaciones</strong>
            <div className="barista-modifier-chips" aria-label="Indicaciones">
              {QUICK_INDICATIONS.map((modifier) => (
                <button
                  className={sheet.modifiers.includes(modifier) ? 'is-active' : ''}
                  type="button"
                  key={modifier}
                  aria-pressed={sheet.modifiers.includes(modifier)}
                  onClick={() => onToggleModifier(modifier)}
                >
                  {modifier}
                </button>
              ))}
            </div>
          </section>
        )}

        <label className="barista-item-note">
          Nota del item
          <textarea
            value={sheet.note}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="Ej: tibio, poco hielo, sin canela"
          />
        </label>

        <section className="barista-price-summary" aria-label="Resumen del precio">
          <div className="barista-modifier-quantity">
            <span>Cantidad</span>
            <QuantityStepper
              quantity={quantity}
              onDecrease={() => onQuantityChange(quantity - 1)}
              onIncrease={() => onQuantityChange(quantity + 1)}
            />
          </div>
          <div>
            <span>Precio base</span>
            <strong>{formatPrice(basePrice)} Gs</strong>
          </div>
          <div>
            <span>Adicionales</span>
            <strong>{additionalTotal > 0 ? `+${formatPrice(additionalTotal)} Gs` : '0 Gs'}</strong>
          </div>
          {selectedAdditionalOptions.length > 0 && (
            <ul>
              {selectedAdditionalOptions.map((option) => (
                <li key={option.id || option.name}>
                  <span>{option.name}</span>
                  <b>{option.priceExtra > 0 ? `+${formatPrice(option.priceExtra)} Gs` : 'Sin recargo'}</b>
                </li>
              ))}
            </ul>
          )}
          <div className="barista-price-total">
            <span>Subtotal</span>
            <strong>{formatPrice(lineSubtotal)} Gs</strong>
          </div>
        </section>

        <div className="barista-modifier-actions">
          <button type="button" onClick={onClose}>Cancelar</button>
          <button type="button" onClick={onSave}>{sheet.mode === 'new' ? 'Agregar' : 'Guardar'}</button>
        </div>
      </section>
    </div>
  );
}
