// #67 작업 위치 지도(카카오맵 SDK v2) 네이티브 연결. 로컬 네이티브 빌드를 하지 않으므로(컴파일은 CI native-build),
// 컴파일은 되지만 앱을 띄워야 드러나는 실수(이름 불일치, 등록 누락, 생명주기·제스처·키 처리 누락)를 실제 설정·소스 파일로 막는다.
// jest 가 ios/·android/ 아래 테스트를 무시해서 여기에 둔다
const fs = require('fs');
const path = require('path');
const { decodePng } = require('../png');

const ROOT = path.resolve(__dirname, '../../..');
const read = file =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

const SPEC = 'src/shared/native/KakaoMapViewNativeComponent.ts';
const ANDROID = 'android/app/src/main/java/com/dinoproduct/app';
const MANAGER = `${ANDROID}/kakaomap/KakaoMapViewManager.kt`;
const CONTAINER = `${ANDROID}/kakaomap/KakaoMapContainer.kt`;
const IOS_COMPONENT = 'ios/DinoApp/RCTKakaoMapView.mm';
const IOS_MAP = 'ios/DinoApp/KakaoMapContainerView.swift';

function mustMatch(text, pattern, what) {
  const match = text.match(pattern);
  if (!match) {
    throw new Error(`${what} 를 찾지 못했다`);
  }
  return match;
}

const specName = mustMatch(
  read(SPEC),
  /codegenNativeComponent<\w+>\(\s*'(\w+)'/,
  '스펙의 codegenNativeComponent 이름',
)[1];

// 코드 주석을 빼고 본다 (주석에 적힌 이름이 검사를 통과시키지 않게)
const code = text =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// 함수 본문. `func 이름(`(Swift)·`fun 이름(`(Kotlin) 뒤 첫 `{` 부터 짝이 맞는 `}` 까지 (들여쓰기·줄바꿈 서식에 기대지 않는다)
function swiftFuncBody(source, name, keyword = 'func') {
  const start = source.search(new RegExp(`\\b${keyword} ${name}\\(`));
  if (start < 0) {
    throw new Error(`${keyword} ${name} 를 찾지 못했다`);
  }
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') {
      depth += 1;
    } else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(open + 1, i);
      }
    }
  }
  throw new Error(`${keyword} ${name} 본문이 닫히지 않았다`);
}

const kotlinFunBody = (source, name) => swiftFuncBody(source, name, 'fun');

// 소스에서 처음 나오는 needle 을 감싼 함수 이름 (func·fun 둘 다)
function enclosingFunc(source, needle) {
  const at = source.indexOf(needle);
  if (at < 0) {
    throw new Error(`${needle} 를 찾지 못했다`);
  }
  return [...source.slice(0, at).matchAll(/\bfunc? (\w+)\(/g)].pop()[1];
}

// `let 이름 = 식`(Swift)·`val 이름 = 식`(Kotlin) 의 식 (한 줄)
const assigned = (body, name) =>
  mustMatch(
    body,
    new RegExp(`\\b(?:let|val) ${name} =([^\\n]+)`),
    `${name} 식`,
  )[1].trim();

describe('카카오맵 SDK 의존성 (#67)', () => {
  it('Android 는 카카오 Maven 저장소에서 지도 SDK v2 를 받는다', () => {
    const gradle = code(read('android/app/build.gradle'));

    expect(gradle).toContain(
      'maven { url "https://devrepo.kakao.com/nexus/repository/kakaomap-releases/" }',
    );
    expect(gradle).toMatch(
      /implementation\("com\.kakao\.maps\.open:android:2\.\d+\.\d+"\)/,
    );
  });

  it('iOS 는 KakaoMapsSDK pod 를 버전 고정으로 넣고 Podfile.lock 에 있다', () => {
    expect(code(read('ios/Podfile'))).toMatch(
      /^\s*pod 'KakaoMapsSDK', '2\.\d+\.\d+'$/m,
    );
    expect(read('ios/Podfile.lock')).toMatch(
      /^ {2}- KakaoMapsSDK \(2\.\d+\.\d+\)$/m,
    );
  });
});

describe('Android 지도 네이티브 뷰 연결 (#67)', () => {
  it('ViewManager 이름이 JS 스펙의 컴포넌트 이름이고 codegen interface·delegate 를 쓴다', () => {
    const manager = read(MANAGER);

    expect(mustMatch(manager, /const val NAME = "(\w+)"/, 'NAME')[1]).toBe(
      specName,
    );
    expect(manager).toContain(`${specName}ManagerInterface<`);
    expect(manager).toContain(`${specName}ManagerDelegate<`);
  });

  it('MainApplication 이 패키지를 등록하고 패키지가 ViewManager 를 낸다', () => {
    expect(read(`${ANDROID}/MainApplication.kt`)).toMatch(
      /^\s*add\(KakaoMapPackage\(\)\)/m,
    );
    expect(read(`${ANDROID}/kakaomap/KakaoMapPackage.kt`)).toContain(
      'KakaoMapViewManager()',
    );
  });

  it('JS 이벤트 이름(onMapReady·onMapError)을 내보낸다', () => {
    const manager = code(read(MANAGER));
    const container = code(read(CONTAINER));

    expect(manager).toContain(
      '"topMapReady" to mapOf("registrationName" to "onMapReady")',
    );
    expect(manager).toContain(
      '"topMapError" to mapOf("registrationName" to "onMapError")',
    );
    expect(container).toContain('emit("topMapReady"');
    expect(container).toContain('emit("topMapError"');
  });

  // #223 인증 오류(MapAuthException 401·403 등)는 Release 빌드에서도 logcat 으로 볼 수 있어야 원인(키 해시·패키지·사용 설정)을 가린다
  it('지도 오류(코드·메시지)를 기기 로그(logcat)로 남긴다 (#223)', () => {
    const container = code(read(CONTAINER));
    const onMapError = mustMatch(
      container,
      /override fun onMapError\(error: Exception\) \{([\s\S]*?)\n {8}\}/,
      'onMapError 본문',
    )[1];

    expect(container).toContain('import android.util.Log');
    expect(onMapError).toMatch(/Log\.w\(TAG, [^\n]*\$code[^\n]*error\.message/);
  });

  // 부르지 않으면 크래시가 날 수 있다 (카카오맵 SDK v2 개발 주의사항)
  it('화면 resume/pause 에 MapView.resume()/pause() 를 부르고, 뷰가 내려가면 finish() 한다', () => {
    const container = code(read(CONTAINER));
    const manager = code(read(MANAGER));

    expect(container).toMatch(
      /override fun onHostResume\(\) \{\s*resumeMap\(\)\s*\}/,
    );
    // 생명주기 구독이 RESUMED 면 onHostResume 을 한 번 더 부르므로, 이미 resume 했으면 다시 부르지 않는다
    expect(container).toMatch(
      /private fun resumeMap\(\) \{\s*mapView\?\.let \{ if \(!it\.isResumed\) it\.resume\(\) \}\s*\}/,
    );
    expect(container).toMatch(
      /override fun onHostPause\(\) \{\s*mapView\?\.pause\(\)\s*\}/,
    );
    expect(container).toContain('reactContext.addLifecycleEventListener(this)');
    expect(container).toContain(
      'reactContext.removeLifecycleEventListener(this)',
    );
    expect(container).toMatch(/fun destroy\(\)[\s\S]*?\.finish\(\)/);
    expect(manager).toMatch(
      /override fun onDropViewInstance\(view: KakaoMapContainer\) \{\s*view\.destroy\(\)/,
    );
  });

  // KakaoMapReadyCallback 은 Java 클래스라 getZoomLevel() 이 콜백 안에서 zoomLevel 프로퍼티로 보인다.
  // 바깥 필드를 이름만으로 읽으면 콜백 자신의 getter 를 다시 불러 StackOverflowError 로 앱이 꺼진다 (리뷰 #165)
  it('지도 준비 콜백 안에서는 바깥 좌표를 this@KakaoMapContainer 로 읽는다', () => {
    const callback = mustMatch(
      code(read(CONTAINER)),
      /object : KakaoMapReadyCallback\(\) \{([\s\S]*?)override fun onMapReady/,
      '지도 준비 콜백',
    )[1];
    const bare = callback.match(
      /(?<!this@KakaoMapContainer\.)\b(zoomLevel|latitude|longitude|metersPerPoint)\b/g,
    );

    expect(bare).toBeNull();
    expect(callback).toContain('this@KakaoMapContainer.latitude');
    expect(callback).toContain('this@KakaoMapContainer.longitude');
  });

  // 네이티브 라이브러리는 armeabi-v7a·arm64-v8a 뿐이다. 지도를 만들지 못하는 기기에서도 화면이 깨지지 않고 회색 자리로 둔다
  it('지도 뷰를 만들거나 시작하다 실패하면 앱을 죽이지 않고 오류로 알린다', () => {
    expect(code(read(CONTAINER))).toMatch(
      /try \{[\s\S]*?MapView\(context\)[\s\S]*?\} catch \(error: Throwable\) \{[\s\S]*?emitError\(NO_SDK_ERROR\)/,
    );
  });

  it('표시용이라 지도 제스처를 모두 끄고 터치를 지도로 보내지 않는다', () => {
    const container = code(read(CONTAINER));

    expect(container).toMatch(
      /GestureType\.values\(\)\s*\.filter \{ it != GestureType\.Unknown \}\s*\.forEach \{ map\.setGestureEnable\(it, false\) \}/,
    );
    expect(container).toContain(
      'override fun onInterceptTouchEvent(event: MotionEvent): Boolean = true',
    );
    expect(container).toContain(
      'override fun onTouchEvent(event: MotionEvent): Boolean = false',
    );
  });

  it('카카오 로그인과 같은 앱 키 리소스를 쓰고, 키가 비었으면 SDK 를 켜지 않는다', () => {
    const container = code(read(CONTAINER));
    const init = container.indexOf('KakaoMapSdk.init(');

    expect(container).toContain('getString(R.string.kakao_app_key)');
    expect(container.indexOf('appKey.isEmpty()')).toBeGreaterThan(-1);
    expect(container.indexOf('appKey.isEmpty()')).toBeLessThan(init);
  });

  // 콜드 스타트 예산: SDK 는 처음 지도를 그릴 때 켠다
  it('앱 시작(MainApplication)에서 지도 SDK 를 켜지 않는다', () => {
    expect(read(`${ANDROID}/MainApplication.kt`)).not.toContain('KakaoMapSdk');
  });
});

describe('iOS 지도 네이티브 뷰 연결 (#67)', () => {
  const pbxproj = read('ios/DinoApp.xcodeproj/project.pbxproj');
  const { codegenConfig } = JSON.parse(read('package.json'));

  it('componentProvider 가 스펙의 컴포넌트 이름을 Fabric 컴포넌트 클래스로 잇는다', () => {
    expect(codegenConfig.ios.componentProvider).toEqual({
      [specName]: 'RCTKakaoMapView',
    });
    const source = read(IOS_COMPONENT);
    expect(source).toContain(
      `concreteComponentDescriptorProvider<${specName}ComponentDescriptor>()`,
    );
    expect(source).toContain(`<RCT${specName}ViewProtocol>`);
  });

  // DinoApp-Swift.h 는 앱의 @objc Swift 클래스를 모두 담는다. ObjC++ 에서는 모듈 import 가 꺼져 있어
  // 그 상위 클래스 헤더를 먼저 가져오지 않으면 컴파일이 깨진다 (CI: SceneDelegate 의 RCTDefaultReactNativeFactoryDelegate)
  it('Swift 생성 헤더보다 앱 Swift 클래스들의 ObjC 상위 클래스 헤더를 먼저 가져온다', () => {
    const source = code(read(IOS_COMPONENT));
    const swiftHeader = source.indexOf('#import "DinoApp-Swift.h"');
    const superclasses = [
      ...fs
        .readdirSync(path.join(ROOT, 'ios/DinoApp'))
        .filter(name => name.endsWith('.swift'))
        .flatMap(name =>
          [
            ...read(`ios/DinoApp/${name}`).matchAll(
              /^(?:@objc\S* )?(?:public |open |final )*class \w+: (RCT\w+)/gm,
            ),
          ].map(match => match[1]),
        ),
    ];

    expect(swiftHeader).toBeGreaterThan(-1);
    expect(superclasses).toContain('RCTDefaultReactNativeFactoryDelegate');
    for (const superclass of superclasses) {
      const header = source.indexOf(`#import <React/${superclass}.h>`);
      expect(header).toBeGreaterThan(-1);
      expect(header).toBeLessThan(swiftHeader);
    }
  });

  // KakaoMapsSDK 주의사항: 재사용(recycle)하도록 만들어지지 않았다
  it('Fabric 컴포넌트를 재사용하지 않고, 내려가면 엔진을 정리한다', () => {
    const source = code(read(IOS_COMPONENT));
    const swift = code(read(IOS_MAP));

    expect(source).toMatch(
      /\+ \(BOOL\)shouldBeRecycled\s*\{\s*return NO;\s*\}/,
    );
    expect(source).toMatch(/- \(void\)dealloc\s*\{\s*\[_map destroy\];/);
    expect(swift).toMatch(
      /controller\.pauseEngine\(\)\s*controller\.resetEngine\(\)/,
    );
  });

  it('앱이 비활성이거나 창에서 떨어지면 렌더링을 멈춘다', () => {
    const swift = code(read(IOS_MAP));

    expect(swift).toContain('UIApplication.willResignActiveNotification');
    expect(swift).toContain('UIApplication.didBecomeActiveNotification');
    expect(swift).toContain('engine.windowDidChange(attached: window != nil)');
    expect(swift).toMatch(
      /if attached && appActive \{[\s\S]*?activateEngine\(\)[\s\S]*?pauseEngine\(\)/,
    );
  });

  it('표시용이라 지도 제스처를 모두 끄고 터치를 받지 않는다', () => {
    const swift = code(read(IOS_MAP));
    // KakaoMapsSDK ApiEnums.h GestureType 의 실제 제스처 9가지 (Unknown 제외)
    const gestures = [
      'doubleTapZoomIn',
      'twoFingerTapZoomOut',
      'pan',
      'rotate',
      'zoom',
      'tilt',
      'longTapAndDrag',
      'rotateZoom',
      'oneFingerZoom',
    ];
    const listed = mustMatch(
      swift,
      /let gestures: \[GestureType\] = \[([\s\S]*?)\]/,
      '끄는 제스처 목록',
    )[1];

    expect(
      listed
        .match(/\.\w+/g)
        .map(name => name.slice(1))
        .sort(),
    ).toEqual([...gestures].sort());
    expect(swift).toContain(
      'map.setGestureEnable(type: gesture, enable: false)',
    );
    expect(swift).toContain('isUserInteractionEnabled = false');
  });

  it('카카오 로그인과 같은 Info.plist KAKAO_APP_KEY 를 쓰고, 키가 비었으면 SDK 를 켜지 않는다', () => {
    const swift = code(read(IOS_MAP));

    expect(swift).toContain('forInfoDictionaryKey: "KAKAO_APP_KEY"');
    expect(swift.indexOf('guard !appKey.isEmpty')).toBeGreaterThan(-1);
    expect(swift.indexOf('guard !appKey.isEmpty')).toBeLessThan(
      swift.indexOf('SDKInitializer.InitSDK('),
    );
  });

  // #223 KakaoMapsSDK 2.12.19 는 인증 응답 전부터 바탕·마커·kakao 로고를 그린다 (prepareEngine 이 인증 요청과 엔진 시작을
  // 함께 한다). 인증 응답이 200·201(5xx 통과)·202(네트워크 3회 실패 통과)면 authenticationSucceeded, 그 밖은
  // authenticationFailed 다. 준비 알림은 지도 뷰가 붙고 성공 콜백이 온 뒤, 실패·해제 전일 때 한 번만 보낸다.
  // (201·202 는 토큰 없이 통과한 것이라 이 조건으로도 타일 없는 지도를 막지 못한다 — 기기 로그로 가린다)
  // 서식(조건 순서·줄바꿈·로그 위치)이 아니라 이 불변식만 본다
  it('지도 뷰가 붙고 인증 성공 콜백이 온 뒤, 실패·해제 전에 한 번만 onMapReady 를 보낸다 (#223)', () => {
    const swift = code(read(IOS_MAP));

    // 준비 알림은 한 곳에서만 보낸다
    expect(swift.match(/host\?\.emitReady\(\)/g)).toHaveLength(1);
    const emitAt = swift.indexOf('host?.emitReady()');
    const gate = [...swift.slice(0, emitAt).matchAll(/func (\w+)\(/g)].pop()[1];
    const gateBody = swiftFuncBody(swift, gate);
    const guard = mustMatch(
      gateBody,
      /guard ([\s\S]+?) else \{\s*return\s*\}/,
      `${gate} 의 guard`,
    );
    const conditions = guard[1].split(',').map(condition => condition.trim());
    const emitInGate = gateBody.indexOf('host?.emitReady()');

    expect(guard.index).toBeLessThan(emitInGate);
    expect(conditions).toEqual(
      expect.arrayContaining([
        'viewAdded',
        'authenticated',
        '!failed',
        '!destroyed',
      ]),
    );
    // 한 번만: guard 가 막는 플래그를 알림 전에 세운다
    const once = [...gateBody.slice(0, emitInGate).matchAll(/(\w+) = true/g)]
      .map(match => match[1])
      .filter(flag => conditions.includes(`!${flag}`));
    expect(once).toHaveLength(1);

    // 두 조건은 각각 지도 뷰 추가·인증 성공 콜백에서만 세우고, 세운 뒤 준비 알림을 따진다
    for (const [flag, callback] of [
      ['viewAdded', 'addViewSucceeded'],
      ['authenticated', 'authenticationSucceeded'],
    ]) {
      const body = swiftFuncBody(swift, callback);
      expect(swift.match(new RegExp(`\\b${flag} = true`, 'g'))).toHaveLength(1);
      expect(body.indexOf(`${flag} = true`)).toBeGreaterThan(-1);
      expect(body.indexOf(`${gate}()`)).toBeGreaterThan(
        body.indexOf(`${flag} = true`),
      );
    }
  });

  // 인증 결과는 Release 빌드에서도 Console.app(기기 로그)으로 볼 수 있어야 원인(키·번들 ID·카카오맵 사용 설정)을 가린다.
  // 성공도 notice 로 남겨 Console.app 기본 설정(정보 메시지 제외)에서 보이게 한다
  it('카카오 인증 성공·실패(코드·설명)를 기기 로그로 남긴다 (#223)', () => {
    const swift = code(read(IOS_MAP));
    const failed = swiftFuncBody(swift, 'authenticationFailed');

    expect(swift).toMatch(/import os\b/);
    expect(swift).toMatch(/Logger\(\s*subsystem: [^)]*category: "KakaoMap"\)/);
    expect(failed).toMatch(/\blog\.error\(/);
    expect(failed).toContain('\\(errorCode, privacy: .public)');
    expect(failed).toContain('\\(desc, privacy: .public)');
    expect(swiftFuncBody(swift, 'authenticationSucceeded')).toMatch(
      /\blog\.notice\(/,
    );
  });

  it('앱 시작(AppDelegate)에서 지도 SDK 를 켜지 않는다', () => {
    expect(read('ios/DinoApp/AppDelegate.swift')).not.toContain(
      'SDKInitializer',
    );
  });

  it.each(['RCTKakaoMapView.mm', 'KakaoMapContainerView.swift'])(
    '%s 가 앱 타깃의 Sources 빌드 단계에 들어 있다',
    fileName => {
      const fileRef = mustMatch(
        pbxproj,
        new RegExp(
          `\\t\\t([0-9A-F]{24}) /\\* ${fileName} \\*/ = \\{isa = PBXFileReference;[^\\n]*path = DinoApp/${fileName};`,
        ),
        `${fileName} 파일 참조`,
      )[1];
      const buildFile = mustMatch(
        pbxproj,
        new RegExp(
          `\\t\\t([0-9A-F]{24}) /\\* ${fileName} in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ${fileRef} `,
        ),
        `${fileName} 빌드 파일`,
      )[1];
      const sources = mustMatch(
        pbxproj,
        /isa = PBXSourcesBuildPhase;[\s\S]*?files = \(([\s\S]*?)\);/,
        '앱 타깃 Sources 빌드 단계',
      )[1];

      expect(sources).toContain(buildFile);
    },
  );
});

// #240 정수 줌 레벨(16)로는 실기기에서 수십 m 폭만 보였다 (SDK 는 뷰 크기를 맞출 때 레벨을 다시 계산한다 — iOS SDK 헤더 keepLevelOnResize).
// JS 는 Figma 축척(1pt 당 m)을 넘기고, 네이티브는 지도 크기 × 축척만큼의 범위를 SDK 영역 맞추기로 보인다.
// 실제로 그렇게 보이는지는 Release 빌드의 기기 로그(1pt 당 m)로 확인한다
describe('작업 위치 지도 축척 (#240)', () => {
  it('스펙은 정수 줌 레벨 대신 1pt 당 미터(metersPerPoint)를 받는다', () => {
    const spec = code(read(SPEC));

    expect(spec).toMatch(/\bmetersPerPoint: CodegenTypes\.Double;/);
    expect(spec).not.toMatch(/\bzoomLevel\b/);
  });

  describe('iOS', () => {
    const swift = code(read(IOS_MAP));
    const engine = swift.slice(swift.indexOf('class KakaoMapEngine'));
    const fit = () => enclosingFunc(engine, 'CameraUpdate.make(area:');

    it('Fabric 컴포넌트가 좌표·축척 중 하나라도 바뀌면 지도에 다시 넘긴다', () => {
      const component = code(read(IOS_COMPONENT));
      const update = component.slice(component.indexOf('- (void)updateProps:'));
      const changed = mustMatch(
        update,
        /if \(([^)]*)\)\s*\{\s*\[_map setCenterWithLatitude:/,
        '지도에 좌표·축척을 넘기는 조건',
      )[1];

      for (const prop of ['latitude', 'longitude', 'metersPerPoint']) {
        expect(changed).toMatch(
          new RegExp(`\\boldMapProps\\.${prop} != newMapProps\\.${prop}\\b`),
        );
      }
      expect(update).toMatch(
        /\[_map setCenterWithLatitude:newMapProps\.latitude\s+longitude:newMapProps\.longitude\s+metersPerPoint:newMapProps\.metersPerPoint\]/,
      );
      expect(component).not.toMatch(/zoomLevel/);
    });

    // 범위 식의 실수는 컴파일도 되고 지도도 그려져 눈으로만 드러난다. 가로·세로를 뒤바꾸면 축척이 1.5배(303×202),
    // 절반 대신 전체를 펼치면 2배 어긋나고, 경도의 위도 보정이 빠지면 범위의 가로세로 비가 지도와 달라진다
    // (위도 37.6° 에서 동서 0.79배). 식의 짝을 본다
    it('지도 폭(pt)은 동서, 높이(pt)는 남북 범위(m)로 축척을 곱해 넘긴다', () => {
      const area = enclosingFunc(engine, 'AreaRect(');
      const fitBody = swiftFuncBody(engine, fit());
      const call = fitBody.slice(fitBody.indexOf(`${area}(`));

      expect(fitBody.indexOf(`${area}(`)).toBeGreaterThan(-1);
      expect(call).toMatch(
        /\bwidth:\s*Double\(size\.width\)\s*\*\s*metersPerPoint\b/,
      );
      expect(call).toMatch(
        /\bheight:\s*Double\(size\.height\)\s*\*\s*metersPerPoint\b/,
      );
    });

    it('범위는 가운데에서 절반씩 펼치고, 경도 폭은 위도로 보정한다', () => {
      const body = swiftFuncBody(engine, enclosingFunc(engine, 'AreaRect('));

      // 남북(위도)은 높이의 절반
      expect(assigned(body, 'dLat')).toMatch(
        /^height \/ 2 \/ metersPerDegree$/,
      );
      // 동서(경도)는 폭의 절반. 경도 1° 의 거리는 cos(위도) 배로 줄어든다
      expect(assigned(body, 'dLng')).toMatch(
        /^width \/ 2 \/ \(metersPerDegree \* cos\(center\.latitude \* \.pi \/ 180\)\)$/,
      );
      expect(body).toMatch(
        /southWest: MapPoint\(\s*longitude: center\.longitude - dLng,\s*latitude: center\.latitude - dLat\)/,
      );
      expect(body).toMatch(
        /northEast: MapPoint\(\s*longitude: center\.longitude \+ dLng,\s*latitude: center\.latitude \+ dLat\)/,
      );
    });

    it('정수 줌으로 카메라를 옮기지 않고 영역 맞추기를 쓴다', () => {
      expect(engine).not.toMatch(/CameraUpdate\.make\([^)]*zoomLevel:/);
      expect(swiftFuncBody(engine, fit())).toMatch(/\bmetersPerPoint\b/);
    });

    // 크기를 바꾸면 SDK 가 레벨을 다시 계산하므로, 크기를 맞춘 다음에 영역을 맞춘다
    it.each(['addViewSucceeded', 'containerDidResized'])(
      '%s 에서 지도 크기(viewRect)를 맞춘 뒤 영역을 맞춘다',
      callback => {
        const body = swiftFuncBody(engine, callback);
        const resize = body.indexOf('viewRect =');

        expect(resize).toBeGreaterThan(-1);
        expect(body.indexOf(`${fit()}(`)).toBeGreaterThan(resize);
      },
    );

    // viewRect 를 넣은 직후 맞추면 SDK 의 레벨 재계산이 나중에 덮어쓸 수 있다. 크기 변경을 마친 뒤 알림에서도 맞춘다
    it('SDK 가 지도 크기 변경을 마친 뒤(kakaoMapDidResized) 다시 맞춘다', () => {
      expect(engine).toMatch(
        /^class KakaoMapEngine: [^{]*\bKakaoMapEventDelegate\b/,
      );
      const added = swiftFuncBody(engine, 'addViewSucceeded');
      expect(added).toMatch(/\.eventDelegate = self\b/);
      expect(added.indexOf('.eventDelegate = self')).toBeLessThan(
        added.indexOf('viewRect ='),
      );
      expect(swiftFuncBody(engine, 'kakaoMapDidResized')).toContain(
        `${fit()}(`,
      );
    });

    it('이미 그린 지도에 새 좌표가 오면 영역을 다시 맞춘다', () => {
      expect(swiftFuncBody(engine, 'setCenter')).toContain(`${fit()}(`);
    });

    it('카메라 이동이 끝나면 실제 축척(1pt 당 m)을 기기 로그로 남긴다', () => {
      const measure = enclosingFunc(engine, 'getPosition(');
      const fitBody = swiftFuncBody(engine, fit());

      expect(fitBody.slice(fitBody.indexOf('moveCamera('))).toContain(
        `${measure}(`,
      );
      expect(swiftFuncBody(engine, measure)).toMatch(/\blog\.notice\(/);
    });
  });

  describe('Android', () => {
    const container = code(read(CONTAINER));
    const fit = () =>
      enclosingFunc(container, 'CameraUpdateFactory.fitMapPoints(');

    it('ViewManager 가 metersPerPoint 를 받고 줌 레벨은 받지 않는다', () => {
      const manager = code(read(MANAGER));

      expect(manager).toContain(
        'override fun setMetersPerPoint(view: KakaoMapContainer, value: Double) =',
      );
      expect(manager).not.toMatch(/setZoomLevel/);
    });

    it('정수 줌으로 카메라를 옮기지 않고 영역 맞추기를 쓴다', () => {
      expect(container).not.toMatch(/newCenterPosition\([^)]*,/);
      expect(kotlinFunBody(container, fit())).toMatch(/\bmetersPerPoint\b/);
    });

    // 뷰포트는 px 다. dp 로 바꾸지 않으면 화면 배율(2.6–3.5)배 넓게 보인다
    it('뷰포트 크기(px)를 dp 로 바꿔 축척을 곱하고, 가운데에서 절반씩 펼친다', () => {
      const body = kotlinFunBody(container, fit());

      expect(body).toMatch(
        /\bval density = resources\.displayMetrics\.density\s*$/m,
      );
      expect(assigned(body, 'halfWidth')).toMatch(
        /^viewport\.width\(\) \/ density \/ 2 \* metersPerPoint$/,
      );
      expect(assigned(body, 'halfHeight')).toMatch(
        /^viewport\.height\(\) \/ density \/ 2 \* metersPerPoint$/,
      );
    });

    it('남북은 높이, 동서는 폭으로 잡고 경도 폭은 위도로 보정한다', () => {
      const body = kotlinFunBody(container, fit());

      expect(assigned(body, 'dLat')).toMatch(
        /^halfHeight \/ METERS_PER_DEGREE$/,
      );
      // 경도 1° 의 거리는 cos(위도) 배로 줄어든다
      expect(assigned(body, 'dLng')).toMatch(
        /^halfWidth \/ \(METERS_PER_DEGREE \* cos\(Math\.toRadians\(latitude\)\)\)$/,
      );
      expect(body).toMatch(
        /LatLng\.from\(latitude \+ dLat, longitude \+ dLng\)[\s\S]*LatLng\.from\(latitude - dLat, longitude - dLng\)/,
      );
    });

    // 직접 호출과 리스너 안 호출을 따로 본다 (한쪽만 있어도 통과하지 않게)
    it('지도가 준비되면 준비 알림 전에 영역을 맞추고, 뷰포트가 바뀌면 다시 맞춘다', () => {
      const onReady = kotlinFunBody(container, 'onReady');

      expect(onReady).toMatch(
        new RegExp(
          `^\\s*${fit()}\\(map\\)\\s*$[\\s\\S]*emit\\("topMapReady"`,
          'm',
        ),
      );
      expect(onReady).toMatch(
        new RegExp(`setOnViewportChangeListener\\s*\\{[^}]*\\b${fit()}\\(`),
      );
    });

    it('이미 그린 지도에 새 좌표가 오면 영역을 다시 맞춘다', () => {
      expect(kotlinFunBody(container, 'commitProps')).toContain(`${fit()}(`);
    });

    it('카메라 이동이 끝나면 실제 축척(1dp 당 m)을 logcat 으로 남긴다', () => {
      const measure = enclosingFunc(container, 'fromScreenPoint(');
      const measureBody = kotlinFunBody(container, measure);

      expect(kotlinFunBody(container, 'onReady')).toMatch(
        new RegExp(`setOnCameraMoveEndListener\\s*\\{[^}]*\\b${measure}\\(`),
      );
      expect(measureBody).toMatch(/Log\.i\(\s*TAG,/);
      // 소수점이 쉼표인 로케일에서도 같은 형식으로 남긴다
      expect(measureBody).toContain('Locale.US');
      // SDK 는 뷰포트 절대 좌표로 점을 받는다
      expect(measureBody).toMatch(/fromScreenPoint\(\s*viewport\.left \+/);
    });
  });
});

// Figma 작업 위치 마커 (반투명 원 Ellipse 3 52×52 + 핀 fa7-solid:map-marker-alt 48×48, 3235:16286·3235:16287)
describe('지도 마커 그림 (#67)', () => {
  const PIN = [0x64, 0x52, 0xfd]; // #6452FD
  const isPin = (data, i) =>
    data[i + 3] > 200 &&
    Math.abs(data[i] - PIN[0]) < 24 &&
    Math.abs(data[i + 1] - PIN[1]) < 24 &&
    Math.abs(data[i + 2] - PIN[2]) < 24;
  // 핀 색이 있는 가장 아래 줄과 그 줄의 가운데 열 (핀 끝)
  function pinTip({ width, height, data }) {
    for (let y = height - 1; y >= 0; y--) {
      const xs = [];
      for (let x = 0; x < width; x++) {
        if (isPin(data, (y * width + x) * 4)) {
          xs.push(x);
        }
      }
      if (xs.length > 0) {
        return {
          x: (xs[0] + xs[xs.length - 1] + 1) / 2 / width,
          y: (y + 1) / height,
        };
      }
    }
    throw new Error('핀 색을 찾지 못했다');
  }
  const anchorY = source =>
    Number(
      mustMatch(source, /45\.5f? \/ 52f?/, '핀 끝 기준점')[0]
        .split('/')
        .map(part => parseFloat(part))
        .reduce((a, b) => a / b),
    );

  it('Android: drawable-nodpi 원본(52 의 4배 208px)이고, 기준점이 핀 끝이다', () => {
    const image = decodePng(
      fs.readFileSync(
        path.join(
          ROOT,
          'android/app/src/main/res/drawable-nodpi/kakao_map_marker.png',
        ),
      ),
    );
    const tip = pinTip(image);

    expect([image.width, image.height]).toEqual([208, 208]);
    expect(tip.x).toBeCloseTo(0.5, 2);
    expect(Math.abs(tip.y - anchorY(read(CONTAINER)))).toBeLessThan(1 / 52);
    expect(read(CONTAINER)).toContain('.setAnchorPoint(0.5f, MARKER_ANCHOR_Y)');
  });

  // KakaoMapsSDK 는 그림을 (화면 배율 / 2) 로 키운다: 배율별 그림을 두지 않고 52pt 의 2배 하나만 둔다
  it('iOS: 배율 하나짜리 104px 그림이고, 기준점이 핀 끝이다', () => {
    const set = 'ios/DinoApp/Images.xcassets/KakaoMapMarker.imageset';
    const { images } = JSON.parse(read(`${set}/Contents.json`));
    const image = decodePng(
      fs.readFileSync(path.join(ROOT, set, images[0].filename)),
    );
    const tip = pinTip(image);

    expect(images).toHaveLength(1);
    expect(images[0].scale).toBeUndefined();
    expect([image.width, image.height]).toEqual([104, 104]);
    expect(tip.x).toBeCloseTo(0.5, 2);
    expect(Math.abs(tip.y - anchorY(read(IOS_MAP)))).toBeLessThan(1 / 52);
    expect(read(IOS_MAP)).toContain('UIImage(named: "KakaoMapMarker")');
  });
});
