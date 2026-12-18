import chalk from 'chalk';
import { randomUUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { pino, destination } from 'pino';
import { build as pinoPretty } from 'pino-pretty';
import {
  log as clackLog,
  spinner,
  progress,
  intro,
  outro,
} from '@clack/prompts';
import type { Logger as PinoLogger } from 'pino';
import type { SpinnerResult, ProgressResult } from '@clack/prompts';
import type { Writable } from 'node:stream';
import { globeBanner } from './globe/banner.js';

export type LogFormat = 'default' | 'json' | 'agent';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type ConsoleOutput = 'stdout' | 'stderr';

// Numeric ordering used to decide the quiet floor without lowering an
// already-more-restrictive level chosen via GT_LOG_LEVEL.
const LOG_LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

// Under --quiet, informational output is suppressed but warnings and errors
// still print, so the console never drops below this level.
const QUIET_FLOOR_LEVEL: LogLevel = 'warn';

// Without an explicit GT_LOG_FORMAT, CI and non-TTY output get plain agent
// lines instead of Clack's interactive rendering.
function getDefaultLogFormat(): LogFormat {
  const ci = process.env.CI;
  const isCI = !!ci && ci !== 'false' && ci !== '0';
  return isCI || !process.stdout.isTTY ? 'agent' : 'default';
}

// Mock spinner that logs to console instead of updating terminal UI
class MockSpinner implements SpinnerResult {
  private currentMessage: string = '';
  private logger: Logger;
  isCancelled: boolean = false;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  start(message?: string): void {
    if (message) {
      this.currentMessage = message;
      this.logger.info(`[Spinner] ${message}`);
    }
  }

  stop(message?: string): void {
    const msg = message || this.currentMessage;
    if (msg) {
      this.logger.info(`[Spinner] ${msg}`);
    }
    this.currentMessage = '';
  }

  cancel(message?: string): void {
    this.stop(message);
  }

  error(message?: string): void {
    this.stop(message);
  }

  clear(): void {
    this.currentMessage = '';
  }

  message(message?: string): void {
    if (message) {
      this.currentMessage = message;
      this.logger.info(`[Spinner] ${message}`);
    }
  }
}

// Mock progress bar that logs to console instead of updating terminal UI
class MockProgress implements ProgressResult {
  private max: number;
  private current: number = 0;
  private logger: Logger;
  isCancelled: boolean = false;

  constructor(max: number, logger: Logger) {
    this.max = max;
    this.logger = logger;
  }

  start(message?: string): void {
    const msg = message || 'Starting progress';
    this.logger.info(`[Progress] ${msg} (0/${this.max})`);
  }

  stop(message?: string): void {
    const msg = message || 'Complete';
    this.logger.info(`[Progress] ${msg} (${this.current}/${this.max})`);
  }

  cancel(message?: string): void {
    this.stop(message);
  }

  error(message?: string): void {
    this.stop(message);
  }

  clear(): void {}

  message(message?: string): void {
    if (message) {
      this.logger.info(`[Progress] ${message} (${this.current}/${this.max})`);
    }
  }

  advance(amount: number, message?: string): void {
    this.current += amount;
    const msg = message || 'Progress';
    this.logger.info(`[Progress] ${msg} (${this.current}/${this.max})`);
  }
}

/**
 * GT_LOG_FORMAT: default | json | agent. If unset, defaults to agent in CI
 * or when stdout is not a TTY, and to default otherwise.
 * - If default, logs will be pretty-printed using @clack/prompts.
 * - If json, logs will be written in JSON format to the console.
 * - If agent, logs will be written as plain `[time] LEVEL: msg` lines.
 * GT_LOG_FILE: If specified, logs will be written to the file.
 * GT_LOG_LEVEL: The level of logs to write. If not specified, defaults to 'info'.
 * - Valid levels: debug, info, warn, error.
 */
class Logger {
  private static instance: Logger;
  private pinoLogger: PinoLogger | null = null;
  private fileLogger: PinoLogger | null = null;
  private logFormat: LogFormat;
  private logLevel: LogLevel;
  private quiet = false;
  private animatedProgress = true;
  private consoleOutput: ConsoleOutput = 'stdout';
  // One JSON console logger per stream so switching direction within a
  // process reuses the existing SonicBoom instead of recreating it.
  private consoleLoggers: Partial<Record<ConsoleOutput, PinoLogger>> = {};
  // Clack writes to stdout unless told otherwise; unset keeps its default so
  // ordinary commands are untouched while stderr routing redirects it.
  private clackOutput: { output: Writable } | undefined;

  private constructor() {
    // Read configuration from environment variables
    const format = (
      process.env.GT_LOG_FORMAT || getDefaultLogFormat()
    ).toLowerCase() as LogFormat;
    const logFile = process.env.GT_LOG_FILE;
    const logLevel = process.env.GT_LOG_LEVEL || 'info';

    if (format !== 'default' && format !== 'json' && format !== 'agent') {
      console.error('Invalid log format');
      process.exit(1);
    }
    if (
      logLevel !== 'debug' &&
      logLevel !== 'info' &&
      logLevel !== 'warn' &&
      logLevel !== 'error'
    ) {
      console.error('Invalid log level');
      process.exit(1);
    }

    this.logFormat = format;
    this.logLevel = logLevel as LogLevel;

    // Console output (stdout) - only for JSON and agent formats
    // For 'default' format, we use @clack/prompts directly
    if (format !== 'default') {
      this.pinoLogger = this.createConsoleLogger(process.stdout.fd, logLevel);
      this.consoleLoggers.stdout = this.pinoLogger;
    }

    // File output (if specified) - always JSON format
    if (logFile) {
      this.fileLogger = this.createPinoLogger(logFile, logLevel);
    }
  }

  private createPinoLogger(dest: number | string, level: string): PinoLogger {
    return pino(
      {
        level,
        mixin: () => ({
          logId: randomUUID(),
        }),
      },
      destination(dest)
    );
  }

  private createConsoleLogger(fd: number, level: string): PinoLogger {
    if (this.logFormat === 'json') {
      return this.createPinoLogger(fd, level);
    }
    // Synchronous, in-thread pretty printing so lines are not lost when the
    // CLI exits via process.exit().
    return pino(
      { level },
      pinoPretty({
        destination: fd,
        sync: true,
        colorize: false,
        translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
        ignore: 'pid,hostname',
        messageFormat: (log, messageKey) =>
          stripVTControlCharacters(String(log[messageKey])),
      })
    );
  }

  static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  /**
   * Route console output (Clack chatter and the JSON console logger) to
   * stdout (the historical default) or stderr, so a command whose stdout is
   * machine-readable can keep diagnostics off it. Reversible per invocation;
   * a no-op when the direction is unchanged. The JSON logger keeps its
   * current level and is flushed before switching. File logging is unaffected.
   */
  setConsoleOutput(output: ConsoleOutput): void {
    if (output === this.consoleOutput) return;
    this.consoleOutput = output;
    this.clackOutput =
      output === 'stderr' ? { output: process.stderr } : undefined;
    if (this.pinoLogger) {
      this.pinoLogger.flush();
      const next =
        this.consoleLoggers[output] ??
        this.createConsoleLogger(process[output].fd, this.pinoLogger.level);
      next.level = this.pinoLogger.level;
      this.consoleLoggers[output] = next;
      this.pinoLogger = next;
    }
  }

  /**
   * Enable or disable quiet mode. When quiet, informational chatter
   * (info/step/success/message/debug/trace, spinners, progress bars, and
   * command intro/outro markers) is suppressed on the console, while warnings
   * and errors still print. Quiet wins over GT_LOG_LEVEL but never lowers an
   * already-more-restrictive level. File logging is unaffected so an explicit
   * GT_LOG_FILE still captures everything.
   */
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    if (this.pinoLogger) {
      this.pinoLogger.level = quiet
        ? LOG_LEVEL_RANK[this.logLevel] > LOG_LEVEL_RANK[QUIET_FLOOR_LEVEL]
          ? this.logLevel
          : QUIET_FLOOR_LEVEL
        : this.logLevel;
    }
  }

  /**
   * Noninteractive setup reports progress as plain log lines instead of
   * redrawing spinners and progress bars on the console. Returns the previous
   * mode so a run can restore it.
   */
  setAnimatedProgress(animated: boolean): boolean {
    const previous = this.animatedProgress;
    this.animatedProgress = animated;
    return previous;
  }

  isQuiet(): boolean {
    return this.quiet;
  }

  // While the banner animates, progress lines wait under the globe, shown
  // one at a time on its status line; warnings and errors land it instead.
  private progress(message: string, print: () => void): void {
    if (this.underBanner()) globeBanner.note(message, print);
    else print();
  }

  // Whether the animated banner holds the stream console output goes to.
  private underBanner(): boolean {
    return globeBanner.holds(
      this.consoleOutput === 'stderr' ? process.stderr : process.stdout
    );
  }

  getLogFormat(): LogFormat {
    return this.logFormat;
  }

  // Standard logging methods
  trace(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        // @clack/prompts doesn't have trace, use message
        clackLog.message(message, {
          symbol: chalk.dim('•'),
          ...this.clackOutput,
        });
      } else {
        this.pinoLogger?.trace(message);
      }
    }
    this.fileLogger?.trace(message);
  }

  debug(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        // @clack/prompts doesn't have debug, use message
        clackLog.message(message, {
          symbol: chalk.dim('◆'),
          ...this.clackOutput,
        });
      } else {
        this.pinoLogger?.debug(message);
      }
    }
    this.fileLogger?.debug(message);
  }

  info(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        this.progress(message, () => clackLog.info(message, this.clackOutput));
      } else {
        this.pinoLogger?.info(message);
      }
    }
    this.fileLogger?.info(message);
  }

  warn(message: string): void {
    if (this.logFormat === 'default') {
      clackLog.warn(message, this.clackOutput);
    } else {
      this.pinoLogger?.warn(message);
    }
    this.fileLogger?.warn(message);
  }

  error(message: string): void {
    if (this.logFormat === 'default') {
      clackLog.error(message, this.clackOutput);
    } else {
      this.pinoLogger?.error(message);
    }
    this.fileLogger?.error(message);
  }

  fatal(message: string): void {
    if (this.logFormat === 'default') {
      // @clack/prompts doesn't have fatal, use error
      clackLog.error(message, this.clackOutput);
    } else {
      this.pinoLogger?.fatal(message);
    }
    this.fileLogger?.fatal(message);
  }

  silent(message: string): void {
    // Silent doesn't log to console, only to file
    this.fileLogger?.silent(message);
  }

  // @clack/prompts specific methods (for 'default' format)
  success(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        this.progress(message, () =>
          clackLog.success(message, this.clackOutput)
        );
      } else {
        this.pinoLogger?.info(message); // Map to info for non-default formats
      }
    }
    this.fileLogger?.info(message);
  }

  step(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        this.progress(message, () => clackLog.step(message, this.clackOutput));
      } else {
        this.pinoLogger?.info(message); // Map to info for non-default formats
      }
    }
    this.fileLogger?.info(message);
  }

  message(message: string, symbol?: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        this.progress(message, () =>
          clackLog.message(
            message,
            symbol ? { symbol, ...this.clackOutput } : this.clackOutput
          )
        );
      } else {
        this.pinoLogger?.info(message); // Map to info for non-default formats
      }
    }
    this.fileLogger?.info(message);
  }

  // Spinner functionality
  createSpinner(indicator: 'dots' | 'timer' = 'timer'): SpinnerResult {
    // Quiet mode suppresses spinner UI; the mock routes through the gated
    // info() so nothing reaches the console while file logging is preserved.
    if (this.quiet || !this.animatedProgress) {
      return new MockSpinner(this);
    }
    if (this.logFormat === 'default') {
      const create = () => spinner({ indicator, ...this.clackOutput });
      // While the banner animates, spinner messages show under the globe.
      return this.underBanner() ? globeBanner.spinner(create) : create();
    } else {
      return new MockSpinner(this);
    }
  }

  // Progress bar functionality
  createProgressBar(total: number): ProgressResult {
    if (this.quiet || !this.animatedProgress) {
      return new MockProgress(total, this);
    }
    if (this.logFormat === 'default') {
      const create = () => progress({ max: total, ...this.clackOutput });
      // A progress bar takes over the terminal, so it starts after landing.
      return this.underBanner() ? globeBanner.progress(create) : create();
    } else {
      return new MockProgress(total, this);
    }
  }

  // Command start/end markers
  startCommand(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        intro(chalk.cyan(message), this.clackOutput);
      } else {
        this.info(`╭─ ${message}`);
      }
    }
    this.fileLogger?.info(`[START] ${message}`);
  }

  endCommand(message: string): void {
    if (!this.quiet) {
      if (this.logFormat === 'default') {
        outro(chalk.cyan(message), this.clackOutput);
      } else {
        this.info(`╰─ ${message}`);
      }
    }
    this.fileLogger?.info(`[END] ${message}`);
  }

  // Flush logs to ensure they're written before process exit
  flush(): void {
    this.pinoLogger?.flush();
    this.fileLogger?.flush();
  }
}

export const logger = Logger.getInstance();
