import { expect, test, type Page } from '@playwright/test';
import { serviceIds, type EnvironmentMoveProgress, type FileFailure } from '../src/types';
import { defaultPorts, services } from '../src/serviceRegistry';
import catalog from '../src-tauri/catalog/packages.json' with { type: 'json' };
import { dictionaries } from '../src/i18n';

async function navigate(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Environment', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.locator('nav').getByRole('button', { name, exact: true }).click();
  const headings: Record<string, string> = {
    Services: 'Your services',
    'Domains & HTTPS': 'Domains & HTTPS',
    Logs: 'Logs',
    Settings: 'Make it feel like home.',
  };
  await expect(page.locator('main h1')).toHaveText(headings[name]);
}

async function mockNative(page: Page) {
  await page.addInitScript(
    ({ ids, ports, definitions }) => {
      let rules: string | null = null;
      const extensionStates = new Map<string, Set<string>>();
      const extensionCalls: Record<string, unknown>[] = [];
      const environmentCalls: { command: string; args: Record<string, unknown> }[] = [];
      const callbacks = new Map<number, (value: unknown) => void>();
      const listeners = new Map<string, number>();
      const desktopCalls: { command: string; args: Record<string, unknown> }[] = [];
      const resetCalls: string[] = [];
      const clearLogCalls: (string | null)[] = [];
      const logContents = new Map<string, string>();
      let closePending = false;
      let callbackId = 0;
      const defaults =
        'index index.php index.html;\nclient_max_body_size 64m;\nlocation / { try_files $uri $uri/ /index.php?$query_string; }\n';
      const siteConfig = (content: string | null) => ({
        content: content ?? defaults,
        generated: `server {\n    listen 127.0.0.1:8081;\n    server_name my-site.test;\n    root C:/Projects/example/public;\n    location ~ \\.php$ { fastcgi_pass 127.0.0.1:9000; }\n${content ?? defaults}\n}`,
        path: 'C:\\Larager\\config\\sites\\test-domain\\nginx.conf',
        customized: content !== null,
      });
      const state = {
        root: 'C:\\Users\\developer\\AppData\\Local\\dev.openlarager.desktop',
        systemLocale: 'en-US',
        hostsSynced: true,
        busyService: null,
        environmentMove: {
          cleanupSource: null as string | null,
          cleanupError: null as string | null,
          cleanupIssue: null as FileFailure | null,
        },
        certificate: { available: false, trusted: false, fingerprint: null },
        settings: {
          schemaVersion: 1,
          language: 'en',
          theme: 'light',
          closeBehavior: 'ask',
          sites: [] as Record<string, unknown>[],
          notepadpp: { registrationId: null as string | null, fileAssociations: false },
          services: Object.fromEntries(
            ids.map((id) => [
              id,
              {
                activeVersion: null as string | null,
                installations: [] as { version: string; installedAt: number; sha256: string }[],
                ports: ports[id],
                autoStart: false,
                addToPath: false,
              },
            ]),
          ),
        },
        services: ids.map((id) => ({
          id,
          status: 'notInstalled',
          version: null as string | null,
          pid: null as number | null,
          uptime: 0,
          message: null,
        })),
      };
      Object.assign(window, {
        __resetCalls: resetCalls,
        __clearLogCalls: clearLogCalls,
        __failLogClear: false,
        __failConfigurationReset: false,
        __holdConfigurationReset: false,
        __desktopCalls: desktopCalls,
        __failCloseAction: false,
        __failTray: false,
        __requestClose: () => {
          closePending = true;
          const callback = callbacks.get(listeners.get('app-close-requested')!);
          callback?.({ event: 'app-close-requested', id: 1, payload: null });
        },
        __extensionCalls: extensionCalls,
        __failExtensionInstall: false,
        __environmentCalls: environmentCalls,
        __cancelEnvironmentPicker: false,
        __failEnvironmentMove: false,
        __pendingEnvironmentCleanup: false,
        __environmentFileFailure: null,
        __cleanupFileFailure: null,
        __holdEnvironmentMove: false,
        isTauri: true,
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
        __TAURI_INTERNALS__: {
          transformCallback: (callback: (value: unknown) => void) => {
            callbacks.set(++callbackId, callback);
            return callbackId;
          },
          unregisterCallback: (id: number) => callbacks.delete(id),
          invoke: async (command: string, args: Record<string, unknown>) => {
            const id = args?.id as string;
            const service = state.settings.services[id];
            const status = state.services.find((s) => s.id === id);
            if (command === 'get_snapshot') {
              for (const status of state.services) {
                const definition = definitions[status.id];
                if (status.version && !definition.daemon) {
                  status.status = definition.dependencies.some(
                    (dependency) => !state.settings.services[dependency].activeVersion,
                  )
                    ? 'dependencyMissing'
                    : 'ready';
                }
              }
              return structuredClone(state);
            }
            if (command === 'plugin:event|listen') {
              listeners.set(String(args.event), Number(args.handler));
              return Number(args.handler);
            }
            if (command.startsWith('plugin:event|')) return 1;
            if (command === 'reset_configuration') {
              resetCalls.push(command);
              if (Reflect.get(window, '__holdConfigurationReset')) {
                await new Promise<void>((resolve) =>
                  Reflect.set(window, '__continueConfigurationReset', resolve),
                );
              }
              if (Reflect.get(window, '__failConfigurationReset'))
                throw new Error(
                  'A configuration file is locked. Close the external editor and try again.',
                );
              state.settings.language = 'auto';
              state.settings.theme = 'system';
              state.settings.closeBehavior = 'ask';
              state.settings.sites = [];
              state.settings.notepadpp.fileAssociations = false;
              rules = null;
              for (const id of ids) {
                const service = state.settings.services[id];
                service.ports = [...ports[id]];
                service.autoStart = false;
                service.addToPath = false;
                const status = state.services.find((service) => service.id === id)!;
                status.status = status.version
                  ? definitions[id].daemon
                    ? 'stopped'
                    : 'ready'
                  : 'notInstalled';
                status.pid = null;
                status.uptime = 0;
              }
              return {
                backupPath: `${state.root}\\backups\\configuration-reset-test`,
                removedFiles: 5,
              };
            }
            if (command === 'configure_tray') {
              desktopCalls.push({ command, args });
              if (Reflect.get(window, '__failTray')) throw new Error('Tray creation failed');
              return;
            }
            if (command === 'get_close_request')
              return closePending || Boolean(Reflect.get(window, '__initialClosePending'));
            if (command === 'save_close_behavior') {
              desktopCalls.push({ command, args });
              state.settings.closeBehavior = String(args.behavior);
              return;
            }
            if (command === 'resolve_close_request') {
              desktopCalls.push({ command, args });
              if (Reflect.get(window, '__failCloseAction')) throw new Error('Settings save failed');
              if (args.remember && args.action) state.settings.closeBehavior = String(args.action);
              closePending = false;
              return;
            }
            if (command === 'choose_environment_folder') {
              environmentCalls.push({ command, args });
              return Reflect.get(window, '__cancelEnvironmentPicker')
                ? null
                : {
                    path: 'D:\\Larager novo',
                    token: 'native-folder-token',
                  };
            }
            if (command === 'move_environment') {
              environmentCalls.push({ command, args: { token: args.token } });
              const channel = args.onProgress as { id: number };
              const send = callbacks.get(channel.id)!;
              let index = 0;
              Reflect.set(window, '__emitEnvironmentProgress', (message: EnvironmentMoveProgress) =>
                send({ message, index: index++ }),
              );
              try {
                if (Reflect.get(window, '__holdEnvironmentMove')) {
                  await new Promise<void>((resolve) =>
                    Reflect.set(window, '__continueEnvironmentMove', resolve),
                  );
                }
                if (Reflect.get(window, '__environmentFileFailure'))
                  throw structuredClone(Reflect.get(window, '__environmentFileFailure'));
                if (Reflect.get(window, '__failEnvironmentMove'))
                  throw new Error('Copy failed. Original environment preserved.');
                const source = state.root;
                state.root = 'D:\\Larager novo';
                state.environmentMove = {
                  cleanupSource: Reflect.get(window, '__pendingEnvironmentCleanup') ? source : null,
                  cleanupError: null,
                  cleanupIssue: Reflect.get(window, '__cleanupFileFailure') ?? null,
                };
                return structuredClone(state.environmentMove);
              } finally {
                send({ end: true, index });
              }
            }
            if (command === 'cleanup_environment') {
              environmentCalls.push({ command, args });
              state.environmentMove = {
                cleanupSource: null,
                cleanupError: null,
                cleanupIssue: null,
              };
              return structuredClone(state.environmentMove);
            }
            if (command === 'get_php_extensions' || command === 'set_php_extension') {
              const version = state.settings.services.php.activeVersion;
              const enabled = extensionStates.get(version ?? '') ?? new Set(['json']);
              extensionStates.set(version ?? '', enabled);
              if (command === 'set_php_extension') {
                extensionCalls.push(structuredClone(args));
                if (Reflect.get(window, '__failExtensionInstall'))
                  throw new Error(
                    'PHP extension validation failed. Previous configuration preserved.',
                  );
                if (args.version !== version) throw new Error('The active PHP version changed.');
                if (args.enabled) enabled.add(String(args.extension));
                else enabled.delete(String(args.extension));
              }
              return {
                phpVersion: version,
                runtime: {
                  version,
                  branch: version?.split('.').slice(0, 2).join('.'),
                  architecture: 'x64',
                  threadSafe: false,
                  compiler: 'vs17',
                  build: 'API20250925,NTS,VS17',
                  debug: false,
                },
                diagnostics: '',
                extensions: [
                  {
                    id: 'intl',
                    source: 'bundled',
                    loaded: enabled.has('intl'),
                    builtin: false,
                    compatible: true,
                    version: null,
                    dependencies: [],
                  },
                  {
                    id: 'redis',
                    source: 'pecl',
                    loaded: enabled.has('redis'),
                    builtin: false,
                    compatible: true,
                    version: '6.3.0',
                    dependencies: [],
                  },
                  {
                    id: 'apcu',
                    source: 'pecl',
                    loaded: false,
                    builtin: false,
                    compatible: false,
                    version: null,
                    dependencies: [],
                  },
                  {
                    id: 'json',
                    source: 'builtin',
                    loaded: true,
                    builtin: true,
                    compatible: true,
                    version: version,
                    dependencies: [],
                  },
                ],
              };
            }
            if (command === 'install_package' && status) {
              desktopCalls.push({ command, args });
              const version = String(args.version);
              service.installations.push({
                version,
                installedAt: Date.now(),
                sha256: 'a'.repeat(64),
              });
              if (!service.activeVersion) {
                service.activeVersion = version;
                status.version = version;
                status.status = definitions[id as keyof typeof definitions].daemon
                  ? 'stopped'
                  : 'ready';
              }
              if (args.addToPath) service.addToPath = true;
            } else if (command === 'configure_notepadpp') {
              desktopCalls.push({ command, args });
              state.settings.notepadpp.fileAssociations = Boolean(args.enabled);
            } else if (command === 'open_notepadpp' || command === 'open_notepadpp_defaults') {
              desktopCalls.push({ command, args });
              if (
                command === 'open_notepadpp_defaults' &&
                Reflect.get(window, '__failEditorDefaults')
              )
                throw new Error('Windows default-app settings could not be opened');
            } else if (command === 'service_action' && status) {
              if (!definitions[id as keyof typeof definitions].daemon)
                throw new Error('Terminal tools have no managed process');
              status.status = args.action === 'stop' ? 'stopped' : 'running';
              status.pid = status.status === 'running' ? 1234 : null;
            } else if (command === 'save_service') {
              service.activeVersion = args.version as string;
              service.ports = args.ports as number[];
              service.autoStart = Boolean(args.autoStart);
              if (status) status.version = service.activeVersion;
            } else if (command === 'get_path_status') {
              const directory = service.activeVersion
                ? id === 'php' || id === 'python'
                  ? `C:\\Larager\\config\\cli\\${id}`
                  : `C:\\Larager\\packages\\${id}\\${service.activeVersion}`
                : null;
              return {
                enabled: service.addToPath,
                present: service.addToPath,
                directory,
                version: service.activeVersion,
                command: id === 'php' || id === 'python' ? `${id}.cmd` : `${id}.exe`,
                firstMatch: service.addToPath
                  ? `${directory}\\${id}.${id === 'php' || id === 'python' ? 'cmd' : 'exe'}`
                  : null,
                shadowed: false,
                external: false,
                phpConfig:
                  id === 'php'
                    ? `C:\\Larager\\config\\php\\${service.activeVersion}\\php.ini`
                    : null,
              };
            } else if (command === 'set_user_path') {
              service.addToPath = Boolean(args.enabled);
            } else if (command === 'save_preferences') {
              state.settings.language = String(args.language);
              state.settings.theme = String(args.theme);
            } else if (command === 'read_config') return 'memory_limit=256M\ndisplay_errors=On\n';
            else if (command === 'read_logs') {
              const contents =
                logContents.get(id) ?? 'Service started successfully\nListening on 127.0.0.1\n';
              if (Reflect.get(window, '__holdLogRead')) {
                Reflect.set(window, '__holdLogRead', false);
                await new Promise<void>((resolve) =>
                  Reflect.set(window, '__continueLogRead', resolve),
                );
              }
              return contents;
            } else if (command === 'clear_logs') {
              clearLogCalls.push((args.id as string | null) ?? null);
              if (Reflect.get(window, '__failLogClear'))
                throw new Error('A log file is locked. Close the external viewer and try again.');
              for (const service of ids)
                if (!args.id || args.id === service) logContents.set(service, '');
              return 2;
            } else if (command === 'save_site') {
              const site = args.site as Record<string, unknown>;
              state.settings.sites = [{ ...site, id: 'test-domain' }];
              state.hostsSynced = false;
            } else if (command === 'read_site_config') return siteConfig(rules);
            else if (command === 'preview_site_config')
              return siteConfig(args.content as string | null);
            else if (command === 'save_site_config') {
              if (String(args.content).includes('invalid_value'))
                throw new Error('nginx: [emerg] invalid value');
              rules = args.content as string | null;
              state.settings.sites[0].nginxDirectives = rules;
            } else if (command === 'open_hosts_editor') desktopCalls.push({ command, args });
            else if (command === 'apply_hosts') {
              if (Reflect.get(window, '__denyHosts'))
                throw new Error('Administrator approval cancelled');
              state.hostsSynced = true;
            } else if (command === 'choose_folder') return 'C:\\Projects\\example\\public';
            else if (command === 'remove_site') {
              state.settings.sites = [];
              state.hostsSynced = false;
            } else if (command === 'remove_package' && status) {
              service.installations = service.installations.filter(
                (install) => install.version !== args.version,
              );
              if (service.activeVersion === args.version)
                service.activeVersion = service.installations[0]?.version ?? null;
              if (!service.activeVersion) service.addToPath = false;
              if (id === 'notepadpp' && !service.activeVersion)
                state.settings.notepadpp.fileAssociations = false;
              status.version = service.activeVersion;
              status.status = service.activeVersion
                ? definitions[id as keyof typeof definitions].daemon
                  ? 'stopped'
                  : 'ready'
                : 'notInstalled';
            }
            return null;
          },
        },
      });
    },
    { ids: [...serviceIds], ports: defaultPorts, definitions: services },
  );
}

test('configuration reset explains its scope, requires acknowledgement, and can be cancelled', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  const open = page
    .locator('.configuration-reset-panel')
    .getByRole('button', { name: 'Reset all settings', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Reset all settings?', exact: true });
  await expect(dialog).toContainText('Custom files in config/');
  await expect(dialog).toContainText('Registered domains and custom site rules are removed');
  await expect(dialog).toContainText('Installed packages and the currently active versions');
  await expect(dialog).toContainText('Projects, databases, logs and environment credentials');
  await expect(dialog).toContainText('Windows hosts file and Windows certificate trust');
  await expect(dialog).toContainText('Services will be stopped and stay stopped');
  await expect(dialog).toContainText('verified copy of settings.json and config/');
  const confirm = dialog.getByRole('button', { name: 'Reset all settings', exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => Reflect.get(window, '__resetCalls'))).toEqual([]);
});

test('configuration reset restores preferences and stops services while preserving installed packages', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  const version = catalog.packages.find((entry) => entry.service === 'php')!.version;
  await page.evaluate(async (version) => {
    const invoke = Reflect.get(window, '__TAURI_INTERNALS__').invoke;
    await invoke('install_package', { id: 'php', version, addToPath: true });
    await invoke('service_action', { id: 'php', action: 'start' });
    await invoke('save_preferences', { language: 'en', theme: 'dark' });
    await invoke('save_close_behavior', { behavior: 'exit' });
    await invoke('save_site', {
      site: { hostname: 'old.test', root: 'C:\\Projects\\kept', server: 'nginx' },
    });
  }, version);
  await navigate(page, 'Settings');
  const root = await page.locator('.storage-panel .workspace-path').textContent();
  await page
    .locator('.configuration-reset-panel')
    .getByRole('button', { name: 'Reset all settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Reset all settings?', exact: true });
  await dialog
    .getByText('I understand that custom settings and registered domains will be removed.', {
      exact: true,
    })
    .click();
  await dialog.getByRole('button', { name: 'Reset all settings', exact: true }).click();
  await expect(dialog).toBeHidden();
  const result = page.locator('.configuration-reset-result');
  await expect(result).toContainText('Settings restored. Services remain stopped.');
  await expect(result).toContainText('configuration-reset-test');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(
    page.getByRole('combobox', { name: 'When closing the window', exact: true }),
  ).toHaveText('Ask every time');
  await expect(page.locator('.storage-panel .workspace-path')).toHaveText(root!);
  const state = await page.evaluate(() =>
    Reflect.get(window, '__TAURI_INTERNALS__').invoke('get_snapshot'),
  );
  expect(state.settings.language).toBe('auto');
  expect(state.settings.sites).toEqual([]);
  expect(state.settings.services.php.activeVersion).toBe(version);
  expect(state.settings.services.php.installations).toHaveLength(1);
  expect(state.settings.services.php.addToPath).toBe(false);
  expect(state.services.find((service: { id: string }) => service.id === 'php').status).toBe(
    'stopped',
  );
  expect(await page.evaluate(() => Reflect.get(window, '__resetCalls'))).toEqual([
    'reset_configuration',
  ]);
  await result.screenshot({ path: test.info().outputPath('configuration-reset-success.png') });
});

test('configuration reset keeps confirmation open during work and supports retry after failure', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.evaluate(() => {
    Reflect.set(window, '__holdConfigurationReset', true);
    Reflect.set(window, '__failConfigurationReset', true);
  });
  await page
    .locator('.configuration-reset-panel')
    .getByRole('button', { name: 'Reset all settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Reset all settings?', exact: true });
  await dialog.getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await dialog.getByRole('button', { name: 'Reset all settings', exact: true }).click();
  await expect(
    dialog.getByRole('button', { name: 'Resetting settings…', exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.evaluate(() => Reflect.get(window, '__continueConfigurationReset')());
  await expect(dialog.getByRole('alert')).toContainText('A configuration file is locked');
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await expect(
    dialog.getByRole('button', { name: 'Reset all settings', exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => {
    Reflect.set(window, '__holdConfigurationReset', false);
    Reflect.set(window, '__failConfigurationReset', false);
  });
  await dialog.getByRole('button', { name: 'Reset all settings', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => Reflect.get(window, '__resetCalls'))).toHaveLength(2);
});

test('configuration reset scope and confirmation are translated in all five languages', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  for (const [locale, label] of [
    ['en', 'English'],
    ['pt-BR', 'Português (Brasil)'],
    ['es', 'Español'],
    ['zh-CN', '简体中文'],
    ['hi', 'हिन्दी'],
  ] as const) {
    await page.locator('.language-select').click();
    await page.getByRole('option', { name: label, exact: true }).click();
    const text = dictionaries[locale];
    await page
      .locator('.configuration-reset-panel')
      .getByRole('button', { name: text.resetConfiguration, exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: text.resetConfirmTitle, exact: true });
    await expect(dialog).toContainText(text.resetChangesFiles);
    await expect(dialog).toContainText(text.resetPreserveData);
    await expect(
      dialog.getByRole('button', { name: text.resetConfiguration, exact: true }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole('checkbox', { name: text.resetConfirmation, exact: true }),
    ).toBeVisible();
    if (locale === 'pt-BR')
      await dialog.screenshot({ path: test.info().outputPath('configuration-reset-pt.png') });
    await dialog.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  expect(await page.evaluate(() => Reflect.get(window, '__resetCalls'))).toEqual([]);
});

for (const action of ['tray', 'exit'] as const) {
  for (const remember of [false, true]) {
    test(`closing with ${action}, remember=${remember}, and changing the setting`, async ({
      page,
    }) => {
      await mockNative(page);
      await page.goto('/');
      await navigate(page, 'Settings');
      const preference = page.getByRole('combobox', {
        name: 'When closing the window',
        exact: true,
      });
      await expect(preference).toHaveText('Ask every time');
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, '__desktopCalls').length))
        .toBeGreaterThan(0);
      await page.evaluate(() => Reflect.get(window, '__requestClose')());
      const dialog = page.getByRole('dialog', { name: 'What would you like to do?', exact: true });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('checkbox', { name: 'Remember my choice', exact: true }),
      ).not.toBeChecked();
      if (remember) await dialog.getByText('Remember my choice', { exact: true }).click();
      await dialog
        .getByRole('button', {
          name: action === 'tray' ? 'Minimize to tray' : 'Exit application',
          exact: true,
        })
        .click();
      await expect(dialog).toBeHidden();
      const resolved = await page.evaluate(() =>
        Reflect.get(window, '__desktopCalls').filter(
          (call: { command: string }) => call.command === 'resolve_close_request',
        ),
      );
      expect(resolved).toEqual([{ command: 'resolve_close_request', args: { action, remember } }]);
      await expect(preference).toHaveText(
        remember ? (action === 'tray' ? 'Minimize to tray' : 'Exit application') : 'Ask every time',
      );
      await preference.click();
      await page.getByRole('option', { name: 'Exit application', exact: true }).click();
      await expect(preference).toHaveText('Exit application');
      await preference.click();
      await page.getByRole('option', { name: 'Minimize to tray', exact: true }).click();
      await expect(preference).toHaveText('Minimize to tray');
      await preference.click();
      await page.getByRole('option', { name: 'Ask every time', exact: true }).click();
      await expect(preference).toHaveText('Ask every time');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}

test('close prompt cancels safely, avoids duplicates and preserves failed choices for retry', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  const request = () => page.evaluate(() => Reflect.get(window, '__requestClose')());
  await request();
  const dialog = page.getByRole('dialog', { name: 'What would you like to do?', exact: true });
  await expect(dialog).toBeVisible();
  await request();
  await expect(dialog).toHaveCount(1);
  await dialog.getByText('Remember my choice', { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'When closing the window' })).toHaveText(
    'Ask every time',
  );
  await request();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await page.evaluate(() => Reflect.set(window, '__failCloseAction', true));
  await dialog.getByText('Remember my choice', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Minimize to tray', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Could not complete this action');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await page.evaluate(() => Reflect.set(window, '__failCloseAction', false));
  await dialog.screenshot({ path: test.info().outputPath('close-app-dialog.png') });
  await dialog.getByRole('button', { name: 'Minimize to tray', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('close during startup is recovered and an unavailable tray keeps the window accessible', async ({
  page,
}) => {
  await mockNative(page);
  await page.addInitScript(() => {
    Reflect.set(window, '__initialClosePending', true);
    Reflect.set(window, '__failTray', true);
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'What would you like to do?', exact: true });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Minimize to tray', exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByRole('status')).toContainText('The system tray is unavailable');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('close choices and tray labels follow the selected language', async ({ page }) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: 'Português (Brasil)', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ao fechar a janela', exact: true })).toHaveText(
    'Perguntar sempre',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Reflect.get(window, '__desktopCalls')
            .filter((call: { command: string }) => call.command === 'configure_tray')
            .at(-1)?.args,
      ),
    )
    .toEqual({ labels: { open: 'Abrir Open Larager', exit: 'Sair do aplicativo' } });
  await page.evaluate(() => Reflect.get(window, '__requestClose')());
  const dialog = page.getByRole('dialog', { name: 'O que você deseja fazer?', exact: true });
  await expect(
    dialog.getByRole('checkbox', { name: 'Lembrar minha escolha', exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Minimizar na bandeja', exact: true }),
  ).toBeEnabled();
  await dialog.screenshot({ path: test.info().outputPath('close-app-dialog-pt.png') });
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
});

test('clean start, responsive pages and complete locale switching', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'A little less setup. A lot more building.' }),
  ).toBeVisible();
  await expect(page.getByText('Not installed', { exact: true })).toHaveCount(serviceIds.length);
  for (const route of ['Services', 'Domains & HTTPS', 'Logs', 'Settings']) {
    await navigate(page, route);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  for (const [locale, label, heading] of [
    ['pt-BR', 'Português (Brasil)', 'Do seu jeito.'],
    ['es', 'Español', 'A tu manera.'],
    ['zh-CN', '简体中文', '打造顺手的环境。'],
    ['hi', 'हिन्दी', 'अपने तरीके से बनाएँ।'],
    ['en', 'English', 'Make it feel like home.'],
  ]) {
    await page.locator('.language-select').getByRole('combobox').click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(errors).toEqual([]);
});

test('PHP extensions select compatible builds, preserve errors and remain separate by version', async ({
  page,
}, testInfo) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  await drawer.getByRole('tab', { name: 'Extensions', exact: true }).click();
  await expect(drawer.getByText('Install PHP first', { exact: true })).toBeVisible();
  await drawer.getByRole('tab', { name: 'Overview', exact: true }).click();
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  const phps = catalog.packages.filter((pkg) => pkg.service === 'php');
  await drawer.getByRole('tab', { name: 'Extensions', exact: true }).click();
  await expect(drawer.getByText('Automatic compatibility', { exact: true })).toBeVisible();
  await expect(drawer.getByTestId('extension-apcu').getByRole('button')).toBeDisabled();
  await expect(drawer.getByTestId('extension-json').getByRole('button')).toHaveCount(0);
  await drawer
    .getByTestId('extension-intl')
    .getByRole('button', { name: 'Enable', exact: true })
    .click();
  await expect(
    drawer.getByTestId('extension-intl').getByText('Enabled', { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__failExtensionInstall', true));
  await drawer
    .getByTestId('extension-redis')
    .getByRole('button', { name: 'Install & enable', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('Previous configuration preserved.');
  await expect(
    drawer
      .getByTestId('extension-redis')
      .getByRole('button', { name: 'Install & enable', exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => Reflect.set(window, '__failExtensionInstall', false));
  await drawer
    .getByTestId('extension-redis')
    .getByRole('button', { name: 'Install & enable', exact: true })
    .click();
  await expect(
    drawer.getByTestId('extension-redis').getByRole('button', { name: 'Disable', exact: true }),
  ).toBeVisible();
  await drawer.getByRole('searchbox', { name: 'Search extensions' }).fill('redis');
  await expect(drawer.locator('.extension-row')).toHaveCount(1);
  await drawer.getByRole('searchbox', { name: 'Search extensions' }).fill('');
  await drawer.getByRole('combobox', { name: 'Filter extensions', exact: true }).click();
  await drawer.getByRole('option', { name: 'Enabled', exact: true }).click();
  await expect(drawer.locator('.extension-row')).toHaveCount(3);
  expect(await drawer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('php-extensions.png') });
  await drawer
    .getByTestId('extension-redis')
    .getByRole('button', { name: 'Disable', exact: true })
    .click();
  await expect(drawer.getByTestId('extension-redis')).toHaveCount(0);
  const calls = await page.evaluate(
    () => Reflect.get(window, '__extensionCalls') as Record<string, unknown>[],
  );
  expect(calls[0]).toEqual({ version: phps[0].version, extension: 'intl', enabled: true });
  expect(calls.at(-1)).toEqual({ version: phps[0].version, extension: 'redis', enabled: false });
  await drawer.getByRole('tab', { name: 'Overview', exact: true }).click();
  await drawer.getByRole('combobox', { name: 'Choose a version', exact: true }).click();
  await drawer.getByRole('option', { name: phps[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await drawer.getByRole('combobox', { name: 'Active version', exact: true }).click();
  await drawer.getByRole('option', { name: phps[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await drawer.getByRole('tab', { name: 'Extensions', exact: true }).click();
  await expect(
    drawer.getByTestId('extension-intl').getByRole('button', { name: 'Enable', exact: true }),
  ).toBeVisible();
});

test('log clearing is scoped, confirmed and refreshed even with live refresh off', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  for (const id of ['php', 'postgresql'] as const) {
    await page
      .getByTestId(`service-${id}`)
      .getByRole('button', { name: 'Install', exact: true })
      .click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
    await expect(drawer.getByText('Stopped', { exact: true })).toBeVisible();
    if (id === 'php') {
      await drawer.getByRole('button', { name: 'Start', exact: true }).click();
      await expect(drawer.getByText('Running', { exact: true })).toBeVisible();
    }
    await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  }
  await navigate(page, 'Logs');
  await expect(page.locator('.log-content')).toContainText('Service started successfully');
  await page.getByRole('checkbox', { name: 'Live refresh', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Clear logs', exact: true }).click();
  const phpDialog = page.getByRole('dialog', { name: 'Clear logs for PHP?', exact: true });
  await expect(phpDialog).toContainText('every version of PHP');
  await phpDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => Reflect.get(window, '__clearLogCalls'))).toEqual([]);
  // A pending refresh with old output must not repopulate logs after clearing.
  await page.evaluate(() => Reflect.set(window, '__holdLogRead', true));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => typeof Reflect.get(window, '__continueLogRead')))
    .toBe('function');
  await page.getByRole('button', { name: 'Clear logs', exact: true }).click();
  await phpDialog.getByRole('button', { name: 'Clear log contents', exact: true }).click();
  await expect(phpDialog).toBeHidden();
  await page.evaluate(() => Reflect.get(window, '__continueLogRead')());
  await expect(page.getByRole('heading', { name: 'No logs yet', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__clearLogCalls'))).toEqual(['php']);
  await page.getByRole('combobox', { name: 'Select a service', exact: true }).click();
  await page.getByRole('option', { name: 'PostgreSQL', exact: true }).click();
  await expect(page.locator('.log-content')).toContainText('Service started successfully');
  await page.getByRole('button', { name: 'Clear all logs', exact: true }).click();
  const all = page.getByRole('dialog', { name: 'Clear all logs', exact: true });
  await expect(all).toContainText('removed packages and site logs');
  await all.getByRole('button', { name: 'Clear log contents', exact: true }).click();
  await expect(all).toBeHidden();
  await expect(page.getByRole('heading', { name: 'No logs yet', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__clearLogCalls'))).toEqual(['php', null]);
  await navigate(page, 'Services');
  await expect(page.getByTestId('service-php').getByText('Running', { exact: true })).toBeVisible();
});

test('clear-all logs works without installed services and failures stay retryable', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Logs');
  await expect(
    page.getByRole('combobox', { name: 'Select a service', exact: true }),
  ).toBeDisabled();
  await page.evaluate(() => Reflect.set(window, '__failLogClear', true));
  await page.getByRole('button', { name: 'Clear all logs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear all logs', exact: true });
  await dialog.getByRole('button', { name: 'Clear log contents', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('A log file is locked');
  await page.evaluate(() => Reflect.set(window, '__failLogClear', false));
  await dialog.getByRole('button', { name: 'Clear log contents', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => Reflect.get(window, '__clearLogCalls'))).toEqual([null, null]);
});

test('version installation, service lifecycle and local Monaco editor', async ({
  page,
  baseURL,
}) => {
  await mockNative(page);
  const external: string[] = [];
  const editorAssets: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (req) => {
    if (/\/(?:assets\/(?:ConfigEditor|monaco)|src\/ConfigEditor)/.test(req.url()))
      editorAssets.push(req.url());
    if (
      !req.url().startsWith(baseURL!) &&
      !req.url().startsWith('blob:') &&
      !req.url().startsWith('data:')
    )
      external.push(req.url());
  });
  await page.goto('/');
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  await drawer.getByRole('button', { name: 'Download & install' }).click();
  await expect(drawer.getByText('Stopped', { exact: true })).toBeVisible();
  await drawer.getByLabel('Primary port', { exact: true }).fill('9099');
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await drawer.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(drawer.getByText('Running', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Restart', exact: true }).click();
  await drawer.getByRole('button', { name: 'Stop', exact: true }).click();
  expect(editorAssets).toEqual([]);
  await drawer.getByRole('tab', { name: 'Configuration', exact: true }).click();
  await expect(drawer.locator('.monaco-editor')).toBeVisible();
  expect(editorAssets.length).toBeGreaterThan(0);
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('service-php').getByText('9099', { exact: true })).toBeAttached();
  await navigate(page, 'Logs');
  const service = page.getByRole('combobox', { name: 'Select a service', exact: true });
  await expect(service).toHaveText('PHP');
  await service.click();
  await page.getByRole('option', { name: 'PHP', exact: true }).click();
  await expect(page.locator('.log-content')).toContainText('Service started successfully');
  const live = page.getByRole('checkbox', { name: 'Live refresh', exact: true });
  await expect(live).toBeChecked();
  await live.focus();
  await page.keyboard.press('Space');
  await expect(live).not.toBeChecked();
  await page.getByText('Live refresh', { exact: true }).click();
  await expect(live).toBeChecked();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

for (const optIn of [false, true]) {
  test(`Notepad++ portable installation keeps Windows integration optional (${optIn})`, async ({
    page,
  }) => {
    await mockNative(page);
    await page.goto('/');
    const row = page.getByTestId('service-notepadpp');
    await expect(row.getByText('Portable editor', { exact: true })).toBeAttached();
    await row.getByRole('button', { name: 'Install', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Notepad++ settings', exact: true });
    const option = drawer.getByRole('checkbox', {
      name: 'Choose Notepad++ as a default editor after installation',
      exact: true,
    });
    await expect(option).not.toBeChecked();
    await expect(drawer.getByText(/\.log, \.txt, \.cfg, \.conf and \.ini/)).toBeVisible();
    await expect(drawer.getByRole('checkbox', { name: /PATH/ })).toHaveCount(0);
    await expect(drawer.getByRole('spinbutton')).toHaveCount(0);
    await expect(drawer.getByRole('tab')).toHaveCount(1);
    if (optIn) {
      await option.focus();
      await page.keyboard.press('Space');
    }
    await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
    await expect(drawer.getByText('Ready', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
    const calls = () =>
      page.evaluate(() =>
        Reflect.get(window, '__desktopCalls').filter((call: { command: string }) =>
          ['install_package', 'configure_notepadpp', 'open_notepadpp_defaults'].includes(
            call.command,
          ),
        ),
      );
    await expect.poll(calls).toEqual([
      {
        command: 'install_package',
        args: {
          id: 'notepadpp',
          version: catalog.packages.find((pkg) => pkg.service === 'notepadpp')!.version,
          addToPath: false,
        },
      },
      ...(optIn
        ? [
            { command: 'configure_notepadpp', args: { enabled: true } },
            { command: 'open_notepadpp_defaults', args: {} },
          ]
        : []),
    ]);
    const registration = drawer.getByRole('checkbox', {
      name: 'Offer this portable Notepad++ in Windows Default apps',
      exact: true,
    });
    await expect(registration).toBeChecked({ checked: optIn });
    if (!optIn) {
      await registration.focus();
      await page.keyboard.press('Space');
    }
    await expect(registration).toBeChecked();
    await drawer.getByRole('button', { name: 'Open Notepad++', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          Reflect.get(window, '__desktopCalls').some(
            (call: { command: string }) => call.command === 'open_notepadpp',
          ),
        ),
      )
      .toBe(true);
    await registration.focus();
    await page.keyboard.press('Space');
    await expect(
      drawer.getByRole('button', { name: 'Choose extensions in Windows', exact: true }),
    ).toBeDisabled();
    await registration.focus();
    await page.keyboard.press('Space');
    await drawer
      .getByRole('button', {
        name: `Remove ${catalog.packages.find((pkg) => pkg.service === 'notepadpp')!.version}`,
        exact: true,
      })
      .click();
    const removal = page.getByRole('dialog', { name: 'Remove package', exact: true });
    await removal.getByRole('button', { name: 'Remove package', exact: true }).click();
    await expect(drawer.getByText('Not installed', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Open Notepad++', exact: true })).toHaveCount(
      0,
    );
    await expect(
      drawer.getByRole('checkbox', {
        name: 'Offer this portable Notepad++ in Windows Default apps',
        exact: true,
      }),
    ).toHaveCount(0);
  });
}

test('Notepad++ default-app settings failures can be retried after installation', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-notepadpp')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'Notepad++ settings', exact: true });
  await page.evaluate(() => Reflect.set(window, '__failEditorDefaults', true));
  await drawer
    .getByRole('checkbox', {
      name: 'Choose Notepad++ as a default editor after installation',
      exact: true,
    })
    .focus();
  await page.keyboard.press('Space');
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText(
    'Windows default-app settings could not be opened',
  );
  await expect(drawer.getByText('Ready', { exact: true })).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__failEditorDefaults', false));
  await drawer.getByRole('button', { name: 'Choose extensions in Windows', exact: true }).click();
  await expect(drawer.getByRole('alert')).toHaveCount(0);
});

test('Node.js bundles npm and uses tool controls while PATH follows its selected version', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-nodejs')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'Node.js / npm settings', exact: true });
  const nodes = catalog.packages.filter((pkg) => pkg.service === 'nodejs');
  await expect(
    drawer.getByText(`Included: npm ${nodes[0].bundledTools?.npm}`, { exact: true }),
  ).toBeVisible();
  await expect(drawer.getByRole('tab')).toHaveCount(1);
  await expect(drawer.getByRole('spinbutton')).toHaveCount(0);
  await expect(
    drawer.getByRole('checkbox', { name: 'Start when Open Larager opens', exact: true }),
  ).toHaveCount(0);
  await drawer
    .getByRole('checkbox', { name: 'Add the active version to my user PATH', exact: true })
    .focus();
  await page.keyboard.press('Space');
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(drawer.getByText('Ready', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
  const install = drawer.getByRole('combobox', { name: 'Choose a version', exact: true });
  await install.click();
  await drawer.getByRole('option', { name: nodes[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(
    drawer.getByText(`Active version for PATH: Node.js / npm ${nodes[0].version}`, { exact: true }),
  ).toBeVisible();
  await drawer.getByRole('combobox', { name: 'Active version', exact: true }).click();
  await drawer.getByRole('option', { name: nodes[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(
    drawer.getByText(`Active version for PATH: Node.js / npm ${nodes[1].version}`, { exact: true }),
  ).toBeVisible();
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page.getByTestId('service-nodejs').getByRole('button', { name: 'Manage', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start all', exact: true })).toBeDisabled();
  await navigate(page, 'Logs');
  await expect(
    page.getByRole('combobox', { name: 'Select a service', exact: true }),
  ).toBeDisabled();
});

test('Python provides versioned pip and venv with optional PATH and preserved removal controls', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-python')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'Python settings', exact: true });
  const versions = catalog.packages.filter((pkg) => pkg.service === 'python');
  await expect(drawer.getByText('python -m venv .venv', { exact: true })).toBeVisible();
  await expect(drawer.getByText(/python, python3, pip and pip3 follow/)).toBeVisible();
  await expect(drawer.getByRole('tab')).toHaveCount(1);
  await expect(drawer.getByRole('spinbutton')).toHaveCount(0);
  const register = drawer.getByRole('checkbox', {
    name: 'Add the active version to my user PATH',
    exact: true,
  });
  await expect(register).not.toBeChecked();
  await register.focus();
  await page.keyboard.press('Space');
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(drawer.getByText('Ready', { exact: true })).toBeVisible();
  await expect(drawer.locator('.path-section')).toContainText('C:\\Larager\\config\\cli\\python');
  await expect(drawer.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
  await expect(
    drawer.getByRole('checkbox', { name: 'Start when Open Larager opens', exact: true }),
  ).toHaveCount(0);
  await drawer.getByRole('combobox', { name: 'Choose a version', exact: true }).click();
  await drawer.getByRole('option', { name: versions[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(
    drawer.getByText(`Active version for PATH: Python ${versions[0].version}`, { exact: true }),
  ).toBeVisible();
  await drawer.getByRole('combobox', { name: 'Active version', exact: true }).click();
  await drawer.getByRole('option', { name: versions[1].version, exact: true }).click();
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(
    drawer.getByText(`Active version for PATH: Python ${versions[1].version}`, { exact: true }),
  ).toBeVisible();
  await drawer.getByRole('button', { name: `Remove ${versions[1].version}`, exact: true }).click();
  const removal = page.getByRole('dialog', { name: 'Remove package', exact: true });
  await expect(removal).toContainText(dictionaries.en.keepData);
  await removal.getByRole('button', { name: 'Remove package', exact: true }).click();
  await expect(
    drawer.getByText(`Active version for PATH: Python ${versions[0].version}`, { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await drawer.screenshot({ path: test.info().outputPath('python-service.png') });
});

test('Composer installation is independent and PATH requires the selected PHP', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-composer')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const composer = page.getByRole('dialog', { name: 'Composer settings', exact: true });
  await expect(
    composer.getByRole('checkbox', { name: 'Add the active version to my user PATH', exact: true }),
  ).toBeDisabled();
  await composer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(composer.getByText('Dependency required', { exact: true })).toBeVisible();
  await expect(
    composer.getByRole('checkbox', { name: 'Register active Composer in user PATH', exact: true }),
  ).toBeDisabled();
  await composer.getByRole('button', { name: 'Manage PHP', exact: true }).click();
  const php = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  await php.getByRole('button', { name: 'Download & install', exact: true }).click();
  await php.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByTestId('service-composer')
    .getByRole('button', { name: 'Manage', exact: true })
    .click();
  await expect(composer.getByText(/Composer uses the active PHP/)).toContainText(
    catalog.packages.find((pkg) => pkg.service === 'php')!.version,
  );
  await composer
    .getByRole('checkbox', { name: 'Register active Composer in user PATH', exact: true })
    .focus();
  await page.keyboard.press('Space');
  await expect(
    composer.getByRole('checkbox', { name: 'Register active Composer in user PATH', exact: true }),
  ).toBeChecked();
  await expect(composer.getByRole('tab')).toHaveCount(1);
  await expect(composer.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await composer.screenshot({ path: test.info().outputPath('composer-tool.png') });
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Manage PHP', exact: true })
    .click();
  const version = catalog.packages.find((pkg) => pkg.service === 'php')!.version;
  await php.getByRole('button', { name: `Remove ${version}`, exact: true }).click();
  const removal = page.getByRole('dialog', { name: 'Remove package', exact: true });
  await expect(removal.getByRole('alert')).toContainText(
    'Disable the user PATH registration for Composer',
  );
  await expect(removal.getByRole('button', { name: 'Remove package', exact: true })).toBeDisabled();
});

test('domain survives a cancelled automatic hosts update and supports manual retry', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Domains & HTTPS');
  const openHosts = page.getByRole('button', { name: 'Open hosts in editor', exact: true });
  await expect(page.getByRole('button', { name: 'Apply hosts', exact: true })).toBeDisabled();
  await openHosts.click();
  await expect(page.getByText('Hosts are in sync', { exact: true })).toBeVisible();
  await page.evaluate(() => Reflect.set(window, '__denyHosts', true));
  await page.getByRole('button', { name: 'Add domain', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add domain', exact: true });
  await dialog.getByLabel('Hostname', { exact: true }).fill('my-site.test');
  await expect(dialog.getByRole('radio', { name: 'Nginx + HTTPS', exact: true })).toBeChecked();
  await dialog.getByRole('button', { name: 'Browse', exact: true }).click();
  await expect(dialog.getByLabel('Project folder', { exact: true })).toHaveValue(
    'C:\\Projects\\example\\public',
  );
  await dialog.getByRole('button', { name: 'Save domain', exact: true }).click();
  await expect(page.locator('.domain-row')).toContainText('my-site.test');
  await expect(page.getByRole('alert')).toContainText('Domain saved.');
  await expect(page.getByRole('alert')).toContainText('Administrator approval cancelled');
  await expect(page.getByText('Hosts need to be applied', { exact: true })).toBeVisible();
  await openHosts.click();
  await expect(page.getByText('Hosts need to be applied', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      Reflect.get(window, '__desktopCalls').filter(
        (call: { command: string }) => call.command === 'open_hosts_editor',
      ),
    ),
  ).toEqual([
    { command: 'open_hosts_editor', args: {} },
    { command: 'open_hosts_editor', args: {} },
  ]);
  await page.evaluate(() => Reflect.set(window, '__denyHosts', false));
  await page.getByRole('button', { name: 'Apply hosts', exact: true }).click();
  await expect(page.getByText('Hosts are in sync', { exact: true })).toBeVisible();
});

test('optional user PATH follows the active version and survives additional installations', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  const install = drawer.getByRole('combobox', { name: 'Choose a version', exact: true });
  const firstVersion = (await install.innerText()).trim();
  const installPath = drawer.getByRole('checkbox', {
    name: 'Add the active version to my user PATH',
    exact: true,
  });
  await expect(installPath).not.toBeChecked();
  await installPath.focus();
  await page.keyboard.press('Space');
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  const path = drawer.getByRole('checkbox', {
    name: 'Register active PHP in user PATH',
    exact: true,
  });
  await expect(path).toBeChecked();
  const active = drawer.getByRole('combobox', { name: 'Active version', exact: true });
  await expect(active).toHaveText(firstVersion);
  await expect(drawer.locator('.path-section')).toContainText(firstVersion);
  await expect(drawer.locator('.path-section')).toContainText(
    'The php command automatically loads the active version’s php.ini and extensions.',
  );
  await expect(drawer.locator('.path-section')).not.toContainText('php -c');
  const launcherDirectory = await drawer
    .locator('.path-section .path-directory')
    .first()
    .innerText();
  await install.click();
  const next = drawer.getByRole('option').nth(1);
  const secondVersion = (await next.innerText()).trim();
  await next.click();
  await expect(drawer.locator('.path-install-option')).toContainText(
    `PATH will use PHP ${firstVersion}`,
  );
  await drawer.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(active).toHaveText(firstVersion);
  await active.click();
  await drawer.getByRole('option', { name: secondVersion, exact: true }).click();
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(drawer.locator('.path-section')).toContainText(secondVersion);
  await expect(drawer.locator('.path-section .path-directory').first()).toContainText(
    launcherDirectory,
  );
  await expect(drawer.locator('.path-section .path-directory').last()).toContainText(
    `php\\${secondVersion}\\php.ini`,
  );
  await path.focus();
  await page.keyboard.press('Space');
  await expect(path).not.toBeChecked();
  await path.focus();
  await page.keyboard.press('Space');
  await expect(path).toBeChecked();
  await drawer.getByRole('button', { name: `Remove ${secondVersion}`, exact: true }).click();
  const removal = page.getByRole('dialog', { name: 'Remove package', exact: true });
  await expect(removal).toContainText(
    `PATH will follow the remaining active version: PHP ${firstVersion}`,
  );
  await removal.getByRole('button', { name: 'Remove package', exact: true }).click();
  await expect(active).toHaveText(firstVersion);
  await expect(path).toBeChecked();
  await drawer.getByRole('button', { name: `Remove ${firstVersion}`, exact: true }).click();
  await expect(removal).toContainText('The app’s PATH entry will also be removed');
  await removal.getByRole('button', { name: 'Remove package', exact: true }).click();
  await expect(drawer.locator('.path-section')).toHaveCount(0);
  await expect(installPath).not.toBeChecked();
});

test('per-site Nginx configuration supports preview, validation errors, persistence and reset', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Domains & HTTPS');
  await page.getByRole('button', { name: 'Add domain', exact: true }).first().click();
  const form = page.getByRole('dialog', { name: 'Add domain', exact: true });
  await form.getByLabel('Hostname', { exact: true }).fill('my-site.test');
  await form.getByRole('button', { name: 'Browse', exact: true }).click();
  await form.getByRole('button', { name: 'Save domain', exact: true }).click();
  await expect(page.getByText('Hosts are in sync', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Site configuration my-site.test', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Site configuration my-site.test', exact: true });
  await expect(editor.locator('.monaco-editor')).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
  await expect(
    editor.getByText(
      'Install Nginx to validate and save edited rules. The base configuration is already generated.',
    ),
  ).toBeVisible();
  await editor.getByRole('button', { name: 'Preview full configuration', exact: true }).click();
  await expect(editor.locator('.monaco-editor')).toContainText('server_name my-site.test');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Manage Nginx', exact: true }).click();
  const service = page.getByRole('dialog', { name: 'Nginx settings', exact: true });
  await service.getByRole('button', { name: 'Download & install', exact: true }).click();
  await expect(service.getByText('Stopped', { exact: true })).toBeVisible();
  await service.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Site configuration my-site.test', exact: true }).click();
  const input = editor.getByRole('textbox', { name: 'Editor content', exact: true });
  await expect(input).toBeAttached();
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('client_max_body_size invalid_value;');
  await editor.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'nginx: [emerg] invalid value' }),
  ).toBeVisible();
  await expect(editor).toBeVisible();
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(
    'client_max_body_size 128m;\nlocation / { try_files $uri /index.php?$query_string; }',
  );
  await editor.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(editor.getByText('Custom rules', { exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Site configuration my-site.test', exact: true }).click();
  await expect(editor.locator('.monaco-editor')).toContainText('128m');
  await input.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\n# unsaved');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const discard = page.getByRole('dialog', {
    name: 'You have unsaved configuration changes.',
    exact: true,
  });
  await expect(discard).toBeVisible();
  await discard.getByRole('button', { name: 'Cancel', exact: true }).click();
  await editor.getByRole('button', { name: 'Restore defaults', exact: true }).click();
  await editor.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(editor.getByText('Default rules', { exact: true })).toBeVisible();
  await expect(editor.locator('.monaco-editor')).toContainText('64m');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Manage Nginx', exact: true }).click();
  await service.getByRole('button', { name: 'Start', exact: true }).click();
  await service.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page.getByRole('switch', { name: 'Enabled my-site.test', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Remove my-site.test', exact: true }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Add domain', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Save domain', exact: true })).toBeEnabled();
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Site configuration my-site.test', exact: true }).click();
  await expect(editor.getByRole('button', { name: 'Restore defaults', exact: true })).toBeEnabled();
  await expect(editor.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
  await editor.screenshot({ path: test.info().outputPath('site-configuration.png') });
});

test('environment folder stays unchanged until confirmation and can be moved', async ({ page }) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  const path = page.locator('.workspace-path');
  const original = await path.innerText();
  const change = page.getByRole('button', { name: 'Change folder', exact: true });
  await page.evaluate(() => Reflect.set(window, '__cancelEnvironmentPicker', true));
  await change.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(path).toHaveText(original);
  await page.evaluate(() => Reflect.set(window, '__cancelEnvironmentPicker', false));
  await change.click();
  const dialog = page.getByRole('dialog', { name: 'Move environment', exact: true });
  await expect(dialog).toContainText(original);
  await expect(dialog).toContainText('D:\\Larager novo');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(path).toHaveText(original);
  expect(
    await page.evaluate(() =>
      Reflect.get(window, '__environmentCalls').filter(
        (call: { command: string }) => call.command === 'move_environment',
      ),
    ),
  ).toEqual([]);
  await change.click();
  await dialog.screenshot({ path: test.info().outputPath('move-environment.png') });
  await dialog.getByRole('button', { name: 'Move and clean old folder', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(path).toHaveText('D:\\Larager novo');
  expect(
    await page.evaluate(() =>
      Reflect.get(window, '__environmentCalls').filter(
        (call: { command: string }) => call.command === 'move_environment',
      ),
    ),
  ).toEqual([{ command: 'move_environment', args: { token: 'native-folder-token' } }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('environment move streams byte progress and estimates through verification and cleanup', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.evaluate(() => Reflect.set(window, '__holdEnvironmentMove', true));
  await page.getByRole('button', { name: 'Change folder', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Move environment', exact: true });
  await dialog.getByRole('button', { name: 'Move and clean old folder', exact: true }).click();
  const bar = dialog.getByRole('progressbar', { name: 'Environment move progress' });
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('value');
  await expect(dialog).toContainText('Calculating environment size');
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  const progress: EnvironmentMoveProgress = {
    phase: 'copying',
    copiedBytes: 80_000_000,
    totalBytes: 200_000_000,
    copiedFiles: 40,
    totalFiles: 100,
    processedBytes: 250_000_000,
    totalProcessingBytes: 1_000_000_000,
    estimatedSecondsRemaining: null,
  };
  const emit = (update: Partial<EnvironmentMoveProgress>) =>
    page.evaluate((payload) => Reflect.get(window, '__emitEnvironmentProgress')(payload), {
      ...progress,
      ...update,
    });
  await emit({});
  await expect(bar).toHaveAttribute('value', '25');
  await expect(dialog).toContainText('80 MB of 200 MB copied');
  await expect(dialog).toContainText('40 of 100 files');
  await expect(dialog).toContainText('Measuring transfer speed');
  // A chunk within the next large file advances bytes before the file count changes.
  await emit({
    copiedBytes: 90_000_000,
    processedBytes: 300_000_000,
    estimatedSecondsRemaining: 90,
  });
  await expect(bar).toHaveAttribute('value', '30');
  await expect(dialog).toContainText('40 of 100 files');
  await expect(dialog).toContainText('About 1 min 30 sec remaining');
  await emit({
    phase: 'switching',
    copiedBytes: 200_000_000,
    copiedFiles: 100,
    processedBytes: 600_000_000,
  });
  await expect(dialog).toContainText('Updating environment paths');
  await expect(bar).toHaveAttribute('value', '60');
  await expect(dialog).not.toContainText('remaining');
  await emit({
    phase: 'cleaning',
    copiedBytes: 200_000_000,
    copiedFiles: 100,
    processedBytes: 800_000_000,
    estimatedSecondsRemaining: 12,
  });
  await expect(bar).toHaveAttribute('value', '80');
  await expect(dialog).toContainText('Verifying and cleaning the old folder');
  await expect(dialog).toContainText('About 12 sec remaining');
  await dialog.screenshot({ path: test.info().outputPath('move-progress.png') });
  await emit({
    phase: 'cleaning',
    copiedBytes: 200_000_000,
    copiedFiles: 100,
    processedBytes: 1_000_000_000,
  });
  await expect(bar).toHaveAttribute('value', '99');
  await expect(dialog).toContainText('Finishing pending steps');
  await emit({
    phase: 'complete',
    copiedBytes: 200_000_000,
    copiedFiles: 100,
    processedBytes: 1_000_000_000,
  });
  await expect(bar).toHaveAttribute('value', '100');
  await page.evaluate(() => Reflect.get(window, '__continueEnvironmentMove')());
  await expect(dialog).toBeHidden();
  await expect(page.locator('.workspace-path')).toHaveText('D:\\Larager novo');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('environment progress is localized and resets after a failed move', async ({ page }) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: /Portugu/ }).click();
  await page.evaluate(() => {
    Reflect.set(window, '__holdEnvironmentMove', true);
    Reflect.set(window, '__failEnvironmentMove', true);
  });
  await page.getByRole('button', { name: 'Alterar pasta', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mover ambiente', exact: true });
  const move = dialog.getByRole('button', { name: 'Mover e limpar pasta antiga', exact: true });
  await move.click();
  await page.evaluate(() =>
    Reflect.get(
      window,
      '__emitEnvironmentProgress',
    )({
      phase: 'copying',
      copiedBytes: 100_000_000,
      totalBytes: 200_000_000,
      copiedFiles: 4,
      totalFiles: 10,
      processedBytes: 300_000_000,
      totalProcessingBytes: 1_000_000_000,
      estimatedSecondsRemaining: 15,
    }),
  );
  const bar = dialog.getByRole('progressbar', { name: 'Progresso da mudança do ambiente' });
  await expect(bar).toHaveAttribute('value', '30');
  await expect(dialog).toContainText('Copiando e verificando arquivos');
  await expect(dialog).toContainText('Aproximadamente 15 s restantes');
  await dialog.screenshot({ path: test.info().outputPath('move-progress-pt.png') });
  await page.evaluate(() => Reflect.get(window, '__continueEnvironmentMove')());
  await expect(dialog.getByRole('alert')).toContainText('Original environment preserved');
  await expect(bar).toBeHidden();
  await page.evaluate(() => Reflect.set(window, '__failEnvironmentMove', false));
  await move.click();
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('value');
  await expect(dialog).toContainText('Calculando tamanho do ambiente');
  await expect(dialog).not.toContainText('15 s restantes');
  await page.evaluate(() => Reflect.get(window, '__continueEnvironmentMove')());
  await expect(dialog).toBeHidden();
});

test('environment copy failures preserve the path and pending cleanup stays visible', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  const path = page.locator('.workspace-path');
  const original = await path.innerText();
  await page.getByRole('button', { name: 'Change folder', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Move environment', exact: true });
  await page.evaluate(() => Reflect.set(window, '__failEnvironmentMove', true));
  await dialog.getByRole('button', { name: 'Move and clean old folder', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Original environment preserved');
  await expect(path).toHaveText(original);
  await page.evaluate(() => {
    Reflect.set(window, '__failEnvironmentMove', false);
    Reflect.set(window, '__pendingEnvironmentCleanup', true);
  });
  await dialog.getByRole('button', { name: 'Move and clean old folder', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(path).toHaveText('D:\\Larager novo');
  const cleanup = page.locator('.environment-cleanup');
  await expect(cleanup).toContainText(original);
  await expect(page.getByRole('button', { name: 'Change folder', exact: true })).toBeDisabled();
  await cleanup.getByRole('button', { name: 'Retry pending steps', exact: true }).click();
  await expect(cleanup).toBeHidden();
  await expect(page.getByRole('button', { name: 'Change folder', exact: true })).toBeEnabled();
});

test('blocked file errors show the path, operation and process in Portuguese', async ({ page }) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: /Portugu/ }).click();
  const path =
    'C:\\Users\\developer\\AppData\\Local\\dev.openlarager.desktop\\EBWebView\\Default\\Web Data';
  await page.evaluate(
    (path) =>
      Reflect.set(window, '__environmentFileFailure', {
        kind: 'fileOperation',
        operation: 'read',
        path,
        relatedPath: null,
        osCode: 33,
        message:
          'O processo não pode acessar o arquivo porque outro processo bloqueou parte do arquivo.',
        lockCheck: 'identified',
        diagnosticCode: null,
        processes: [
          {
            pid: 1234,
            name: 'Microsoft Edge WebView2',
            executable: 'C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\msedgewebview2.exe',
            currentProcess: false,
          },
        ],
      }),
    path,
  );
  await page.getByRole('button', { name: 'Alterar pasta', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mover ambiente', exact: true });
  await dialog.getByRole('button', { name: 'Mover e limpar pasta antiga', exact: true }).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText(path);
  await expect(alert).toContainText('Arquivo ou pasta');
  await expect(alert).toContainText('Ler arquivo');
  await expect(alert).toContainText('Código do Windows');
  await expect(alert).toContainText('33');
  await expect(alert).toContainText('PID 1234');
  await expect(alert).toContainText('msedgewebview2.exe');
  await expect(alert).not.toContainText('[object Object]');
  await alert.screenshot({ path: test.info().outputPath('locked-file-details.png') });
  await page.evaluate(() => {
    const issue = Reflect.get(window, '__environmentFileFailure');
    issue.lockCheck = 'notIdentified';
    issue.processes = [];
  });
  await dialog.getByRole('button', { name: 'Mover e limpar pasta antiga', exact: true }).click();
  await expect(alert).toContainText('O Windows não identificou um processo.');
  await expect(alert).not.toContainText('PID 1234');
  await page.evaluate(() => {
    const issue = Reflect.get(window, '__environmentFileFailure');
    issue.lockCheck = 'unavailable';
    issue.diagnosticCode = 5;
  });
  await dialog.getByRole('button', { name: 'Mover e limpar pasta antiga', exact: true }).click();
  await expect(alert).toContainText(
    'O Windows não conseguiu consultar os processos deste caminho.',
  );
  await expect(alert).toContainText('Erro na consulta de processos: 5');
  await expect(page.locator('.workspace-path')).not.toHaveText('D:\\Larager novo');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('pending cleanup diagnostics survive snapshot refresh and returning to settings', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.evaluate(() => {
    Reflect.set(window, '__pendingEnvironmentCleanup', true);
    Reflect.set(window, '__cleanupFileFailure', {
      kind: 'fileOperation',
      operation: 'remove',
      path: 'C:\\Larager\\data\\mysql\\database.ibd',
      relatedPath: null,
      osCode: 32,
      message: 'The file is in use.',
      lockCheck: 'identified',
      diagnosticCode: null,
      processes: [
        {
          pid: 5678,
          name: 'Backup app',
          executable: 'C:\\Tools\\backup.exe',
          currentProcess: false,
        },
      ],
    });
  });
  await page.getByRole('button', { name: 'Change folder', exact: true }).click();
  await page.getByRole('button', { name: 'Move and clean old folder', exact: true }).click();
  await expect(page.locator('.environment-cleanup')).toContainText('PID 5678');
  await navigate(page, 'Services');
  await navigate(page, 'Settings');
  await expect(page.locator('.environment-cleanup')).toContainText('backup.exe');
  await expect(page.locator('.environment-cleanup')).toContainText('database.ibd');
  await expect(page.locator('.workspace-path')).toHaveText('D:\\Larager novo');
  await page.getByRole('button', { name: 'Retry pending steps', exact: true }).click();
  await expect(page.locator('.environment-cleanup')).toBeHidden();
});

test('running services block changing the environment folder', async ({ page }) => {
  await mockNative(page);
  await page.goto('/');
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const service = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  await service.getByRole('button', { name: 'Download & install', exact: true }).click();
  await service.getByRole('button', { name: 'Start', exact: true }).click();
  await service.getByRole('button', { name: 'Close', exact: true }).click();
  await navigate(page, 'Settings');
  await expect(page.getByRole('button', { name: 'Change folder', exact: true })).toBeDisabled();
  await expect(
    page.getByText('Stop all services before changing the environment folder.', { exact: false }),
  ).toBeVisible();
});

test('keyboard search opens the selected service', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search your workspace…' });
  await dialog.getByRole('textbox').fill('postgres');
  await dialog.getByRole('button', { name: 'PostgreSQL', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'PostgreSQL settings', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('custom selects support keyboard selection, cancellation and dismissal', async ({ page }) => {
  await page.goto('/');
  await navigate(page, 'Logs');
  await expect(page.getByRole('combobox', { name: 'Select a service' })).toBeDisabled();
  await navigate(page, 'Settings');
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  await language.focus();
  await page.keyboard.press('ArrowDown');
  const list = page.getByRole('listbox', { name: 'Language', exact: true });
  await expect(list).toBeVisible();
  await expect(language).toBeFocused();
  await page.keyboard.press('End');
  await expect(language).toHaveAttribute(
    'aria-activedescendant',
    (await page.getByRole('option', { name: 'हिन्दी', exact: true }).getAttribute('id')) as string,
  );
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(language).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('p');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  const translated = page.getByRole('combobox', { name: 'Idioma', exact: true });
  await expect(translated).toBeFocused();
  await translated.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(translated).not.toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await translated.click();
  await page.locator('main h1').click();
  await expect(translated).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('select')).toHaveCount(0);
});

test('custom version menus stay inside the viewport and dismiss before their dialog', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByTestId('service-php')
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: 'PHP settings', exact: true });
  await expect(
    drawer.getByRole('combobox', { name: 'Active version', exact: true }),
  ).toBeDisabled();
  const version = drawer.getByRole('combobox', { name: 'Choose a version', exact: true });
  await version.click();
  const menu = drawer.getByRole('listbox');
  await expect(menu).toBeVisible();
  const bounds = await menu.boundingBox();
  const viewport = page.viewportSize()!;
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(version).toBeFocused();
  await version.press('ArrowDown');
  const last = drawer.getByRole('option').last();
  const label = await last.innerText();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(version).toHaveText(label);
  await expect(menu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('custom radios, checkbox, switch and numeric steppers preserve form behavior', async ({
  page,
}) => {
  await mockNative(page);
  await page.goto('/');
  await navigate(page, 'Domains & HTTPS');
  await page.getByRole('button', { name: 'Add domain', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add domain', exact: true });
  await dialog.getByLabel('Hostname', { exact: true }).fill('proxy.test');
  await dialog.getByText('Reverse proxy', { exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Reverse proxy', exact: true })).toBeChecked();
  const port = dialog.getByRole('spinbutton', { name: 'Local server port', exact: true });
  await dialog.getByRole('button', { name: 'Increase Local server port', exact: true }).click();
  await expect(port).toHaveValue('3001');
  await dialog.getByRole('button', { name: 'Decrease Local server port', exact: true }).click();
  await expect(port).toHaveValue('3000');
  await port.fill('65535');
  await expect(
    dialog.getByRole('button', { name: 'Increase Local server port', exact: true }),
  ).toBeDisabled();
  await port.fill('1');
  await expect(
    dialog.getByRole('button', { name: 'Decrease Local server port', exact: true }),
  ).toBeDisabled();
  await port.fill('3000');
  const enabled = dialog.getByRole('checkbox', { name: 'Enabled', exact: true });
  await enabled.focus();
  await page.keyboard.press('Space');
  await expect(enabled).not.toBeChecked();
  await dialog.getByText('Enabled', { exact: true }).click();
  await expect(enabled).toBeChecked();
  await dialog.getByRole('button', { name: 'Save domain', exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Enabled proxy.test', exact: true });
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await page.locator('.domain-row .switch').click();
  await expect(toggle).toBeChecked();
  await page.locator('.domain-row .switch').click();
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Edit proxy.test', exact: true }).click();
  const editing = page.getByRole('dialog', { name: 'Edit domain', exact: true });
  await expect(editing.getByRole('checkbox', { name: 'Enabled', exact: true })).not.toBeChecked();
  const proxy = editing.getByRole('radio', { name: 'Reverse proxy', exact: true });
  await proxy.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(editing.getByRole('radio', { name: 'Static files', exact: true })).toBeChecked();
});
