#!/usr/bin/env node
/**
 * The command line.
 *
 * Exit codes:
 *   0  clean, or nothing at or above the threshold
 *   1  findings at or above the threshold
 *   2  bad usage, or a path that could not be read
 */

import { realpathSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { analyze, VERSION } from './analyze.ts';
import { renderJson } from './report/json.ts';
import { createStyler } from './report/style.ts';
import { renderTerminal } from './report/terminal.ts';
import { isAtLeast, SEVERITIES, type Severity } from './types.ts';

const EXIT_OK = 0;
const EXIT_FOUND = 1;
const EXIT_USAGE = 2;

const HELP = `underbuilt — the tests your monorepo CI does not run

    paths: ['packages/api/**']    # the filter
    api → utils                   # the dependency graph

Change utils and the filter does not fire. The API's tests do not run. The pull
request goes green, and the green is the result of a test run that never
happened.

Path filters cannot follow imports. The usual answers are to list every shared
path in every consumer's filter by hand, or to adopt a build system that
computes the graph for you. Both work. Neither tells you that you have the
problem right now.

underbuilt reads your workspace graph and your path filters, and reports every
dependency a filter will not notice.

USAGE
  underbuilt [path] [options]

OPTIONS
  --ignore <name>      workspace package to leave out of the graph; repeatable
  --json               machine-readable report
  --verbose            list every package, its dependencies and what guards it
  --fail-on <level>    error | warning | info        (default: error)
  -h, --help
  -v, --version

EXIT CODES
  0  clean, or nothing at or above the threshold
  1  findings at or above the threshold
  2  bad usage, or a path that could not be read

Reads package.json workspaces, pnpm-workspace.yaml, trigger path filters and
dorny/paths-filter steps. Nothing is executed and nothing is written.

https://github.com/hamodywe/underbuilt`;

interface Options {
  root: string;
  ignore: string[];
  json: boolean;
  verbose: boolean;
  failOn: Severity;
}

class UsageError extends Error {}

export function parseArgs(argv: readonly string[]): Options | 'help' | 'version' {
  const options: Options = { root: '.', ignore: [], json: false, verbose: false, failOn: 'error' };
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] as string;

    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }

    const equals = token.indexOf('=');
    const name = equals > 0 ? token.slice(0, equals) : token;
    const inline = equals > 0 ? token.slice(equals + 1) : undefined;
    const takeValue = (): string => {
      const value = inline ?? argv[++i];
      if (value === undefined) throw new UsageError(`${name} needs a value`);
      return value;
    };

    switch (name) {
      case '-h':
      case '--help':
        return 'help';
      case '-v':
      case '--version':
        return 'version';
      case '--json':
        options.json = true;
        break;
      case '--verbose':
        options.verbose = true;
        break;
      case '--ignore':
        options.ignore.push(takeValue());
        break;
      case '--fail-on': {
        const value = takeValue();
        if (!(SEVERITIES as readonly string[]).includes(value)) {
          throw new UsageError(`--fail-on expects one of ${SEVERITIES.join(', ')}, got "${value}"`);
        }
        options.failOn = value as Severity;
        break;
      }
      default:
        throw new UsageError(`unknown option: ${token}`);
    }
  }

  if (positionals.length > 1) throw new UsageError(`unexpected argument: ${positionals[1]}`);
  options.root = positionals[0] ?? '.';
  return options;
}

export async function main(argv: readonly string[]): Promise<number> {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`underbuilt: ${error.message}\n\nTry \`underbuilt --help\`.\n`);
      return EXIT_USAGE;
    }
    throw error;
  }

  if (options === 'help') {
    process.stdout.write(`${HELP}\n`);
    return EXIT_OK;
  }
  if (options === 'version') {
    process.stdout.write(`${VERSION}\n`);
    return EXIT_OK;
  }

  let report;
  try {
    report = await analyze({ root: options.root, ignore: options.ignore });
  } catch (error) {
    process.stderr.write(`underbuilt: could not read ${options.root}: ${(error as Error).message}\n`);
    return EXIT_USAGE;
  }

  if (options.json) {
    process.stdout.write(renderJson(report));
  } else {
    process.stdout.write(renderTerminal(report, process.stdout, { verbose: options.verbose }));
  }

  const gating = report.findings.filter((finding) => isAtLeast(finding.severity, options.failOn));
  if (gating.length === 0) return EXIT_OK;

  // The verdict goes to stderr so `underbuilt --json > report.json` stays clean.
  const style = createStyler(process.stderr);
  process.stderr.write(
    `${style('red', 'underbuilt: fail')} — ${report.summary.gaps} dependenc${report.summary.gaps === 1 ? 'y is' : 'ies are'} missing from path filters\n`,
  );
  return EXIT_FOUND;
}

// Run only when invoked as a program, so the fixture suite can import `main`.
// `pathToFileURL` is what makes this correct on Windows.
const entryPoint = process.argv[1];
// npm installs bins as symlinks and Node resolves the main module to its real
// path, so comparing against the raw argv[1] would never match on Linux or
// macOS — the CLI would print nothing and exit 0.
const entryUrl = (): string => {
  try {
    return pathToFileURL(realpathSync(entryPoint as string)).href;
  } catch {
    return pathToFileURL(entryPoint as string).href;
  }
};

if (entryPoint !== undefined && import.meta.url === entryUrl()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`underbuilt: ${(error as Error).stack ?? String(error)}\n`);
      process.exitCode = EXIT_USAGE;
    },
  );
}
