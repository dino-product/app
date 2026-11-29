import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

// iOS 전용 앱 TurboModule (ios/DinoApp/RCTSelectionHaptic.mm). UISelectionFeedbackGenerator 를 그대로 부른다 (#241).
// iOS 기본 날짜 휠(UIDatePicker·UIPickerView)이 줄이 바뀔 때 울리는 틱과 같은 진동이다.
// react-native-haptic-feedback 3.0.0 은 Core Haptics 기기에서 'selection' 을 자체 패턴(세기 0.2·날카로움 0.5)으로 울려
// 시스템 틱과 다르다 (UIKit 생성기는 Core Haptics 가 없는 기기의 폴백일 때만 쓴다).
// 이름이 IOS 로 끝나 codegen 이 Android 스펙을 만들지 않는다. 화면은 src/shared/haptics 의 haptic 으로만 부른다
export interface Spec extends TurboModule {
  /** 생성기를 깨워 둔다 (첫 틱 지연을 줄인다). 손가락으로 굴리기 시작할 때 */
  prepare(): void;
  /** 선택이 바뀌었다 (selectionChanged) */
  selectionChanged(): void;
}

// 네이티브 모듈이 없는 빌드(Android, 테스트)에서는 null 이다
export default TurboModuleRegistry.get<Spec>('SelectionHapticIOS');
