import { readFile, writeFile } from 'node:fs/promises';

// Stable identifiers let a later profile replace this one instead of duplicating it.
// This payload adds only a removable Home Screen icon, with no enrollment.
export async function buildWebClip(dist) {
  const icon = (await readFile(new URL('../modern/launch-icon-192.png', import.meta.url))).toString('base64');
  await writeFile(dist + '/spider-club.mobileconfig', `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>com.hieuintech.spider.webclip-profile</string>
<key>PayloadUUID</key><string>09A47111-A611-407D-96C0-F8C43493FBA1</string>
<key>PayloadDisplayName</key><string>Spider Club Web Clip</string>
<key>PayloadOrganization</key><string>Hiếu Đặng</string>
<key>PayloadDescription</key><string>Thêm biểu tượng Spider Club. Không cài VPN, chứng chỉ hay quản lý thiết bị.</string>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.webClip.managed</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>com.hieuintech.spider.webclip</string>
<key>PayloadUUID</key><string>27140283-8493-4E54-B885-CB0336F1F66D</string>
<key>PayloadDisplayName</key><string>Spider Club Clip</string>
<key>Label</key><string>Spider Club Clip</string>
<key>URL</key><string>https://spider.hieuintech.com/</string>
<key>Icon</key><data>${icon}</data>
<key>FullScreen</key><true/>
<key>Precomposed</key><true/>
<key>IsRemovable</key><true/>
<key>IgnoreManifestScope</key><false/>
</dict></array></dict></plist>
`);
}
