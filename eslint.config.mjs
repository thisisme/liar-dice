import neostandard from 'neostandard'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

export default [
  { ignores: ['dist/', '.claude/', 'test-results/', 'playwright-report/'] },
  ...neostandard(),
  ...pluginVue.configs['flat/essential'],
  {
    languageOptions: { globals: globals.browser },
    rules: {
      'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off',
      'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
      // Component names predate this rule
      'vue/multi-word-component-names': 'off'
    }
  },
  {
    // The game server, deployment scripts, tests and tool configuration run in Node
    files: ['server/**', 'scripts/**', 'tests/**', '*.config.{js,mjs}'],
    languageOptions: { globals: globals.node }
  }
]
