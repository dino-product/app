#import <DinoAppSpec/DinoAppSpec.h>

NS_ASSUME_NONNULL_BEGIN

// iOS 기본 날짜 휠과 같은 선택 햅틱(UISelectionFeedbackGenerator)을 울리는 앱 TurboModule (#241).
// JS 스펙: src/shared/native/NativeSelectionHapticIOS.ts. 화면은 src/shared/haptics 의 haptic.wheelTick 으로 부른다
@interface RCTSelectionHaptic : NSObject <NativeSelectionHapticIOSSpec>
@end

NS_ASSUME_NONNULL_END
