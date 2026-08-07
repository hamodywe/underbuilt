import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { analyze } from '../src/analyze.ts';
import { parseArgs } from '../src/cli.ts';
import { renderJson } from '../src/report/json.ts';
import { renderTerminal } from '../src/report/terminal.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEAKY = path.join(REPO_ROOT, 'examples', 'leaky-filters');
const TIGHT = path.join(REPO_ROOT, 'examples', 'tight-filters');

/**
 * Run the CLI as a real process.
 *
 * Capturing output by replacing `process.stdout.write` corrupts the test
 * runner's own output, which writes to the same stream. Spawning tests what
 * users actually run, exit code included.
 */
function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [path.join(REPO_ROOT, 'src', 'cli.ts'), ...argv],
      { cwd: REPO_ROOT, env: { ...process.env, NO_COLOR: '1' }, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') {
          reject(error);
          return;
        }
        resolve({ code: typeof error?.code === 'number' ? error.code : 0, stdout, stderr });
      },
    );
  });
}

function captureStream(): NodeJS.WriteStream {
  return { isTTY: false, write: () => true } as unknown as NodeJS.WriteStream;
}

describe('argument parsing', () => {
  it('defaults to the working directory', () => {
    assert.equal((parseArgs([]) as { root: string }).root, '.');
  });

  it('takes a path and flags', () => {
    const options = parseArgs(['repo', '--json', '--verbose']) as {
      root: string;
      json: boolean;
      verbose: boolean;
    };
    assert.equal(options.root, 'repo');
    assert.equal(options.json, true);
    assert.equal(options.verbose, true);
  });

  it('collects repeated --ignore values', () => {
    const options = parseArgs(['--ignore', 'a', '--ignore', 'b']) as { ignore: string[] };
    assert.deepEqual(options.ignore, ['a', 'b']);
  });

  it('accepts a threshold with a space or an equals sign', () => {
    assert.equal((parseArgs(['--fail-on', 'warning']) as { failOn: string }).failOn, 'warning');
    assert.equal((parseArgs(['--fail-on=info']) as { failOn: string }).failOn, 'info');
  });

  it('returns help and version first', () => {
    assert.equal(parseArgs(['--help']), 'help');
    assert.equal(parseArgs(['-v']), 'version');
  });

  it('rejects unknown options and bad values', () => {
    assert.throws(() => parseArgs(['--nope']));
    assert.throws(() => parseArgs(['--fail-on', 'fatal']));
    assert.throws(() => parseArgs(['--ignore']));
    assert.throws(() => parseArgs(['a', 'b']));
  });
});

describe('reporters', () => {
  it('emits JSON that declares its schema and carries the gaps', async () => {
    const payload = JSON.parse(renderJson(await analyze({ root: LEAKY })));
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.tool.name, 'underbuilt');
    assert.equal(payload.summary.gaps, 5);
    assert.ok(payload.gaps.every((gap: { via: string[] }) => gap.via.length >= 2));
  });

  it('keeps every path relative to the repository', async () => {
    const payload = JSON.parse(renderJson(await analyze({ root: LEAKY })));
    for (const pkg of payload.packages) assert.ok(!path.isAbsolute(pkg.dir));
    for (const workflow of payload.workflows) assert.ok(!path.isAbsolute(workflow.path));
  });

  it('writes plain text when the stream is not a terminal', async () => {
    const text = renderTerminal(await analyze({ root: LEAKY }), captureStream());
    assert.ok(!text.includes('['), 'expected no ANSI escapes');
    assert.match(text, /dependency-not-in-filter/);
  });

  it('prints a paste-ready block of paths to add', async () => {
    // Most of the work in fixing this is working out which paths to add.
    const text = renderTerminal(await analyze({ root: LEAKY }), captureStream());
    assert.match(text, /add to this filter:/);
    assert.match(text, /- 'packages\/utils\/\*\*'/);
  });

  it('shows the route through the graph', async () => {
    const text = renderTerminal(await analyze({ root: LEAKY }), captureStream());
    assert.match(text, /@shop\/web → @shop\/ui → @shop\/utils → @shop\/logger/);
  });

  it('states plainly when the filters are correct', async () => {
    const text = renderTerminal(await analyze({ root: TIGHT }), captureStream());
    assert.match(text, /also runs for changes to the packages it depends on/);
  });

  it('says a repository with no packages is not its business', async () => {
    const text = renderTerminal(await analyze({ root: REPO_ROOT }), captureStream());
    assert.match(text, /This tool is for monorepos/);
  });
});

describe('the command line, end to end', () => {
  it('prints the version and the help', async () => {
    const version = await run(['--version']);
    assert.equal(version.code, 0);
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);

    const help = await run(['--help']);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /underbuilt/);
  });

  it('exits 2 on bad usage', async () => {
    const { code, stderr } = await run(['--nope']);
    assert.equal(code, 2);
    assert.match(stderr, /unknown option/);
  });

  it('exits 1 on the leaky fixture and states the count', async () => {
    const { code, stdout, stderr } = await run([LEAKY]);
    assert.equal(code, 1);
    assert.match(stdout, /5 gaps/);
    assert.match(stderr, /5 dependencies are missing from path filters/);
  });

  it('exits 0 on the tight fixture', async () => {
    const { code } = await run([TIGHT]);
    assert.equal(code, 0);
  });

  it('exits 0 on a repository with no workspace', async () => {
    const { code } = await run([REPO_ROOT]);
    assert.equal(code, 0);
  });

  it('keeps JSON on stdout clean while the verdict goes to stderr', async () => {
    const { code, stdout, stderr } = await run([LEAKY, '--json']);
    assert.equal(code, 1);
    assert.doesNotThrow(() => JSON.parse(stdout));
    assert.match(stderr, /missing from path filters/);
  });

  it('lists packages and coverage under --verbose', async () => {
    const { stdout } = await run([LEAKY, '--verbose']);
    assert.match(stdout, /Packages/);
    assert.match(stdout, /What each filter guards/);
    assert.match(stdout, /@shop\/ui/);
  });

  it('honours --ignore from the command line', async () => {
    const { stdout } = await run([LEAKY, '--ignore', '@shop/logger', '--json']);
    const payload = JSON.parse(stdout);
    assert.ok(payload.gaps.every((gap: { missing: string }) => gap.missing !== '@shop/logger'));
  });
});
