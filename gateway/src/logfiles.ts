// The gateway's log kept on disk as well as on stdout: Docker drops a container's output when it is
// recreated (each deployment), and a bug is often told days later. One file a day,
// <dir>/gateway-YYYY-MM-DD.log (the container's local date, TZ), for its owner only (member names,
// addresses); the files older than the retention are deleted when a new day starts. Written
// synchronously: a few lines a second at most, and none lost when the process stops.

import { closeSync, mkdirSync, openSync, readdirSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';

export interface LogSink {
  write(line: string): void;
}

const FILE = /^gateway-(\d{4}-\d{2}-\d{2})\.log$/;

const pad = (n: number) => String(n).padStart(2, '0');
/** The local calendar day of a date, YYYY-MM-DD. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export interface LogFilesOptions {
  dir: string;
  /** Days of files kept, today's included. */
  retentionDays: number;
  now?: () => Date;
}

export class LogFiles implements LogSink {
  private day = '';
  private fd: number | null = null;
  private readonly now: () => Date;

  constructor(private readonly options: LogFilesOptions) {
    this.now = options.now ?? (() => new Date());
  }

  write(line: string): void {
    const day = localDay(this.now());
    if (day !== this.day) this.open(day);
    if (this.fd === null) return;
    try {
      writeSync(this.fd, line);
    } catch {
      // A full or vanished disk: stdout still has the line.
    }
  }

  close(): void {
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null;
  }

  private open(day: string): void {
    this.close();
    this.day = day;
    try {
      mkdirSync(this.options.dir, { recursive: true, mode: 0o700 });
      this.fd = openSync(join(this.options.dir, `gateway-${day}.log`), 'a', 0o600);
    } catch {
      this.fd = null;
      return;
    }
    this.prune(day);
  }

  /** Deletes the files of the days before the retention. */
  private prune(today: string): void {
    const [y, m, d] = today.split('-').map(Number) as [number, number, number];
    const oldest = localDay(new Date(y, m - 1, d - (this.options.retentionDays - 1)));
    try {
      for (const name of readdirSync(this.options.dir)) {
        const day = FILE.exec(name)?.[1];
        if (day && day < oldest) rmSync(join(this.options.dir, name), { force: true });
      }
    } catch {
      // Unreadable folder: the files stay, nothing else is affected.
    }
  }
}

/** One line to several sinks (stdout and the files). */
export function tee(...sinks: LogSink[]): LogSink {
  return {
    write(line: string) {
      for (const sink of sinks) sink.write(line);
    },
  };
}
