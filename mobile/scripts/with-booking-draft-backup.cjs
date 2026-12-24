const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const exclusions = `
    <exclude domain="file" path="booking-drafts/" />
    <exclude domain="sharedpref" path="SecureStore" />`;

module.exports = function withBookingDraftBackup(config) {
  config = withAndroidManifest(config, (config) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    app.$['android:fullBackupContent'] = '@xml/handygo_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/handygo_data_extraction_rules';
    return config;
  });
  return withDangerousMod(config, ['android', async (config) => {
    const directory = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    await mkdir(directory, { recursive: true });
    await Promise.all([
      writeFile(path.join(directory, 'handygo_backup_rules.xml'), `<full-backup-content>${exclusions}
</full-backup-content>\n`),
      writeFile(path.join(directory, 'handygo_data_extraction_rules.xml'), `<data-extraction-rules>
  <cloud-backup>${exclusions}
  </cloud-backup>
  <device-transfer>${exclusions}
  </device-transfer>
</data-extraction-rules>\n`),
    ]);
    return config;
  }]);
};
