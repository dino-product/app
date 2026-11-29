import {
  render,
  screen,
  userEvent,
  waitFor,
} from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { noTermsAgreed } from '../../onboarding/model';
import { TermsAgreementScreen } from '../../onboarding/screens/TermsAgreementScreen';
import {
  createFakeServer,
  rawResponse,
} from '../../../shared/testing/fakeServer';
import { renderWithApi } from '../../../shared/testing/renderWithApi';
import { expectOnlySkeletons } from '../../../shared/testing/skeleton';
import { termsDocumentUrl } from '../documents';
import { termsText, withTermsDocuments } from '../testing';
import { TERMS_LOAD_FAILED } from '../termsQueries';
import {
  TermsDetailScreen,
  type TermsDetailSection,
} from './TermsDetailScreen';

// Figma 약관 상세 페이지 (51019:16927). 제목·안내 아래에 원격 전문을 보인다 (#192).
// 가입 약관·마이 › 약관 모두 읽기만 한다. 가입 약관의 동의는 가입 약관 화면의 체크로만 한다
const SERVICE_TEXT = [
  'Orbit 서비스 이용약관',
  '',
  '제1조(목적)',
  '',
  '이 약관은 목적을 규정합니다.',
].join('\n');

const service: TermsDetailSection = {
  key: 'service',
  title: '서비스 이용약관',
  document: 'service',
};

async function renderDetail({
  sections = [service],
  server = withTermsDocuments(createFakeServer(), {
    service: termsText(SERVICE_TEXT),
  }),
}: {
  sections?: readonly TermsDetailSection[];
  server?: ReturnType<typeof createFakeServer>;
} = {}) {
  const onBack = jest.fn();
  const result = await renderWithApi(
    <TermsDetailScreen sections={sections} onBack={onBack} />,
    { server },
  );
  return { ...result, onBack };
}

describe('TermsDetailScreen', () => {
  it('전문을 받는 동안 본문 자리에 스켈레톤을 보이고, 도착하면 조 제목과 본문을 보인다', async () => {
    await renderDetail();

    expect(
      screen.getByRole('header', { name: '서비스 이용약관' }),
    ).toBeOnTheScreen();
    expectOnlySkeletons('terms-skeleton-service');

    expect(await screen.findByText('제1조(목적)')).toBeOnTheScreen();
    expect(screen.getByText('이 약관은 목적을 규정합니다.')).toBeOnTheScreen();
    // 전문 첫머리의 문서 이름은 큰 제목과 겹쳐 보이지 않는다 (Figma 본문은 제1조부터)
    expect(screen.queryByText('Orbit 서비스 이용약관')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('불러오는 중')).not.toBeOnTheScreen();
  });

  it('불러오지 못하면 안내와 다시 시도를 보이고, 다시 시도하면 전문을 보인다', async () => {
    const url = termsDocumentUrl('service');
    const { server } = await renderDetail({
      server: withTermsDocuments(createFakeServer(), {
        service: rawResponse(500, ''),
      }),
    });

    expect(await screen.findByText(TERMS_LOAD_FAILED)).toBeOnTheScreen();
    server.on('GET', url, termsText(SERVICE_TEXT));
    await userEvent.press(screen.getByRole('button', { name: '다시 시도' }));

    expect(await screen.findByText('제1조(목적)')).toBeOnTheScreen();
    expect(screen.queryByText(TERMS_LOAD_FAILED)).not.toBeOnTheScreen();
  });

  it('안내 문구가 있으면 제목 아래에 보인다', async () => {
    await renderDetail({
      sections: [{ ...service, intro: '아래 내용을 읽어 주세요' }],
    });

    expect(screen.getByText('아래 내용을 읽어 주세요')).toBeOnTheScreen();
    await screen.findByText('제1조(목적)');
  });

  it('원격 전문이 없는 약관은 받지 않고 준비 중 안내를 보인다', async () => {
    const { server } = await renderDetail({
      sections: [
        { key: 'THIRD_PARTY', title: '제3자 제공 동의', document: null },
      ],
    });

    expect(screen.getByText('약관 전문을 준비하고 있어요.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('불러오는 중')).not.toBeOnTheScreen();
    await waitFor(() => expect(server.calls).toHaveLength(0));
  });

  it('여러 약관이면 약관마다 제목·전문을 차례로 보인다', async () => {
    await renderWithApi(
      <TermsDetailScreen
        sections={[
          service,
          {
            key: 'MARKETING',
            title: '(선택) 혜택 이벤트 알림 수신동의',
            document: 'marketing',
          },
        ]}
        onBack={jest.fn()}
      />,
      { server: withTermsDocuments(createFakeServer()) },
    );

    expect(
      screen.getAllByRole('header').map(header => header.props.children),
    ).toEqual(['서비스 이용약관', '(선택) 혜택 이벤트 알림 수신동의']);
    expect(await screen.findByText('제1조(marketing 목적)')).toBeOnTheScreen();
    expect(screen.getByText('제1조(service 목적)')).toBeOnTheScreen();
  });

  // Figma 약관 상세 제목(51019:16932)과 가입 약관 제목(3284:22332)은 둘 다 y132 다. 오갈 때 제목이 튀지 않게
  // 가입 단계 화면 관례(머리 아래 22, TermsAgreementScreen·OrgJoinScreen)와 같은 자리에 둔다 (#193)
  it('큰 제목은 가입 약관 제목과 같은 자리(머리 아래 22)다', async () => {
    const titleTop = () => {
      // jest 목은 안쪽 View 에 스타일을 넘기지 않아 스크롤 뷰의 contentContainerStyle 을 읽는다
      const [scroll] = screen.container.queryAll(
        node => node.type === 'RCTScrollView',
      );
      return StyleSheet.flatten(scroll.props.contentContainerStyle).paddingTop;
    };
    await render(
      <TermsAgreementScreen
        agreement={noTermsAgreed}
        onAgreeAll={jest.fn()}
        onAgreeChange={jest.fn()}
        onOpenTerms={jest.fn()}
        onBack={jest.fn()}
        onSignUp={jest.fn()}
      />,
    );
    const agreementTop = titleTop();
    await screen.unmount();

    await renderDetail();

    expect(agreementTop).toBe(22);
    expect(titleTop()).toBe(agreementTop);
    await screen.findByText('제1조(목적)');
  });

  it('뒤로 가기를 누르면 알린다', async () => {
    const { onBack } = await renderDetail();

    await userEvent.press(screen.getByRole('button', { name: '뒤로 가기' }));

    expect(onBack).toHaveBeenCalledTimes(1);
    await screen.findByText('제1조(목적)');
  });

  it('전문만 읽는다: 동의 라디오도 약관 동의하기 버튼도 없다', async () => {
    await renderDetail();

    await screen.findByText('제1조(목적)');
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
    expect(screen.queryByText('약관 동의하기')).not.toBeOnTheScreen();
  });
});
