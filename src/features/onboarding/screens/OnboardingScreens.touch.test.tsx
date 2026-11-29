import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import {
  expectMinTouchTarget,
  hitSlopOf,
} from '../../../shared/testing/touchTarget';
import { noTermsAgreed, termsList } from '../model';
import { LoginScreen } from './LoginScreen';
import { TermsAgreementScreen } from './TermsAgreementScreen';

// 새 버튼·체크박스의 터치 영역 (iOS 44pt, Android 48dp). 보이는 크기는 Figma 그대로 두고 hitSlop 으로 넓힌다
describe('온보딩 터치 영역', () => {
  it('로그인 시작 버튼은 높이 56 이라 그대로 충분하다', async () => {
    await render(
      <LoginScreen
        methods={['KAKAO', 'APPLE']}
        recentMethod={null}
        onLogin={jest.fn()}
      />,
    );

    for (const name of ['카카오로 시작하기', 'Apple로 시작하기']) {
      expectMinTouchTarget(screen.getByRole('button', { name }), {
        height: 56,
      });
    }
  });

  describe('약관 동의', () => {
    const renderTerms = () =>
      render(
        <TermsAgreementScreen
          agreement={noTermsAgreed}
          onAgreeAll={jest.fn()}
          onAgreeChange={jest.fn()}
          onOpenTerms={jest.fn()}
          onBack={jest.fn()}
          onSignUp={jest.fn()}
        />,
      );
    // 약관 행마다 체크 표시(동의 켜고 끄기)와 이름·>(상세 열기) 두 터치 대상이 있다
    const checks = () =>
      screen.getAllByRole('checkbox', { name: /\((필수|선택)\)$/ });
    const opens = () =>
      screen.getAllByRole('button', { name: /\((필수|선택)\) 전문 보기$/ });
    const gapOf = (testID: string) =>
      StyleSheet.flatten(screen.getByTestId(testID).props.style).gap;

    // 상자(22)·체크 표시(24)가 글자 줄보다 높아 보이는 높이가 된다
    it('전체 동의 체크박스는 상자 22 를 위아래로 넓힌다', async () => {
      await renderTerms();

      expectMinTouchTarget(
        screen.getByRole('checkbox', { name: '모든 약관에 동의합니다.' }),
        { height: 22 },
      );
    });

    it('약관 체크 표시는 보이는 24×24 를 가로·세로로 넓힌다', async () => {
      await renderTerms();

      expect(checks()).toHaveLength(4);
      for (const check of checks()) {
        expectMinTouchTarget(check, { width: 24, height: 24 });
      }
    });

    // 높이는 > 아이콘(24)이 정한다. 폭은 이름 길이로 정해져 계산하지 않는다
    it('약관 이름·> 버튼은 24 높이를 위아래로 넓힌다', async () => {
      await renderTerms();

      expect(opens()).toHaveLength(4);
      for (const button of opens()) {
        expectMinTouchTarget(button, { height: 24 });
      }
    });

    // 넓힌 터치 영역이 이웃 행까지 넘어가면 경계를 누를 때 엉뚱한 약관이 바뀌거나 열린다 (Android 48 은 행 간격도 넓혀 맞춘다)
    it('약관 행의 넓힌 터치 영역은 이웃 행과 겹치지 않는다', async () => {
      await renderTerms();

      const gap = gapOf('terms-rows');
      for (const target of [...checks(), ...opens()]) {
        const slop = hitSlopOf(target);
        expect(slop.bottom + slop.top).toBeLessThanOrEqual(gap);
      }
    });

    // 겹치면 체크 표시 옆을 눌렀을 때 동의 대신 상세가 열리거나 그 반대가 된다
    it('한 행 안에서 체크 표시와 이름·> 의 넓힌 터치 영역은 서로 겹치지 않는다', async () => {
      await renderTerms();

      const allChecks = checks();
      const allOpens = opens();
      termsList.forEach((terms, index) => {
        const gap = gapOf(`terms-row-${terms.type}`);
        expect(
          hitSlopOf(allChecks[index]).right + hitSlopOf(allOpens[index]).left,
        ).toBeLessThanOrEqual(gap);
      });
    });
  });
});
