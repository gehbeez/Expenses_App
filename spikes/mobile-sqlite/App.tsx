// EP-003a spike app: runs the Hermes probes and the SQLCipher checks on launch, logs both
// as JSON lines for `adb logcat`, and shows them with the RTL amount rows.
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { runProbes, type ProbeReport } from 'spike-portable-core';
import { keyRows } from './src/amounts.ts';
import { runDataAccessCheck } from './src/dataAccessCheck.ts';
import { runSqliteSpike, type SqliteReport } from './src/sqliteSpike.ts';

declare const HermesInternal: { getRuntimeProperties?: () => Record<string, string> } | undefined;

function hermesLabel(): string {
  if (typeof HermesInternal === 'undefined') return 'not hermes';
  const version = HermesInternal.getRuntimeProperties?.()['OSS Release Version'];
  return `hermes ${version ?? '?'}`;
}

export default function App() {
  const [probes] = useState<ProbeReport>(() => runProbes(hermesLabel()));
  const [sqlite, setSqlite] = useState<SqliteReport | string>('running…');

  useEffect(() => {
    console.log(`EP003A_PROBES ${JSON.stringify(probes)}`);
    runSqliteSpike()
      .then((report) => {
        console.log(`EP003A_SQLITE ${JSON.stringify(report)}`);
        setSqlite(report);
        return runDataAccessCheck();
      })
      .then((report) => {
        console.log(`EP005_DATA_ACCESS ${JSON.stringify(report)}`);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.log(`EP003A_SQLITE ${JSON.stringify({ error: message })}`);
        setSqlite(`failed: ${message}`);
      });
  }, [probes]);

  const failures = probes.results.filter((r) => !r.ok);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.heading}>RTL amounts (negative, Arabic locale)</Text>
      {keyRows().map((row) => (
        <View key={row.id} style={styles.row}>
          <Text style={styles.caption}>{row.label}</Text>
          <Text style={styles.amount}>{row.text}</Text>
        </View>
      ))}
      <Text style={styles.heading}>
        Probes on {probes.runtime}: {failures.length} invariant failures
      </Text>
      {failures.map((f) => (
        <Text key={f.id} style={styles.mono}>
          {f.id}: {f.value}
        </Text>
      ))}
      <Text style={styles.heading}>SQLCipher</Text>
      <Text style={styles.mono}>
        {typeof sqlite === 'string' ? sqlite : JSON.stringify(sqlite, null, 2)}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingTop: 48 },
  heading: { fontSize: 16, fontWeight: '700', marginTop: 16, marginBottom: 6 },
  row: { borderBottomWidth: 1, borderBottomColor: '#ddd', paddingVertical: 4 },
  caption: { fontSize: 11, color: '#666' },
  amount: { fontSize: 18 },
  mono: { fontFamily: 'monospace', fontSize: 11 },
});
