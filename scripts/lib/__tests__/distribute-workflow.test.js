// 저장소는 공개다. 서명 키를 쓰는 배포 워크플로가 PR·다른 브랜치의 코드로 돌지 않게 막아 둔다
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..', '..', '..');
const workflow = fs
  .readFileSync(path.join(root, '.github/workflows/distribute.yml'), 'utf8')
  .replace(/^\s*#.*$/gm, '');

const topLevel = name =>
  workflow.match(new RegExp(`^${name}:\\n((?:(?: .*)?\\n)+)`, 'm'))?.[1] ?? '';

// job 이름 → 본문
const jobs = Object.fromEntries(
  topLevel('jobs')
    .split(/^ {2}(?=[\w-]+:$)/m)
    .slice(1)
    .map(text => [text.slice(0, text.indexOf(':')), text]),
);

describe('배포 워크플로', () => {
  it('수동 실행으로만 돈다', () => {
    expect(topLevel('on').match(/^ {2}[\w-]+(?=:)/gm)).toEqual([
      '  workflow_dispatch',
    ]);
  });

  it('main 이 아니면 첫 job 에서 멈추고, 빌드는 그 job 을 기다린다', () => {
    expect(jobs.guard).toContain('"$GITHUB_REF" != refs/heads/main');
    expect(jobs.android).toMatch(/^ {4}needs: guard$/m);
    expect(jobs.ios).toMatch(/^ {4}needs: guard$/m);
  });

  it('비밀값을 쓰는 job 은 모두 distribution environment 에서 돈다', () => {
    const withSecrets = Object.entries(jobs).filter(([, job]) =>
      job.includes('secrets.'),
    );

    expect(withSecrets.map(([name]) => name)).toEqual(['android', 'ios']);
    withSecrets.forEach(([, job]) =>
      expect(job).toMatch(/^ {4}environment: distribution$/m),
    );
  });

  // Release 앱은 https 가 아닌 API 주소를 버린다 (src/shared/api/config.ts). 빌드는 되고 서버 요청만 모두 실패한다
  it('API 주소가 https 가 아니면 두 빌드 모두 시작 전에 멈춘다', () => {
    [jobs.android, jobs.ios].forEach(job =>
      expect(job).toContain('"$ORBIT_API_BASE_URL" != https://*'),
    );
  });

  it('올릴 곳의 설정이 빠졌으면 빌드 전에 멈춘다', () => {
    ['DISTRIBUTION_S3_URI', 'AWS_ROLE_ARN', 'AWS_REGION'].forEach(name =>
      expect(jobs.guard).toContain(`${name}: \${{ vars.${name} }}`),
    );
    expect(jobs.guard).toContain('DISTRIBUTION_BASE_URL');
  });

  // latest 는 웹사이트가 가리키는 고정 링크다. 받아지지 않는 빌드로 바꾸면 설치가 모두 막힌다
  it.each(['publish-github-release', 'publish-s3'])(
    '%s 는 새 빌드가 받아지는지 본 뒤에 latest 를 바꾼다',
    name => {
      const order = [
        'publish "$TAG"',
        'reachable "$TAG"',
        'publish latest',
        'reachable latest',
      ].map(call => jobs[name].search(call.replace('$', '\\$')));

      expect(order).not.toContain(-1);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    },
  );

  // run 본문에 바로 넣으면 값의 따옴표·$() 가 셸 코드로 실행된다. env 로만 넘긴다
  it('run 본문에 ${{ }} 를 넣지 않는다', () => {
    const scripts = [
      ...workflow.matchAll(/^( *)(?:- )?run: \|\n((?:\1 {2,}.*\n|\n)+)/gm),
    ].map(match => match[2]);

    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.filter(script => script.includes('${{'))).toEqual([]);
  });

  // 기본 셸은 `실패한 명령 | tee` 를 성공으로 넘긴다
  it('모든 run 을 pipefail 이 켜진 bash 로 돌린다', () => {
    expect(topLevel('defaults')).toMatch(/^ {4}shell: bash$/m);
    expect(workflow.match(/shell:/g)).toHaveLength(1);
  });

  it('저장소 쓰기 권한은 GitHub Release 에 올리는 job 만 갖는다', () => {
    expect(topLevel('permissions').trim()).toBe('contents: read');
    expect(
      Object.keys(jobs).filter(name => jobs[name].includes('contents: write')),
    ).toEqual(['publish-github-release']);
  });
});

// 워크플로의 '올리기' 스크립트를 가짜 gh·curl·sleep 으로 그대로 돌린다. build-7·latest Release 는 이미 있다
describe('GitHub Release 에 올리기', () => {
  const script = jobs['publish-github-release']
    .split('run: |\n')[1]
    .replace(/^ {10}/gm, '');

  const publish = ({ failedUploads }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'distribute-'));
    const log = path.join(dir, 'gh.log');
    const fake = (name, body) =>
      fs.writeFileSync(path.join(dir, name), `#!/bin/bash\n${body}\n`, {
        mode: 0o755,
      });
    fake(
      'gh',
      `echo "$2 $3 \${*: -1}" >> "${log}"
[ "$2 $3" != "upload latest" ] ||
  [ "$(grep -c "^upload latest" "${log}")" -gt ${failedUploads} ]`,
    );
    fake('curl', 'exit 0');
    fake('sleep', 'exit 0');
    ['build-7/Orbit.apk', 'latest/Orbit.apk'].forEach(file => {
      fs.mkdirSync(path.join(dir, 'dist', path.dirname(file)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(dir, 'dist', file), '');
    });

    const { status } = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}${path.delimiter}${process.env.PATH}`,
        TAG: 'build-7',
        BASE_URL: 'https://example.com',
      },
    });
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    fs.rmSync(dir, { recursive: true });
    return { status, calls };
  };

  // --clobber 는 있던 파일을 먼저 지운다. 올리기가 실패한 채 끝나면 고정 링크가 404 가 된다
  it('올리기가 실패하면 다시 올린다', () => {
    const { status, calls } = publish({ failedUploads: 2 });

    expect(status).toBe(0);
    expect(calls.filter(call => call.startsWith('upload latest'))).toHaveLength(
      3,
    );
  });

  it('계속 실패하면 실패로 끝난다', () => {
    expect(publish({ failedUploads: 100 }).status).not.toBe(0);
  });

  // Release 를 만들다 끊기면 초안으로 남는다. 초안의 파일은 로그인 없이 받아지지 않는다
  it('이미 있는 Release 가 초안이면 게시한다', () => {
    const { calls } = publish({ failedUploads: 0 });

    expect(calls).toContain('edit build-7 --draft=false');
    expect(calls).toContain('edit latest --draft=false');
  });
});
