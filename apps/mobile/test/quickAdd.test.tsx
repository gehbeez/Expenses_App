// EP-097: the quick add plugin writes the shortcuts and the widget, and its links open S04
// with their type chosen.
import { requestFromParams } from '../src/transactions/parts.ts';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../plugins/withQuickAdd.js') as {
  quickAddFiles: (v: { pkg: string; scheme: string }) => Record<string, string>;
  addToManifest: (m: Manifest) => Manifest;
  TYPES: string[];
};

interface Node {
  $: Record<string, string>;
  [key: string]: unknown;
}
interface Manifest {
  manifest: {
    application: {
      $: Record<string, string>;
      activity: (Node & { 'meta-data'?: Node[]; 'intent-filter'?: unknown[] })[];
      receiver?: Node[];
    }[];
  };
}

const values = { pkg: 'dev.expenseplanner.app', scheme: 'expenseplanner' };

function manifest(): Manifest {
  return {
    manifest: {
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [
            {
              $: { 'android:name': '.MainActivity' },
              'intent-filter': [
                {
                  action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                  category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

describe('quick add plugin (EP-097)', () => {
  const files = plugin.quickAddFiles(values);

  it('writes the widget, its layouts, the shortcuts and the Kotlin provider', () => {
    for (const file of [
      'app/src/main/res/xml/quick_add_shortcuts.xml',
      'app/src/main/res/xml/quick_add_widget_info.xml',
      'app/src/main/res/layout/quick_add_widget.xml',
      'app/src/main/res/layout/quick_add_widget_compact.xml',
      'app/src/main/res/values/quick_add_strings.xml',
      'app/src/main/res/values-ar/quick_add_strings.xml',
      'app/src/main/res/values-night/quick_add_colors.xml',
      'app/src/main/java/dev/expenseplanner/app/QuickAddWidget.kt',
    ]) {
      expect(files[file]).toBeDefined();
    }
    expect(Object.values(files).join('\n')).not.toMatch(/__PACKAGE__|__SCHEME__/);
  });

  it('opens each type through the app link, in the shortcuts and the widget', () => {
    const shortcuts = files['app/src/main/res/xml/quick_add_shortcuts.xml'] ?? '';
    const widget = files['app/src/main/java/dev/expenseplanner/app/QuickAddWidget.kt'] ?? '';
    for (const type of plugin.TYPES) {
      expect(shortcuts).toContain(`android:data="expenseplanner://add?type=${type}"`);
      expect(widget).toContain(`open(context, "${type}"`);
    }
    expect(shortcuts.match(/<shortcut\b/g)).toHaveLength(3);
    expect(shortcuts).toContain('android:targetClass="dev.expenseplanner.app.MainActivity"');
    expect(widget).toContain('expenseplanner://add?type=$type');
    expect(widget).toContain('PendingIntent.FLAG_IMMUTABLE');
  });

  it('never updates the widget by itself and reads no app data', () => {
    expect(files['app/src/main/res/xml/quick_add_widget_info.xml']).toContain(
      'android:updatePeriodMillis="0"',
    );
    const widget = files['app/src/main/java/dev/expenseplanner/app/QuickAddWidget.kt'] ?? '';
    expect(widget).not.toMatch(/SharedPreferences|SQLite|ContentResolver|setTextViewText/);
  });

  it('names every widget button for TalkBack, in English and Arabic', () => {
    for (const layout of ['quick_add_widget', 'quick_add_widget_compact']) {
      const xml = files[`app/src/main/res/layout/${layout}.xml`] ?? '';
      for (const type of plugin.TYPES) {
        expect(xml).toContain(`android:contentDescription="@string/quick_add_add_${type}"`);
      }
    }
    expect(files['app/src/main/res/values/quick_add_strings.xml']).toContain(
      '<string name="quick_add_add_expense">Add expense</string>',
    );
    expect(files['app/src/main/res/values-ar/quick_add_strings.xml']).toContain(
      '<string name="quick_add_add_expense">إضافة مصروف</string>',
    );
  });

  it('adds the shortcuts and the receiver to the manifest once, however often it runs', () => {
    const m = plugin.addToManifest(plugin.addToManifest(manifest()));
    const app = m.manifest.application[0];
    const meta = app?.activity[0]?.['meta-data'] ?? [];
    expect(meta.filter((x) => x.$['android:name'] === 'android.app.shortcuts')).toHaveLength(1);
    expect(meta[0]?.$['android:resource']).toBe('@xml/quick_add_shortcuts');
    expect(app?.receiver).toHaveLength(1);
    expect(app?.receiver?.[0]?.$).toMatchObject({
      'android:name': '.QuickAddWidget',
      'android:exported': 'false',
    });
  });

  it('maps each link to S04 in create mode with its type', () => {
    for (const type of ['expense', 'income', 'transfer'] as const) {
      expect(requestFromParams({ type })).toEqual({ action: 'create', type });
    }
  });
});
