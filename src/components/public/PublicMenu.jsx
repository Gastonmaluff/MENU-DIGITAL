import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCategories } from '../../hooks/useCategories';
import { useProductOptions } from '../../hooks/useProductOptions';
import { useProducts } from '../../hooks/useProducts';
import { useSettings } from '../../hooks/useSettings';
import { useVariantGroups } from '../../hooks/useVariantGroups';
import { MenuImageContext } from '../../hooks/useMenuImage';
import menuImageVariants from '../../data/menuImageVariants.json';
import { registerOfflineSupport } from '../../services/offlineService';
import { resolveAssetUrl } from '../../utils/assets';
import { preloadMenuImages } from '../../utils/menuAssetCache';
import { resolveMenuImage } from '../../utils/menuImageDelivery';
import { getProductFeaturedImageUrl, getProductImageUrl } from '../../utils/productImages';
import CategoryPills from './CategoryPills';
import FeaturedProduct from './FeaturedProduct';
import MenuHeader from './MenuHeader';
import ProductDetailModal from './ProductDetailModal';
import ProductGrid from './ProductGrid';
import ThemeWrapper from './ThemeWrapper';

const CATEGORY_TRANSITION_MS = 340;
const INITIAL_DATA_PROGRESS = 12;
const IMAGES_READY_PROGRESS = 96;
const LOADER_COMPLETION_DELAY_MS = 180;
const MAX_MAIN_PRODUCTS = 7;
const MAIN_GRID_LIMIT_WITH_MORE = 5;

const categoryFallbackMeta = {
  cafes: { name: 'Cafés', icon: 'Coffee', sortOrder: 1 },
  'iced-coffee': { name: 'Iced Coffee', icon: 'CupSoda', sortOrder: 2 },
  salados: { name: 'Salados', icon: 'Wheat', sortOrder: 3 },
  dulces: { name: 'Dulces', icon: 'CakeSlice', sortOrder: 4 },
  'no-coffee': { name: 'No Coffee', icon: 'Leaf', sortOrder: 5 },
};

const titleFromSlug = (slug) =>
  slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

export default function PublicMenu() {
  const { settings, syncing: syncingSettings, error: settingsError } = useSettings();
  const { items: categories, syncing: syncingCategories, error: categoriesError, usingDemo: usingDemoCategories } = useCategories();
  const { items: products, syncing: syncingProducts, error: productsError, usingDemo: usingDemoProducts } = useProducts();
  const { items: productOptions, syncing: syncingProductOptions } = useProductOptions();
  const { items: variantGroups, syncing: syncingVariants, usingDemo: usingDemoVariants } = useVariantGroups();
  const [activeCategoryId, setActiveCategoryId] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [moreCategoryId, setMoreCategoryId] = useState('');
  const [visibleCategoryId, setVisibleCategoryId] = useState('');
  const [categoryTransition, setCategoryTransition] = useState(null);
  const [initialMenuReady, setInitialMenuReady] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingStatus, setLoadingStatus] = useState('Sincronizando menú...');
  const [stageHeight, setStageHeight] = useState(0);
  const currentPanelRef = useRef(null);
  const stageRef = useRef(null);
  const transitionRequestRef = useRef(0);
  const transitionTimeoutRef = useRef(null);
  const preloadRequestRef = useRef(0);
  const loaderCompletionTimeoutRef = useRef(null);

  const publicProducts = useMemo(() => (usingDemoProducts ? [] : products), [products, usingDemoProducts]);
  const derivedCategories = useMemo(() => {
    const categoryIds = [...new Set(publicProducts.map((product) => product.categoryId).filter(Boolean))];
    return categoryIds
      .map((categoryId, index) => {
        const fallback = categoryFallbackMeta[categoryId] || {};
        return {
          id: categoryId,
          name: fallback.name || titleFromSlug(categoryId),
          slug: categoryId,
          icon: fallback.icon || 'Coffee',
          sortOrder: fallback.sortOrder || index + 1,
          active: true,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [publicProducts]);
  const publicCategories = useMemo(() => {
    const storedCategories = usingDemoCategories ? [] : categories;
    const storedCategoryIds = new Set(storedCategories.map((category) => category.id));
    const referencedCategories = derivedCategories.filter((category) => !storedCategoryIds.has(category.id));

    return [...storedCategories, ...referencedCategories].sort(
      (firstCategory, secondCategory) => firstCategory.sortOrder - secondCategory.sortOrder,
    );
  }, [categories, derivedCategories, usingDemoCategories]);
  const publicVariantGroups = useMemo(
    () => (usingDemoVariants ? [] : variantGroups),
    [usingDemoVariants, variantGroups],
  );
  const publicProductOptions = useMemo(() => productOptions, [productOptions]);
  const activeCategories = useMemo(() => publicCategories.filter((category) => category.active), [publicCategories]);
  const currentCategoryId = activeCategories.some((category) => category.id === activeCategoryId)
    ? activeCategoryId
    : activeCategories[0]?.id;
  const activeProducts = useMemo(() => publicProducts.filter((product) => product.active), [publicProducts]);
  const contentCategoryId = activeCategories.some((category) => category.id === visibleCategoryId)
    ? visibleCategoryId
    : currentCategoryId;
  const getCategoryContent = useCallback((categoryId, viewMode = 'main') => {
    const category = activeCategories.find((item) => item.id === categoryId);
    const categoryProducts = activeProducts.filter((product) => product.categoryId === categoryId);
    const featuredProduct = categoryProducts.find((product) => product.featured) || categoryProducts[0];
    const secondaryProducts = categoryProducts.filter((product) => product.id !== featuredProduct?.id);
    const hasMore = categoryProducts.length > MAX_MAIN_PRODUCTS;
    const mainProducts = hasMore ? secondaryProducts.slice(0, MAIN_GRID_LIMIT_WITH_MORE) : secondaryProducts;
    const moreProducts = hasMore ? secondaryProducts.slice(MAIN_GRID_LIMIT_WITH_MORE) : [];
    const isMoreView = viewMode === 'more' && hasMore;
    const gridProducts = isMoreView ? moreProducts : mainProducts;

    return {
      category,
      isMoreView,
      featuredProduct: isMoreView ? null : featuredProduct,
      gridProducts,
      visibleCount: gridProducts.length,
      hasMore: !isMoreView && hasMore,
    };
  }, [activeCategories, activeProducts]);
  const contentViewMode = moreCategoryId === contentCategoryId ? 'more' : 'main';
  const content = getCategoryContent(contentCategoryId, contentViewMode);
  const firebaseReady = !syncingSettings && !syncingCategories && !syncingProducts && !syncingVariants && !syncingProductOptions;
  const firebaseError = settingsError || categoriesError || productsError;
  const resolvePublicImage = useCallback(
    (source) => resolveMenuImage(source, {
      mode: settings.publicImageMode,
      variants: menuImageVariants,
      baseUrl: import.meta.env.BASE_URL,
    }),
    [settings.publicImageMode],
  );
  const allMenuImageUrls = useMemo(
    () =>
      [
        resolveAssetUrl(settings.logoUrl),
        ...activeProducts.flatMap((product) => [
          resolveAssetUrl(resolvePublicImage(getProductImageUrl(product))),
          resolveAssetUrl(resolvePublicImage(getProductFeaturedImageUrl(product))),
        ]),
      ].filter(Boolean),
    [activeProducts, settings.logoUrl, resolvePublicImage],
  );

  useEffect(() => {
    if (!currentCategoryId) return;
    if (!visibleCategoryId || !activeCategories.some((category) => category.id === visibleCategoryId)) {
      setVisibleCategoryId(currentCategoryId);
    }
  }, [activeCategories, currentCategoryId, visibleCategoryId]);

  useEffect(() => {
    if (initialMenuReady || !firebaseReady) return undefined;

    const requestId = preloadRequestRef.current + 1;
    preloadRequestRef.current = requestId;
    window.clearTimeout(loaderCompletionTimeoutRef.current);
    setLoadingProgress(INITIAL_DATA_PROGRESS);
    setLoadingStatus('Preparando imágenes...');

    const imagePreload = preloadMenuImages(allMenuImageUrls, ({ completed, total }) => {
      if (preloadRequestRef.current !== requestId) return;
      const imageProgress = total === 0 ? 1 : completed / total;
      setLoadingProgress(
        Math.round(INITIAL_DATA_PROGRESS + imageProgress * (IMAGES_READY_PROGRESS - INITIAL_DATA_PROGRESS)),
      );
    });

    Promise.all([imagePreload, registerOfflineSupport()]).then(() => {
      if (preloadRequestRef.current !== requestId) return;
      setLoadingProgress(100);
      setLoadingStatus('Menú listo');
      loaderCompletionTimeoutRef.current = window.setTimeout(() => {
        if (preloadRequestRef.current === requestId) setInitialMenuReady(true);
      }, LOADER_COMPLETION_DELAY_MS);
    });

    return () => {
      if (preloadRequestRef.current === requestId) preloadRequestRef.current += 1;
      window.clearTimeout(loaderCompletionTimeoutRef.current);
    };
  }, [allMenuImageUrls, firebaseReady, initialMenuReady]);

  useEffect(() => {
    if (!initialMenuReady) return;
    preloadMenuImages(allMenuImageUrls);
  }, [allMenuImageUrls, initialMenuReady]);

  useEffect(() => {
    if (categoryTransition || !currentPanelRef.current) return undefined;

    const updateHeight = () => {
      const nextHeight = Math.ceil(currentPanelRef.current?.getBoundingClientRect().height || 0);
      if (nextHeight) setStageHeight(nextHeight);
    };

    updateHeight();

    if (!('ResizeObserver' in window)) return undefined;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(currentPanelRef.current);
    return () => observer.disconnect();
  }, [categoryTransition, contentCategoryId, content.gridProducts.length, content.visibleCount, contentViewMode]);

  useEffect(
    () => () => {
      transitionRequestRef.current += 1;
      window.clearTimeout(transitionTimeoutRef.current);
      window.clearTimeout(loaderCompletionTimeoutRef.current);
    },
    [],
  );

  const selectCategory = (categoryId) => {
    if (!categoryId || !activeCategories.some((category) => category.id === categoryId)) return;

    const fromCategoryId = contentCategoryId || currentCategoryId;
    const fromViewMode = moreCategoryId === fromCategoryId ? 'more' : 'main';
    if (
      categoryId === activeCategoryId &&
      categoryId === fromCategoryId &&
      fromViewMode === 'main' &&
      !categoryTransition
    ) {
      return;
    }

    const requestId = transitionRequestRef.current + 1;
    transitionRequestRef.current = requestId;
    window.clearTimeout(transitionTimeoutRef.current);

    const lockedHeight = Math.ceil(
      currentPanelRef.current?.getBoundingClientRect().height ||
        stageRef.current?.getBoundingClientRect().height ||
        stageHeight ||
        0,
    );
    if (lockedHeight) setStageHeight(lockedHeight);

    setSelectedProduct(null);
    setActiveCategoryId(categoryId);
    setMoreCategoryId('');
    setCategoryTransition(null);

    if (categoryId === fromCategoryId) {
      return;
    }

    const fromIndex = activeCategories.findIndex((category) => category.id === fromCategoryId);
    const toIndex = activeCategories.findIndex((category) => category.id === categoryId);
    const direction = toIndex > fromIndex ? 'forward' : 'backward';

    setCategoryTransition({ from: fromCategoryId, fromViewMode, to: categoryId, direction, requestId });
    transitionTimeoutRef.current = window.setTimeout(() => {
      if (transitionRequestRef.current !== requestId) return;
      setVisibleCategoryId(categoryId);
      setCategoryTransition(null);
    }, CATEGORY_TRANSITION_MS);
  };

  const showMoreForCategory = () => {
    if (!contentCategoryId || categoryTransition) return;
    setMoreCategoryId(contentCategoryId);
  };

  const closeMoreForCategory = () => {
    if (!contentCategoryId || categoryTransition) return;
    transitionRequestRef.current += 1;
    setMoreCategoryId('');
  };

  const renderCategoryContent = ({ isMoreView, featuredProduct, gridProducts, visibleCount, hasMore }) => (
    <div className={`category-view ${isMoreView ? 'category-view--more' : ''}`}>
      {!isMoreView && (
        <FeaturedProduct
          product={featuredProduct}
          productOptions={publicProductOptions}
          variantGroups={publicVariantGroups}
          onOpen={setSelectedProduct}
        />
      )}
      {(gridProducts.length > 0 || !featuredProduct || isMoreView) && (
        <ProductGrid
          products={gridProducts}
          productOptions={publicProductOptions}
          variantGroups={publicVariantGroups}
          visibleCount={visibleCount}
          onOpen={setSelectedProduct}
          onShowMore={showMoreForCategory}
          hasMore={hasMore}
          onBack={isMoreView ? closeMoreForCategory : undefined}
          backLabel="Volver"
          emptyTitle={isMoreView ? 'No hay más opciones disponibles' : undefined}
          emptyText={isMoreView ? 'Volvé a la categoría principal para ver los productos destacados.' : undefined}
        />
      )}
    </div>
  );

  return (
    <MenuImageContext.Provider value={resolvePublicImage}>
      <ThemeWrapper settings={settings}>
        <main className="public-menu">
          {!initialMenuReady ? (
            <PublicMenuLoader settings={settings} progress={loadingProgress} status={loadingStatus} />
          ) : (
            <>
              <MenuHeader settings={settings} />
              <CategoryPills
                categories={activeCategories}
                activeCategoryId={currentCategoryId}
                onSelect={selectCategory}
              />
              {firebaseError && (
                <div className="sync-status sync-status--soft">No pudimos sincronizar Firebase. Revisá la conexión.</div>
              )}
              <section
                className={`category-content-stage ${categoryTransition ? 'is-transitioning' : ''}`}
                style={stageHeight ? { '--category-stage-height': `${stageHeight}px` } : undefined}
                aria-live="polite"
                ref={stageRef}
              >
                {categoryTransition ? (
                  <>
                    <div
                      className={`category-content-panel is-exiting is-${categoryTransition.direction}`}
                      key={`exit-${categoryTransition.from}-${categoryTransition.requestId}`}
                    >
                      {renderCategoryContent(getCategoryContent(categoryTransition.from, categoryTransition.fromViewMode))}
                    </div>
                    <div
                      className={`category-content-panel is-entering is-${categoryTransition.direction}`}
                      key={`enter-${categoryTransition.to}-${categoryTransition.requestId}`}
                    >
                      {renderCategoryContent(getCategoryContent(categoryTransition.to))}
                    </div>
                  </>
                ) : (
                  <div className="category-content-panel is-current" key={`current-${contentCategoryId}`} ref={currentPanelRef}>
                    {renderCategoryContent(content)}
                  </div>
                )}
              </section>
              {settings.showFooter && <footer className="menu-footer">{settings.footerText}</footer>}
              <ProductDetailModal
                product={selectedProduct}
                products={activeProducts}
                productOptions={publicProductOptions}
                variantGroups={publicVariantGroups}
                onClose={() => setSelectedProduct(null)}
              />
            </>
          )}
        </main>
      </ThemeWrapper>
    </MenuImageContext.Provider>
  );
}

function PublicMenuLoader({ settings, progress, status }) {
  const logoUrl = resolveAssetUrl(settings.logoUrl);
  const safeProgress = Math.min(100, Math.max(0, progress));

  return (
    <section className="public-loading-screen" aria-live="polite" aria-busy="true">
      {logoUrl ? (
        <img
          className="public-loading-logo"
          src={logoUrl}
          alt={`${settings.brandName} ${settings.brandSubtitle}`}
          decoding="async"
        />
      ) : (
        <div className="public-loading-brand">
          <strong>{settings.brandName}</strong>
          <span>{settings.brandSubtitle}</span>
        </div>
      )}
      <div
        className="public-loading-progress"
        role="progressbar"
        aria-label="Carga del menú"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={safeProgress}
        style={{ '--menu-load-progress': `${safeProgress}%` }}
      >
        <div className="public-loading-progress__meta">
          <span>{status}</span>
          <strong>{safeProgress}%</strong>
        </div>
        <span className="public-loading-progress__track" aria-hidden="true">
          <span className="public-loading-progress__bar" />
        </span>
      </div>
    </section>
  );
}
