import type { ExpoConfig } from 'expo/config';
const config: ExpoConfig = {
  name: 'Household Shopping (development)',
  slug: 'household-shopping-dev',
  version: '0.1.0',
  scheme: 'household-shopping-dev',
  android: { package: 'com.bazuzu77.shoppinglist.dev' },
  plugins: ['expo-router', 'expo-sqlite'],
};
export default config;
