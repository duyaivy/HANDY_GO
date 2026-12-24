import type { CategoryResponseDto, ServiceResponseDto } from '@/features/catalog/types';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import {
  FlatList,
  InteractionManager,
  Platform,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { withUniwind } from 'uniwind';
import { ErrorState, LoadingState } from '@/components/ui';
import { RouteNames } from '@/constants/route-names';
import { useAuthStore } from '@/stores/use-auth-store';
import { matchesCatalogSearch, normalizeCatalogSearch } from '../catalog-search';
import {
  CategoryAiBanner,
  CategorySearchHeader,
  CategorySectionCard,
  EmptySearchResult,
} from '../components';
import { CatalogStatus } from '../components/catalog-status';
import { CATALOG_FIRST_LOAD_MESSAGE, useCatalog } from '../hooks/use-catalog';
import { startCatalogBooking } from '../start-catalog-booking';

const StyledSafeAreaView = withUniwind(SafeAreaView);

type CategoryWithServices = {
  category: CategoryResponseDto;
  services: ServiceResponseDto[];
};

export function CategoryScreen({ readOnly = false }: { readOnly?: boolean }) {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ q?: string; replaceBookingService?: string }>();
  const initialQuery = typeof searchParams.q === 'string' ? searchParams.q : '';

  const [searchQuery, setSearchQuery] = React.useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = React.useState(initialQuery);
  const [isReady, setIsReady] = React.useState(process.env.NODE_ENV === 'test');

  // Defer heavy list rendering until after screen navigation transition finishes
  React.useEffect(() => {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    const task = InteractionManager.runAfterInteractions(() => {
      setIsReady(true);
    });
    return () => task.cancel();
  }, []);

  // Debounce search query to prevent re-filtering on every keystroke
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const isAuthenticated = useAuthStore.use.isAuthenticated();
  const offlineCustomerId = useAuthStore.use.offlineCustomerId?.();
  const catalog = useCatalog();
  const canBook = !readOnly && (isAuthenticated || Boolean(offlineCustomerId));
  const categories = catalog.data?.categories ?? EMPTY_CATEGORIES;
  const allServices = catalog.data?.services ?? EMPTY_SERVICES;

  // Group services by categoryId (cached by allServices reference)
  const servicesByCategory = React.useMemo(() => {
    const map = new Map<string, ServiceResponseDto[]>();
    for (const service of allServices) {
      const group = map.get(service.categoryId);
      if (group) {
        group.push(service);
      }
      else {
        map.set(service.categoryId, [service]);
      }
    }
    return map;
  }, [allServices]);

  // Filter categories and their services based on debounced search query
  const filteredCategoriesWithServices = React.useMemo<CategoryWithServices[]>(() => {
    const q = normalizeCatalogSearch(debouncedQuery);
    if (!q) {
      return categories.map(cat => ({
        category: cat,
        services: servicesByCategory.get(cat.id) ?? [],
      }));
    }

    return categories
      .map((cat) => {
        const catServices = servicesByCategory.get(cat.id) ?? [];
        const isCatMatch = matchesCatalogSearch(cat, q);
        const matchingServices = catServices.filter(service => matchesCatalogSearch(service, q));

        if (isCatMatch) {
          return { category: cat, services: catServices };
        }
        if (matchingServices.length > 0) {
          return { category: cat, services: matchingServices };
        }
        return null;
      })
      .filter((item): item is CategoryWithServices => item !== null);
  }, [categories, servicesByCategory, debouncedQuery]);

  const handleBack = React.useCallback(() => {
    if (readOnly && !router.canGoBack()) {
      router.replace(RouteNames.PUBLIC_CATALOG_HOME);
      return;
    }
    router.back();
  }, [readOnly, router]);

  const handleClearSearch = React.useCallback(() => {
    setSearchQuery('');
    setDebouncedQuery('');
  }, []);

  const handleServiceSelect = React.useCallback((_: string, service: ServiceResponseDto) => {
    const category = categories.find(category => category.id === service.categoryId);
    startCatalogBooking(router, service, { category, replaceService: searchParams.replaceBookingService === '1' });
  }, [categories, router, searchParams.replaceBookingService]);

  const renderItem = React.useCallback(
    ({ item }: { item: CategoryWithServices }) => (
      <CategorySectionCard
        category={item.category}
        services={item.services}
        onSelectService={canBook ? handleServiceSelect : undefined}
      />
    ),
    [canBook, handleServiceSelect],
  );

  const keyExtractor = React.useCallback((item: CategoryWithServices) => item.category.id, []);

  const renderEmptyComponent = React.useCallback(() => {
    if (catalog.isLoading || !isReady) {
      return <LoadingState message="Đang tải danh mục dịch vụ..." />;
    }
    if (catalog.isUnavailable) {
      return <ErrorState message={CATALOG_FIRST_LOAD_MESSAGE} onRetry={catalog.refresh} />;
    }
    return (
      <EmptySearchResult
        query={debouncedQuery}
        onClear={handleClearSearch}
      />
    );
  }, [catalog.isLoading, catalog.isUnavailable, catalog.refresh, isReady, debouncedQuery, handleClearSearch]);

  const listData = isReady ? filteredCategoriesWithServices : EMPTY_LIST;

  return (
    <StyledSafeAreaView
      className="flex-1 bg-neutral-100/80"
      style={{ flex: 1, backgroundColor: '#F4F6F9' }}
      edges={['top', 'left', 'right']}
    >
      {/* Top Search Header */}
      <CategorySearchHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onBack={handleBack}
      />

      {/* Categories & Services List with Virtualization */}
      <FlatList
        style={{ flex: 1 }}
        data={listData}
        keyExtractor={keyExtractor}
        ListHeaderComponent={(
          <>
            {!readOnly && <CategoryAiBanner />}
            {catalog.data && (
              <CatalogStatus isRefreshing={catalog.isRefreshing} isUsingSavedData={catalog.isUsingSavedData} onRetry={catalog.refresh} />
            )}
          </>
        )}
        renderItem={renderItem}
        ListEmptyComponent={renderEmptyComponent}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={LIST_CONTENT_STYLE}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={(
          <RefreshControl
            refreshing={catalog.isRefreshing}
            onRefresh={catalog.refresh}
            colors={['#FF6C00']}
            tintColor="#FF6C00"
          />
        )}
      />
    </StyledSafeAreaView>
  );
}

const EMPTY_CATEGORIES: CategoryResponseDto[] = [];
const EMPTY_SERVICES: ServiceResponseDto[] = [];
const EMPTY_LIST: CategoryWithServices[] = [];
const LIST_CONTENT_STYLE = {
  paddingBottom: 40,
};
