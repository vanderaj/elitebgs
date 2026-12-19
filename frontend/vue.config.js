const BugsnagSourceMapUploaderPlugin = require('webpack-bugsnag-plugins').BugsnagSourceMapUploaderPlugin
const config = require('./config')
const processVars = require('./processVars')

let plugins

if (config.bugsnag.sourcemapUpload) {
  plugins = [
    new BugsnagSourceMapUploaderPlugin({
      apiKey: config.bugsnag.browserApiKey,
      appVersion: processVars.version,
      overwrite: true,
      publicPath: 'https://elitebgs.app/',
      deleteSourceMaps: true
    })
  ]
}

module.exports = {
  configureWebpack: {
    plugins: plugins
  },

  transpileDependencies: ['vuetify'],

  productionSourceMap: false
}
