import type { CapacitorConfig } from '@capacitor/cli';

// App Android: embrulha a build web (pasta dist) num WebView. O widget virá numa etapa seguinte.
const config: CapacitorConfig = {
  appId: 'dev.lucsky.tarefas',
  appName: 'Tarefas',
  webDir: 'dist',
  android: { backgroundColor: '#f6f7f9' },
};

export default config;
