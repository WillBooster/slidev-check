#!/usr/bin/env bun
import path from 'node:path';

import { defineCommand, parseOrExit } from '@willbooster/args';
import { getErrorMessage } from '@willbooster/shared-lib';

import { checkWithRules } from './check.ts';
import { applyFixes } from './fix.ts';
import { formatViolations } from './report.ts';
import { allRules } from './rules/index.ts';

const command = defineCommand({
  name: 'slidev-check',
  description: 'Renders the slides with Slidev and reports layout problems. Prints nothing when no problem is found.',
  positionals: { slides: { type: 'string', required: true, description: 'Slidev deck to check, e.g. slides.md' } },
  options: {
    theme: { type: 'string', alias: 't', placeholder: 'name', description: 'Override the theme' },
    wait: { type: 'number', default: 0, placeholder: 'ms', description: 'Extra time to wait before checking' },
    timeout: { type: 'number', default: 30_000, placeholder: 'ms', description: 'Timeout for rendering' },
    maxWarnings: {
      type: 'number',
      placeholder: 'n',
      description: 'Exit with 1 when more than n warnings are found (default: no limit)',
    },
    fix: {
      type: 'boolean',
      description: 'Rewrite the slides with the fixes suggested by rules (e.g. the zoom of optimal-zoom)',
    },
    json: {
      type: 'boolean',
      description: 'Print violations as JSON (with --fix: { fixed, violations })',
    },
  },
  epilogue: `Rules:
${allRules.map((rule) => `  ${rule.id.padEnd(22)}${rule.description}`).join('\n')}

Rules shipped by the deck's theme (the \`./slidev-check\` export of its package) run too.`,
  check({ slides, wait, timeout, maxWarnings }) {
    if (!slides) throw new Error('the path of the slides is empty');
    if (wait < 0 || timeout < 0) throw new Error('--wait and --timeout take a non-negative number');
    if (maxWarnings !== undefined && (!Number.isInteger(maxWarnings) || maxWarnings < 0)) {
      throw new Error('--max-warnings takes a non-negative integer');
    }
  },
  onUsageError(error) {
    // 1 means that the check found problems.
    error.exitCode = 2;
  },
});
const args = parseOrExit(command);

try {
  const startedAt = performance.now();
  const options = {
    entry: path.resolve(args.slides),
    theme: args.theme,
    wait: args.wait,
    timeout: args.timeout,
  };
  let { violations, rules } = await checkWithRules(options);
  let fixed = 0;
  if (args.fix) {
    fixed = applyFixes(violations);
    // A fix changes the rendered deck, so the remaining violations are collected from a fresh render;
    // a fix that was skipped means the file changed underneath too.
    if (violations.some((v) => v.fix)) {
      try {
        ({ violations, rules } = await checkWithRules(options));
      } catch (error) {
        const message = getErrorMessage(error);
        process.stderr.write(
          `slidev-check: rewrote ${fixed} problem(s) in the slides, but re-checking failed: ${message}\n`
        );
        process.exit(2);
      }
    }
  }
  // With --fix, the JSON also says how many problems were rewritten, so that a run that fixed
  // everything can be told apart from one that found nothing.
  const report = args.json
    ? JSON.stringify(args.fix ? { fixed, violations } : violations, undefined, 2)
    : formatViolations(violations, { durationMs: performance.now() - startedAt, ruleCount: rules.length, fixed });
  // A clean run prints nothing, except that `--fix --json` always reports the number of fixes.
  if (report && (violations.length > 0 || fixed > 0 || (args.fix && args.json))) {
    // `process.exit` drops what a pipe has not taken yet, and it takes only about 64 KB at once.
    await new Promise<void>((resolve) => {
      process.stdout.write(`${report}\n`, () => {
        resolve();
      });
    });
  }
  const warnings = violations.filter((v) => v.severity === 'warn').length;
  process.exit(violations.some((v) => v.severity === 'error') || warnings > (args.maxWarnings ?? Infinity) ? 1 : 0);
} catch (error) {
  process.stderr.write(`slidev-check: ${getErrorMessage(error)}\n`);
  process.exit(2);
}
