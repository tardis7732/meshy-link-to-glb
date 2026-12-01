# Meshy link to GLB

Meshy 공유 링크를 붙여넣으면 모델을 찾아 GLB로 변환하고 다운로드하는 웹 도구입니다.

**[페이지 열기](https://tardis7732.github.io/meshy-link-to-glb/)**

## 사용 방법

1. Meshy의 공개 공유 링크(`/s/…`) 또는 모델 페이지(`/posts/…`, `/3d-models/…`)를 입력합니다.
2. **GLB 다운로드**를 누릅니다.
3. 변환이 끝나면 파일이 저장됩니다. 자동 다운로드가 차단되면 **GLB 파일 저장**을 누릅니다.

이미 받은 `.meshy` 또는 `.glb` 파일도 선택할 수 있습니다. 파일 선택 시 변환은 브라우저 내부에서 이루어집니다.

## 구성과 개인정보

- 화면: GitHub Pages. 별도 설치와 로그인 불필요.
- 공개 링크 확인/모델 전송: `server/index.js`의 제한된 Sites Worker. Meshy 도메인만 요청하며 로그인 쿠키나 인증 정보를 전달하지 않습니다.
- 변환: 브라우저 Web Worker. 모델을 별도 변환 서비스로 업로드하지 않습니다.
- 앱은 입력 링크나 모델을 데이터베이스에 저장하지 않습니다. 호스팅 제공자의 일반 접속 로그는 별개입니다.
- 서버 주소는 `config.js`에 지정되어 있습니다.

## 지원과 제한

`.meshy` 버전 1, GLB 2.0, Meshopt 압축 해제, 내장 텍스처를 지원합니다. 입력/복원 파일은 각각 최대 256MiB입니다. 별도 외부 버퍼·텍스처가 필요한 파일은 누락을 방지하기 위해 거부합니다. 공개 API와 파일 형식이 변경되면 업데이트가 필요합니다. 원본 모델의 이용 조건을 따라 사용 권한이 있는 모델에 사용하세요. Meshy 공식 서비스가 아닙니다.

## 개발

Node.js 20 이상에서 `npm run dev` 후 `http://127.0.0.1:8765`를 엽니다. 의존성 설치가 필요하지 않습니다. `npm test`로 링크 검증, 리다이렉트 제한, CORS, 모델 스트리밍 테스트를 실행합니다.

`server/index.js`는 Cloudflare Worker 형식이며 기본 export에 `fetch` handler가 있습니다. GitHub Pages는 서버 코드를 실행하지 않으므로 별도 서버 배포가 필요합니다. 서버 소스를 변경하면 GitHub Pages뿐 아니라 연결된 서버도 다시 배포해야 합니다.

## 출처

- 변환 코어: [Amal-David/meshy2glb](https://github.com/Amal-David/meshy2glb), commit `b09102737c57b09c010a44a161350b99baf22f5c` (MIT)
- Meshopt decoder 0.18: meshoptimizer, Three.js 0.169.0 배포본 (MIT)
- 라이선스 전문: `licenses/`

실제 Bomba 공유 링크로 브라우저 다운로드를 검증했으며, 결과 GLB는 기존 로컬 변환본과 SHA-256이 일치했습니다. 해당 모델은 1,027,632 정점 / 1,988,134 삼각형 / 내장 텍스처 3개입니다. 서버 테스트 16개 통과.
