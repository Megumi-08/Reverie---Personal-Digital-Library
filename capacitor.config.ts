export interface ReverieCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  android?: {
    allowMixedContent?: boolean;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
}

const config: ReverieCapacitorConfig = {
  appId: 'app.reverie.reader',
  appName: 'REVERIE',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
