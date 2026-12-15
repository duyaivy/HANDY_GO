/* eslint-disable perfectionist/sort-imports -- Register TypeScript and load .env before evaluating build modules. */
import type { ConfigContext, ExpoConfig } from '@expo/config';
import 'tsx/cjs';
import 'dotenv/config';
import Env from './env';
import { resolveGoogleServicesFile } from './scripts/firebase-config';

const EXPO_ACCOUNT_OWNER = 'duyaivy';
const EAS_PROJECT_ID = '08480d28-1600-42e7-b028-2ab52c29a569';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: Env.EXPO_PUBLIC_NAME,
  description: `${Env.EXPO_PUBLIC_NAME} Mobile App`,
  owner: EXPO_ACCOUNT_OWNER,
  scheme: Env.EXPO_PUBLIC_SCHEME,
  slug: 'handygo',
  version: Env.EXPO_PUBLIC_VERSION.toString(),
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  updates: {
    url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
    fallbackToCacheTimeout: 0,
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  assetBundlePatterns: ['**/*'],
  ios: {
    supportsTablet: true,
    bundleIdentifier: Env.EXPO_PUBLIC_BUNDLE_ID,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  experiments: {
    typedRoutes: true,
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#FFFFFF',
    },
    package: Env.EXPO_PUBLIC_PACKAGE,
    googleServicesFile: resolveGoogleServicesFile({
      projectRoot: __dirname,
      androidPackage: Env.EXPO_PUBLIC_PACKAGE,
      base64: process.env.GOOGLE_SERVICES_JSON_BASE64,
      filePath: process.env.GOOGLE_SERVICES_JSON,
    }),
  },
  web: {
    favicon: './assets/favicon.png',
    bundler: 'metro',
  },
  plugins: [
    ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    ['expo-secure-store', { configureAndroidBackup: false }],
    './scripts/with-booking-draft-backup.cjs',
    'react-native-compressor',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#FFFFFF',
        image: './assets/splash-icon.png',
        imageWidth: 150,
      },
    ],
    [
      'expo-font',
      {
        ios: {
          fonts: [
            'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf',
            'node_modules/@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf',
            'node_modules/@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf',
            'node_modules/@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf',
          ],
        },
        android: {
          fonts: [
            {
              fontFamily: 'Inter',
              fontDefinitions: [
                {
                  path: 'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf',
                  weight: 400,
                },
                {
                  path: 'node_modules/@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf',
                  weight: 500,
                },
                {
                  path: 'node_modules/@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf',
                  weight: 600,
                },
                {
                  path: 'node_modules/@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf',
                  weight: 700,
                },
              ],
            },
          ],
        },
      },
    ],
    'expo-localization',
    [
      'expo-camera',
      {
        cameraPermission: 'Cho phép HANDY GO sử dụng camera để chụp CCCD xác minh.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Cho phép HANDY GO truy cập thư viện ảnh để tải ảnh hiện trường.',
      },
    ],
    ['expo-notifications', { defaultChannel: 'default' }],
    'expo-router',
    ['react-native-edge-to-edge'],
    [
      '@rnmapbox/maps',
      {
        RNMapboxMapsDownloadToken:
          process.env.MAPBOX_DOWNLOADS_TOKEN || Env.MAPBOX_DOWNLOADS_TOKEN || '',
      },
    ],
  ],
  extra: {
    eas: {
      projectId: EAS_PROJECT_ID,
    },
  },
});
