// EP-097 (D1): Android quick add without a dependency. Writes three static app shortcuts and
// the Quick add home-screen widget into the generated android/ project. Each opens S04 through
// the app's own link (`<scheme>://add?type=…`), so the lock and onboarding gates apply as on
// any start. The widget is static: it reads and shows no app data.
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = path.join(__dirname, 'quick-add');
const RECEIVER = '.QuickAddWidget';
const SHORTCUTS_META = 'android.app.shortcuts';
const TYPES = ['expense', 'income', 'transfer'];

function fill(text, { pkg, scheme }) {
  return text.replaceAll('__PACKAGE__', pkg).replaceAll('__SCHEME__', scheme);
}

/** The files the plugin writes, relative to the android/ project, with their contents. */
function quickAddFiles({ pkg, scheme }) {
  const files = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else
        files[path.join('app/src/main', path.relative(SOURCE, full))] = fs.readFileSync(
          full,
          'utf8',
        );
    }
  };
  walk(path.join(SOURCE, 'res'));
  files['app/src/main/res/xml/quick_add_shortcuts.xml'] = fill(
    fs.readFileSync(path.join(SOURCE, 'shortcuts.xml.template'), 'utf8'),
    { pkg, scheme },
  );
  files[path.join('app/src/main/java', ...pkg.split('.'), 'QuickAddWidget.kt')] = fill(
    fs.readFileSync(path.join(SOURCE, 'kotlin/QuickAddWidget.kt.template'), 'utf8'),
    { pkg, scheme },
  );
  return files;
}

/** Adds the shortcuts' meta-data and the widget's receiver; running twice adds nothing more. */
function addToManifest(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  activity['meta-data'] = activity['meta-data'] ?? [];
  if (!activity['meta-data'].some((m) => m.$['android:name'] === SHORTCUTS_META)) {
    activity['meta-data'].push({
      $: { 'android:name': SHORTCUTS_META, 'android:resource': '@xml/quick_add_shortcuts' },
    });
  }
  app.receiver = app.receiver ?? [];
  if (!app.receiver.some((r) => r.$['android:name'] === RECEIVER)) {
    app.receiver.push({
      $: {
        'android:name': RECEIVER,
        'android:exported': 'false',
        'android:label': '@string/quick_add_widget_name',
      },
      'intent-filter': [
        { action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] },
      ],
      'meta-data': [
        {
          $: {
            'android:name': 'android.appwidget.provider',
            'android:resource': '@xml/quick_add_widget_info',
          },
        },
      ],
    });
  }
  return manifest;
}

function settings(config) {
  const pkg = config.android?.package;
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  if (!pkg || !scheme) throw new Error('withQuickAdd needs expo.android.package and expo.scheme');
  return { pkg, scheme };
}

function withQuickAdd(config) {
  const values = settings(config);
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const root = c.modRequest.platformProjectRoot;
      for (const [file, text] of Object.entries(quickAddFiles(values))) {
        const target = path.join(root, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text);
      }
      return c;
    },
  ]);
  return withAndroidManifest(config, (c) => {
    addToManifest(c.modResults);
    return c;
  });
}

module.exports = withQuickAdd;
module.exports.quickAddFiles = quickAddFiles;
module.exports.addToManifest = addToManifest;
module.exports.TYPES = TYPES;
