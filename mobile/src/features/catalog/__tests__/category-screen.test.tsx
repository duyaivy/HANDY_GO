import type { NetworkState } from 'expo-network';
import type { ServiceResponseDto } from '../types';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import * as React from 'react';

import { act, cleanup, fireEvent, render, screen } from '@/lib/test-utils';
import { CatalogApi } from '../api/catalog.api';
import { CatalogLifecycle } from '../catalog-lifecycle';
import { ServiceCard } from '../components/service-card';
import { CategoryScreen } from '../screens/category-screen';

jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(),
  getNetworkStateAsync: jest.fn(),
}));

afterEach(cleanup);

const mockService: ServiceResponseDto = {
  id: 'srv-1',
  categoryId: 'cat-1',
  name: 'Sửa điều hòa tại nhà',
  description: 'Bảo dưỡng, nạp gas, sửa chữa máy lạnh mọi hãng.',
  iconUrl: 'https://example.com/icon.png',
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  category: {
    id: 'cat-1',
    name: 'Điện Lạnh',
    imageUrl: null,
  },
};

describe('serviceCard', () => {
  it('renders grid variant correctly with service name', () => {
    const handleSelect = jest.fn();
    render(
      <ServiceCard
        service={mockService}
        onSelect={handleSelect}
        variant="grid"
        testID="service-card-grid"
      />,
    );

    expect(screen.getByText('Sửa điều hòa tại nhà')).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId('service-card-grid'));
    expect(handleSelect).toHaveBeenCalledWith(mockService.id, mockService);
  });

  it('renders category-grid variant for Stitch layout', () => {
    const handleSelect = jest.fn();
    render(
      <ServiceCard
        service={mockService}
        onSelect={handleSelect}
        variant="category-grid"
        testID="service-card-cat-grid"
      />,
    );

    expect(screen.getByText('Sửa điều hòa tại nhà')).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId('service-card-cat-grid'));
    expect(handleSelect).toHaveBeenCalledWith(mockService.id, mockService);
  });

  it('renders list variant with name and description', () => {
    const handleSelect = jest.fn();
    render(
      <ServiceCard
        service={mockService}
        onSelect={handleSelect}
        variant="list"
        testID="service-card-list"
      />,
    );

    expect(screen.getByText('Sửa điều hòa tại nhà')).toBeOnTheScreen();
    expect(screen.getByText('Bảo dưỡng, nạp gas, sửa chữa máy lạnh mọi hãng.')).toBeOnTheScreen();
    expect(screen.getByText('›')).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId('service-card-list'));
    expect(handleSelect).toHaveBeenCalledWith(mockService.id, mockService);
  });
});

describe('categoryScreen', () => {
  it('renders search bar, back navigation button, and AI banner matching Stitch design', () => {
    render(<CategoryScreen />);
    expect(screen.getByPlaceholderText('Bạn cần sửa gì hôm nay?')).toBeOnTheScreen();
    expect(screen.getByLabelText('Quay lại')).toBeOnTheScreen();
    expect(screen.getByText('Chat với AI Vua Thợ')).toBeOnTheScreen();
    expect(screen.getByText('AI Pro')).toBeOnTheScreen();
  });
});

describe('offline catalog browsing', () => {
  it('recovers from a fresh offline start and finds a saved service beyond page one', async () => {
    const remove = jest.fn();
    let onNetworkChange: (state: NetworkState) => void = () => {};
    jest.mocked(getNetworkStateAsync).mockResolvedValue({ isConnected: false });
    jest.mocked(addNetworkStateListener).mockImplementation((listener) => {
      onNetworkChange = listener;
      return { remove };
    });
    const category = {
      ...mockService.category,
      parentId: null,
      description: null,
      isActive: true,
      createdAt: mockService.createdAt,
      updatedAt: mockService.updatedAt,
    };
    const catalogService = { ...mockService, name: 'Sửa đèn mẫu 101' };
    const rows = Array.from({ length: 100 }, (_, index) => ({ ...mockService, id: `svc-page-one-${index}` }));
    const categories = jest.spyOn(CatalogApi, 'getCategories').mockResolvedValue({
      statusCode: 200,
      message: 'OK',
      data: { data: [category], meta: { total: 1, page: 1, limit: 100, totalPages: 1 } },
    });
    const services = jest.spyOn(CatalogApi, 'getServices').mockImplementation(async ({ page = 1 } = {}) => ({
      statusCode: 200,
      message: 'OK',
      data: { data: page === 1 ? rows : [catalogService], meta: { total: 101, page, limit: 100, totalPages: 2 } },
    }));
    const view = render(
      <>
        <CatalogLifecycle />
        <CategoryScreen readOnly />
      </>,
    );
    expect(await screen.findByText('Cần kết nối mạng để tải danh mục lần đầu.')).toBeOnTheScreen();
    expect(services).not.toHaveBeenCalled();
    expect(screen.queryByText('Chat với AI Vua Thợ')).toBeNull();

    act(() => onNetworkChange({ isConnected: true }));
    fireEvent.changeText(screen.getByTestId('category-search-input'), 'sua den mau 101');
    expect(await screen.findByText(catalogService.name)).toBeOnTheScreen();
    expect(services).toHaveBeenCalledTimes(2);

    act(() => onNetworkChange({ isConnected: false }));
    fireEvent.changeText(screen.getByTestId('category-search-input'), 'Sửa đèn mẫu 101');
    expect(await screen.findByText('Đang xem danh mục đã lưu')).toBeOnTheScreen();
    expect(screen.getByText(catalogService.name)).toBeOnTheScreen();
    expect(categories).toHaveBeenCalledTimes(1);
    expect(services).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(remove).toHaveBeenCalled();
    jest.restoreAllMocks();
  });
});
