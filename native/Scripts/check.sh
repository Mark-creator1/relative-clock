#!/bin/zsh
set -euo pipefail
widget_root="${0:A:h:h}"
widget_build="${NATIVE_DERIVED_DATA:-$widget_root/.derivedData}"
swift test --package-path "$widget_root" --scratch-path "$widget_build/Package"
xcodebuild -project "$widget_root/RelativeClock.xcodeproj" -scheme RelativeClockMac -configuration Debug -destination 'generic/platform=macOS' -derivedDataPath "$widget_build/Mac" CODE_SIGNING_ALLOWED=NO build
xcodebuild -project "$widget_root/RelativeClock.xcodeproj" -scheme RelativeClockiOS -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$widget_build/iOS" CODE_SIGNING_ALLOWED=NO build
