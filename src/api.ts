import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import type {
  Settings,
  Snapshot,
  SiteConfig,
  PathStatus,
  ServiceId,
  PhpExtensions,
  EnvironmentFolder,
  EnvironmentMove,
  EnvironmentMoveProgress,
  CloseBehavior,
  CloseAction,
  ConfigurationReset,
} from './types';
import { serviceIds } from './types';
import { defaultPorts } from './serviceRegistry';
import catalog from '../src-tauri/catalog/packages.json';

export const native = isTauri();
export const packages = catalog.packages;
export function emptySnapshot(): Snapshot {
  return {
    root: '',
    systemLocale: navigator.language,
    hostsSynced: true,
    busyService: null,
    certificate: { available: false, trusted: false, fingerprint: null },
    services: serviceIds.map((id) => ({
      id,
      status: 'notInstalled',
      version: null,
      pid: null,
      uptime: 0,
      message: null,
    })),
    settings: {
      schemaVersion: 1,
      language: 'auto',
      theme: 'system',
      closeBehavior: 'ask',
      sites: [],
      notepadpp: { registrationId: null, fileAssociations: false },
      services: Object.fromEntries(
        serviceIds.map((id) => [
          id,
          {
            activeVersion: null,
            installations: [],
            ports: defaultPorts[id],
            autoStart: false,
            addToPath: false,
          },
        ]),
      ) as unknown as Settings['services'],
    },
  };
}
export async function call<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!native) throw new Error('DESKTOP_REQUIRED');
  return invoke<T>(command, args);
}
export const getSnapshot = () =>
  native ? call<Snapshot>('get_snapshot') : Promise.resolve(emptySnapshot());

export const desktopApi = {
  configureTray: (labels: { open: string; exit: string }) => call('configure_tray', { labels }),
  pendingClose: () => call<boolean>('get_close_request'),
  resolveClose: (action: CloseAction | null, remember: boolean) =>
    call('resolve_close_request', { action, remember }),
  saveCloseBehavior: (behavior: CloseBehavior) => call('save_close_behavior', { behavior }),
};

export const siteConfigApi = {
  read: (id: string) => call<SiteConfig>('read_site_config', { id }),
  preview: (id: string, content: string | null) =>
    call<SiteConfig>('preview_site_config', { id, content }),
  save: (id: string, content: string | null) => call('save_site_config', { id, content }),
};

export const hostsApi = {
  apply: () => call<void>('apply_hosts'),
  openEditor: () => call<void>('open_hosts_editor'),
};

export const userPathApi = {
  status: (id: ServiceId) => call<PathStatus>('get_path_status', { id }),
  set: (id: ServiceId, enabled: boolean) => call('set_user_path', { id, enabled }),
  install: (id: ServiceId, version: string, addToPath: boolean) =>
    call('install_package', { id, version, addToPath }),
};
export const notepadppApi = {
  open: () => call('open_notepadpp'),
  configure: (enabled: boolean) => call('configure_notepadpp', { enabled }),
  defaults: () => call('open_notepadpp_defaults'),
};
export const logsApi = {
  read: (id: ServiceId) => call<string>('read_logs', { id }),
  clear: (id: ServiceId | null) => call<number>('clear_logs', { id }),
};
export const phpExtensionsApi = {
  list: () => call<PhpExtensions>('get_php_extensions'),
  set: (version: string, extension: string, enabled: boolean) =>
    call<PhpExtensions>('set_php_extension', { version, extension, enabled }),
  cancel: () => call('cancel_install', { id: 'php' }),
};

export const environmentApi = {
  choose: () => call<EnvironmentFolder | null>('choose_environment_folder'),
  move: async (token: string, report: (progress: EnvironmentMoveProgress) => void) => {
    const onProgress = new Channel<EnvironmentMoveProgress>(report);
    try {
      return await call<EnvironmentMove>('move_environment', { token, onProgress });
    } finally {
      onProgress.onmessage = () => {};
    }
  },
  cleanup: () => call<EnvironmentMove>('cleanup_environment'),
};

export const configurationApi = {
  reset: () => call<ConfigurationReset>('reset_configuration'),
};
