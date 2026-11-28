import {
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { useState } from 'react';
import {
  allTermsAgreedWith,
  noTermsAgreed,
  type TermsAgreement,
  type TermsType,
} from '../model';
import { TermsAgreementScreen } from './TermsAgreementScreen';

// 가입 약관 (Figma 3284:22327 빈 / 3278:19869 전체 체크). 동의 상태는 경로가 들고 있고(약관 상세와 함께 쓴다),
// 화면은 그 상태를 그리고 바꾼다. 여기서는 경로처럼 상태를 들고 있는 틀로 그린다.
// 체크 표시는 그 약관의 동의를 켜고 끄고, 이름·> 는 그 약관 상세를 연다. '모든 약관에 동의합니다' 는 상세를 열지 않는다
async function renderTerms({
  initial = noTermsAgreed,
  submitting = false,
}: { initial?: TermsAgreement; submitting?: boolean } = {}) {
  const props = {
    onBack: jest.fn(),
    onSignUp: jest.fn(),
    onOpenTerms: jest.fn<void, [TermsType]>(),
  };
  function Route() {
    const [agreement, setAgreement] = useState(initial);
    return (
      <TermsAgreementScreen
        agreement={agreement}
        onAgreeAll={agreed => setAgreement(allTermsAgreedWith(agreed))}
        onAgreeChange={(type, agreed) =>
          setAgreement(current => ({ ...current, [type]: agreed }))
        }
        submitting={submitting}
        {...props}
      />
    );
  }
  await render(<Route />);
  return props;
}

const rows = [
  '서비스 이용약관 (필수)',
  '개인정보 처리방침 (필수)',
  '제3자 제공 동의 (필수)',
  '혜택 이벤트 알림 수신동의 (선택)',
] as const;

/** 약관 행의 체크 표시 (동의를 켜고 끈다) */
const check = (name: string) => screen.getByRole('checkbox', { name });
/** 약관 행의 이름·> (그 약관 상세를 연다) */
const open = (name: string) =>
  screen.getByRole('button', { name: `${name} 전문 보기` });
const allAgree = () =>
  screen.getByRole('checkbox', { name: '모든 약관에 동의합니다.' });
const signUp = () => screen.getByRole('button', { name: '가입하기' });

const allAgreed: TermsAgreement = {
  SERVICE: true,
  PRIVACY: true,
  THIRD_PARTY: true,
  MARKETING: true,
};

describe('TermsAgreementScreen', () => {
  it('제목과 약관 행 네 개(필수 3, 선택 1)를 모두 동의하지 않은 채 보여준다. 위치기반 서비스 이용약관은 없다 (#232)', async () => {
    await renderTerms();

    expect(
      screen.getByRole('header', {
        name: '서비스 이용을 위해 동의가 필요해요',
      }),
    ).toBeOnTheScreen();
    expect(allAgree()).not.toBeChecked();
    for (const name of rows) {
      expect(check(name)).not.toBeChecked();
      expect(open(name)).toBeOnTheScreen();
    }
    expect(signUp()).toBeDisabled();
    expect(screen.queryByText(/위치기반/)).not.toBeOnTheScreen();
  });

  it('약관의 체크 표시를 누르면 상세를 열지 않고 그 약관만 동의로 켜고, 다시 누르면 끈다', async () => {
    const { onOpenTerms } = await renderTerms();

    await userEvent.press(check('서비스 이용약관 (필수)'));

    expect(check('서비스 이용약관 (필수)')).toBeChecked();
    expect(check('개인정보 처리방침 (필수)')).not.toBeChecked();
    expect(onOpenTerms).not.toHaveBeenCalled();

    await userEvent.press(check('서비스 이용약관 (필수)'));

    expect(check('서비스 이용약관 (필수)')).not.toBeChecked();
    expect(onOpenTerms).not.toHaveBeenCalled();
  });

  it('(필수) 셋을 체크 표시로 동의하면 가입하기가 켜진다', async () => {
    await renderTerms();

    for (const name of rows.slice(0, 3)) {
      await userEvent.press(check(name));
    }

    expect(check('혜택 이벤트 알림 수신동의 (선택)')).not.toBeChecked();
    expect(allAgree()).not.toBeChecked();
    expect(signUp()).toBeEnabled();
  });

  it('약관 이름이나 > 를 누르면 동의는 그대로 두고 그 약관 상세를 연다', async () => {
    const { onOpenTerms } = await renderTerms();

    // 이름과 > 가 한 버튼 안에 있다
    expect(
      within(open('서비스 이용약관 (필수)')).getByText(/서비스 이용약관/),
    ).toBeOnTheScreen();
    await userEvent.press(open('서비스 이용약관 (필수)'));

    expect(onOpenTerms).toHaveBeenCalledWith('SERVICE');
    expect(check('서비스 이용약관 (필수)')).not.toBeChecked();
    expect(signUp()).toBeDisabled();

    await userEvent.press(open('혜택 이벤트 알림 수신동의 (선택)'));
    expect(onOpenTerms).toHaveBeenLastCalledWith('MARKETING');
  });

  it("'모든 약관에 동의합니다'를 누르면 상세를 열지 않고 모든 약관의 체크를 바로 켠다", async () => {
    const { onOpenTerms } = await renderTerms();

    await userEvent.press(allAgree());

    expect(onOpenTerms).not.toHaveBeenCalled();
    for (const name of rows) {
      expect(check(name)).toBeChecked();
    }
    expect(allAgree()).toBeChecked();
    expect(signUp()).toBeEnabled();
  });

  it("모두 동의한 채 '모든 약관에 동의합니다'를 누르면 모두 끄고 상세는 열지 않는다", async () => {
    const { onOpenTerms } = await renderTerms({ initial: allAgreed });

    await userEvent.press(allAgree());

    for (const name of rows) {
      expect(check(name)).not.toBeChecked();
    }
    expect(onOpenTerms).not.toHaveBeenCalled();
    expect(signUp()).toBeDisabled();
  });

  it("체크 표시로 하나를 끄면 '모든 약관에 동의합니다' 도 꺼진다", async () => {
    await renderTerms({ initial: allAgreed });

    await userEvent.press(check('혜택 이벤트 알림 수신동의 (선택)'));

    expect(allAgree()).not.toBeChecked();
    expect(signUp()).toBeEnabled();
  });

  it('(필수) 약관 중 하나라도 동의하지 않으면 가입하기가 비활성이다', async () => {
    await renderTerms({ initial: { ...allAgreed, THIRD_PARTY: false } });

    expect(check('제3자 제공 동의 (필수)')).not.toBeChecked();
    expect(allAgree()).not.toBeChecked();
    expect(signUp()).toBeDisabled();
  });

  it('(필수) 셋에 동의하면 선택이 꺼져 있어도 가입하기가 켜지고, 누르면 동의한 약관을 넘긴다', async () => {
    const agreement = { ...allAgreed, MARKETING: false };
    const { onSignUp } = await renderTerms({ initial: agreement });

    expect(signUp()).toBeEnabled();
    await userEvent.press(signUp());

    expect(onSignUp).toHaveBeenCalledWith(agreement);
  });

  it('서버에 동의를 보내는 동안에는 가입하기가 꺼져 있다 (#113)', async () => {
    await renderTerms({ initial: allAgreed, submitting: true });

    expect(signUp()).toBeDisabled();
  });

  it('뒤로 가기를 누르면 알린다', async () => {
    const { onBack } = await renderTerms();

    await userEvent.press(screen.getByRole('button', { name: '뒤로 가기' }));

    expect(onBack).toHaveBeenCalled();
  });
});
