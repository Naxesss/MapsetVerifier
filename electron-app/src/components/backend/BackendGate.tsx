import {
  MantineProvider,
  Alert,
  Button,
  Text,
  Container,
  Flex,
  Code,
  CopyButton,
  ScrollArea,
  Tooltip,
  Loader,
  Stack,
} from '@mantine/core';
import { IconAlertCircle, IconCheck, IconCopy, IconTerminal2 } from '@tabler/icons-react';
import React, { useEffect, useState, useRef, useCallback, useReducer, ReactNode } from 'react';
import { BACKEND_BASE_URL } from '../../Constants.ts';
import { useSettings } from '../../context/SettingsContext';
import { cssVarResolver } from '../../theme/cssVarResolver';
import { useAppTheme } from '../../theme/useAppTheme';

interface BackendGateProps {
  children: ReactNode;
  healthTimeoutMs?: number;
  probeIntervalMs?: number;
}

declare global {
  interface Window {
    __BACKEND_GATE__?: { ready: boolean };
  }
}

/** Plenty to diagnose a failed start with, without a stuck start growing forever. */
const MAX_SIDECAR_LOG_LINES = 1000;

/** How long to wait for a backend that isn't running, in case it is started separately. */
const NOT_RUNNING_TIMEOUT_MS = 5000;

/** After this long, the loading screen explains that starting can take a while. */
const SLOW_START_MS = 8000;

type Status = 'idle' | 'starting' | 'ready' | 'error';
type Stage = 'init' | 'health' | 'slow' | 'ready';

const stageText: Record<Stage, string> = {
  init: 'Initializing…',
  health: 'Loading services…',
  slow: 'Still loading, this can take a bit longer.',
  ready: 'Ready!',
};

interface GateState {
  status: Status;
  stage: Stage;
  errorMsg: string | null;
}

const initialGateState: GateState = { status: 'idle', stage: 'init', errorMsg: null };

type GateAction =
  | { type: 'reset' }
  | { type: 'stage'; stage: Stage }
  | { type: 'status'; status: Status }
  | { type: 'ready' }
  | { type: 'error'; message: string };

function gateReducer(state: GateState, action: GateAction): GateState {
  switch (action.type) {
    case 'reset':
      return initialGateState;
    case 'stage':
      return { ...state, stage: action.stage };
    case 'status':
      return { ...state, status: action.status };
    case 'ready':
      return { status: 'ready', stage: 'ready', errorMsg: null };
    case 'error':
      return { status: 'error', stage: 'init', errorMsg: action.message };
    default:
      return state;
  }
}

function logStartup(message: string, isDone = false) {
  window.electronAPI?.backend.logStartup(message, isDone).catch(() => {});
}

/** Asks the backend whether it is up. Returns `ok`, or why it isn't. */
async function checkHealth(baseUrl: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/health`, {
      signal: controller.signal,
    });

    return res.ok ? 'ok' : `status ${res.status}`;
  } catch (e) {
    if (controller.signal.aborted) return `no answer within ${timeoutMs} ms`;
    return e instanceof Error ? e.message : String(e);
  } finally {
    clearTimeout(timeout);
  }
}

/** Whether the app's own backend process is running, false when there is none (e.g. in a browser). */
async function isBackendRunning(): Promise<boolean> {
  try {
    return (await window.electronAPI?.backend.status())?.running ?? false;
  } catch {
    return false;
  }
}

/**
 * Waits for the backend to respond. How long it needs to start differs a lot per computer and start,
 * so this keeps waiting for as long as the process is running.
 */
async function waitForBackend(
  timeoutMs: number,
  intervalMs: number
): Promise<'ready' | 'stopped' | 'timeout'> {
  const start = Date.now();
  let hasRun = false;
  let checks = 0;
  let lastState = '';

  while (true) {
    const running = await isBackendRunning();
    const health = await checkHealth(BACKEND_BASE_URL, 2500);
    const elapsedMs = Date.now() - start;
    checks += 1;

    // Only what changes, the same answer twice a second would bury the rest.
    const state = `${health}, process ${running ? 'running' : 'not running'}`;
    if (state !== lastState) {
      logStartup(`Health check ${checks}, ${elapsedMs} ms after starting to wait: ${state}`);
      lastState = state;
    }

    if (health === 'ok') return 'ready';
    if (!running && (hasRun || elapsedMs >= NOT_RUNNING_TIMEOUT_MS)) return 'stopped';
    if (elapsedMs >= timeoutMs) return 'timeout';

    hasRun ||= running;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

const BackendGate: React.FC<BackendGateProps> = ({
  children,
  healthTimeoutMs = 60000,
  probeIntervalMs = 500,
}) => {
  const { settings, loaded } = useSettings();
  const theme = useAppTheme();

  const [{ status, stage, errorMsg }, dispatch] = useReducer(gateReducer, initialGateState);
  const [sidecarLogs, setSidecarLogs] = useState<string[]>([]);

  const startingRef = useRef(false);

  const isProd = import.meta.env.PROD;
  const shouldGate = !loaded ? null : isProd || settings.gateInDev;

  const appendLog = useCallback((line: string) => {
    setSidecarLogs((prev) => [...prev.slice(-(MAX_SIDECAR_LOG_LINES - 1)), line]);
  }, []);

  const markReady = useCallback((persist = true) => {
    dispatch({ type: 'ready' });
    setSidecarLogs([]);

    if (persist) {
      window.__BACKEND_GATE__ = { ready: true };
    }
  }, []);

  const markError = useCallback((message: string) => {
    dispatch({ type: 'error', message });
    window.__BACKEND_GATE__ = { ready: false };
  }, []);

  const reset = useCallback(() => {
    dispatch({ type: 'reset' });
  }, []);

  const startBackend = useCallback(async () => {
    if (startingRef.current) return;

    if (!shouldGate) {
      markReady(false);
      return;
    }

    if (window.__BACKEND_GATE__?.ready) {
      markReady();
      return;
    }

    startingRef.current = true;
    reset();
    setSidecarLogs([]);

    const slowTimer = setTimeout(() => dispatch({ type: 'stage', stage: 'slow' }), SLOW_START_MS);

    try {
      dispatch({ type: 'status', status: 'starting' });

      await window.electronAPI?.backend.start({
        customChecksEnabled: settings.customChecksEnabled,
      });

      dispatch({ type: 'stage', stage: 'health' });

      const result = await waitForBackend(healthTimeoutMs, probeIntervalMs);
      logStartup(`Finished waiting: ${result}`, result === 'ready');

      if (result === 'stopped') {
        throw new Error('Mapset Verifier stopped while it was starting.');
      }

      if (result === 'timeout') {
        throw new Error('Application failed to load within the expected time.');
      }

      markReady();
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);

      console.error(e);
      markError(message);
    } finally {
      clearTimeout(slowTimer);
      startingRef.current = false;
    }
  }, [shouldGate, healthTimeoutMs, probeIntervalMs, markReady, markError, reset]);

  // The logs only show on the failed-to-load screen, so they aren't needed once the app is running.
  const collectLogs = !!shouldGate && status !== 'ready';

  useEffect(() => {
    if (!collectLogs) return;

    const off = window.electronAPI?.backend.onLog(appendLog);

    return () => {
      off?.();
    };
  }, [appendLog, collectLogs]);

  useEffect(() => {
    if (!shouldGate) return;

    let cancelled = false;

    void Promise.resolve().then(() => {
      if (cancelled) return;
      reset();
      startBackend();
    });

    return () => {
      cancelled = true;
    };
  }, [shouldGate, reset, startBackend]);

  if (shouldGate === null) {
    return null;
  }

  if (!shouldGate) {
    return <>{children}</>;
  }

  if (status === 'ready' && window.__BACKEND_GATE__?.ready) {
    return <>{children}</>;
  }

  const starting = status === 'idle' || status === 'starting';

  return (
    <MantineProvider defaultColorScheme="dark" theme={theme} cssVariablesResolver={cssVarResolver}>
      <Container size="sm" pt="calc(var(--mv-top-bar-height) + var(--mantine-spacing-xl))">
        {starting && (
          <Stack
            h="100%"
            mih={280}
            justify="center"
            align="center"
            gap="sm"
            style={{ textAlign: 'center' }}
          >
            <Loader
              size={112}
              style={{
                opacity: 0.22,
                color: 'var(--mantine-color-primary-2)',
                userSelect: 'none',
                pointerEvents: 'none',
              }}
            />
            <Text fw={700} size="lg">
              Starting Mapset Verifier
            </Text>
            <Text size="sm" c="dimmed">
              {stageText[stage]}
            </Text>
          </Stack>
        )}

        {status === 'error' && (
          <Flex direction="column" gap="md">
            <Alert
              icon={<IconAlertCircle />}
              title="Application failed to load"
              color="red"
              variant="filled"
            >
              <Text size="sm" mb="xs" style={{ whiteSpace: 'pre-wrap' }}>
                {errorMsg}
              </Text>
            </Alert>

            {sidecarLogs.length > 0 && (
              <Alert
                icon={<IconTerminal2 />}
                title="Diagnostic output"
                color="gray"
                variant="light"
              >
                <Flex direction="column" gap="xs">
                  <ScrollArea.Autosize mah={200}>
                    <Code
                      block
                      style={{
                        whiteSpace: 'pre-wrap',
                        fontSize: 'var(--mantine-font-size-xs)',
                      }}
                    >
                      {sidecarLogs.join('\n')}
                    </Code>
                  </ScrollArea.Autosize>

                  <CopyButton value={`Error: ${errorMsg ?? ''}\n\n${sidecarLogs.join('\n')}`}>
                    {({ copied, copy }) => (
                      <Tooltip label={copied ? 'Copied' : 'Copy output'}>
                        <Button
                          size="xs"
                          variant="light"
                          color={copied ? 'teal' : 'gray'}
                          onClick={copy}
                          leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        >
                          {copied ? 'Copied' : 'Copy to clipboard'}
                        </Button>
                      </Tooltip>
                    )}
                  </CopyButton>
                </Flex>
              </Alert>
            )}

            <Flex gap="sm">
              <Button size="xs" onClick={startBackend}>
                Retry
              </Button>
            </Flex>
          </Flex>
        )}
      </Container>
    </MantineProvider>
  );
};

export default BackendGate;
