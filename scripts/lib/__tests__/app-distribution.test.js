// 링크로 설치하는 배포 파일(manifest.plist)과 고정 링크를 저장소 주소만 받아 만든다
const { buildDistribution, itmsServicesUrl } = require('../app-distribution');

const BASE_URL = 'https://files.example.com/orbit';
const android = { file: 'Orbit.apk', version: '1.0', build: '2' };
const ios = {
  file: 'Orbit.ipa',
  bundleId: 'com.dinoproduct.app',
  version: '1.0',
  build: '1',
};
const build = overrides =>
  buildDistribution({
    baseUrl: BASE_URL,
    tag: 'build-7',
    title: 'Orbit',
    android,
    ios,
    ...overrides,
  });

describe('itmsServicesUrl', () => {
  it('manifest 주소를 인코딩해 itms-services 링크에 넣는다', () => {
    expect(itmsServicesUrl('https://a.com/b/manifest.plist')).toBe(
      'itms-services://?action=download-manifest&url=https%3A%2F%2Fa.com%2Fb%2Fmanifest.plist',
    );
  });

  // 인코딩하지 않으면 manifest 주소의 & 뒤가 itms-services 의 인자로 잘려 나간다
  it('manifest 주소에 쿼리가 있어도 주소 전체가 url 인자 하나로 남는다', () => {
    const manifestUrl = 'https://a.com/manifest.plist?token=1&expires=2';
    const query = itmsServicesUrl(manifestUrl).split('?').slice(1).join('?');

    expect(new URLSearchParams(query).get('url')).toBe(manifestUrl);
    expect([...new URLSearchParams(query).keys()]).toEqual(['action', 'url']);
  });
});

// 웹사이트에 한 번 넣으면 새로 배포해도 바꾸지 않는다
describe('buildDistribution — 고정 링크', () => {
  it('Android 는 latest 의 .apk, iOS 는 latest 의 manifest 를 가리킨다', () => {
    expect(build().links).toEqual({
      android: `${BASE_URL}/latest/Orbit.apk`,
      ios: itmsServicesUrl(`${BASE_URL}/latest/manifest.plist`),
    });
  });

  it('빌드가 바뀌어도 링크는 같다', () => {
    expect(build({ tag: 'build-8' }).links).toEqual(build().links);
  });

  it('저장소 주소 끝의 / 는 겹치지 않는다', () => {
    expect(build({ baseUrl: `${BASE_URL}/` })).toEqual(build());
  });
});

describe('buildDistribution — 파일', () => {
  // .ipa 는 빌드 폴더에만 둔다. latest 의 manifest 가 그 빌드를 가리키므로 manifest 하나만 바꾸면 새 버전으로 넘어간다
  it('같은 manifest 를 빌드 폴더와 latest 에 두고, .apk 는 latest 로 복사한다', () => {
    const { files, copies } = build();

    expect(Object.keys(files).sort()).toEqual([
      'build-7/manifest.plist',
      'latest/manifest.plist',
    ]);
    expect(files['latest/manifest.plist']).toBe(
      files['build-7/manifest.plist'],
    );
    expect(copies).toEqual({ 'build-7/Orbit.apk': 'latest/Orbit.apk' });
  });

  it('manifest 는 그 빌드의 ipa 주소와 앱 정보(번들 ID·버전·이름)를 담는다', () => {
    expect(
      build().files['latest/manifest.plist'].replace(/>\s+</g, '><'),
    ).toContain(
      [
        '<plist version="1.0"><dict><key>items</key><array><dict>',
        '<key>assets</key><array><dict>',
        '<key>kind</key><string>software-package</string>',
        `<key>url</key><string>${BASE_URL}/build-7/Orbit.ipa</string>`,
        '</dict></array>',
        '<key>metadata</key><dict>',
        '<key>bundle-identifier</key><string>com.dinoproduct.app</string>',
        '<key>bundle-version</key><string>1.0</string>',
        '<key>kind</key><string>software</string>',
        '<key>title</key><string>Orbit</string>',
        '</dict></dict></array></dict></plist>',
      ].join(''),
    );
  });

  it('manifest 의 XML 특수 문자를 이스케이프한다', () => {
    expect(
      build({ title: 'A & B <c>' }).files['latest/manifest.plist'],
    ).toContain('<string>A &amp; B &lt;c&gt;</string>');
  });
});

// 만들지 않은 쪽의 latest 파일은 건드리지 않아야 그쪽 고정 링크가 지난 빌드로 계속 동작한다
describe('buildDistribution — 한쪽 플랫폼만', () => {
  it('Android 만이면 iOS 링크와 manifest 를 만들지 않는다', () => {
    const { files, copies, links } = build({ ios: undefined });

    expect(Object.keys(links)).toEqual(['android']);
    expect(files).toEqual({});
    expect(Object.keys(copies)).toHaveLength(1);
  });

  it('iOS 만이면 Android 링크와 apk 를 만들지 않는다', () => {
    const { files, copies, links } = build({ android: undefined });

    expect(Object.keys(links)).toEqual(['ios']);
    expect(Object.keys(files)).toHaveLength(2);
    expect(copies).toEqual({});
  });

  it('둘 다 없으면 멈춘다', () => {
    expect(() => build({ android: undefined, ios: undefined })).toThrow(
      '빌드된 앱이 없습니다',
    );
  });
});

describe('buildDistribution — 저장소 주소 검사', () => {
  it.each([
    ['없음', undefined],
    ['주소가 아님', 'files.example.com'],
    // iOS 는 https 가 아닌 manifest·ipa 를 받지 않는다
    ['http', 'http://files.example.com'],
    // 뒤에 파일 이름을 붙여야 해서 서명된 주소(쿼리)는 쓸 수 없다
    ['쿼리', 'https://files.example.com/a?token=1'],
    ['해시', 'https://files.example.com/a#b'],
  ])('%s 이면 멈춘다', (_, baseUrl) => {
    expect(() => build({ baseUrl })).toThrow('저장소 주소');
  });
});
