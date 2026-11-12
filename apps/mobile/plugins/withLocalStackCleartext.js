// EP-020: lets a test build reach the local Supabase stack over plain HTTP at 10.0.2.2 (the
// emulator's address for the host), and nothing else. Applied only when the build's
// EXPO_PUBLIC_SUPABASE_URL is http://10.0.2.2:<port>; a real cloud project uses HTTPS, so
// production builds are unchanged (cleartext stays off).
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const LOCAL = /^http:\/\/10\.0\.2\.2:\d+$/;
const XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
`;

module.exports = function withLocalStackCleartext(config) {
  if (!LOCAL.test(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')) return config;
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'network_security_config.xml'), XML);
      return c;
    },
  ]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    return c;
  });
};
