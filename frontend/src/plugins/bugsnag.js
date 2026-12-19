import Vue from 'vue'
import bugsnag from '@bugsnag/js'
import BugsnagPluginVue from '@bugsnag/plugin-vue'
import version from '../../version'

// Only VUE_APP_* variables reach the browser bundle; they are public, never secrets.
if (process.env.VUE_APP_BUGSNAG_ENABLED === 'true') {
  bugsnag.start({
    apiKey: process.env.VUE_APP_BUGSNAG_API_KEY,
    enabledReleaseStages: ['development', 'production'],
    collectUserIp: false,
    appVersion: version,
    plugins: [new BugsnagPluginVue(Vue)]
  })
}
