import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

// Mock @clack/prompts so we can assert exactly which chatter reaches the
// human (default-format) output path.
const clack = vi.hoisted(() => ({
  text: vi.fn(),
  select: vi.fn(),
  confirm: vi.fn(),
  multiselect: vi.fn(),
  isCancel: vi.fn(() => false),
  cancel: vi.fn(),
  log: {
    message: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    step: vi.fn(),
  },
  spinner: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    message: vi.fn(),
    isCancelled: false,
  })),
  progress: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    message: vi.fn(),
    advance: vi.fn(),
    isCancelled: false,
  })),
  intro: vi.fn(),
  outro: vi.fn(),
}));

vi.mock('@clack/prompts', () => clack);

// Mock pino so we can inspect the level the JSON console logger is created
// with and the level --quiet forces it to.
const pinoState = vi.hoisted(() => ({
  instances: [] as Array<{ level?: string; info: Mock }>,
  optionsLog: [] as Array<{ level?: string }>,
}));

const pinoMock = vi.hoisted(() => {
  const makeInstance = (opts?: { level?: string }) => {
    const inst = {
      level: opts?.level,
      trace: vi.fn(),
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      fatal: vi.fn(),
      silent: vi.fn(),
      flush: vi.fn(),
    };
    return inst;
  };
  const pino = vi.fn((opts?: { level?: string }) => {
    pinoState.optionsLog.push({ level: opts?.level });
    const inst = makeInstance(opts);
    pinoState.instances.push(inst);
    return inst;
  });
  return { pino, destination: vi.fn(() => ({})) };
});

vi.mock('pino', () => pinoMock);

// Each test loads a fresh logger singleton in the default format.
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  pinoState.instances.length = 0;
  pinoState.optionsLog.length = 0;
  vi.stubEnv('GT_LOG_FORMAT', 'default');
  vi.stubEnv('GT_LOG_LEVEL', '');
  vi.stubEnv('GT_LOG_FILE', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('quiet flag: clack chatter gating (default format)', () => {
  it('suppresses info/step/success/message chatter under quiet', async () => {
    const { logger } = await import('../logger.js');
    logger.setQuiet(true);

    logger.info('an info');
    logger.step('a step');
    logger.success('a success');
    logger.message('a message');
    logger.debug('a debug');
    logger.startCommand('start');
    logger.endCommand('end');

    expect(clack.log.info).not.toHaveBeenCalled();
    expect(clack.log.step).not.toHaveBeenCalled();
    expect(clack.log.success).not.toHaveBeenCalled();
    expect(clack.log.message).not.toHaveBeenCalled();
    expect(clack.intro).not.toHaveBeenCalled();
    expect(clack.outro).not.toHaveBeenCalled();
  });

  it('still emits warnings and errors under quiet', async () => {
    const { logger } = await import('../logger.js');
    logger.setQuiet(true);

    logger.warn('a warning');
    logger.error('an error');

    expect(clack.log.warn).toHaveBeenCalledWith('a warning', undefined);
    expect(clack.log.error).toHaveBeenCalledWith('an error', undefined);
  });

  it('emits chatter normally when not quiet', async () => {
    const { logger } = await import('../logger.js');

    logger.info('an info');
    logger.step('a step');
    logger.success('a success');

    expect(clack.log.info).toHaveBeenCalledWith('an info', undefined);
    expect(clack.log.step).toHaveBeenCalledWith('a step', undefined);
    expect(clack.log.success).toHaveBeenCalledWith('a success', undefined);
  });

  it('routes clack output to stderr and back to its default per setConsoleOutput()', async () => {
    const { logger } = await import('../logger.js');
    logger.setConsoleOutput('stderr');

    logger.info('an info');
    logger.warn('a warning');
    logger.startCommand('start');
    logger.createSpinner();

    const stderr = { output: process.stderr };
    expect(clack.log.info).toHaveBeenCalledWith('an info', stderr);
    expect(clack.log.warn).toHaveBeenCalledWith('a warning', stderr);
    expect(clack.intro).toHaveBeenCalledWith(expect.any(String), stderr);
    expect(clack.spinner).toHaveBeenCalledWith(expect.objectContaining(stderr));

    logger.setConsoleOutput('stdout');
    logger.info('back to default');
    expect(clack.log.info).toHaveBeenLastCalledWith(
      'back to default',
      undefined
    );
  });

  it('returns a silent spinner that emits nothing under quiet', async () => {
    const { logger } = await import('../logger.js');
    logger.setQuiet(true);

    const sp = logger.createSpinner();
    sp.start('working');
    sp.message('still working');
    sp.stop('done');

    expect(clack.spinner).not.toHaveBeenCalled();
    expect(clack.log.info).not.toHaveBeenCalled();
  });

  it('reports quiet state via isQuiet()', async () => {
    const { logger } = await import('../logger.js');
    expect(logger.isQuiet()).toBe(false);
    logger.setQuiet(true);
    expect(logger.isQuiet()).toBe(true);
  });
});

describe('quiet flag: displayHeader banner gating (default format)', () => {
  it('prints the ASCII banner when not quiet but nothing when quiet', async () => {
    const { logger } = await import('../logger.js');
    const { displayHeader } = await import('../logging.js');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    displayHeader('Doing a thing...');
    expect(logSpy).toHaveBeenCalled();

    logSpy.mockClear();
    logger.setQuiet(true);
    displayHeader('Doing a thing...');
    expect(logSpy).not.toHaveBeenCalled();

    logSpy.mockRestore();
  });

  it('still writes the [START] file-log marker under quiet', async () => {
    vi.stubEnv('GT_LOG_FILE', '/tmp/gt-quiet-marker-test.log');
    const { logger } = await import('../logger.js');
    const { displayHeader } = await import('../logging.js');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    logger.setQuiet(true);
    displayHeader('Doing a thing...');

    // Console stays silent: no banner, no clack intro.
    expect(logSpy).not.toHaveBeenCalled();
    expect(clack.intro).not.toHaveBeenCalled();
    // But the file log still gets its [START] marker, so [END] from
    // endCommand never appears unpaired.
    const fileInfoCalls = pinoState.instances.flatMap((inst) =>
      inst.info.mock.calls.map((call) => call[0])
    );
    expect(fileInfoCalls).toContain('[START] Doing a thing...');

    logSpy.mockRestore();
  });
});

describe('quiet flag: pino level gating (json format)', () => {
  beforeEach(() => {
    vi.stubEnv('GT_LOG_FORMAT', 'json');
  });

  it('honors GT_LOG_LEVEL when constructing the console logger', async () => {
    vi.stubEnv('GT_LOG_LEVEL', 'debug');
    await import('../logger.js');
    expect(pinoState.optionsLog[0]?.level).toBe('debug');
  });

  it('raises the pino level to warn under quiet (quiet wins over GT_LOG_LEVEL=debug)', async () => {
    vi.stubEnv('GT_LOG_LEVEL', 'debug');
    const { logger } = await import('../logger.js');
    expect(pinoState.instances[0]?.level).toBe('debug');
    logger.setQuiet(true);
    expect(pinoState.instances[0]?.level).toBe('warn');
  });

  it('defaults to info then warn under quiet when GT_LOG_LEVEL is unset', async () => {
    vi.stubEnv('GT_LOG_LEVEL', '');
    const { logger } = await import('../logger.js');
    expect(pinoState.instances[0]?.level).toBe('info');
    logger.setQuiet(true);
    expect(pinoState.instances[0]?.level).toBe('warn');
  });

  it('does not lower an already-restrictive level (error stays error under quiet)', async () => {
    vi.stubEnv('GT_LOG_LEVEL', 'error');
    const { logger } = await import('../logger.js');
    logger.setQuiet(true);
    expect(pinoState.instances[0]?.level).toBe('error');
  });

  it('switches the console logger between stderr and stdout, keeping level and reusing instances', async () => {
    vi.stubEnv('GT_LOG_LEVEL', 'debug');
    const { logger } = await import('../logger.js');
    expect(pinoMock.destination).toHaveBeenLastCalledWith(1);
    const [stdoutLogger] = pinoState.instances;

    logger.setConsoleOutput('stderr');
    logger.setConsoleOutput('stderr');
    logger.warn('a warning');

    expect(stdoutLogger?.flush).toHaveBeenCalledOnce();
    expect(pinoMock.destination).toHaveBeenLastCalledWith(2);
    expect(pinoState.instances).toHaveLength(2);
    const stderrLogger = pinoState.instances[1];
    expect(stderrLogger?.level).toBe('debug');
    expect(stderrLogger?.warn).toHaveBeenCalledWith('a warning');
    expect(stdoutLogger?.warn).not.toHaveBeenCalled();

    // Quiet raised the level while on stderr; the level follows the switch
    // back and the original stdout logger is reused rather than recreated.
    logger.setQuiet(true);
    logger.setConsoleOutput('stdout');
    logger.warn('back on stdout');
    expect(pinoState.instances).toHaveLength(2);
    expect(stderrLogger?.flush).toHaveBeenCalledOnce();
    expect(stdoutLogger?.level).toBe('warn');
    expect(stdoutLogger?.warn).toHaveBeenCalledWith('back on stdout');
    expect(stderrLogger?.warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['stop', 'Complete'],
    ['cancel', 'Cancelled'],
    ['error', 'Failed'],
  ] as const)(
    'logs a %s-specific outcome when a progress bar ends without a message',
    async (method, outcome) => {
      const { logger } = await import('../logger.js');
      const progress = logger.createProgressBar(5);
      progress.advance(1);
      progress[method]();
      expect(pinoState.instances[0]?.info).toHaveBeenLastCalledWith(
        `[Progress] ${outcome} (1/5)`
      );
    }
  );

  it('still routes warnings and errors to pino under quiet', async () => {
    vi.stubEnv('GT_LOG_LEVEL', 'debug');
    const { logger } = await import('../logger.js');
    logger.setQuiet(true);
    logger.warn('a warning');
    logger.error('an error');
    expect(pinoState.instances[0]?.warn).toHaveBeenCalledWith('a warning');
    expect(pinoState.instances[0]?.error).toHaveBeenCalledWith('an error');
  });
});
