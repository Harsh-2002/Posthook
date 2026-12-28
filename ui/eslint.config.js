import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	js.configs.recommended,
	ts.configs.recommendedTypeChecked,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: { projectService: true },
			globals: { ...globals.browser, ...globals.node }
		},
		rules: {
			'no-undef': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},
	{
		rules: {
			// Guardrails for this app: no raw HTML sinks, no eval-like code.
			'svelte/no-at-html-tags': 'error',
			// The console is served at the origin root with no base path; hrefs are plain absolute paths.
			'svelte/no-navigation-without-resolve': 'off',
			// Client-only forms intentionally use plain local collections while computing drafts.
			'svelte/prefer-svelte-reactivity': 'off',
			// Snippet names are component props (Dialog's `footer` snippet).
			'@typescript-eslint/no-unused-vars': [
				'error',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^(_|footer|actions)$' }
			]
		}
	},
	{
		files: ['**/*.svelte'],
		rules: {
			// Svelte template event expressions are typed by svelte-check; the ESLint Svelte parser
			// surfaces inline handler events as `any`.
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off'
		}
	},
	{
		files: ['scripts/**/*.mjs', 'scripts/**/*.js'],
		...ts.configs.disableTypeChecked
	},
	{
		ignores: ['build/**', 'static/sw.js', 'static/theme.js']
	}
);
