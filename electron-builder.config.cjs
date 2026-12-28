// AI-GENERATED: macOS GitHub Release와 Homebrew Formula가 공유하는 패키징 설정.
module.exports = {
  appId: 'com.leehosu.pocketmonpet',
  productName: 'Pocketmon Pet',
  asar: true,
  artifactName: 'Pocketmon-Pet-${version}-${arch}.${ext}',
  // 업로드는 워크플로가 한다. 비워 두면 자동 업데이트 정보를 만들다가 빌드가 실패한다.
  publish: null,
  directories: {
    output: 'dist',
    buildResources: 'build',
  },
  files: [
    'src/**/*',
    'hook/pocketmon-hook.sh',
    'package.json',
  ],
  mac: {
    category: 'public.app-category.developer-tools',
    icon: 'build/icon.png',
    // Apple 인증서 없이 ad-hoc 서명한다. hardened runtime은 ad-hoc 서명된 Electron 프레임워크를 막는다.
    identity: '-',
    hardenedRuntime: false,
    notarize: false,
    target: [{ target: 'zip', arch: ['universal'] }],
  },
};
