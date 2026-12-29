// 스토어 없이 링크로 설치하는 데 필요한 파일을 만든다. 저장소 주소(baseUrl)만 받으므로 저장소가 어디든 같다.
//   <저장소>/<빌드>/  Orbit.apk, Orbit.ipa, manifest.plist — 빌드마다 하나씩 쌓인다
//   <저장소>/latest/  Orbit.apk, manifest.plist — 최신 빌드로 덮어쓴다. 웹사이트에 넣는 고정 링크가 가리키는 곳이다
// iOS 는 itms-services 링크 → manifest → .ipa 순서로 찾아간다. manifest 에 .ipa 의 절대 주소가 들어가므로,
// latest 에는 .ipa 를 두지 않고, 저장소를 옮기면 manifest 를 다시 만들어야 한다
const LATEST = 'latest';

const escapeXml = text =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// 뒤에 파일 이름을 붙여 쓰므로 쿼리·해시가 있는 주소는 받지 않는다. iOS 는 https 만 받는다
function normalizeBaseUrl(baseUrl) {
  const url = URL.canParse(baseUrl ?? '') ? new URL(baseUrl) : undefined;
  if (url?.protocol !== 'https:' || url.search || url.hash) {
    throw new Error(
      `저장소 주소는 쿼리·해시가 없는 https 주소여야 합니다: ${baseUrl}`,
    );
  }
  return url.href.replace(/\/+$/, '');
}

function itmsServicesUrl(manifestUrl) {
  return `itms-services://?action=download-manifest&url=${encodeURIComponent(
    manifestUrl,
  )}`;
}

function buildManifest({ ipaUrl, bundleId, version, title }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>items</key>
	<array>
		<dict>
			<key>assets</key>
			<array>
				<dict>
					<key>kind</key>
					<string>software-package</string>
					<key>url</key>
					<string>${escapeXml(ipaUrl)}</string>
				</dict>
			</array>
			<key>metadata</key>
			<dict>
				<key>bundle-identifier</key>
				<string>${escapeXml(bundleId)}</string>
				<key>bundle-version</key>
				<string>${escapeXml(version)}</string>
				<key>kind</key>
				<string>software</string>
				<key>title</key>
				<string>${escapeXml(title)}</string>
			</dict>
		</dict>
	</array>
</dict>
</plist>
`;
}

/**
 * @returns links 는 누르면 최신 빌드를 설치하는 고정 주소,
 *   files 는 저장소에 둘 파일(경로 → 내용), copies 는 저장소 안에서 복사할 파일(원본 경로 → 새 경로)
 */
function buildDistribution({ baseUrl, tag, title, android, ios }) {
  const base = normalizeBaseUrl(baseUrl);
  if (!android && !ios) {
    throw new Error('빌드된 앱이 없습니다');
  }

  // 만들지 않은 플랫폼은 넣지 않는다. 그쪽 latest 파일이 그대로 남아 고정 링크가 지난 빌드로 계속 동작한다
  const links = {};
  const files = {};
  const copies = {};
  if (android) {
    links.android = `${base}/${LATEST}/${android.file}`;
    copies[`${tag}/${android.file}`] = `${LATEST}/${android.file}`;
  }
  if (ios) {
    const ipaUrl = `${base}/${tag}/${ios.file}`;
    const manifest = buildManifest({ ...ios, title, ipaUrl });
    links.ios = itmsServicesUrl(`${base}/${LATEST}/manifest.plist`);
    files[`${tag}/manifest.plist`] = manifest;
    files[`${LATEST}/manifest.plist`] = manifest;
  }
  return { links, files, copies };
}

module.exports = { buildDistribution, itmsServicesUrl };
