# VoiceGrape (음성 포도)

문장을 소리 내어 읽으면 피치, 포먼트, 지터, 시머, HNR을 분석해 목소리의 특징을 보여주는 웹앱입니다.
Cloudflare Workers에서 `voicegrape.jisong.dev`로 서비스하도록 만들었습니다.

- **분석은 브라우저 안에서만** 합니다. 녹음은 서버로 보내지 않으며, 받는 API도 없습니다.
- 로그인하면 분석 수치와 읽은 문구를 D1에 저장해 변화 추이를 볼 수 있습니다. 게스트도 분석은 모두 쓸 수 있습니다.
- 결과는 참고용이며 의학적 진단이 아닙니다.

## 구조

```text
src/analysis/     Praat 알고리즘의 TypeScript 포팅(praat.ts, numeric.ts)과 점수 계산(analyze.ts)
src/              React 화면. 녹음은 AudioWorklet, 분석은 Web Worker에서 돈다
worker/           Hono API와 D1 마이그레이션 (계정, 기록, 즐겨찾기, 관리자)
test/             Parselmouth 대조 테스트와 합성 음성 픽스처
scripts/          픽스처 생성기
legacy/streamlit/ 이전 Streamlit 앱. 배포하지 않고 수치 대조군으로 쓴다
```

## 개발

```bash
npm install
npm run dev        # 빌드, 로컬 D1 마이그레이션, http://localhost:8791
npm test           # 대조 테스트 + Worker API 테스트
npm run typecheck
```

화면만 빠르게 고칠 때는 `npm run dev`를 켜 둔 채 `npm run dev:web`(`:5173`)을 씁니다.

### 분석 정확도

`praat.ts`는 Praat 6.1.38(praat-parselmouth 0.4.7)을 옮긴 것입니다. 대조 테스트는 합성 음성 5개에서
원본 `analysis.py`의 모든 지표와 상대오차 1e-6 이내로 일치하는지 봅니다. 분석 코드를 고치면 반드시 돌립니다.
픽스처를 다시 만드는 방법은 `scripts/gen_fixtures.py`에 있습니다.

## 배포

처음 한 번:

```bash
npx wrangler d1 create voicegrape   # 나온 id를 wrangler.jsonc의 database_id에 넣는다
npm run db:migrate
npm run deploy                      # custom domain의 DNS 레코드도 함께 만든다
```

관리자는 회원가입한 뒤 직접 지정합니다.

```bash
npx wrangler d1 execute voicegrape --remote --command "UPDATE users SET is_admin = 1 WHERE name = '이름'"
```

## Streamlit 버전과 달라진 점

- 계정과 기록을 Google Sheets에서 D1으로 바꾸고 새로 시작합니다. 기존 데이터는 옮기지 않았습니다.
- 로그인 없이 이름만으로 남의 데이터를 지울 수 있던 "데이터 초기화"를 없앴습니다. 비밀번호 재설정은 관리자가 합니다.
- PDF 리포트는 브라우저 인쇄 창에서 저장합니다. 이메일 전송(SMTP)과 관리자의 전체 데이터 일괄 삭제는 없앴습니다.
- 엑셀 다운로드는 CSV로, 확장자만 MP3였던 녹음 다운로드는 WAV로 바꿨습니다.
- 마이크의 잡음 제거와 반향 제거를 끕니다. 파형을 바꿔 지터와 시머를 왜곡하기 때문입니다.
- 오디오 파일 분석, 기록 개별 삭제, 계정 삭제를 추가했습니다.

## 라이선스

GPL-3.0-or-later입니다. 전문은 [LICENSE](LICENSE)에 있습니다.
`src/analysis/praat.ts`와 `numeric.ts`는 Praat(© Paul Boersma, David Weenink)의 코드를 TypeScript로 옮긴 것입니다.
