/* eslint-disable no-console */
import { LogLevel as LogLevelType } from '../config/pluginConfig';

/**
 * Logger for the GT Babel plugin
 */
export class Logger {
  private logLevel: LogLevelType;
  private static readonly LOG_LEVELS: Record<LogLevelType, number> = {
    silent: 0,
    error: 1,
    warn: 2,
    info: 3,
    debug: 4,
  };

  constructor(logLevel: LogLevelType) {
    this.logLevel = logLevel;
  }

  logError(message: string): void {
    if (this.shouldLog('error')) {
      console.error(`[gt-compiler] ERROR: ${message}`);
    }
  }

  logWarning(message: string): void {
    if (this.shouldLog('warn')) {
      console.warn(`[gt-compiler] WARN: ${message}`);
    }
  }

  logInfo(message: string): void {
    if (this.shouldLog('info')) {
      console.info(`[gt-compiler] INFO: ${message}`);
    }
  }

  logDebug(message: string): void {
    if (this.shouldLog('debug')) {
      console.log(`[gt-compiler] DEBUG: ${message}`);
    }
  }

  shouldLog(level: LogLevelType): boolean {
    // Silent mode blocks all logging, including silent itself
    if (this.logLevel === 'silent') {
      return false;
    }

    const currentLevel = Logger.LOG_LEVELS[this.logLevel];
    const messageLevel = Logger.LOG_LEVELS[level];
    return messageLevel <= currentLevel;
  }
}
