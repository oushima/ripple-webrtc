import globals from 'globals'
import js from '@eslint/js'
import vue from 'eslint-plugin-vue'
import ts from 'typescript-eslint'
export default [
  { ignores: ['dist/**', 'public/**', 'test-results/**', 'playwright-report/**', '.hallmark/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...vue.configs['flat/essential'],
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  {
    files: ['scripts/measure*.mjs', 'scripts/metrics*.mjs', 'scripts/check-host.mjs'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { globals: globals.browser, parserOptions: { parser: ts.parser } },
    rules: { 'vue/multi-word-component-names': 'off' },
  },
]
