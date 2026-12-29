import js from '@eslint/js';
import globals from 'globals';

const timers = 'No timers or polling: refresh from an event (CODING.md rule 6).';

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'build/**', 'monaco/**', 'renderer/monaco/**', 'renderer/vendor/**', 'renderer/xterm*', 'renderer/tailwind.css'],
  },
  js.configs.recommended,
  {
    files: ['renderer/**/*.js', 'inspector/card.js', 'inspector/page.js', 'inspector/tour/panel.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-undef': 'off', 'no-unused-vars': ['error', { vars: 'local' }] },
  },
  {
    files: ['*.js', 'tools/**/*.js', 'test/**/*.js', 'inspector/window.js', 'inspector/tour/!(panel).js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    files: ['preload.js', 'test/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.mjs', 'renderer/whiteboard.src.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      'no-restricted-globals': ['error', { name: 'setInterval', message: timers }],
      'no-restricted-properties': ['error', { object: 'window', property: 'setInterval', message: timers }],
      'no-restricted-syntax': [
        'error',
        'DebuggerStatement',
        { selector: "CallExpression[callee.object.name='console'][callee.property.name=/^(log|debug)$/]", message: 'No debugging output left in.' },
      ],
      'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'xxx', 'hack'], location: 'anywhere' }],
      'no-inline-comments': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
      complexity: 'error',
      'max-depth': 'error',
      'max-params': ['error', 5],
      'max-nested-callbacks': 'error',
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true }],
      'max-lines': ['error', { max: 1000 }],
    },
  },
  {
    files: ['test/**/*.js'],
    rules: { 'no-restricted-syntax': ['error', 'DebuggerStatement'], 'max-params': 'off', 'max-lines-per-function': 'off' },
  },
];
