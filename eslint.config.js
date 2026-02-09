import {defineConfig} from 'eslint/config';
import gts from 'gts';
import tseslint from '@typescript-eslint/eslint-plugin';

export default defineConfig([
  {ignores: ['build/', 'dist/', 'hack/', 'eslint.config.js']},
  ...gts,
  {
    plugins: {'@typescript-eslint': tseslint},
    languageOptions: {
      parserOptions: {
        project: './tsconfig.eslint.json',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {argsIgnorePattern: '^_', varsIgnorePattern: '^_'},
      ],
    },
  },
]);
