#!/usr/bin/env node
// 빌드된 앱으로 저장소에 그대로 올릴 폴더(<빌드>/·latest/)를 완성한다. .github/workflows/distribute.yml 이 부른다.
// <폴더>/<빌드>/ 에 android.json·ios.json(빌드 job 이 앱에서 읽어 남긴 파일 이름·버전)이 있는 플랫폼만 넣는다.
// 사용법: node scripts/build-distribution.js <폴더> <폴더가 올라갈 https 주소> <빌드 이름>
const fs = require('node:fs');
const path = require('node:path');
const { displayName } = require('../app.json');
const { buildDistribution } = require('./lib/app-distribution');

const [dir, baseUrl, tag] = process.argv.slice(2);

// 정보 파일은 저장소에 올리지 않으므로 읽고 지운다
const takeApp = platform => {
  const file = path.join(dir, tag, `${platform}.json`);
  if (!fs.existsSync(file)) {
    return undefined;
  }
  const app = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.rmSync(file);
  return app;
};

const apps = { android: takeApp('android'), ios: takeApp('ios') };
const { links, files, copies } = buildDistribution({
  baseUrl,
  tag,
  title: displayName,
  ...apps,
});

fs.mkdirSync(path.join(dir, 'latest'), { recursive: true });
for (const [file, content] of Object.entries(files)) {
  fs.writeFileSync(path.join(dir, file), content);
}
for (const [from, to] of Object.entries(copies)) {
  fs.copyFileSync(path.join(dir, from), path.join(dir, to));
}

// GitHub 은 마크다운의 itms-services 링크를 지운다. 복사할 수 있게 코드로 적는다
const LABELS = { android: 'Android', ios: 'iOS' };
for (const [platform, url] of Object.entries(links)) {
  const { version, build } = apps[platform];
  console.log(`- ${LABELS[platform]} ${version} (${build}): \`${url}\``);
}
