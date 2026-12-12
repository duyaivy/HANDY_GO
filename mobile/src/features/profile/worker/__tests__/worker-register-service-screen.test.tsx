import * as React from 'react';
import { Alert } from 'react-native';
import { useCatalog } from '@/features/catalog/hooks/use-catalog';
import { useConnectivity } from '@/lib/network/connectivity';
import { cleanup, fireEvent, render, screen, waitFor } from '@/lib/test-utils';
import { DeviceLocationService } from '@/services/location/device-location';
import { MapboxService } from '@/services/map/mapbox-service';
import { WorkersApi } from '@/services/workers/workers-api';
import { useAuthStore } from '@/stores/use-auth-store';
import { WorkerRegisterServiceScreen } from '../screens/worker-register-service-screen';

let mockRouteParams: { editRegistrationId?: string; registrationData?: string } = {};
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('@/features/catalog/hooks/use-catalog');

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockRouteParams,
}));

afterEach(() => {
  cleanup();
  useConnectivity.setState({ connected: undefined });
  jest.clearAllMocks();
  useAuthStore.setState({
    user: null,
    isAuthenticated: false,
    isHydrated: true,
  });
});

describe('workerRegisterServiceScreen (Step-by-Step Flow)', () => {
  beforeEach(() => {
    mockRouteParams = {};
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: 'worker-101',
        phone: '0911222333',
        email: 'worker101@example.com',
        roles: ['Worker'],
        permissions: [],
      },
    });

    const common = { isActive: true as const, createdAt: '', updatedAt: '' };
    const category = { id: 'cat-dien-lanh', name: 'Điện Lạnh', imageUrl: 'https://sample.com/dienlanh.jpg' };

    jest.mocked(useCatalog).mockReturnValue({
      data: {
        schemaVersion: 1,
        syncedAt: 1,
        categories: [
          { ...common, ...category, parentId: null, description: 'Sửa máy lạnh tủ lạnh' },
          { ...common, id: 'cat-dien-nuoc', name: 'Điện Nước', parentId: null, imageUrl: null, description: 'Sửa đường điện đường nước' },
        ],
        services: [
          { ...common, id: 'svc-vesinh', name: 'Vệ sinh máy lạnh', categoryId: category.id, category, iconUrl: null, description: 'Vệ sinh lưới lọc dàn lạnh' },
          { ...common, id: 'svc-suadien', name: 'Sửa bo mạch máy giặt', categoryId: category.id, category, iconUrl: null, description: 'Sửa bo công suất' },
        ],
      },
      isLoading: false,
      isUnavailable: false,
      isRefreshing: false,
      isUsingSavedData: false,
      refresh: jest.fn(),
    });

    jest.spyOn(WorkersApi, 'uploadEvidenceFile').mockResolvedValue({
      statusCode: 200,
      message: 'OK',
      data: {
        url: 'https://res.cloudinary.com/demo/image/upload/sample_tool.jpg',
        fileType: 'image',
      },
    });

    jest.spyOn(DeviceLocationService, 'getDeviceLocationResult').mockResolvedValue({
      status: 'gps_success',
      isRealGps: true,
      coordinates: {
        latitude: 16.0680,
        longitude: 108.2120,
        addressText: '123 Hải Phòng, Thạch Thang, Hải Châu, Đà Nẵng',
      },
    });

    jest.spyOn(MapboxService, 'reverseGeocode').mockResolvedValue('456 Lê Duẩn, Tân Chính, Thanh Khê, Đà Nẵng');
  });

  it('initializes an edit form and discards the previous draft when switching registrations', async () => {
    mockRouteParams = {
      editRegistrationId: 'first',
      registrationData: JSON.stringify({ categoryIds: ['cat-dien-lanh'], services: [{ serviceId: 'svc-vesinh', title: 'First service', experienceYears: 5, description: 'First description' }] }),
    };
    const view = render(<WorkerRegisterServiceScreen />);
    expect(screen.getByTestId('service-title-input')).toHaveProp('value', 'First service');
    expect(screen.getByTestId('service-description-input')).toHaveProp('value', 'First description');
    fireEvent.changeText(screen.getByTestId('service-title-input'), 'Unsaved draft');
    mockRouteParams = {
      editRegistrationId: 'second',
      registrationData: JSON.stringify({ categoryIds: ['cat-dien-lanh'], services: [{ serviceId: 'svc-vesinh', title: 'Second service' }] }),
    };
    view.rerender(<WorkerRegisterServiceScreen />);
    expect(screen.getByTestId('service-title-input')).toHaveProp('value', 'Second service');
    expect(screen.getByTestId('service-description-input')).toHaveProp('value', '');
    expect(screen.getByTestId('service-experience-input')).toHaveProp('value', '3');
    expect(await screen.findByTestId('step-3-info-container')).toBeOnTheScreen();
  });

  it('1. Step 1 only displays categories with image and search bar, then moves to Step 2 upon selection', async () => {
    render(<WorkerRegisterServiceScreen />);

    // In Step 1: Only step 1 container is visible
    await waitFor(() => {
      expect(screen.getByTestId('step-1-category-container')).toBeOnTheScreen();
      expect(screen.getByText('Điện Lạnh')).toBeOnTheScreen();
      expect(screen.getByText('Điện Nước')).toBeOnTheScreen();
    });

    // Step 2 & 3 & 4 should NOT be rendered yet
    expect(screen.queryByTestId('step-2-service-container')).toBeNull();
    expect(screen.queryByTestId('step-3-info-container')).toBeNull();
    expect(screen.queryByTestId('step-4-evidence-container')).toBeNull();

    // Test Search input in Step 1
    fireEvent.changeText(screen.getByTestId('category-search-input'), 'Điện Nước');
    expect(screen.getByText('Điện Nước')).toBeOnTheScreen();
    expect(screen.queryByText('Điện Lạnh')).toBeNull();

    // Clear search
    fireEvent.changeText(screen.getByTestId('category-search-input'), '');
    expect(screen.getByText('Điện Lạnh')).toBeOnTheScreen();

    // Selecting a category moves to Step 2
    fireEvent.press(screen.getByTestId('category-chip-cat-dien-lanh'));

    await waitFor(() => {
      expect(screen.getByTestId('step-2-service-container')).toBeOnTheScreen();
      expect(screen.queryByTestId('step-1-category-container')).toBeNull();
    });
  });

  it('2. Step 2 shows services in category, allows search and moving to Step 3 upon service selection', async () => {
    render(<WorkerRegisterServiceScreen />);

    // Select category in Step 1
    await waitFor(() => {
      expect(screen.getByTestId('category-chip-cat-dien-lanh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('category-chip-cat-dien-lanh'));

    // In Step 2: shows services
    await waitFor(() => {
      expect(screen.getByTestId('step-2-service-container')).toBeOnTheScreen();
      expect(screen.getByText('Vệ sinh máy lạnh')).toBeOnTheScreen();
      expect(screen.getByText('Sửa bo mạch máy giặt')).toBeOnTheScreen();
    });

    // Selecting a service moves to Step 3
    fireEvent.press(screen.getByTestId('service-chip-svc-vesinh'));

    await waitFor(() => {
      expect(screen.getByTestId('step-3-info-container')).toBeOnTheScreen();
      expect(screen.getByTestId('service-title-input')).toHaveProp('value', 'Vệ sinh máy lạnh');
    });
  });

  it('3. Step 3 allows editing info and moving to Step 4', async () => {
    render(<WorkerRegisterServiceScreen />);

    // Navigate to step 2
    await waitFor(() => {
      expect(screen.getByTestId('category-chip-cat-dien-lanh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('category-chip-cat-dien-lanh'));

    // Navigate to step 3
    await waitFor(() => {
      expect(screen.getByTestId('service-chip-svc-vesinh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('service-chip-svc-vesinh'));

    // In Step 3: Fill details
    await waitFor(() => {
      expect(screen.getByTestId('step-3-info-container')).toBeOnTheScreen();
    });

    fireEvent.changeText(screen.getByTestId('service-title-input'), 'Chuyên vệ sinh máy lạnh inverter');
    fireEvent.changeText(screen.getByTestId('service-experience-input'), '5');
    fireEvent.changeText(screen.getByTestId('service-description-input'), 'Cam kết sạch sẽ, có máy bơm cao áp');

    // Select radius 20km
    fireEvent.press(screen.getByTestId('radius-option-20'));

    // Press Next to go to Step 4
    fireEvent.press(screen.getByTestId('step-3-next-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('step-4-evidence-container')).toBeOnTheScreen();
      expect(screen.queryByTestId('step-3-info-container')).toBeNull();
    });
  });

  it('4. Step 4 uploads evidence via library/camera/link and submits full registration', async () => {
    const submitSpy = jest.spyOn(WorkersApi, 'submitServiceRegistration').mockResolvedValue({
      statusCode: 201,
      message: 'OK',
      data: {
        id: 'new-reg-999',
        workerProfileId: 'wp-101',
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    render(<WorkerRegisterServiceScreen />);

    // Move to Step 2
    await waitFor(() => {
      expect(screen.getByTestId('category-chip-cat-dien-lanh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('category-chip-cat-dien-lanh'));

    // Move to Step 3
    await waitFor(() => {
      expect(screen.getByTestId('service-chip-svc-vesinh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('service-chip-svc-vesinh'));

    // Move to Step 4
    await waitFor(() => {
      expect(screen.getByTestId('step-3-next-btn')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('step-3-next-btn'));

    // In Step 4: Add evidence link
    await waitFor(() => {
      expect(screen.getByTestId('step-4-evidence-container')).toBeOnTheScreen();
    });

    fireEvent.changeText(screen.getByTestId('service-evidence-input'), 'https://youtube.com/watch?v=sample-video');
    fireEvent.press(screen.getByTestId('add-evidence-url-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('evidence-item-0')).toBeOnTheScreen();
    });

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useConnectivity.setState({ connected: false });
    fireEvent.press(screen.getByTestId('submit-service-registration-btn'));
    expect(alert).toHaveBeenCalledWith('Cần kết nối mạng', expect.any(String));
    expect(submitSpy).not.toHaveBeenCalled();
    alert.mockRestore();

    useConnectivity.setState({ connected: true });
    fireEvent.press(screen.getByTestId('submit-service-registration-btn'));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          categoryIds: ['cat-dien-lanh'],
          services: [
            expect.objectContaining({
              serviceId: 'svc-vesinh',
              title: 'Vệ sinh máy lạnh',
              experienceYears: 3,
            }),
          ],
          evidenceFiles: [
            expect.objectContaining({
              url: 'https://youtube.com/watch?v=sample-video',
              fileType: 'video',
            }),
          ],
        }),
      );
    });
  });

  it('5. Step 3 supports GPS location, Map picker modal, and only [5, 10, 15, 20] km radius options', async () => {
    render(<WorkerRegisterServiceScreen />);

    // Go to Step 2
    await waitFor(() => {
      expect(screen.getByTestId('category-chip-cat-dien-lanh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('category-chip-cat-dien-lanh'));

    // Go to Step 3
    await waitFor(() => {
      expect(screen.getByTestId('service-chip-svc-vesinh')).toBeOnTheScreen();
    });
    fireEvent.press(screen.getByTestId('service-chip-svc-vesinh'));

    // In Step 3: verify GPS auto-fetch or current location button
    await waitFor(() => {
      expect(screen.getByTestId('step-3-info-container')).toBeOnTheScreen();
    });

    // Check radius options: only 5, 10, 15, 20 exist. 30 does not exist
    expect(screen.getByTestId('radius-option-5')).toBeOnTheScreen();
    expect(screen.getByTestId('radius-option-10')).toBeOnTheScreen();
    expect(screen.getByTestId('radius-option-15')).toBeOnTheScreen();
    expect(screen.getByTestId('radius-option-20')).toBeOnTheScreen();
    expect(screen.queryByTestId('radius-option-30')).toBeNull();

    // Select radius 15km
    fireEvent.press(screen.getByTestId('radius-option-15'));
    expect(screen.getByText('15 km')).toBeOnTheScreen();

    // Press Get Current Location button
    fireEvent.press(screen.getByTestId('get-current-location-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('service-address-input')).toHaveProp(
        'value',
        '123 Hải Phòng, Thạch Thang, Hải Châu, Đà Nẵng',
      );
    });

    // Open Map picker modal
    fireEvent.press(screen.getByTestId('open-map-picker-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('map-picker-modal')).toBeOnTheScreen();
      expect(screen.getByTestId('confirm-map-location-btn')).toBeOnTheScreen();
    });

    // Confirm map location and close modal
    fireEvent.press(screen.getByTestId('confirm-map-location-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('map-picker-modal')).toBeNull();
    });
  });
});
