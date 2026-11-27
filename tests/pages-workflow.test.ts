/**
 * The GitHub Pages pipeline, read as YAML rather than as a string, so a step
 * whose name is right but whose `path:` or action is wrong fails here.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const root = process.cwd();
const workflow = parse(readFileSync(join(root, '.github/workflows/pages.yml'), 'utf8')) as {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  concurrency: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, { needs?: string; environment?: { name: string }; steps: { uses?: string; with?: Record<string, unknown>; run?: string }[] }>;
};
const steps = (job: string) => workflow.jobs[job]!.steps;
const uses = (job: string): string[] => steps(job).map((step) => step.uses ?? '').filter(Boolean);
const runs = (job: string): string[] => steps(job).map((step) => step.run ?? '');

describe('pages workflow', () => {
  it('triggers on a push to the default branch and by hand', () => {
    const push = workflow.on.push as { branches: string[] };
    expect(push.branches).toEqual(['main']);
    expect(workflow.on).toHaveProperty('workflow_dispatch');
  });

  it('requests the minimum permissions Pages needs and never more', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', pages: 'write', 'id-token': 'write' });
    expect(workflow.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false });
  });

  it('builds the Vite site on Node 22 after a clean install', () => {
    expect(uses('build')).toEqual(expect.arrayContaining([
      expect.stringMatching(/^actions\/checkout@v4$/),
      expect.stringMatching(/^actions\/setup-node@v4$/),
    ]));
    const setup = steps('build').find((step) => step.uses?.startsWith('actions/setup-node'));
    expect(setup?.with).toMatchObject({ 'node-version': '22' });
    expect(runs('build')).toContain('npm ci');
    expect(runs('build')).toContain('npm run build');
  });

  it('uploads dist/ with the Pages artifact action and deploys it', () => {
    const upload = steps('build').find((step) => step.uses?.startsWith('actions/upload-pages-artifact'));
    expect(upload?.uses).toMatch(/^actions\/upload-pages-artifact@v\d+$/);
    expect(upload?.with).toEqual({ path: 'dist' });
    expect(uses('build').some((action) => /^actions\/configure-pages@v\d+$/.test(action))).toBe(true);

    expect(workflow.jobs.deploy!.needs).toBe('build');
    expect(workflow.jobs.deploy!.environment?.name).toBe('github-pages');
    expect(uses('deploy').some((action) => /^actions\/deploy-pages@v\d+$/.test(action))).toBe(true);
  });

  it('never uses a different deployment mechanism', () => {
    const all = [...uses('build'), ...uses('deploy')].join('\n');
    expect(all).not.toMatch(/upload-artifact|peaceiris|gh-pages|github-pages-deploy-action/i);
  });
});
