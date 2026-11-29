#import "RCTSelectionHaptic.h"

#import <UIKit/UIKit.h>

// react-native-haptic-feedback 3.0.0 은 Core Haptics 기기에서 'selection' 을 자체 패턴(세기 0.2)으로 울려
// iOS 기본 날짜 휠(UIDatePicker·UIPickerView)의 틱과 다르다. 시스템 틱 그대로 쓰려고 생성기를 직접 부른다.
// 시스템 햅틱 설정(사운드 및 햅틱 › 시스템 햅틱)을 끄면 생성기가 울리지 않는다
@implementation RCTSelectionHaptic {
  // 굴리는 동안 같은 생성기를 들고 있어 틱마다 다시 깨우지 않는다 (Apple 권장: prepare 뒤 연달아 selectionChanged)
  UISelectionFeedbackGenerator *_generator;
}

// package.json codegenConfig.ios.modulesProvider 가 이 이름으로 이 클래스를 찾는다
+ (NSString *)moduleName
{
  return @"SelectionHapticIOS";
}

// UIKit 생성기는 메인 스레드에서만 쓴다. void 메서드는 이 큐에서 비동기로 돈다
- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

- (UISelectionFeedbackGenerator *)generator
{
  if (_generator == nil) {
    _generator = [UISelectionFeedbackGenerator new];
  }
  return _generator;
}

// 손가락으로 굴리기 시작할 때 (haptic.wheelPrepare). 첫 틱이 늦지 않게 Taptic Engine 을 깨워 둔다
- (void)prepare
{
  [[self generator] prepare];
}

// 가운데 줄이 바뀔 때 (haptic.wheelTick). 다음 틱도 곧 올 수 있어 다시 준비해 둔다
- (void)selectionChanged
{
  UISelectionFeedbackGenerator *generator = [self generator];
  [generator selectionChanged];
  [generator prepare];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeSelectionHapticIOSSpecJSI>(params);
}

@end
