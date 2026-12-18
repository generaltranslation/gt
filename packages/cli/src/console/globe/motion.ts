import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

type BannerMode = 'animate' | 'static' | 'text';

export type BannerDecision = {
  mode: BannerMode;
  /** Whether anything may move at all, spinners included. */
  motion: boolean;
  reason: string | null;
};

export type BannerStream = {
  isTTY?: boolean;
  rows?: number;
  columns?: number;
};

const GLOBE_COLUMNS = 50;
// The animation redraws a 26-line block (globe and status line) by moving the
// cursor up over it, so the block and the cursor's line must fit on screen.
// The header and command output print after the globe lands and need no room.
const MIN_ANIMATED_ROWS = 30;
const OS_CHECK_TIMEOUT_MS = 300;

const isSet = (value: string | undefined): value is string =>
  value !== undefined && value !== '';
const isOn = (value: string | undefined) =>
  isSet(value) && !/^(0|false|no|off)$/i.test(value);

/** The user-level settings file: $XDG_CONFIG_HOME/gt/config.json. */
function getUserConfigPath(env: NodeJS.ProcessEnv = process.env) {
  // XDG Base Directory spec: relative XDG_* values are invalid and ignored.
  const configHome = env.XDG_CONFIG_HOME;
  return path.join(
    configHome && path.isAbsolute(configHome)
      ? configHome
      : path.join(homedir(), '.config'),
    'gt',
    'config.json'
  );
}

function userConfigTurnsAnimationOff(env: NodeJS.ProcessEnv): boolean {
  try {
    const config: unknown = JSON.parse(
      readFileSync(getUserConfigPath(env), 'utf8')
    );
    return (
      typeof config === 'object' &&
      config !== null &&
      'animation' in config &&
      config.animation === false
    );
  } catch {
    // A missing or unreadable settings file leaves the default on.
    return false;
  }
}

/** Reads the OS "Reduce motion" setting where that is cheap (macOS, GNOME). */
function systemReducesMotion(
  platform: NodeJS.Platform = process.platform
): boolean {
  const read = (command: string, args: string[]) => {
    const result = spawnSync(command, args, {
      encoding: 'utf8',
      timeout: OS_CHECK_TIMEOUT_MS,
    });
    return result.status === 0 ? result.stdout.trim() : undefined;
  };
  if (platform === 'darwin') {
    // The key is absent until the setting has been turned on once.
    return (
      read('defaults', [
        'read',
        'com.apple.universalaccess',
        'reduceMotion',
      ]) === '1'
    );
  }
  if (platform === 'linux') {
    return (
      read('gsettings', [
        'get',
        'org.gnome.desktop.interface',
        'enable-animations',
      ]) === 'false'
    );
  }
  return false;
}

/**
 * This process's group and the terminal's foreground group, where they can
 * be read cheaply (Linux /proc, ps elsewhere); undefined on Windows, which
 * has no job control, or when unknown.
 */
export function readProcessGroups(
  platform: NodeJS.Platform = process.platform
): { group: number; foreground: number } | undefined {
  if (platform === 'win32') return undefined;
  try {
    let fields: [group: string | undefined, foreground: string | undefined];
    if (platform === 'linux') {
      // Fields after the command name: state ppid pgrp session tty tpgid ...
      const stat = readFileSync('/proc/self/stat', 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      fields = [rest[2], rest[5]];
    } else {
      const result = spawnSync(
        'ps',
        ['-o', 'pgid=,tpgid=', '-p', String(process.pid)],
        { encoding: 'utf8', timeout: OS_CHECK_TIMEOUT_MS }
      );
      if (result.status !== 0) return undefined;
      const [pgid, tpgid] = result.stdout.trim().split(/\s+/);
      fields = [pgid, tpgid];
    }
    const group = Number(fields[0]);
    const foreground = Number(fields[1]);
    return group > 0 && foreground > 0 ? { group, foreground } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether this process is the terminal's foreground job. A background job
 * (`gt … &`) must not animate: switching the terminal to raw mode stops it
 * with SIGTTOU, and it would draw over whatever the user is typing.
 */
function isForegroundProcess(
  platform: NodeJS.Platform = process.platform
): boolean {
  const groups = readProcessGroups(platform);
  // Unknown means assume the usual case, a foreground command.
  return !groups || groups.group === groups.foreground;
}

export type DecideBannerOptions = {
  stream: BannerStream;
  /** False when the command ran with --no-animation. */
  animationFlag?: boolean;
  env?: NodeJS.ProcessEnv;
  reducesMotion?: () => boolean;
  inForeground?: () => boolean;
};

/**
 * Decides once, before the first frame, how the banner shows: animated, as
 * the static globe (the animation's landing frame), or as the text header
 * alone. Like other animated CLIs it never animates where it can't (no TTY,
 * TERM=dumb, CI) and lets users opt out per run, per shell or for good.
 */
export function decideBanner({
  stream,
  animationFlag = true,
  env = process.env,
  reducesMotion = systemReducesMotion,
  inForeground = isForegroundProcess,
}: DecideBannerOptions): BannerDecision {
  const interactive = stream.isTTY === true;
  const motionOff = ((): string | null => {
    if (!interactive) return 'output is not a terminal';
    if (env.TERM === 'dumb') return 'TERM is dumb';
    if (isSet(env.CI) && env.CI !== 'false' && env.CI !== '0') {
      return 'CI is set';
    }
    if (!animationFlag) return '--no-animation';
    if (isOn(env.GT_NO_ANIMATION)) return 'GT_NO_ANIMATION is set';
    if (/^(1|true)$/i.test(env.REDUCE_MOTION ?? '')) {
      return 'REDUCE_MOTION is set';
    }
    if (isSet(env.NO_COLOR)) return 'NO_COLOR is set';
    if (userConfigTurnsAnimationOff(env)) {
      return `"animation": false in ${getUserConfigPath(env)}`;
    }
    return null;
  })();

  if (interactive && (stream.columns ?? 0) < GLOBE_COLUMNS + 2) {
    return {
      mode: 'text',
      motion: !motionOff,
      reason: `window is narrower than ${GLOBE_COLUMNS + 2} columns`,
    };
  }
  if (motionOff) return { mode: 'static', motion: false, reason: motionOff };
  if ((stream.rows ?? 0) <= MIN_ANIMATED_ROWS) {
    return {
      mode: 'static',
      motion: true,
      reason: `window is ${MIN_ANIMATED_ROWS} rows or fewer`,
    };
  }
  // Checked last: these may spawn a process, and only matter when we'd animate.
  if (!inForeground()) {
    return {
      mode: 'static',
      motion: false,
      reason: 'running in the background',
    };
  }
  if (reducesMotion()) {
    return {
      mode: 'static',
      motion: false,
      reason: 'the system Reduce Motion setting is on',
    };
  }
  return { mode: 'animate', motion: true, reason: null };
}
