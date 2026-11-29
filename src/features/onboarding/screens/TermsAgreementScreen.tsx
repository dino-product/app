import { type Ref } from 'react';
import { ScrollView, StyleSheet, View, type TextInstance } from 'react-native';
import { colors, CTA, Text } from '../../../shared/design-system';
import { readableColumn } from '../../../shared/layout/readableColumn';
import { noOverscroll } from '../../../shared/layout/noOverscroll';
import { standaloneScreen } from '../../../shared/layout/standaloneScreen';
import { SubScreenHeader } from '../../my/components/SubScreenHeader';
import {
  AgreeAllCheckbox,
  TERMS_ROW_GAP,
  TermsRow,
} from '../components/TermsChecks';
import {
  allTermsAgreed,
  canSignUp,
  termsList,
  type TermsAgreement,
  type TermsType,
} from '../model';
import { ScreenSafeAreaView } from '../../../shared/layout/ScreenSafeAreaView';

// Figma 약관 동의 (3284:22327 빈 / 3278:19869 전체 체크). 필수 약관에 모두 동의해야 '가입하기' 가 켜진다.
// 동의는 이 화면에서만 바꾼다: 약관 행의 체크 표시는 그 약관을, '모든 약관에 동의합니다' 는 모든 약관을 바로 켠다
// (모두 동의돼 있으면 모두 끈다). 둘 다 상세를 열지 않는다.
// 약관 이름이나 > 를 누르면 그 약관 상세(Figma 약관 상세 페이지 51019:16927)를 연다. 상세의 '동의합니다' 로도 동의하고 돌아온다 (#246)
export function TermsAgreementScreen({
  agreement,
  onAgreeAll,
  onAgreeChange,
  onOpenTerms,
  submitting = false,
  onBack,
  onSignUp,
  titleRef,
}: {
  agreement: TermsAgreement;
  /** 모든 약관을 동의(true)·비동의(false)로 바꾼다 */
  onAgreeAll: (agreed: boolean) => void;
  /** 약관 하나를 동의·비동의로 바꾼다 (체크 표시). 같은 함수를 주어야 행을 다시 그리지 않는다 */
  onAgreeChange: (type: TermsType, agreed: boolean) => void;
  /** 그 약관 상세를 연다 (이름·>). 같은 함수를 주어야 행을 다시 그리지 않는다 */
  onOpenTerms: (type: TermsType) => void;
  /** 서버에 동의를 보내는 동안 '가입하기' 를 끈다 */
  submitting?: boolean;
  onBack: () => void;
  /** 가입하기. 동의한 약관을 넘긴다 (바깥이 POST /terms-agreements 로 보낸다) */
  onSignUp: (agreement: TermsAgreement) => void;
  /** 바깥에서 스크린리더 포커스를 제목으로 옮길 때 쓴다 */
  titleRef?: Ref<TextInstance>;
}) {
  const allAgreed = allTermsAgreed(agreement);
  const agreeAll = () => onAgreeAll(!allAgreed);

  return (
    <ScreenSafeAreaView bottom style={standaloneScreen.screen}>
      <SubScreenHeader onBack={onBack} />

      <ScrollView
        {...noOverscroll}
        contentContainerStyle={[readableColumn, styles.content]}
      >
        <Text
          ref={titleRef}
          accessibilityRole="header"
          accessibilityLabel="서비스 이용을 위해 동의가 필요해요"
          variant="Body/L/Bold"
        >
          {'서비스 이용을 위해\n동의가 필요해요'}
        </Text>

        <View style={styles.agreements}>
          <View style={styles.allRow}>
            <AgreeAllCheckbox checked={allAgreed} onPress={agreeAll} />
          </View>
          <View style={styles.divider} />
          <View style={styles.rows} testID="terms-rows">
            {termsList.map(terms => (
              <TermsRow
                key={terms.type}
                terms={terms}
                agreed={agreement[terms.type]}
                onAgreeChange={onAgreeChange}
                onOpen={onOpenTerms}
              />
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[readableColumn, standaloneScreen.actions]}>
        <CTA
          label="가입하기"
          onPress={() => onSignUp(agreement)}
          disabled={!canSignUp(agreement) || submitting}
        />
      </View>
    </ScreenSafeAreaView>
  );
}

const styles = StyleSheet.create({
  // 머리 아래 22 에 제목, 제목 아래 54 에 약관 (Figma 위치 132·248)
  content: {
    gap: 54,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 24,
  },
  agreements: { gap: 24 },
  allRow: { flexDirection: 'row' },
  divider: { height: 1, backgroundColor: colors.inputDisabled },
  // 행 사이 간격 (TERMS_ROW_GAP: iOS 20, Android 24). 높이를 묶지 않아 큰 글자로 이름이 두 줄이 돼도 옆 행과 겹치지 않는다
  rows: { gap: TERMS_ROW_GAP },
});
