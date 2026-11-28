import { Platform } from 'react-native';
import RNHapticFeedback from 'react-native-haptic-feedback';
import SelectionHapticIOS from '../native/NativeSelectionHapticIOS';

type Kind =
  | 'notificationSuccess'
  | 'notificationWarning'
  | 'selection'
  | 'confirm'
  | 'reject'
  | 'segmentTick'
  | 'toggleOn'
  | 'toggleOff'
  | 'virtualKey'
  | 'longPress'
  | 'contextClick'
  | 'clockTick'
  | 'impactMedium';

// 옵션은 넘기지 않는다: enableVibrateFallback·ignoreAndroidSystemSettings 기본값(false)으로
// 시스템 햅틱·터치 진동 설정을 그대로 따른다. 햅틱이 없는 기기에서는 라이브러리가 아무것도 하지 않는다
function fire(kind: Kind) {
  try {
    RNHapticFeedback.trigger(kind);
  } catch {
    // 햅틱은 보조 피드백이다. 실패해도 동작을 막지 않는다
  }
}

const isIOS = () => Platform.OS === 'ios';

// iOS 앱 모듈(UISelectionFeedbackGenerator). 모듈이 없는 빌드면 아무것도 하지 않는다
function selectionIOS(call: 'prepare' | 'selectionChanged') {
  try {
    SelectionHapticIOS?.[call]();
  } catch {
    // 햅틱은 보조 피드백이다. 실패해도 동작을 막지 않는다
  }
}

// 라이브러리 Android 구현은 View 상수 맵에 있는 종류만 performHapticFeedback(시스템 터치 진동 설정 준수)으로 보낸다.
// 맵에 없는 종류는 Vibrator 폴백이라 설정을 무시하므로, 그 API 레벨의 맵에 있는 종류만 고른다.
// CONFIRM·REJECT·SEGMENT_TICK 은 API 30+, TOGGLE_ON/OFF 는 API 34+ 에서만 맵에 있다 (minSdk 24)
const androidAtLeast = (api: number) => Number(Platform.Version) >= api;

function pick(ios: Kind, android30: Kind, androidOld: Kind): Kind {
  if (isIOS()) {
    return ios;
  }
  return androidAtLeast(30) ? android30 : androidOld;
}

/**
 * 앱이 쓰는 햅틱의 단일 창구. 화면은 라이브러리를 직접 부르지 않는다.
 * iOS 는 UIKit 알림·선택 생성기, Android 는 View.performHapticFeedback 상수
 */
export const haptic = {
  /** 완료 보고 제출 성공, 요청 수락 */
  success: () => fire(pick('notificationSuccess', 'confirm', 'virtualKey')),
  /** 요청 거절 */
  warning: () => fire(pick('notificationWarning', 'reject', 'longPress')),
  /** 결제 방식·거절 사유 선택 */
  selection: () => fire(pick('selection', 'segmentTick', 'contextClick')),
  /**
   * 메인 탭을 바꾸기로 정해지는 순간 (밀기: CoverTabView, 탭 바를 누를 때).
   * iOS impactMedium: 라이브러리가 Core Haptics 로 강도 0.6 (impactLight 0.3 은 약하고, impactHeavy 1.0 은 너무 세다).
   * Android LONG_PRESS: API 29+ 는 시스템이 EFFECT_HEAVY_CLICK 으로 울린다 (CLOCK_TICK·SEGMENT_TICK 은 가장 약한
   * EFFECT_TEXTURE_TICK). API 28 이하는 제조사의 긴 누름 진동 패턴이라 세기가 기기마다 다르다.
   * 모든 API 레벨의 View 상수라 시스템 터치 진동 설정을 따른다
   */
  tabSwitch: () => fire(isIOS() ? 'impactMedium' : 'longPress'),
  /** 날짜 휠을 손가락으로 굴리기 시작할 때. iOS 선택 생성기를 깨워 첫 틱이 늦지 않게 한다 (Android 는 할 일 없음) */
  wheelPrepare: () => {
    if (isIOS()) {
      selectionIOS('prepare');
    }
  },
  /**
   * 날짜 휠을 손가락으로 굴리는 동안(관성 포함) 가운데 줄이 바뀔 때 (#241). iOS 기본 날짜 휠과 같은 틱이다.
   * iOS 는 앱 모듈의 UISelectionFeedbackGenerator.selectionChanged (라이브러리 'selection' 은 Core Haptics 기기에서
   * 자체 패턴이라 시스템 틱과 다르다). Android 는 시스템 휠 틱이 없다. 가장 약한 EFFECT_TEXTURE_TICK(CLOCK_TICK·SEGMENT_TICK)은
   * 실기기에서 거의 느껴지지 않아, 그 다음 세기인 CONTEXT_CLICK(API 29+ 시스템이 EFFECT_TICK, CLICK 보다 약하다)을 쓴다.
   * 모든 API 레벨의 View 상수라 시스템 터치 진동 설정을 따른다
   */
  wheelTick: () => {
    if (isIOS()) {
      selectionIOS('selectionChanged');
    } else {
      fire('contextClick');
    }
  },
  /** 토글. iOS 는 켬/끔 구분이 없다 */
  toggle: (on: boolean) => {
    if (isIOS()) {
      fire('selection');
    } else if (androidAtLeast(34)) {
      fire(on ? 'toggleOn' : 'toggleOff');
    } else {
      fire(on ? 'contextClick' : 'clockTick');
    }
  },
};
