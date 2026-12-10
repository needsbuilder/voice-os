#!/bin/bash
# Voice OS 맥 앱을 빌드한다. Xcode 프로젝트 없이 swiftc만 쓴다.
# 서명 인증서를 정하려면: VOICE_OS_SIGN="Apple Development: ..." ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
APP="build/VoiceOS.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp Info.plist "$APP/Contents/Info.plist"
cp VoiceOS.icns "$APP/Contents/Resources/VoiceOS.icns"
swiftc -swift-version 5 -O -o "$APP/Contents/MacOS/VoiceOS" Sources/*.swift \
  -framework AppKit -framework SwiftUI -framework AVFoundation -framework Carbon -framework ScreenCaptureKit
codesign --force --sign "${VOICE_OS_SIGN:--}" "$APP"
echo "built $APP"
