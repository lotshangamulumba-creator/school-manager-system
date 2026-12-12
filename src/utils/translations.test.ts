import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRANSLATIONS } from './translations';

test('French is the only supported translation locale', () => {
  assert.deepEqual(Object.keys(TRANSLATIONS), ['fr']);
});

test('application source does not reintroduce bilingual controls or English translations', async () => {
  const sourceRoot = fileURLToPath(new URL('../', import.meta.url));
  const excludedFiles = new Set(['data/pythonSource.ts', 'components/PythonCodeViewer.tsx']);
  const sourceFiles = new Map<string, string>();

  const readSources = async (directory: string) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filePath = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        await readSources(filePath);
        continue;
      }

      const relativePath = relative(sourceRoot, filePath).replace(/\\/g, '/');
      if (
        excludedFiles.has(relativePath) ||
        relativePath.endsWith('.test.ts') ||
        !/\.(ts|tsx)$/.test(relativePath)
      ) {
        continue;
      }
      sourceFiles.set(relativePath, await readFile(filePath, 'utf8'));
    }
  };

  await readSources(sourceRoot);
  const applicationSource = [...sourceFiles.values()].join('\n');

  assert.doesNotMatch(applicationSource, /\btype\s+Language\b/);
  assert.doesNotMatch(applicationSource, /\bisFrench\b/);
  assert.doesNotMatch(applicationSource, /\b(?:toggleLanguage|setLanguage|handleToggleLanguage)\b/);
  assert.doesNotMatch(applicationSource, /<button\b(?:(?!<\/button>)[\s\S]){0,2000}\b(?:FR|EN|English)\b(?:(?!<\/button>)[\s\S])*?<\/button>/i);
  assert.doesNotMatch(applicationSource, /^\s*['"]?en['"]?\s*:\s*{/mi);
});
