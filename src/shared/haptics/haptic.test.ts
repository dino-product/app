import { Platform } from 'react-native';
import RNHapticFeedback from 'react-native-haptic-feedback';
import SelectionHapticIOS from '../native/NativeSelectionHapticIOS';
import { haptic } from './haptic';

// 라이브러리는 jest/setup.js 의 전역 목
const trigger = jest.mocked(RNHapticFeedback.trigger);

// iOS 앱 모듈(UISelectionFeedbackGenerator, #241). 테스트 빌드에는 네이티브 모듈이 없어 목으로 둔다
jest.mock('../native/NativeSelectionHapticIOS', () => ({
  __esModule: true,
  default: { prepare: jest.fn(), selectionChanged: jest.fn() },
}));
const generator = jest.mocked(SelectionHapticIOS!);

beforeEach(() => {
  trigger.mockReset();
  generator.prepare.mockReset();
  generator.selectionChanged.mockReset();
});
afterEach(() => jest.restoreAllMocks());

const asAndroid = (version: number) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
};

describe('ios', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
  });

  it('success·warning·selection·toggle 은 UIKit 생성기 종류를 울린다', () => {
    haptic.success();
    haptic.warning();
    haptic.selection();
    haptic.toggle(true);
    haptic.toggle(false);
    expect(trigger.mock.calls).toEqual([
      ['notificationSuccess'],
      ['notificationWarning'],
      ['selection'],
      ['selection'],
      ['selection'],
    ]);
  });

  it('시스템 설정을 따르도록 옵션을 넘기지 않는다', () => {
    haptic.success();
    expect(trigger.mock.calls[0]).toHaveLength(1);
  });

  // iOS 기본 날짜 휠의 틱은 UISelectionFeedbackGenerator 다. 라이브러리 'selection' 은 Core Haptics 기기에서
  // 자체 패턴(세기 0.2)으로 울려 시스템 틱과 달라 앱 모듈로 직접 부른다 (#241)
  it('날짜 휠은 앱 모듈의 선택 생성기를 준비하고 울린다 (라이브러리는 부르지 않는다)', () => {
    haptic.wheelPrepare();
    haptic.wheelTick();
    haptic.wheelTick();
    expect(generator.prepare).toHaveBeenCalledTimes(1);
    expect(generator.selectionChanged).toHaveBeenCalledTimes(2);
    expect(trigger).not.toHaveBeenCalled();
  });

  it('날짜 휠 앱 모듈이 던져도 아무 일 없다', () => {
    generator.prepare.mockImplementation(() => {
      throw new Error('no module');
    });
    generator.selectionChanged.mockImplementation(() => {
      throw new Error('no module');
    });
    expect(() => {
      haptic.wheelPrepare();
      haptic.wheelTick();
    }).not.toThrow();
  });

  it('메인 탭 전환은 중간 충격(impactMedium: Core Haptics 강도 0.6. 가장 센 1.0 은 너무 세고, 가벼운 0.3 은 약하다)이다', () => {
    haptic.tabSwitch();
    expect(trigger.mock.calls).toEqual([['impactMedium']]);
  });
});

// 라이브러리 Android 구현은 View 상수 맵에 있는 종류만 시스템 터치 진동 설정을 따른다.
// 맵에 없으면 Vibrator 폴백(설정 무시)이라, 그 API 레벨의 맵에 있는 종류만 쓴다
describe('android — API 레벨별 View 상수', () => {
  it.each([
    [24, 'virtualKey', 'longPress', 'contextClick'],
    [29, 'virtualKey', 'longPress', 'contextClick'],
    [30, 'confirm', 'reject', 'segmentTick'],
    [34, 'confirm', 'reject', 'segmentTick'],
  ])('API %i: success·warning·selection', (v, success, warning, selection) => {
    asAndroid(v);
    haptic.success();
    haptic.warning();
    haptic.selection();
    expect(trigger.mock.calls).toEqual([[success], [warning], [selection]]);
  });

  it.each([
    [24, 'contextClick', 'clockTick'],
    [33, 'contextClick', 'clockTick'],
    [34, 'toggleOn', 'toggleOff'],
  ])('API %i: toggle 켬·끔', (v, on, off) => {
    asAndroid(v);
    haptic.toggle(true);
    haptic.toggle(false);
    expect(trigger.mock.calls).toEqual([[on], [off]]);
  });

  it.each([24, 30, 34])(
    'API %i: 메인 탭이 바뀌는 순간은 LONG_PRESS(EFFECT_HEAVY_CLICK, 틱보다 센 묵직한 클릭)다',
    v => {
      asAndroid(v);
      haptic.tabSwitch();
      expect(trigger.mock.calls).toEqual([['longPress']]);
    },
  );

  // 시스템 휠 틱이 없다. 가장 약한 TEXTURE_TICK(CLOCK_TICK·SEGMENT_TICK)은 실기기에서 거의 느껴지지 않아,
  // 그 다음 세기인 EFFECT_TICK(CONTEXT_CLICK, CLICK 보다 약하다)을 모든 API 레벨에서 쓴다
  it.each([
    [24, 'contextClick'],
    [29, 'contextClick'],
    [30, 'contextClick'],
    [34, 'contextClick'],
  ])('API %i: 날짜 휠 줄이 바뀌면 %s, 준비는 하지 않는다', (v, tick) => {
    asAndroid(v);
    haptic.wheelPrepare();
    haptic.wheelTick();
    expect(trigger.mock.calls).toEqual([[tick]]);
    expect(generator.prepare).not.toHaveBeenCalled();
    expect(generator.selectionChanged).not.toHaveBeenCalled();
  });

  it('시스템 설정을 따르도록 옵션을 넘기지 않는다', () => {
    asAndroid(34);
    haptic.success();
    expect(trigger.mock.calls[0]).toHaveLength(1);
  });
});

it('라이브러리 호출이 던져도 아무 일 없다', () => {
  trigger.mockImplementation(() => {
    throw new Error('no haptics');
  });
  expect(() => haptic.success()).not.toThrow();
});

it('iOS 앱 모듈이 없는 빌드에서는 날짜 휠 햅틱을 조용히 넘긴다', () => {
  // jest 기본 Platform.OS 는 ios 다
  jest.isolateModules(() => {
    jest.doMock('../native/NativeSelectionHapticIOS', () => ({
      __esModule: true,
      default: null,
    }));
    const { haptic: isolated } =
      require('./haptic') as typeof import('./haptic');
    expect(() => {
      isolated.wheelPrepare();
      isolated.wheelTick();
    }).not.toThrow();
  });
  expect(trigger).not.toHaveBeenCalled();
});
