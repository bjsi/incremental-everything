const { resolve } = require('path');
var glob = require('glob');
var fs = require('fs');
var path = require('path');

const HtmlWebpackPlugin = require('html-webpack-plugin');
const { ESBuildMinifyPlugin } = require('esbuild-loader');
const { ProvidePlugin, BannerPlugin, optimize } = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const ReactRefreshWebpackPlugin = require('@pmmmwh/react-refresh-webpack-plugin');

const CopyPlugin = require('copy-webpack-plugin');

const isProd = process.env.NODE_ENV === 'production';
const isDevelopment = !isProd;

const fastRefresh = isDevelopment ? new ReactRefreshWebpackPlugin() : null;

const SANDBOX_SUFFIX = '-sandbox';

// Every widget carries a stylesheet. One that imports style.css brings Tailwind's
// reset and the plugin's own build of the classes. Any other gets the base sheet
// ahead of its code: what RemNote's stylesheet gives a plugin frame on desktop,
// which on iOS does not arrive (src/widget_base.css explains).
const WIDGET_BASE = ['./src/widget_base.css', './src/widget_base_utilities.css'];
// RemNote's own colour variables, unless the widget imports rn_theme_vars.css,
// which holds them too.
const REMNOTE_VARS = './src/rn_remnote_vars.css';
// index never renders. card_info_bar_light is inline styles only, and its bundle is
// loaded again for every card.
const NO_WIDGET_BASE = new Set(['index', 'card_info_bar_light']);
const importsCss = (name) => new RegExp(`^\\s*import\\s+['"]\\.\\./${name}\\.css['"]`, 'm');

function widgetEntry(file) {
  if (NO_WIDGET_BASE.has(path.parse(file).name)) return file;
  const source = fs.readFileSync(file, 'utf8');
  if (importsCss('style').test(source)) return file;
  const vars = importsCss('rn_theme_vars').test(source) ? [] : [REMNOTE_VARS];
  return [...WIDGET_BASE, ...vars, file];
}

const config = {
  mode: isProd ? 'production' : 'development',
  entry: glob.sync('./src/widgets/**.tsx').reduce(function (obj, el) {
    const entry = widgetEntry(el);
    obj[path.parse(el).name] = entry;
    obj[path.parse(el).name + SANDBOX_SUFFIX] = entry;
    return obj;
  }, {}),

  output: {
    path: resolve(__dirname, 'dist'),
    filename: `[name].js`,
    publicPath: '',
  },
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx'],
  },
  module: {
    // Every import() is bundled into the chunk that calls it, in dev and prod alike.
    // A lazily loaded chunk always fails here: RemNote evaluates it as a classic
    // script (import.meta banner → SyntaxError), and the dev server 404s it.
    // LimitChunkCountPlugin below can't prevent that on its own: a lazy module
    // shared by several entries stays one chunk (4071.js, card_priority, Nov 24).
    // Don't write import() in src anyway: use a static import.
    parser: {
      javascript: { dynamicImportMode: 'eager' },
    },
    rules: [
      {
        test: /\.(ts|tsx|jsx|js)?$/,
        loader: 'esbuild-loader',
        options: {
          loader: 'tsx',
          target: 'es2020',
          minify: false,
        },
      },
      {
        test: /\.css$/i,
        use: [
          // Always use style-loader (inject as <style> tags at runtime).
          // MiniCssExtractPlugin would write separate .css files that RemNote never loads,
          // causing Tailwind classes to have no effect in production builds.
          "style-loader",
          { loader: 'css-loader', options: { url: false } },
          'postcss-loader',
        ],
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      templateContent: `
      <body></body>
      <script type="text/javascript">
      const urlSearchParams = new URLSearchParams(window.location.search);
      const queryParams = Object.fromEntries(urlSearchParams.entries());
      const widgetName = queryParams["widgetName"];
      if (widgetName == undefined) {document.body.innerHTML+="Widget ID not specified."}

      const s = document.createElement('script');
      s.type = "module";
      s.src = widgetName+"${SANDBOX_SUFFIX}.js";
      document.body.appendChild(s);
      </script>
    `,
      filename: 'index.html',
      inject: false,
    }),
    new ProvidePlugin({
      React: 'react',
      reactDOM: 'react-dom',
    }),
    new BannerPlugin({
      banner: (file) => {
        return !file.chunk?.name?.includes(SANDBOX_SUFFIX) ? 'const IMPORT_META=import.meta;' : '';
      },
      raw: true,
    }),
    // One chunk per entry: a dynamic import() must never become a lazily loaded
    // chunk. RemNote evaluates those as classic scripts, and the banner above
    // puts `import.meta` in every non-sandbox file, so the chunk dies with
    // "Cannot use 'import.meta' outside a module" + ChunkLoadError (v1.0.222's
    // 9304.js, and twice before). Folding them into the entry costs nothing.
    new optimize.LimitChunkCountPlugin({ maxChunks: 1 }),
    new CopyPlugin({
      patterns: [
        { from: 'public', to: '' },
        { from: 'README.md', to: '' },
        {
          from: 'src/style.css',
          to: 'snippet.css',
          noErrorOnMissing: true,
        },
        {
          from: 'src/style.css',
          to: 'App.css',
          noErrorOnMissing: true, // Don't fail if style.css doesn't exist
        },
      ]
    }),
    fastRefresh,
  ].filter(Boolean),
};

if (isProd) {
  config.optimization = {
    minimize: isProd,
    minimizer: [new ESBuildMinifyPlugin()],
  };
} else {
  // for more information, see https://webpack.js.org/configuration/dev-server
  config.devServer = {
    port: 8080,
    open: true,
    // No live-reload client: RemNote runs widgets in sandboxed iframes (Origin: null),
    // which the dev server's WebSocket check rejects, so the client only ever looped
    // "Invalid Host/Origin header" / "Trying to reconnect..." in the console.
    hot: false,
    liveReload: false,
    client: false,
    webSocketServer: false,
    compress: true,
    watchFiles: ['src/*'],
    static: {  // Add this section
      directory: resolve(__dirname, 'src'),
      publicPath: '/',
    },
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',  // Add this
      'Access-Control-Allow-Headers': 'X-Requested-With, content-type, Authorization',  // Add this
    },
  };
}

module.exports = config;