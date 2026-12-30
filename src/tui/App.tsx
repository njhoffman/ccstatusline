import chalk from 'chalk';
import {
    Box,
    Text,
    render,
    useApp,
    useInput
} from 'ink';
import Gradient from 'ink-gradient';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';

import type {
    InstallationMetadata,
    ResolvedInstallationMetadata,
    Settings
} from '../types/Settings';
import type { WidgetItem } from '../types/Widget';
import {
    buildStatusLineCommand,
    classifyInstallation,
    getClaudeSettingsPath,
    getExistingStatusLine,
    getPackageCommandAvailability,
    installStatusLine,
    isClaudeCodeVersionAtLeast,
    isGlobalStatusLineCommand,
    isInstalled,
    isKnownCommand,
    isLocalCommandAvailable,
    isRenderServerClientAvailable,
    setRefreshInterval,
    uninstallStatusLine
} from '../utils/claude-settings';
import { cloneSettings } from '../utils/clone-settings';
import { updateColorMap } from '../utils/colors';
import {
    applyImport,
    exportConfig,
    findExistingExportTarget,
    getConfigLoadError,
    getConfigLoadNotice,
    getConfigPath,
    isCustomConfigPath,
    isLiveSettingsPath,
    loadSettings,
    saveInstallationMetadata,
    saveSettings,
    validateImportFile,
    wasConfigRepaired,
    type ImportValidationResult
} from '../utils/config';
import {
    DEV_RELOAD_EXIT_CODE,
    discardDevReloadSnapshot,
    getDevReloadStateFile,
    isDevReloadRequested,
    readDevReloadSnapshot,
    requestDevReload,
    writeDevReloadSnapshot
} from '../utils/dev-reload';
import {
    inspectGlobalCommandResolution,
    isPathInsideDir
} from '../utils/global-command-resolution';
import {
    inspectActiveGlobalCommand,
    inspectGlobalPackageInstallations,
    runGlobalPackageUninstall,
    type ActiveGlobalCommandResolution,
    type GlobalPackageInstallation,
    type GlobalPackageManager
} from '../utils/global-package-manager';
import type { SkippedWidgetHooks } from '../utils/hooks';
import { openExternalUrl } from '../utils/open-url';
import {
    checkPowerlineFonts,
    checkPowerlineFontsAsync,
    installPowerlineFonts,
    type PowerlineFontStatus
} from '../utils/powerline';
import {
    describeSettingsChange,
    diffSettings,
    summarizeSettingsChanges
} from '../utils/settings-diff';
import { getPackageVersion } from '../utils/terminal';
import {
    checkForUpdates,
    compareVersions,
    runGlobalPackageInstall,
    runGlobalUpdateAction,
    type UpdateAction
} from '../utils/update-checker';
import { getDrawIntervalSeconds } from '../utils/widget-refresh';

import { loadClaudeStatusLineState } from './claude-status';
import {
    ColorMenu,
    ConfirmDialog,
    ExportConfigDialog,
    GlobalOverridesMenu,
    ImportConfigDialog,
    ImportPreviewDialog,
    InstallMenu,
    ItemsEditor,
    LineSelector,
    MainMenu,
    ManageInstallationMenu,
    PowerlineSetup,
    QuitPrompt,
    RefreshIntervalMenu,
    StatusLinePreview,
    TerminalOptionsMenu,
    UninstallMenu,
    UpdateCheckerMenu,
    WidgetStyleSelector,
    getMainMenuInstallSelectionIndex,
    type InstallSelection,
    type MainMenuOption,
    type UninstallSelection,
    type UpdateCheckerState
} from './components';
import { isColorEditingBlocked } from './components/LineSelector';
import {
    List,
    type ListEntry
} from './components/List';
import {
    PreviewRefreshContext,
    getPreviewRefreshSeconds
} from './preview-refresh';
import {
    applyGlobalRefresh,
    getClaudeRefreshUpdate,
    planGlobalRefresh,
    withRefreshBase
} from './refresh-sync';

const GITHUB_REPO_URL = 'https://github.com/sirmalloc/ccstatusline';

interface FlashMessage {
    text: string;
    color: 'green' | 'red' | 'yellow';
}

type AppScreen = 'main'
    | 'lines'
    | 'items'
    | 'colorLines'
    | 'colors'
    | 'terminalConfig'
    | 'globalOverrides'
    | 'confirm'
    | 'powerline'
    | 'widgetStyle'
    | 'install'
    | 'flowNotice'
    | 'quitPrompt'
    | 'manageInstallation'
    | 'uninstallOptions'
    | 'updates'
    | 'refreshInterval'
    | 'exportConfig'
    | 'importConfig'
    | 'importPreview';

type PinnedVersionMismatchAction = 'update' | 'exit';

export interface ConfirmDialogState {
    message: string;
    action: () => Promise<void>;
    cancelScreen?: Exclude<AppScreen, 'confirm'>;
}

interface FlowNoticeState {
    title: string;
    message: string;
    color: 'green' | 'red' | 'yellow';
    // 'exit' closes the TUI, for a notice shown by Save & Exit
    continueScreen: Exclude<AppScreen, 'confirm' | 'flowNotice'> | 'exit';
}

// Where Continue leads is App's to handle (onContinue), so the notice itself
// takes only what it draws
type FlowNoticeProps = Omit<FlowNoticeState, 'continueScreen'> & { onContinue: () => void };

const NOTICE_ITEMS: ListEntry<string>[] = [
    {
        label: 'Continue',
        value: 'continue'
    }
];

interface PinnedVersionMismatch {
    packageManager: GlobalPackageManager;
    installedVersion: string;
    runningVersion: string;
    relaunchCommand: string;
    canUpdateToRunningVersion: boolean;
}

interface PinnedVersionMismatchScreenProps {
    mismatch: PinnedVersionMismatch;
    canRunPackageManager: boolean;
    updating: boolean;
    onUpdate: () => void;
    onExit: () => void;
}

const FlowNotice: React.FC<FlowNoticeProps> = ({
    title,
    message,
    color,
    onContinue
}) => {
    useInput((_, key) => {
        if (key.escape) {
            onContinue();
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>{title}</Text>
            <Box marginTop={1}>
                <Text color={color} wrap='wrap'>{message}</Text>
            </Box>
            <List
                marginTop={1}
                items={NOTICE_ITEMS}
                onSelect={() => { onContinue(); }}
                color='cyan'
            />
        </Box>
    );
};

function getPinnedMismatchItems(
    mismatch: PinnedVersionMismatch,
    canRunPackageManager: boolean
): ListEntry<PinnedVersionMismatchAction>[] {
    const items: ListEntry<PinnedVersionMismatchAction>[] = [];

    if (mismatch.canUpdateToRunningVersion) {
        items.push({
            label: `Update ${mismatch.packageManager} global install to v${mismatch.runningVersion}`,
            value: 'update',
            disabled: !canRunPackageManager,
            sublabel: canRunPackageManager ? undefined : `(${mismatch.packageManager} not installed)`,
            description: `Runs ${mismatch.packageManager === 'npm'
                ? `npm install -g ccstatusline@${mismatch.runningVersion}`
                : `bun add -g ccstatusline@${mismatch.runningVersion}`}`
        });
    }

    items.push({
        label: 'Exit',
        value: 'exit',
        description: `Relaunch manually with ${mismatch.relaunchCommand}`
    });

    return items;
}

const PinnedVersionMismatchScreen: React.FC<PinnedVersionMismatchScreenProps> = ({
    mismatch,
    canRunPackageManager,
    updating,
    onUpdate,
    onExit
}) => {
    useInput((_, key) => {
        if (key.escape && !updating) {
            onExit();
        }
    });

    return (
        <Box flexDirection='column'>
            <Text bold>Pinned Install Version Mismatch</Text>
            <Box marginTop={1} flexDirection='column'>
                <Text color='yellow'>
                    Claude Code is pinned to ccstatusline v
                    {mismatch.installedVersion}
                    , but this TUI is v
                    {mismatch.runningVersion}
                    .
                </Text>
                <Text dimColor wrap='wrap'>
                    To avoid writing config that the pinned runtime may not support,
                    update the pinned global install or exit and relaunch the pinned version.
                </Text>
            </Box>
            <Box marginTop={1} flexDirection='column'>
                <Text>
                    Current pinned version:
                    {' '}
                    {mismatch.relaunchCommand}
                </Text>
            </Box>
            {updating ? (
                <Box marginTop={1}>
                    <Text color='yellow'>
                        {`Updating ${mismatch.packageManager} global install to v${mismatch.runningVersion}... This may take a moment.`}
                    </Text>
                </Box>
            ) : (
                <List
                    marginTop={1}
                    items={getPinnedMismatchItems(mismatch, canRunPackageManager)}
                    onSelect={(value) => {
                        if (value === 'back') {
                            return;
                        }

                        if (value === 'update') {
                            onUpdate();
                            return;
                        }

                        onExit();
                    }}
                    color='cyan'
                />
            )}
        </Box>
    );
};

function getGlobalUninstallCommand(packageManager: GlobalPackageManager): string {
    return packageManager === 'npm'
        ? 'npm uninstall -g ccstatusline'
        : 'bun remove -g ccstatusline';
}

function buildUninstallConfirmMessage(selection: UninstallSelection): string {
    if (selection.packageManagers.length === 0) {
        return `This will remove ccstatusline from ${getClaudeSettingsPath()}. Continue?`;
    }

    const commands = selection.packageManagers
        .map(packageManager => getGlobalUninstallCommand(packageManager))
        .join('\n');

    return `This will remove ccstatusline from ${getClaudeSettingsPath()} and run:\n\n${commands}\n\nContinue?`;
}

// A save left out hooks that widgets need, because the status line command may
// be another tool: say which widgets, and how a wrapper script gets the hooks
function buildSkippedHooksNotice(
    skipped: SkippedWidgetHooks,
    continueScreen: FlowNoticeState['continueScreen']
): FlowNoticeState {
    return {
        title: 'Configuration Saved',
        message: `Claude Code hooks for ${skipped.widgetNames.join(', ')} weren't added: the status line command doesn't contain "ccstatusline", so it may be another tool.\n\n${skipped.statusCommand}\n\nIf it's a script that runs ccstatusline, put "ccstatusline" in its name (e.g. ~/.claude/ccstatusline-wrapper.sh), have it pass its arguments on (ccstatusline "$@"), and save again.`,
        color: 'yellow',
        continueScreen
    };
}

function clearInstallationMetadata(settings: Settings | null): Settings | null {
    if (!settings) {
        return settings;
    }

    const { installation, ...next } = settings;
    return next;
}

// Claude Code runs ccstatusline, so until its status line command is read, the saved
// metadata describes the install
export function classifyInstalledStatusLine(
    existingStatusLine: string | null,
    savedInstallation: InstallationMetadata | undefined
): InstallationMetadata {
    return !existingStatusLine && savedInstallation
        ? savedInstallation
        : classifyInstallation(existingStatusLine, savedInstallation);
}

function trimTrailingSeparators(filePath: string): string {
    return filePath.replace(/[\\/]+$/, '');
}

function joinCommandPath(dir: string, command: string): string {
    const separator = dir.includes('\\') && !dir.includes('/')
        ? '\\'
        : '/';

    return `${trimTrailingSeparators(dir)}${separator}${command}`;
}

function getCommandFileName(globalBinDir: string, platform: NodeJS.Platform): string {
    if (platform === 'win32' || /^[a-z]:[\\/]/i.test(globalBinDir)) {
        return 'ccstatusline.cmd';
    }

    return 'ccstatusline';
}

function getPinnedGlobalRelaunchCommand(packageManager: GlobalPackageManager): string {
    const resolution = inspectGlobalCommandResolution(packageManager);

    if (
        resolution.firstResolvedPath
        && (!resolution.expectedBinDir || isPathInsideDir(resolution.firstResolvedPath, resolution.expectedBinDir))
    ) {
        return resolution.firstResolvedPath;
    }

    if (resolution.expectedBinDir) {
        return joinCommandPath(
            resolution.expectedBinDir,
            getCommandFileName(resolution.expectedBinDir, process.platform)
        );
    }

    return 'ccstatusline';
}

export function getPinnedVersionMismatch(
    installation: ResolvedInstallationMetadata,
    runningVersion: string,
    relaunchCommand: string,
    versionInstalledThisSession: string | null = null
): PinnedVersionMismatch | null {
    if (
        installation.method !== 'pinned'
        || !installation.installedVersion
        || installation.packageManager === 'unknown'
        || !runningVersion
        || installation.installedVersion === runningVersion
        // This session's own update installed it. The settings being edited were loaded
        // before that update, so saving them now is the same as saving just before it.
        || installation.installedVersion === versionInstalledThisSession
    ) {
        return null;
    }

    return {
        packageManager: installation.packageManager,
        installedVersion: installation.installedVersion,
        runningVersion,
        relaunchCommand,
        canUpdateToRunningVersion: compareVersions(runningVersion, installation.installedVersion) > 0
    };
}

export function getPathInferredInstallation(
    installation: InstallationMetadata,
    activeCommand: ActiveGlobalCommandResolution | null
): ResolvedInstallationMetadata {
    if (installation.method === 'pinned') {
        return {
            ...installation,
            packageManager: activeCommand?.packageManager ?? 'unknown',
            installedVersion: activeCommand?.version ?? installation.installedVersion
        };
    }

    if (
        activeCommand
        && activeCommand.packageManager !== 'unknown'
        && installation.method === 'self-managed'
    ) {
        return {
            ...installation,
            packageManager: activeCommand.packageManager
        };
    }

    return installation;
}

// The version Check for Updates compares with the latest release: the global
// package's, when the status line runs the global `ccstatusline` and its
// version is known, since this TUI may be a different copy (npx, bunx), else
// this TUI's own version. A checkout also counts as self-managed, but Claude
// Code runs the checkout, not the global on PATH.
function getUpdateCheckVersion(
    installation: ResolvedInstallationMetadata,
    activeCommand: ActiveGlobalCommandResolution | null,
    statusLineCommand: string | null,
    runningVersion: string
): string {
    if (installation.method === 'pinned' && installation.installedVersion) {
        return installation.installedVersion;
    }

    if (
        installation.method === 'self-managed'
        && activeCommand?.version
        && isGlobalStatusLineCommand(statusLineCommand)
    ) {
        return activeCommand.version;
    }

    return runningVersion;
}

export function getConfirmCancelScreen(confirmDialog: ConfirmDialogState | null): Exclude<AppScreen, 'confirm'> {
    return confirmDialog?.cancelScreen ?? 'main';
}

export function applyTuiImport(
    current: Settings,
    imported: Settings,
    mode: 'replace' | 'merge',
    presentKeys: readonly (keyof Settings)[]
): Settings {
    const nextSettings = applyImport(current, imported, mode, presentKeys);
    chalk.level = nextSettings.colorLevel;
    updateColorMap();
    return nextSettings;
}

export function clearInstallMenuSelection(menuSelections: Record<string, number>): Record<string, number> {
    if (menuSelections.install === undefined && menuSelections.installPackage === undefined) {
        return menuSelections;
    }

    const next = { ...menuSelections };
    delete next.install;
    delete next.installPackage;
    return next;
}

export function buildConfigLoadWarning(configLoadError: string | null, repaired = false): string | null {
    if (!configLoadError) {
        return null;
    }

    return repaired
        ? `⚠ ${configLoadError} — showing your settings with it left at its default; saving here overwrites the file.`
        : `⚠ ${configLoadError} — showing defaults; saving here overwrites the file.`;
}

export function buildConfigLoadNotice(configLoadNotice: string | null): string | null {
    if (!configLoadNotice) {
        return null;
    }

    return `⚠ ${configLoadNotice}; saving here backs up the file first.`;
}

export function buildInvalidConfigSaveConfirm(
    configLoadError: string | null,
    onConfirm: () => void,
    returnScreen: Exclude<AppScreen, 'confirm'> = 'main'
): ConfirmDialogState | null {
    if (!configLoadError) {
        return null;
    }

    return {
        message: `${configLoadError} and is preserved on disk. Saving replaces it with the current configuration. Continue?`,
        action: () => {
            onConfirm();
            return Promise.resolve();
        },
        cancelScreen: returnScreen
    };
}

export const App: React.FC = () => {
    const { exit } = useApp();
    // Only set when running under the CCSTATUSLINE_DEV_RELOAD supervisor; the
    // snapshot (if any) is where ctrl+r left off before the restart
    const [devReloadStateFile] = useState(() => getDevReloadStateFile(process.env));
    const [restored] = useState(() => (devReloadStateFile ? readDevReloadSnapshot(devReloadStateFile) : null));
    const [settings, setSettings] = useState<Settings | null>(null);
    const [originalSettings, setOriginalSettings] = useState<Settings | null>(null);
    const [hasChanges, setHasChanges] = useState(false);
    const [configLoadError, setConfigLoadError] = useState<string | null>(null);
    const [configLoadNotice, setConfigLoadNotice] = useState<string | null>(null);
    const [screen, setScreen] = useState<AppScreen>(restored?.screen ?? 'main');
    // The widget Configure Colors starts on after Tab from the line editor
    const [colorsWidgetId, setColorsWidgetId] = useState<string | undefined>(undefined);
    const [selectedLine, setSelectedLine] = useState(restored?.selectedLine ?? 0);
    const [previewWidgets, setPreviewWidgets] = useState<WidgetItem[] | null>(null);
    const [menuSelections, setMenuSelections] = useState<Record<string, number>>(restored?.menuSelections ?? {});
    const handleLineSelectionChange = useCallback((index: number) => {
        setMenuSelections(prev => ({ ...prev, lines: index }));
    }, []);
    const [itemsCursor, setItemsCursor] = useState(restored?.itemsCursor ?? 0);
    const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
    // The path typed into Export Config, kept while its overwrite is confirmed
    const [exportPath, setExportPath] = useState<string | undefined>(undefined);
    const [isClaudeInstalled, setIsClaudeInstalled] = useState(false);
    const [terminalWidth, setTerminalWidth] = useState(process.stdout.columns || 80);
    const [powerlineFontStatus, setPowerlineFontStatus] = useState<PowerlineFontStatus>({ installed: false });
    const [installingFonts, setInstallingFonts] = useState(false);
    const [fontInstallMessage, setFontInstallMessage] = useState<string | null>(null);
    const [existingStatusLine, setExistingStatusLine] = useState<string | null>(null);
    const [flashMessage, setFlashMessage] = useState<FlashMessage | null>(null);
    const [currentRefreshInterval, setCurrentRefreshInterval] = useState<number | null>(null);
    const [supportsRefreshInterval] = useState(() => isClaudeCodeVersionAtLeast('2.1.97'));

    // After a save: Claude Code draws as often as the shortest refresh interval asks
    const syncClaudeRefresh = (saved: Settings): Promise<void> => {
        const update = supportsRefreshInterval && isClaudeInstalled ? getClaudeRefreshUpdate(saved, currentRefreshInterval) : undefined;
        if (update === undefined) {
            return Promise.resolve();
        }
        setCurrentRefreshInterval(update);
        return setRefreshInterval(update).catch(() => {
            setFlashMessage({ text: '✗ Could not set Claude Code\'s refresh interval', color: 'red' });
        });
    };
    const [commandAvailability] = useState(() => getPackageCommandAvailability());
    const [localCommandAvailable] = useState(() => isLocalCommandAvailable());
    const [clientAvailable] = useState(() => isRenderServerClientAvailable());
    const [updateCheckerState, setUpdateCheckerState] = useState<UpdateCheckerState>({ status: 'checking' });
    const [updateRecheckPending, setUpdateRecheckPending] = useState(false);
    const [flowNotice, setFlowNotice] = useState<FlowNoticeState | null>(null);
    const [globalPackageInstallations, setGlobalPackageInstallations] = useState<GlobalPackageInstallation[]>([]);
    const [updatesReturnScreen, setUpdatesReturnScreen] = useState<'main' | 'manageInstallation'>('main');
    const [versionInstalledThisSession, setVersionInstalledThisSession] = useState<string | null>(null);
    const [hasLoadedClaudeStatus, setHasLoadedClaudeStatus] = useState(false);
    const [hasLoadedInstalledState, setHasLoadedInstalledState] = useState(false);
    const [importValidation, setImportValidation] = useState<ImportValidationResult | null>(null);
    const [actionInFlight, setActionInFlight] = useState(false);
    // The ref blocks a second start synchronously, before the busy screen re-renders
    const actionInFlightRef = useRef(false);

    useEffect(() => {
        void loadClaudeStatusLineState()
            .then((statusLineState) => {
                setExistingStatusLine(statusLineState.existingStatusLine);
                setCurrentRefreshInterval(statusLineState.refreshInterval);
            })
            .catch(() => {
                setExistingStatusLine(null);
                setCurrentRefreshInterval(null);
            })
            .finally(() => {
                setHasLoadedClaudeStatus(true);
            });
        void loadSettings().then((loadedSettings) => {
            // A dev reload resumes the unsaved settings instead of the file's
            const initialSettings = restored?.settings ?? loadedSettings;
            // Set global chalk level based on settings (default to 256 colors for compatibility)
            chalk.level = initialSettings.colorLevel;
            // The color codes were built at the level chalk detected for this
            // terminal, which can be lower than the configured one
            updateColorMap();
            setSettings(initialSettings);
            setOriginalSettings(cloneSettings(restored?.originalSettings ?? loadedSettings));
            // Capture why settings.json was rejected (if at all) so the TUI can warn and
            // guard saves, and whether its migration is held unsaved. Read them here, in the
            // load callback: the module-scoped signals are reset by any later
            // loadSettings/saveInstallationMetadata call.
            setConfigLoadError(getConfigLoadError());
            setConfigLoadNotice(getConfigLoadNotice());
        });
        void isInstalled()
            .then(setIsClaudeInstalled)
            .catch(() => { setIsClaudeInstalled(false); })
            .finally(() => {
                setHasLoadedInstalledState(true);
            });

        // Check for Powerline fonts on startup (use sync version that doesn't call execSync)
        const fontStatus = checkPowerlineFonts();
        setPowerlineFontStatus(fontStatus);

        // Optionally do the async check later (but not blocking React)
        void checkPowerlineFontsAsync().then((asyncStatus) => {
            setPowerlineFontStatus(asyncStatus);
        });

        const handleResize = () => {
            setTerminalWidth(process.stdout.columns || 80);
        };

        process.stdout.on('resize', handleResize);
        return () => {
            process.stdout.off('resize', handleResize);
        };
    }, [restored]);

    // Check for changes whenever settings update
    useEffect(() => {
        if (originalSettings) {
            const hasAnyChanges = JSON.stringify(settings) !== JSON.stringify(originalSettings);
            setHasChanges(hasAnyChanges);
        }
    }, [settings, originalSettings]);

    // After the first load, originalSettings only changes once the settings
    // file has been written: a save, or an install or update recording
    // itself. The dev reload snapshot this TUI resumed from is then older
    // than the file; a retry after a crash would restore it, and the next
    // save would write it back over the file. Dropped, the retry loads the file.
    const loadedOriginalSettings = useRef<Settings | null>(null);
    useEffect(() => {
        if (!devReloadStateFile || !originalSettings) {
            return;
        }
        if (!loadedOriginalSettings.current) {
            loadedOriginalSettings.current = originalSettings;
        } else if (originalSettings !== loadedOriginalSettings.current) {
            discardDevReloadSnapshot(devReloadStateFile);
        }
    }, [devReloadStateFile, originalSettings]);

    // Clear header message after 2 seconds
    useEffect(() => {
        if (flashMessage) {
            const timer = setTimeout(() => {
                setFlashMessage(null);
            }, 2000);
            return () => { clearTimeout(timer); };
        }
    }, [flashMessage]);

    useInput((input, key) => {
        // ink's own Ctrl+C exit is off (runTUI), so this sees every Ctrl+C,
        // whatever screen or text field has the keys. Unsaved changes get the
        // prompt q shows; a Ctrl+C on that prompt quits without saving, so
        // the TUI can always be left.
        if (key.ctrl && input === 'c') {
            if (hasChanges && screen !== 'quitPrompt') {
                setScreen('quitPrompt');
            } else {
                exit();
            }
            return;
        }
        if (devReloadStateFile && key.ctrl && input === 'r' && settings && originalSettings) {
            if (actionInFlightRef.current) {
                return;
            }
            writeDevReloadSnapshot(devReloadStateFile, { settings, originalSettings, screen, selectedLine, menuSelections, itemsCursor });
            requestDevReload();
            exit();
            return;
        }
        if (input === 'q' && screen === 'main' && settings && !actionInFlightRef.current) {
            if (hasChanges) {
                setScreen('quitPrompt');
            } else {
                exit();
            }
            return;
        }
        // Global save shortcut
        if (key.ctrl && input === 's' && settings && screen !== 'confirm' && screen !== 'quitPrompt') {
            const installation = isClaudeInstalled
                ? classifyInstalledStatusLine(existingStatusLine, settings.installation)
                : classifyInstallation(existingStatusLine, settings.installation);
            const activeCommand = installation.method === 'pinned' || installation.method === 'self-managed'
                ? inspectActiveGlobalCommand({ commandAvailability })
                : null;
            const effectiveInstallation = getPathInferredInstallation(installation, activeCommand);
            const mismatch = getPinnedVersionMismatch(
                effectiveInstallation,
                getPackageVersion(),
                'ccstatusline',
                versionInstalledThisSession
            );
            if (mismatch) {
                return;
            }

            const performSave = () => {
                void (async () => {
                    try {
                        const toSave = withRefreshBase(settings, currentRefreshInterval);
                        const savedSummary = originalSettings
                            ? summarizeSettingsChanges(diffSettings(originalSettings, toSave))
                            : null;
                        const skippedHooks = await saveSettings(toSave);
                        setSettings(toSave);
                        setOriginalSettings(cloneSettings(toSave));
                        setHasChanges(false);
                        void syncClaudeRefresh(toSave);
                        // File is valid and current again after an explicit save → clear the banners + guard.
                        setConfigLoadError(null);
                        setConfigLoadNotice(null);
                        if (skippedHooks) {
                            setFlashMessage(null);
                            setFlowNotice(buildSkippedHooksNotice(skippedHooks, screen === 'flowNotice' ? 'main' : screen));
                            setScreen('flowNotice');
                        } else {
                            setFlashMessage({
                                text: savedSummary ? `✓ Saved: ${savedSummary}` : '✓ Configuration saved',
                                color: 'green'
                            });
                        }
                    } catch {
                        setFlashMessage({
                            text: '✗ Could not save configuration',
                            color: 'red'
                        });
                    }
                })();
            };

            // Ctrl+S works on any screen, so both answers return to the one it was pressed on
            const returnScreen = screen;
            const saveGuard = buildInvalidConfigSaveConfirm(configLoadError, () => {
                // The confirm dialog doesn't self-dismiss; its action must navigate away
                // (matching the other confirm flows in this file). Navigate back before
                // saving so the success flash isn't hidden behind the dialog.
                setConfirmDialog(null);
                setScreen(returnScreen);
                performSave();
            }, returnScreen);
            if (saveGuard) {
                setConfirmDialog(saveGuard);
                setScreen('confirm');
            } else {
                performSave();
            }
        }
    });

    const getGlobalResolutionWarning = useCallback((packageManager: 'npm' | 'bun') => (
        inspectGlobalCommandResolution(packageManager).warning
    ), []);

    const handleInstallSelection = useCallback((selection: InstallSelection) => {
        void getExistingStatusLine().then((existing) => {
            const isAlreadyInstalled = isKnownCommand(existing ?? '');
            const finalCommand = buildStatusLineCommand(selection.commandMode);
            const hookCommand = `${finalCommand} --hook`;
            const sideEffects = [
                `Claude settings path: ${getClaudeSettingsPath()}`,
                ...(selection.globalInstallCommand
                    ? [`Global install command before settings write: ${selection.globalInstallCommand}`]
                    : []),
                `Final statusLine.command: ${finalCommand}`,
                `Hook command behavior: hook-enabled widgets run ${hookCommand}`
            ];
            let message = sideEffects.join('\n');

            if (existing && !isAlreadyInstalled) {
                message = `A status line is already configured: "${existing}"\n\n${message}\n\nReplace it?`;
            } else if (isAlreadyInstalled) {
                message = `ccstatusline is already installed.\n\n${message}\n\nUpdate it?`;
            } else {
                message = `${message}\n\nContinue?`;
            }

            setConfirmDialog({
                message,
                cancelScreen: 'install',
                action: async () => {
                    try {
                        if (selection.globalInstallCommand && selection.packageManager) {
                            await runGlobalPackageInstall(selection.packageManager, getPackageVersion());
                        }

                        await installStatusLine({
                            commandMode: selection.commandMode,
                            supportsRefreshInterval,
                            installationMetadata: selection.metadata
                        });

                        // Install re-ran loadSettings internally — re-sync the captured
                        // config-load error and notice so the banners/guard reflect the file's current state.
                        setConfigLoadError(getConfigLoadError());
                        setConfigLoadNotice(getConfigLoadNotice());

                        const installedStatusLineState = await loadClaudeStatusLineState();
                        setIsClaudeInstalled(true);
                        setExistingStatusLine(installedStatusLineState.existingStatusLine ?? finalCommand);
                        setCurrentRefreshInterval(installedStatusLineState.refreshInterval);
                        setSettings(prev => prev
                            ? { ...prev, installation: selection.metadata }
                            : prev);
                        setOriginalSettings(prev => prev
                            ? { ...prev, installation: selection.metadata }
                            : prev);
                        setMenuSelections(prev => ({
                            ...prev,
                            main: getMainMenuInstallSelectionIndex(true, selection.metadata)
                        }));
                        const resolutionWarning = selection.globalInstallCommand && selection.packageManager
                            ? getGlobalResolutionWarning(selection.packageManager)
                            : null;

                        if (resolutionWarning) {
                            setFlashMessage(null);
                            setFlowNotice({
                                title: 'Install Complete',
                                message: `Installed to Claude Code.\n\n${resolutionWarning}`,
                                color: 'yellow',
                                continueScreen: 'main'
                            });
                            setScreen('flowNotice');
                        } else {
                            setScreen('main');
                            setFlashMessage({
                                text: '✓ Installed to Claude Code',
                                color: 'green'
                            });
                        }
                    } catch (err) {
                        setFlashMessage(null);
                        setFlowNotice({
                            title: 'Install Failed',
                            message: err instanceof Error ? err.message : String(err),
                            color: 'red',
                            continueScreen: 'install'
                        });
                        setScreen('flowNotice');
                    }
                    setConfirmDialog(null);
                }
            });
            setScreen('confirm');
        });
    }, [getGlobalResolutionWarning, supportsRefreshInterval]);

    const handleInstallMenuCancel = useCallback(() => {
        setMenuSelections(clearInstallMenuSelection);
        setScreen('main');
    }, []);

    const handleUpdateCheck = useCallback(() => {
        setUpdateCheckerState({ status: 'checking' });
        const installation = isClaudeInstalled
            ? classifyInstalledStatusLine(existingStatusLine, settings?.installation)
            : classifyInstallation(existingStatusLine, settings?.installation);
        const activeCommand = installation.method === 'pinned' || installation.method === 'self-managed'
            ? inspectActiveGlobalCommand({ commandAvailability })
            : null;
        const effectiveUpdateInstallation = getPathInferredInstallation(installation, activeCommand);

        void checkForUpdates({
            currentVersion: getUpdateCheckVersion(effectiveUpdateInstallation, activeCommand, existingStatusLine, getPackageVersion()),
            installedCommand: existingStatusLine,
            installationMetadata: effectiveUpdateInstallation,
            commandAvailability
        }).then(setUpdateCheckerState);
    }, [commandAvailability, existingStatusLine, isClaudeInstalled, settings]);

    // A finished global update asks for this, so the check runs once the new
    // installation metadata is in `settings`, not with the settings from before
    useEffect(() => {
        if (updateRecheckPending) {
            setUpdateRecheckPending(false);
            handleUpdateCheck();
        }
    }, [updateRecheckPending, handleUpdateCheck]);

    const handleRunUpdateAction = useCallback((action: UpdateAction) => {
        setConfirmDialog({
            message: `Run global update command?\n\n${action.command}\n\nClaude settings will not be changed.`,
            cancelScreen: 'updates',
            action: async () => {
                try {
                    await runGlobalUpdateAction(action);
                    setVersionInstalledThisSession(action.version);
                    const installation = {
                        method: 'pinned' as const,
                        installedVersion: action.version
                    };

                    await saveInstallationMetadata(installation);
                    setConfigLoadError(getConfigLoadError());
                    setConfigLoadNotice(getConfigLoadNotice());
                    setSettings(prev => prev
                        ? { ...prev, installation }
                        : prev);
                    setOriginalSettings(prev => prev
                        ? { ...prev, installation }
                        : prev);
                    // The Updates screen still shows the result from before the update
                    setUpdateRecheckPending(true);
                    const resolutionWarning = getGlobalResolutionWarning(action.packageManager);

                    if (resolutionWarning) {
                        setFlashMessage(null);
                        setFlowNotice({
                            title: 'Update Complete',
                            message: `Global package updated.\n\n${resolutionWarning}`,
                            color: 'yellow',
                            continueScreen: 'updates'
                        });
                        setScreen('flowNotice');
                    } else {
                        setFlashMessage({
                            text: '✓ Global package updated',
                            color: 'green'
                        });
                        setScreen('updates');
                    }
                } catch {
                    setFlashMessage({
                        text: '✗ Global update failed',
                        color: 'red'
                    });
                    setScreen('updates');
                }

                setConfirmDialog(null);
            }
        });
        setScreen('confirm');
    }, [getGlobalResolutionWarning]);

    const writeExport = useCallback(async (filePath: string) => {
        try {
            if (!settings) {
                return;
            }
            await exportConfig(settings, filePath);
            setExportPath(undefined);
            setFlashMessage({ text: `Config exported to ${filePath}`, color: 'green' });
        } catch (err) {
            setFlowNotice({
                title: 'Export Failed',
                message: err instanceof Error ? err.message : String(err),
                color: 'red',
                continueScreen: 'main'
            });
            setScreen('flowNotice');
            return;
        }
        setScreen('main');
    }, [settings]);

    // An existing file is replaced only once confirmed; No goes back to the
    // dialog with the path as typed
    const handleExportConfig = useCallback((filePath: string) => {
        const existing = findExistingExportTarget(filePath);
        if (!existing) {
            void writeExport(filePath);
            return;
        }
        setExportPath(filePath);
        const live = isLiveSettingsPath(filePath) ? '\n\nIt is the settings file this editor reads and saves.' : '';
        setConfirmDialog({
            message: `${existing} already exists.${live}\n\nOverwrite it?`,
            cancelScreen: 'exportConfig',
            action: async () => {
                await writeExport(filePath);
                setConfirmDialog(null);
            }
        });
        setScreen('confirm');
    }, [writeExport]);

    const handleImportFileChosen = useCallback(async (filePath: string) => {
        const result = await validateImportFile(filePath);
        if (result.status === 'invalid') {
            setFlowNotice({
                title: 'Import Failed',
                message: result.reason,
                color: 'red',
                continueScreen: 'main'
            });
            setScreen('flowNotice');
        } else {
            setImportValidation(result);
            setScreen('importPreview');
        }
    }, []);

    const handleImportApply = useCallback((mode: 'replace' | 'merge') => {
        if (!settings || importValidation?.status !== 'valid') {
            return;
        }
        const importedSettings = applyTuiImport(
            settings,
            importValidation.data,
            mode,
            importValidation.presentKeys
        );
        setSettings(importedSettings);
        setHasChanges(true);
        setImportValidation(null);
        setFlashMessage({ text: 'Config imported — review and save', color: 'green' });
        setScreen('main');
    }, [importValidation, settings]);

    const savedInstallation = settings?.installation;
    const hasLoaded = settings !== null && hasLoadedClaudeStatus && hasLoadedInstalledState;
    // Looking up the global ccstatusline command runs `which -a`, `npm prefix -g` and
    // `bun pm bin -g`, which block for a few hundred ms. Editor keys redraw App (the live
    // preview, each widget edit), so the lookups run only when the installation changes:
    // once loading finishes, and after an install, update or uninstall here, since each
    // changes the installation metadata or Claude's status line. Null while loading.
    const installationState = useMemo(() => {
        if (!hasLoaded) {
            return null;
        }

        const currentInstallation = isClaudeInstalled
            ? classifyInstalledStatusLine(existingStatusLine, savedInstallation)
            : classifyInstallation(existingStatusLine, savedInstallation);
        const activeGlobalCommand = currentInstallation.method === 'pinned' || currentInstallation.method === 'self-managed'
            ? inspectActiveGlobalCommand({ commandAvailability })
            : null;
        const effectiveInstallation = getPathInferredInstallation(currentInstallation, activeGlobalCommand);
        const pinnedRelaunchCommand = effectiveInstallation.method === 'pinned'
            && effectiveInstallation.packageManager !== 'unknown'
            ? getPinnedGlobalRelaunchCommand(effectiveInstallation.packageManager)
            : null;

        return { activeGlobalCommand, effectiveInstallation, pinnedRelaunchCommand };
    }, [commandAvailability, existingStatusLine, hasLoaded, isClaudeInstalled, savedInstallation]);

    if (!settings || !installationState) {
        return <Text>Loading settings...</Text>;
    }

    const runningVersion = getPackageVersion();
    const { activeGlobalCommand, effectiveInstallation, pinnedRelaunchCommand } = installationState;
    const pinnedVersionMismatch = pinnedRelaunchCommand
        ? getPinnedVersionMismatch(
            effectiveInstallation,
            runningVersion,
            pinnedRelaunchCommand,
            versionInstalledThisSession
        )
        : null;

    // Install, uninstall and update run a package manager and write settings files.
    // Run one at a time and hold its screen until it settles, so a second Enter
    // can't start it again and ESC can't leave it finishing behind another screen.
    const runActionOnce = (action: () => Promise<void>) => {
        if (actionInFlightRef.current) {
            return;
        }

        actionInFlightRef.current = true;
        setActionInFlight(true);
        void action().finally(() => {
            actionInFlightRef.current = false;
            setActionInFlight(false);
        });
    };

    const handlePinnedVersionMismatchUpdate = async (mismatch: PinnedVersionMismatch) => {
        try {
            await runGlobalPackageInstall(mismatch.packageManager, mismatch.runningVersion);
            const installation = {
                method: 'pinned' as const,
                installedVersion: mismatch.runningVersion
            };

            await saveInstallationMetadata(installation);
            setConfigLoadError(getConfigLoadError());
            setConfigLoadNotice(getConfigLoadNotice());
            setSettings(prev => prev
                ? { ...prev, installation }
                : prev);
            setOriginalSettings(prev => prev
                ? { ...prev, installation }
                : prev);

            const resolutionWarning = getGlobalResolutionWarning(mismatch.packageManager);
            if (resolutionWarning) {
                setFlashMessage(null);
                setFlowNotice({
                    title: 'Update Complete',
                    message: `Global package updated.\n\n${resolutionWarning}`,
                    color: 'yellow',
                    continueScreen: 'main'
                });
                setScreen('flowNotice');
            } else {
                setFlashMessage({
                    text: '✓ Global package updated',
                    color: 'green'
                });
                setScreen('main');
            }
        } catch {
            setFlashMessage({
                text: '✗ Global update failed',
                color: 'red'
            });
        }
    };

    const handleUninstallSelection = (selection: UninstallSelection, cancelScreen: Exclude<AppScreen, 'confirm'>) => {
        setConfirmDialog({
            message: buildUninstallConfirmMessage(selection),
            cancelScreen,
            action: async () => {
                let removedClaudeSettings = false;

                try {
                    await uninstallStatusLine();
                    setConfigLoadError(getConfigLoadError());
                    setConfigLoadNotice(getConfigLoadNotice());
                    removedClaudeSettings = true;

                    for (const packageManager of selection.packageManagers) {
                        await runGlobalPackageUninstall(packageManager);
                    }

                    setIsClaudeInstalled(false);
                    setExistingStatusLine(null);
                    setCurrentRefreshInterval(null);
                    setSettings(clearInstallationMetadata);
                    setOriginalSettings(clearInstallationMetadata);
                    setMenuSelections(prev => ({
                        ...prev,
                        main: getMainMenuInstallSelectionIndex(false)
                    }));
                    setFlashMessage({
                        text: selection.packageManagers.length > 0
                            ? '✓ Uninstalled from Claude Code and removed global package'
                            : '✓ Uninstalled from Claude Code',
                        color: 'green'
                    });
                    setScreen('main');
                } catch {
                    if (removedClaudeSettings) {
                        setIsClaudeInstalled(false);
                        setExistingStatusLine(null);
                        setCurrentRefreshInterval(null);
                        setSettings(clearInstallationMetadata);
                        setOriginalSettings(clearInstallationMetadata);
                        setMenuSelections(prev => ({
                            ...prev,
                            main: getMainMenuInstallSelectionIndex(false)
                        }));
                        setFlashMessage({
                            text: '✗ Removed Claude settings, but global package removal failed',
                            color: 'red'
                        });
                        setScreen('main');
                    } else {
                        setFlashMessage({
                            text: '✗ Uninstall failed',
                            color: 'red'
                        });
                        setScreen(cancelScreen);
                    }
                }

                setConfirmDialog(null);
            }
        });
        setScreen('confirm');
    };

    const handleInstallUninstall = () => {
        if (isClaudeInstalled) {
            handleUninstallSelection({ packageManagers: [] }, 'main');
        } else {
            setScreen('install');
        }
    };

    const handleManageInstallationSelect = (action: 'checkUpdates' | 'uninstall') => {
        if (action === 'checkUpdates') {
            setUpdatesReturnScreen('manageInstallation');
            setScreen('updates');
            handleUpdateCheck();
            return;
        }

        setGlobalPackageInstallations(inspectGlobalPackageInstallations({ commandAvailability }));
        setScreen('uninstallOptions');
    };

    const handleMainMenuSelect = async (value: MainMenuOption) => {
        switch (value) {
            case 'lines':
                setScreen('lines');
                break;
            case 'colors':
                setScreen('colorLines');
                break;
            case 'terminalConfig':
                setScreen('terminalConfig');
                break;
            case 'globalOverrides':
                setScreen('globalOverrides');
                break;
            case 'powerline':
                setScreen('powerline');
                break;
            case 'widgetStyle':
                setScreen('widgetStyle');
                break;
            case 'install':
                handleInstallUninstall();
                break;
            case 'manageInstallation':
                setScreen('manageInstallation');
                break;
            case 'checkUpdates':
                setUpdatesReturnScreen('main');
                setScreen('updates');
                handleUpdateCheck();
                break;
            case 'configureStatusLine':
                setScreen('refreshInterval');
                break;
            case 'exportConfig':
                setExportPath(undefined);
                setScreen('exportConfig');
                break;
            case 'importConfig':
                setScreen('importConfig');
                break;
            case 'starGithub':
                setConfirmDialog({
                    message: `Open the ccstatusline GitHub repository in your browser?\n\n${GITHUB_REPO_URL}`,
                    action: () => {
                        const result = openExternalUrl(GITHUB_REPO_URL);
                        if (result.success) {
                            setFlashMessage({
                                text: '✓ Opened GitHub repository in browser',
                                color: 'green'
                            });
                        } else {
                            setFlashMessage({
                                text: `✗ Could not open browser. Visit: ${GITHUB_REPO_URL}`,
                                color: 'red'
                            });
                        }
                        setScreen('main');
                        setConfirmDialog(null);
                        return Promise.resolve();
                    }
                });
                setScreen('confirm');
                break;
            case 'save': {
                const saveAndExit = async () => {
                    try {
                        const toSave = withRefreshBase(settings, currentRefreshInterval);
                        const skippedHooks = await saveSettings(toSave);
                        setOriginalSettings(cloneSettings(toSave));
                        setHasChanges(false);
                        await syncClaudeRefresh(toSave);
                        if (skippedHooks) {
                            setFlowNotice(buildSkippedHooksNotice(skippedHooks, 'exit'));
                            setScreen('flowNotice');
                        } else {
                            exit();
                        }
                    } catch {
                        setFlashMessage({
                            text: '✗ Could not save configuration',
                            color: 'red'
                        });
                    }
                };

                // Save & Exit is the second explicit-save route (besides Ctrl+S); guard it
                // the same way so an invalid settings.json isn't overwritten without consent.
                const saveGuard = buildInvalidConfigSaveConfirm(configLoadError, () => {
                    setConfirmDialog(null);
                    setScreen('main');
                    void saveAndExit();
                });
                if (saveGuard) {
                    setConfirmDialog(saveGuard);
                    setScreen('confirm');
                } else {
                    await saveAndExit();
                }
                break;
            }
            case 'exit':
                exit();
                break;
        }
    };

    if (pinnedVersionMismatch) {
        return (
            <Box flexDirection='column'>
                <Box marginBottom={1}>
                    <Text bold>
                        <Gradient name='retro'>
                            CCStatusline Configuration
                        </Gradient>
                    </Text>
                    <Text bold>
                        {` | ${runningVersion && `v${runningVersion}`}`}
                    </Text>
                    {flashMessage && (
                        <Text color={flashMessage.color} bold>
                            {`  ${flashMessage.text}`}
                        </Text>
                    )}
                </Box>
                <PinnedVersionMismatchScreen
                    mismatch={pinnedVersionMismatch}
                    canRunPackageManager={commandAvailability[pinnedVersionMismatch.packageManager]}
                    updating={actionInFlight}
                    onUpdate={() => {
                        runActionOnce(() => handlePinnedVersionMismatchUpdate(pinnedVersionMismatch));
                    }}
                    onExit={exit}
                />
            </Box>
        );
    }

    const updateLine = (lineIndex: number, widgets: WidgetItem[]) => {
        const newLines = [...settings.lines];
        newLines[lineIndex] = widgets;
        setSettings({ ...settings, lines: newLines });
    };

    const updateLines = (newLines: WidgetItem[][]) => {
        setSettings({ ...settings, lines: newLines });
    };

    const handleLineSelect = (lineIndex: number) => {
        setSelectedLine(lineIndex);
        setItemsCursor(0);
        setScreen('items');
    };

    const configWarning = buildConfigLoadWarning(configLoadError, wasConfigRepaired());
    const configNotice = buildConfigLoadNotice(configLoadNotice);
    // Label drafts and the picker's highlighted widget affect only the preview until Enter accepts them.
    const previewLines = screen === 'items' && previewWidgets
        ? settings.lines.map((line, index) => index === selectedLine ? previewWidgets : line)
        : settings.lines;

    return (
        <PreviewRefreshContext.Provider value={getDrawIntervalSeconds(settings) ?? getPreviewRefreshSeconds(currentRefreshInterval)}>
            <Box flexDirection='column'>
                <Box marginBottom={1}>
                    <Text bold>
                        <Gradient name='retro'>
                            CCStatusline Configuration
                        </Gradient>
                    </Text>
                    <Text bold>
                        {` | ${runningVersion && `v${runningVersion}`}`}
                    </Text>
                    {devReloadStateFile && <Text dimColor>  dev reload: ctrl+r</Text>}
                    {flashMessage && (
                        <Text color={flashMessage.color} bold>
                            {`  ${flashMessage.text}`}
                        </Text>
                    )}
                </Box>
                {configWarning && (
                    <Text color='red' wrap='wrap'>{configWarning}</Text>
                )}
                {configNotice && (
                    <Text color='yellow' wrap='wrap'>{configNotice}</Text>
                )}
                {isCustomConfigPath() && (
                    <Text dimColor>{`Config: ${getConfigPath()}`}</Text>
                )}

                <StatusLinePreview
                    lines={previewLines}
                    terminalWidth={terminalWidth}
                    settings={settings}
                />

                <Box marginTop={1}>
                    {screen === 'main' && (
                        <MainMenu
                            onSelect={(value, index) => {
                            // Only persist menu selection if not exiting
                                if (value !== 'save' && value !== 'exit') {
                                    setMenuSelections(prev => ({ ...prev, main: index }));
                                }

                                void handleMainMenuSelect(value);
                            }}
                            isClaudeInstalled={isClaudeInstalled}
                            hasChanges={hasChanges}
                            initialSelection={menuSelections.main}
                            onSelectionChange={(index) => { setMenuSelections(prev => ({ ...prev, main: index })); }}
                            powerlineFontStatus={powerlineFontStatus}
                            installation={effectiveInstallation}
                        />
                    )}
                    {screen === 'quitPrompt' && (
                        <QuitPrompt
                            changes={originalSettings ? diffSettings(originalSettings, settings).map(describeSettingsChange) : []}
                            onSelect={(action) => {
                                setScreen('main');
                                if (action !== 'cancel') {
                                    void handleMainMenuSelect(action);
                                }
                            }}
                        />
                    )}
                    {screen === 'lines' && (
                        <LineSelector
                            lines={settings.lines}
                            onSelect={(line) => {
                                setMenuSelections(prev => ({ ...prev, lines: line }));
                                handleLineSelect(line);
                            }}
                            onLinesUpdate={updateLines}
                            onBack={() => {
                            // Save that we came from 'lines' menu (index 0)
                            // Clear the line selection so it resets next time we enter
                                setMenuSelections(prev => ({ ...prev, main: 0 }));
                                setScreen('main');
                            }}
                            initialSelection={menuSelections.lines}
                            onSelectionChange={handleLineSelectionChange}
                            title='Select Line to Edit Items'
                            allowEditing={true}
                        />
                    )}
                    {screen === 'items' && (
                        <ItemsEditor
                            widgets={settings.lines[selectedLine] ?? []}
                            onUpdate={(widgets) => { updateLine(selectedLine, widgets); }}
                            onPreviewChange={setPreviewWidgets}
                            initialSelectedIndex={itemsCursor}
                            onSelectedIndexChange={setItemsCursor}
                            onBack={() => {
                            // When going back to lines menu, preserve which line was selected
                                setMenuSelections(prev => ({ ...prev, lines: selectedLine }));
                                setScreen('lines');
                            }}
                            onSwitchToColors={(index) => {
                                setColorsWidgetId(settings.lines[selectedLine]?.[index]?.id);
                                // A Powerline theme owns the colors: the line list says so
                                setScreen(isColorEditingBlocked(settings) ? 'colorLines' : 'colors');
                            }}
                            lineNumber={selectedLine + 1}
                            settings={settings}
                        />
                    )}
                    {screen === 'colorLines' && (
                        <LineSelector
                            lines={settings.lines}
                            onLinesUpdate={updateLines}
                            onSelect={(line) => {
                                setMenuSelections(prev => ({ ...prev, lines: line }));
                                setSelectedLine(line);
                                setColorsWidgetId(undefined);
                                setScreen('colors');
                            }}
                            onBack={() => {
                            // Save that we came from 'colors' menu (index 1)
                                setMenuSelections(prev => ({ ...prev, main: 1 }));
                                setScreen('main');
                            }}
                            initialSelection={menuSelections.lines}
                            onSelectionChange={handleLineSelectionChange}
                            title='Select Line to Edit Colors'
                            blockIfPowerlineActive={true}
                            settings={settings}
                            allowEditing={false}
                        />
                    )}
                    {screen === 'colors' && (
                        <ColorMenu
                            widgets={settings.lines[selectedLine] ?? []}
                            lineIndex={selectedLine}
                            settings={settings}
                            onUpdate={(updatedWidgets) => {
                            // Update only the selected line
                                const newLines = [...settings.lines];
                                newLines[selectedLine] = updatedWidgets;
                                setSettings({ ...settings, lines: newLines });
                            }}
                            onBack={() => {
                            // Go back to line selection for colors
                                setScreen('colorLines');
                            }}
                            initialWidgetId={colorsWidgetId}
                            onSwitchToItems={(widgetId) => {
                                const index = (settings.lines[selectedLine] ?? []).findIndex(widget => widget.id === widgetId);
                                setItemsCursor(Math.max(0, index));
                                setScreen('items');
                            }}
                        />
                    )}
                    {screen === 'terminalConfig' && (
                        <TerminalOptionsMenu
                            settings={settings}
                            onUpdate={(updatedSettings) => {
                                setSettings(updatedSettings);
                            }}
                            onBack={() => {
                            // Save that we came from 'terminalConfig' menu (index 4)
                                setMenuSelections(prev => ({ ...prev, main: 4 }));
                                setScreen('main');
                            }}
                        />
                    )}
                    {screen === 'globalOverrides' && (
                        <GlobalOverridesMenu
                            settings={settings}
                            onUpdate={(updatedSettings) => {
                                setSettings(updatedSettings);
                            }}
                            onBack={() => {
                            // Save that we came from 'globalOverrides' menu (index 4)
                                setMenuSelections(prev => ({ ...prev, main: 5 }));
                                setScreen('main');
                            }}
                        />
                    )}
                    {screen === 'confirm' && confirmDialog && (
                        <ConfirmDialog
                            message={confirmDialog.message}
                            busy={actionInFlight}
                            onConfirm={() => {
                                runActionOnce(confirmDialog.action);
                            }}
                            onCancel={() => {
                                setScreen(getConfirmCancelScreen(confirmDialog));
                                setConfirmDialog(null);
                            }}
                        />
                    )}
                    {screen === 'flowNotice' && flowNotice && (
                        <FlowNotice
                            {...flowNotice}
                            onContinue={() => {
                                if (flowNotice.continueScreen === 'exit') {
                                    exit();
                                    return;
                                }
                                setScreen(flowNotice.continueScreen);
                                setFlowNotice(null);
                            }}
                        />
                    )}
                    {screen === 'install' && (
                        <InstallMenu
                            commandAvailability={commandAvailability}
                            localCommandAvailable={localCommandAvailable}
                            clientAvailable={clientAvailable}
                            currentVersion={getPackageVersion()}
                            existingStatusLine={existingStatusLine}
                            onSelect={(selection) => {
                                if (selection.packageManager) {
                                    setMenuSelections(prev => ({
                                        ...prev,
                                        installPackage: selection.packageManager === 'bun' ? 1 : 0
                                    }));
                                }
                                handleInstallSelection(selection);
                            }}
                            onCancel={handleInstallMenuCancel}
                            initialPackageSelection={menuSelections.installPackage}
                        />
                    )}
                    {screen === 'manageInstallation' && (
                        <ManageInstallationMenu
                            installation={effectiveInstallation}
                            activeCommand={activeGlobalCommand}
                            onSelect={handleManageInstallationSelect}
                            onBack={() => {
                                setMenuSelections(prev => ({
                                    ...prev,
                                    main: getMainMenuInstallSelectionIndex(true, effectiveInstallation)
                                }));
                                setScreen('main');
                            }}
                        />
                    )}
                    {screen === 'uninstallOptions' && (
                        <UninstallMenu
                            installations={globalPackageInstallations}
                            onSelect={(selection) => {
                                handleUninstallSelection(selection, 'uninstallOptions');
                            }}
                            onBack={() => {
                                setScreen('manageInstallation');
                            }}
                        />
                    )}
                    {screen === 'updates' && (
                        <UpdateCheckerMenu
                            state={updateCheckerState}
                            onBack={() => {
                                setScreen(updatesReturnScreen);
                            }}
                            onRefresh={handleUpdateCheck}
                            onRunAction={handleRunUpdateAction}
                        />
                    )}
                    {screen === 'refreshInterval' && (
                        <RefreshIntervalMenu
                            currentInterval={settings.refreshSeconds ?? currentRefreshInterval}
                            supportsRefreshInterval={supportsRefreshInterval}
                            isClaudeInstalled={isClaudeInstalled}
                            gitCacheTtlSeconds={settings.gitCacheTtlSeconds}
                            terminalWidthCacheTtlSeconds={settings.terminalWidthCacheTtlSeconds}
                            stickyWidthSeconds={settings.stickyWidthSeconds}
                            maxLineWidth={settings.maxLineWidth}
                            customCommandCacheTtlSeconds={settings.customCommandCacheTtlSeconds}
                            onUpdate={(interval) => {
                                const previous = currentRefreshInterval;
                                // The interval is ccstatusline's, saved at once like Claude Code's,
                                // which draws as often as the shortest of it and the widgets' own
                                // asks. Nothing changes unless Claude Code's is written; a
                                // settings.json that didn't load waits for an explicit save.
                                const refresh = planGlobalRefresh(settings, configLoadError ? null : originalSettings, interval);
                                const claudeInterval = refresh.claudeInterval;
                                setCurrentRefreshInterval(claudeInterval);
                                void setRefreshInterval(claudeInterval)
                                    .then(async () => {
                                        // Other edits made meanwhile stay
                                        setSettings(current => (current ? applyGlobalRefresh(current, interval).settings : current));
                                        const saved = refresh.saved;
                                        if (saved) {
                                            await saveSettings(saved);
                                            setOriginalSettings(cloneSettings(saved));
                                        }
                                        setFlashMessage({
                                            text: '✓ Refresh interval updated',
                                            color: 'green'
                                        });
                                    }, () => {
                                        setCurrentRefreshInterval(previous);
                                        setFlashMessage({
                                            text: '✗ Failed to save refresh interval',
                                            color: 'red'
                                        });
                                    })
                                    .catch(() => {
                                        setFlashMessage({
                                            text: '✗ Could not save configuration',
                                            color: 'red'
                                        });
                                    });
                                setScreen('main');
                            }}
                            onGitCacheTtlUpdate={(ttlSeconds) => {
                                setSettings({
                                    ...settings,
                                    gitCacheTtlSeconds: ttlSeconds
                                });
                                setFlashMessage({
                                    text: '✓ Git cache TTL updated',
                                    color: 'green'
                                });
                                setScreen('main');
                            }}
                            onMaxLineWidthUpdate={(columns) => {
                                setSettings({
                                    ...settings,
                                    maxLineWidth: columns
                                });
                                setFlashMessage({
                                    text: columns === 0 ? '✓ Max line width removed' : '✓ Max line width updated',
                                    color: 'green'
                                });
                                setScreen('main');
                            }}
                            onStickyWidthHoldUpdate={(seconds) => {
                                setSettings({
                                    ...settings,
                                    stickyWidthSeconds: seconds
                                });
                                setFlashMessage({
                                    text: '✓ Sticky width hold updated',
                                    color: 'green'
                                });
                                setScreen('main');
                            }}
                            onTerminalWidthCacheTtlUpdate={(ttlSeconds) => {
                                setSettings({
                                    ...settings,
                                    terminalWidthCacheTtlSeconds: ttlSeconds
                                });
                                setFlashMessage({
                                    text: '✓ Terminal Width cache TTL updated',
                                    color: 'green'
                                });
                                setScreen('main');
                            }}
                            onCustomCommandCacheTtlUpdate={(ttlSeconds) => {
                                setSettings({
                                    ...settings,
                                    customCommandCacheTtlSeconds: ttlSeconds
                                });
                                setFlashMessage({
                                    text: '✓ Custom command cache TTL updated',
                                    color: 'green'
                                });
                                setScreen('main');
                            }}
                            onBack={() => {
                                setScreen('main');
                            }}
                        />
                    )}
                    {screen === 'widgetStyle' && (
                        <WidgetStyleSelector
                            settings={settings}
                            onUpdate={(updatedSettings) => {
                                setSettings(updatedSettings);
                            }}
                            onBack={() => {
                                setScreen('main');
                            }}
                        />
                    )}
                    {screen === 'powerline' && (
                        <PowerlineSetup
                            settings={settings}
                            powerlineFontStatus={powerlineFontStatus}
                            onUpdate={(updatedSettings) => {
                                setSettings(updatedSettings);
                            }}
                            onBack={() => {
                                setScreen('main');
                            }}
                            onInstallFonts={() => {
                                setInstallingFonts(true);
                                // Add a small delay to allow React to render the "Installing..." message
                                // before the blocking execSync calls in installPowerlineFonts
                                setTimeout(() => {
                                    void installPowerlineFonts().then((result) => {
                                        setInstallingFonts(false);
                                        setFontInstallMessage(result.message);
                                        // Refresh font status
                                        void checkPowerlineFontsAsync().then((asyncStatus) => {
                                            setPowerlineFontStatus(asyncStatus);
                                        });
                                    });
                                }, 50);
                            }}
                            installingFonts={installingFonts}
                            fontInstallMessage={fontInstallMessage}
                            onClearMessage={() => { setFontInstallMessage(null); }}
                        />
                    )}

                    {screen === 'exportConfig' && (
                        <ExportConfigDialog
                            initialPath={exportPath}
                            onExport={handleExportConfig}
                            onCancel={() => {
                                setExportPath(undefined);
                                setScreen('main');
                            }}
                        />
                    )}

                    {screen === 'importConfig' && (
                        <ImportConfigDialog
                            onFileChosen={(filePath) => { void handleImportFileChosen(filePath); }}
                            onCancel={() => { setScreen('main'); }}
                        />
                    )}

                    {screen === 'importPreview' && importValidation?.status === 'valid' && (
                        <ImportPreviewDialog
                            validation={importValidation}
                            currentSettings={settings}
                            onApply={(mode) => { handleImportApply(mode); }}
                            onCancel={() => {
                                setImportValidation(null);
                                setScreen('main');
                            }}
                        />
                    )}
                </Box>
            </Box>
        </PreviewRefreshContext.Provider>
    );
};

export function runTUI() {
    // Clear the terminal before starting the TUI
    process.stdout.write('\x1b[2J\x1b[H');
    // Ctrl+C is the App's: it asks before dropping unsaved changes
    const instance = render(<App />, { exitOnCtrlC: false });
    // ctrl+r under the dev reload supervisor: exit with the code that tells
    // it to start a fresh process, once Ink has restored the terminal
    void instance.waitUntilExit().finally(() => {
        if (isDevReloadRequested()) {
            process.exit(DEV_RELOAD_EXIT_CODE);
        }
    });
}
